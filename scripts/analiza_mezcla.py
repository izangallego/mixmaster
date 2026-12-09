#!/usr/bin/env python3
"""
analiza_mezcla.py — Análisis de mezcla para pasarle a Claude.

Uso:
    python analiza_mezcla.py mezcla.wav
    python analiza_mezcla.py carpeta_stems/        (analiza todos los .wav)
    python analiza_mezcla.py mezcla.wav voz.wav caja.wav
    python analiza_mezcla.py ... --salida CARPETA  (dónde dejar los resultados)

Por cada archivo saca:
  - LUFS integrado, LRA (rango), True Peak, pico dBFS, crest factor
  - Curva de loudness a lo largo del tiempo (PNG)
  - Espectro promediado de toda la pista (PNG)
  - Espectrograma frecuencia-vs-tiempo (PNG)
  - Un resumen .txt con los números y un balance por bandas
  - medidas.json con los números de todos los archivos (lo lee la app)

Todo se guarda en analisis_salida/, junto a lo analizado (dentro de la carpeta
si se pasa una carpeta; junto al primer archivo si se pasan archivos), salvo
que se indique otra con --salida.
"""

import sys, os, glob, json
import numpy as np
_integrar = getattr(np, "trapezoid", None) or np.trapz  # numpy<2 (Mac Intel) solo tiene trapz
import soundfile as sf
import pyloudnorm as pyln
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from scipy import signal

OUT = "analisis_salida"  # se recalcula en main() junto a lo analizado

# Bandas para el resumen de balance tonal (Hz)
BANDS = [
    ("Sub (20-60)",        20,    60),
    ("Bajos (60-120)",     60,    120),
    ("Graves-alto (120-250)", 120, 250),
    ("Medios-bajo (250-500) [mud]", 250, 500),
    ("Medios (500-2k)",    500,   2000),
    ("Medios-alto (2k-6k) [presencia]", 2000, 6000),
    ("Agudos (6k-12k)",    6000,  12000),
    ("Aire (12k-20k)",     12000, 20000),
]

def a_mono(x):
    return x if x.ndim == 1 else x.mean(axis=1)

