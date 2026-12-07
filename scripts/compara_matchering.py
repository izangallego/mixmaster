"""
compara_matchering.py — Máster por referencia con Matchering y comparación medida.

Uso:
    python compara_matchering.py MEZCLA.wav REFERENCIA.wav [--salida CARPETA] [--sin-graficas] [--techo-tp -1.0]

Qué hace:
    1. Masteriza MEZCLA contra REFERENCIA con Matchering (WAV 24-bit).
    2. Mide mezcla, máster y referencia: LUFS integrado, LRA, True Peak, pico, RMS y crest factor.
    3. Escribe COMPARACION.md con la tabla y la imprime por pantalla.
    4. Si encuentra analiza_mezcla.py junto a este script, lo ejecuta sobre la carpeta de salida
       para generar espectros, espectrogramas y curvas de loudness.

No toca los archivos originales: todo se escribe en la carpeta de salida
(por defecto: <carpeta de la mezcla>/master_matchering/).
"""

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
import pyloudnorm as pyln
from scipy.signal import resample_poly


# ---------------------------------------------------------------- medición

def _a_estereo(x):
    return x[:, None] if x.ndim == 1 else x


def true_peak_dbtp(x, sr):
    """True Peak aproximado por sobremuestreo x4 (BS.1770)."""
    factor = 4 if sr < 96000 else 2
    over = resample_poly(x, factor, 1, axis=0)
    pico = np.max(np.abs(over))
    return 20 * np.log10(pico) if pico > 0 else -np.inf


def lra_lu(x, sr, medidor):
    """Loudness Range (EBU Tech 3342): ventanas de 3 s con salto de 1 s,
    puerta absoluta -70 LUFS y relativa -20 LU, percentiles 10-95."""
    ventana, salto = int(3 * sr), int(1 * sr)
    if len(x) < ventana:
        return float("nan")
    valores = []
    for i in range(0, len(x) - ventana + 1, salto):
        try:
            l = medidor.integrated_loudness(x[i:i + ventana])
        except ValueError:
            continue
        if np.isfinite(l) and l > -70:
            valores.append(l)
    if not valores:
        return float("nan")
    valores = np.array(valores)
    potencia = np.mean(10 ** (valores / 10))
    relativa = 10 * np.log10(potencia) - 20
    valores = valores[valores > relativa]
    if len(valores) < 2:
        return 0.0
    return float(np.percentile(valores, 95) - np.percentile(valores, 10))


def medir(ruta):
    x, sr = sf.read(str(ruta), always_2d=True)
    medidor = pyln.Meter(sr)
    lufs = medidor.integrated_loudness(x)
    pico = np.max(np.abs(x))
    rms = np.sqrt(np.mean(x ** 2))
    pico_db = 20 * np.log10(pico) if pico > 0 else -np.inf
    rms_db = 20 * np.log10(rms) if rms > 0 else -np.inf
    return {
        "LUFS integrado": lufs,
        "LRA (LU)": lra_lu(x, sr, medidor),
        "True Peak (dBTP)": true_peak_dbtp(x, sr),
        "Pico (dBFS)": pico_db,
        "RMS (dBFS)": rms_db,
        "Crest factor (dB)": pico_db - rms_db,
        "Duración (s)": len(x) / sr,
        "Sample rate": sr,
    }


# ---------------------------------------------------------------- informe

def avisos(m_mezcla, m_master, m_ref):
    out = []
    if m_mezcla["True Peak (dBTP)"] > -1.0:
        out.append("La MEZCLA llega con True Peak > -1 dBTP: probablemente lleva limitador en el "
                   "master bus. Para masterizar, expórtala sin limitador y con picos entre -6 y -3 dBFS.")
    if m_master["True Peak (dBTP)"] > -1.0:
        out.append("El MÁSTER supera -1 dBTP: puede dar distorsión al convertir a AAC/MP3 en streaming.")
    caida = m_mezcla["Crest factor (dB)"] - m_master["Crest factor (dB)"]
    if caida > 6:
        out.append(f"El crest factor cae {caida:.1f} dB de mezcla a máster: posible pérdida de pegada "
                   "en bombo/caja. Compara a la misma loudness antes de darlo por bueno.")
    dif = m_master["LUFS integrado"] - m_ref["LUFS integrado"]
    if abs(dif) > 1.0:
        out.append(f"El máster queda {dif:+.1f} LU respecto a la referencia: Matchering no ha llegado "
                   "al mismo loudness (suele pasar si la mezcla no tiene headroom o es muy distinta).")
    if not (-8.5 <= m_master["LUFS integrado"] <= -5.5):
        out.append("El máster está fuera del rango habitual de trap comercial (-8 a -6 LUFS).")
    return out