def analiza(path):
    name = os.path.splitext(os.path.basename(path))[0]
    x, sr = sf.read(path)
    mono = a_mono(x)
    dur = len(mono) / sr

    # ---- Loudness (LUFS) ----
    meter = pyln.Meter(sr)
    try:
        lufs_int = meter.integrated_loudness(x)
    except Exception:
        lufs_int = float("nan")

    peak_db = 20 * np.log10(np.max(np.abs(mono)) + 1e-12)
    rms = np.sqrt(np.mean(mono**2))
    rms_db = 20 * np.log10(rms + 1e-12)
    crest = peak_db - rms_db  # factor de cresta: dinámica/punch

    # True peak aproximado (oversampling x4)
    up = signal.resample_poly(mono, 4, 1)
    tp_db = 20 * np.log10(np.max(np.abs(up)) + 1e-12)

    # ---- Curva de loudness en el tiempo (short-term ~3s) ----
    win = int(3 * sr)
    hop = int(0.5 * sr)
    st_times, st_vals = [], []
    for i in range(0, max(1, len(mono) - win), hop):
        seg = x[i:i+win]
        try:
            l = meter.integrated_loudness(seg)
            if np.isfinite(l):
                st_times.append((i + win/2)/sr)
                st_vals.append(l)
        except Exception:
            pass
    lra = (np.percentile(st_vals, 95) - np.percentile(st_vals, 10)) if len(st_vals) > 2 else float("nan")

    # ---- Espectro promediado (Welch) ----
    f, Pxx = signal.welch(mono, sr, nperseg=8192)
    Pxx_db = 10 * np.log10(Pxx + 1e-12)

    # Balance por bandas (energía relativa)
    total = _integrar(Pxx, f) + 1e-12
    band_report = []
    for label, lo, hi in BANDS:
        m = (f >= lo) & (f < hi)
        e = _integrar(Pxx[m], f[m]) if m.any() else 0.0
        band_report.append((label, 100 * e / total))

    # ---- Figuras ----
    # 1) loudness en el tiempo
    if st_times:
        plt.figure(figsize=(10, 3))
        plt.plot(st_times, st_vals)
        plt.axhline(-14, ls="--", lw=1, label="-14 LUFS (streaming)")
        plt.xlabel("Tiempo (s)"); plt.ylabel("LUFS short-term")
        plt.title(f"Loudness en el tiempo — {name}")
        plt.legend(); plt.tight_layout()
        plt.savefig(os.path.join(OUT, f"{name}_loudness.png"), dpi=110); plt.close()

    # 2) espectro promediado
    plt.figure(figsize=(10, 3))
    plt.semilogx(f, Pxx_db)
    plt.xlim(20, 20000); plt.grid(True, which="both", alpha=0.3)
    plt.xlabel("Frecuencia (Hz)"); plt.ylabel("dB")
    plt.title(f"Espectro promediado — {name}")
    plt.tight_layout()
    plt.savefig(os.path.join(OUT, f"{name}_espectro.png"), dpi=110); plt.close()

    # 3) espectrograma
    plt.figure(figsize=(10, 4))
    plt.specgram(mono, NFFT=4096, Fs=sr, noverlap=2048, cmap="magma")
    plt.ylim(0, 16000)
    plt.xlabel("Tiempo (s)"); plt.ylabel("Frecuencia (Hz)")
    plt.title(f"Espectrograma — {name}")
    plt.colorbar(label="dB"); plt.tight_layout()
    plt.savefig(os.path.join(OUT, f"{name}_espectrograma.png"), dpi=110); plt.close()

    # ---- Resumen txt ----
    lines = [
        f"=== {name} ===",
        f"Duración: {dur:.1f}s   Sample rate: {sr} Hz",
        f"LUFS integrado : {lufs_int:6.1f}   (streaming ~ -14)",
        f"LRA (rango)    : {lra:6.1f} LU   (pop/trap ~4-8, dinámico >10)",
        f"True Peak      : {tp_db:6.1f} dBTP (deja < -1.0)",
        f"Pico           : {peak_db:6.1f} dBFS",
        f"Crest factor   : {crest:6.1f} dB   (bajo=muy comprimido, alto=dinámico)",
        "",
        "Balance tonal (% de energía por banda):",
    ]
    for label, pct in band_report:
        bar = "#" * int(pct)
        lines.append(f"  {label:34s} {pct:5.1f}%  {bar}")
    lines.append("")
    txt = "\n".join(lines)
    with open(os.path.join(OUT, f"{name}_resumen.txt"), "w", encoding="utf-8") as fp:
        fp.write(txt)

    def num(v):
        v = float(v)
        return round(v, 2) if np.isfinite(v) else None

    medidas = {
        "nombre": name,
        "archivo": os.path.basename(path),
        "duracion": num(dur),
        "sample_rate": int(sr),
        "lufs": num(lufs_int),
        "lra": num(lra),
        "true_peak": num(tp_db),
        "pico": num(peak_db),
        "crest": num(crest),
        "bandas": [{"banda": label, "pct": num(pct)} for label, pct in band_report],
    }
    return txt, medidas

def main():
    global OUT
    args = sys.argv[1:]
    salida = None
    if "--salida" in args:
        i = args.index("--salida")
        if i + 1 >= len(args):
            print("Falta la carpeta después de --salida"); return
        salida = args[i + 1]
        del args[i:i + 2]
    if not args:
        print(__doc__); return
    files = []
    for a in args:
        if os.path.isdir(a):
            files += sorted(glob.glob(os.path.join(a, "*.wav")))
        else:
            files.append(a)
    if not files:
        print("No encontré archivos .wav"); return

    if salida is None:
        base = args[0] if os.path.isdir(args[0]) else os.path.dirname(os.path.abspath(args[0]))
        salida = os.path.join(base, "analisis_salida")
    OUT = os.path.abspath(salida)
    os.makedirs(OUT, exist_ok=True)

    all_txt, todas = [], []
    for fpath in files:
        print(f"Analizando: {fpath}")
        txt, medidas = analiza(fpath)
        all_txt.append(txt)
        todas.append(medidas)
    combined = "\n".join(all_txt)
    with open(os.path.join(OUT, "RESUMEN_COMPLETO.txt"), "w", encoding="utf-8") as fp:
        fp.write(combined)
    with open(os.path.join(OUT, "medidas.json"), "w", encoding="utf-8") as fp:
        json.dump(todas, fp, ensure_ascii=False, indent=2)
    print("\n" + combined)
    print(f"\nListo. Imágenes y resúmenes en {OUT}")

if __name__ == "__main__":
    main()