def tabla_md(medidas):
    nombres = list(medidas.keys())
    claves = ["LUFS integrado", "LRA (LU)", "True Peak (dBTP)", "Pico (dBFS)",
              "RMS (dBFS)", "Crest factor (dB)", "Duración (s)", "Sample rate"]
    lineas = ["| Métrica | " + " | ".join(nombres) + " |",
              "|---|" + "---|" * len(nombres)]
    for c in claves:
        celdas = []
        for n in nombres:
            v = medidas[n][c]
            celdas.append(f"{v:.0f}" if c == "Sample rate" else f"{v:.2f}")
        lineas.append(f"| {c} | " + " | ".join(celdas) + " |")
    return "\n".join(lineas)


# ---------------------------------------------------------------- principal

def main():
    p = argparse.ArgumentParser(description="Máster por referencia con Matchering + comparación medida.")
    p.add_argument("mezcla", help="WAV de la mezcla (premaster, sin limitador)")
    p.add_argument("referencia", help="WAV del tema de referencia del género")
    p.add_argument("--salida", help="Carpeta de salida (por defecto: <carpeta de la mezcla>/master_matchering)")
    p.add_argument("--sin-graficas", action="store_true", help="No ejecutar analiza_mezcla.py")
    p.add_argument("--techo-tp", type=float, default=-1.0,
                   help="Techo de True Peak en dBTP; si el máster lo supera se baja la ganancia (por defecto -1.0)")
    a = p.parse_args()

    mezcla = Path(a.mezcla).resolve()
    referencia = Path(a.referencia).resolve()
    for f in (mezcla, referencia):
        if not f.is_file():
            sys.exit(f"No encuentro el archivo: {f}")

    salida = Path(a.salida).resolve() if a.salida else mezcla.parent / "master_matchering"
    salida.mkdir(parents=True, exist_ok=True)

    master = salida / f"{mezcla.stem}_master_matchering.wav"
    if master.exists():
        sys.exit(f"Ya existe {master}. Renombra o mueve la versión anterior para no sobrescribirla.")

    print(f"Masterizando con Matchering...\n  mezcla:     {mezcla}\n  referencia: {referencia}")
    import matchering as mg
    mg.log(print)
    mg.process(target=str(mezcla), reference=str(referencia), results=[mg.pcm24(str(master))])

    # Matchering limita el pico de muestra, no el True Peak: si se pasa del techo, bajar ganancia
    x_m, sr_m = sf.read(str(master), always_2d=True)
    tp = true_peak_dbtp(x_m, sr_m)
    if tp > a.techo_tp:
        recorte = a.techo_tp - tp - 0.05
        x_m = x_m * (10 ** (recorte / 20))
        sf.write(str(master), x_m, sr_m, subtype="PCM_24")
        print(f"\nTrue Peak {tp:+.2f} dBTP > techo {a.techo_tp} dBTP: bajada de {recorte:.2f} dB aplicada al máster.")

    print("\nMidiendo...")
    medidas = {
        "Mezcla": medir(mezcla),
        "Máster Matchering": medir(master),
        "Referencia": medir(referencia),
    }
    lista_avisos = avisos(medidas["Mezcla"], medidas["Máster Matchering"], medidas["Referencia"])

    informe = [f"# Comparación Matchering — {mezcla.stem}", "",
               f"- Mezcla: `{mezcla.name}`",
               f"- Referencia: `{referencia.name}`",
               f"- Máster: `{master.name}`", "",
               tabla_md(medidas), ""]
    if lista_avisos:
        informe += ["## Avisos", ""] + [f"- {x}" for x in lista_avisos] + [""]
    informe += ["## Cómo escucharlo", "",
                "Compara máster y referencia **a la misma loudness** (baja el más fuerte lo que marque la "
                "diferencia de LUFS). Si no, siempre gana el más fuerte.", ""]
    (salida / "COMPARACION.md").write_text("\n".join(informe), encoding="utf-8")

    print("\n" + tabla_md(medidas))
    for x in lista_avisos:
        print(f"! {x}")
    print(f"\nInforme: {salida / 'COMPARACION.md'}")

    if not a.sin_graficas:
        analiza = Path(__file__).resolve().parent / "analiza_mezcla.py"
        if analiza.is_file():
            # analiza_mezcla.py procesa todos los WAV de una carpeta: se le da una con los tres
            carpeta = salida / "para_analizar"
            carpeta.mkdir(exist_ok=True)
            for nombre, origen in (("1_mezcla.wav", mezcla), ("2_master_matchering.wav", master),
                                   ("3_referencia.wav", referencia)):
                destino = carpeta / nombre
                if not destino.exists():
                    shutil.copy2(origen, destino)
            print("\nGenerando gráficas con analiza_mezcla.py...")
            subprocess.run([sys.executable, str(analiza), str(carpeta)], check=False)
        else:
            print("\n(No encuentro analiza_mezcla.py junto a este script: sin gráficas.)")


if __name__ == "__main__":
    main()
