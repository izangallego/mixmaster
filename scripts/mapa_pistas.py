#!/usr/bin/env python3
"""
mapa_pistas.py — Mapa de una mezcla por pistas (stems) de trap.

Uso:
    python mapa_pistas.py carpeta_stems/ --salida CARPETA
    python mapa_pistas.py voz.wav 808.wav bombo.wav ... --salida CARPETA

Analiza todas las pistas juntas y saca:
  - El rol de cada pista por su nombre (voz, 808, bombo, caja, hats, melodía…)
  - Volumen de cada pista respecto a la voz y si se sale de lo habitual en trap
  - Qué pistas chocan entre sí y en qué frecuencias (enmascaramiento)
  - Avisos de exportación: saturación, pistas que no empiezan a la vez, graves en estéreo
  - mapa.json (lo lee la app) y MAPA.md (para leer o pasar a Claude)

Las cifras orientativas son de trap/rap actual; sirven para encontrar problemas,
no para mezclar por números: el oído manda.
"""

import glob
import json
import os
import re
import sys

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy import signal

ROLES = [  # el orden importa: adlibs antes que voz, 808 antes que bajo
    ("adlibs", r"ad.?lib"),
    ("voz", r"voz|vocal|vox|verso|coro|hook|rap|acapella"),
    ("808", r"808"),
    ("bombo", r"bombo|kick"),
    ("caja", r"caja|snare|clap"),
    ("hats", r"hat|hh|hihat|cymbal|ride"),
    ("perc", r"perc|shaker|rim|tom|conga|bongo"),
    ("bajo", r"bajo|bass|sub"),
    ("fx", r"fx|riser|impact|sweep|transic|crash|noise"),
    ("melodia", r"melod|synth|sinte|pad|piano|keys|guitar|pluck|bell|arp|chord|acorde|string|cuerda|flaut|lead|sample|loop"),
]
NOMBRE_ROL = {"voz": "Voz", "adlibs": "Adlibs", "808": "808", "bombo": "Bombo", "caja": "Caja/clap", "hats": "Hats",
              "perc": "Percusión", "bajo": "Bajo", "fx": "FX", "melodia": "Melodía", "otro": "Otro"}
# Volumen habitual respecto a la voz principal (LU), orientativo para trap
RANGO_REL = {"808": (-3, 2), "bombo": (-5, 0), "caja": (-7, -2), "hats": (-14, -6), "perc": (-15, -6),
             "melodia": (-12, -4), "adlibs": (-9, -3), "bajo": (-6, 0), "fx": (-20, -6)}
# Quién manda cuando dos pistas chocan (la de más prioridad se respeta, se recorta la otra)
PRIORIDAD = ["voz", "bombo", "808", "caja", "adlibs", "bajo", "melodia", "hats", "perc", "fx", "otro"]

BANDAS = [("sub", 20, 60), ("graves", 60, 120), ("graves-medios", 120, 250), ("barro", 250, 500),
          ("medios", 500, 2000), ("presencia", 2000, 6000), ("brillo", 6000, 12000), ("aire", 12000, 20000)]
NOMBRE_BANDA = {"sub": "sub (20–60 Hz)", "graves": "graves (60–120 Hz)", "graves-medios": "graves-medios (120–250 Hz)",
                "barro": "medios-bajos (250–500 Hz)", "medios": "medios (500 Hz–2 kHz)",
                "presencia": "presencia (2–6 kHz)", "brillo": "brillo (6–12 kHz)", "aire": "aire (12–20 kHz)"}
CENTRO = {"sub": "45 Hz", "graves": "90 Hz", "graves-medios": "180 Hz", "barro": "350 Hz", "medios": "1 kHz",
          "presencia": "3 kHz", "brillo": "8 kHz", "aire": "14 kHz"}

UMBRAL = -50.0  # dBFS por debajo del cual la pista se considera en silencio


def rol(nombre):
    n = nombre.lower()
    for r, patron in ROLES:
        if re.search(patron, n):
            return r
    return "otro"


def db(x):
    return 20 * np.log10(np.maximum(x, 1e-12))


def mide(path):
    nombre = os.path.splitext(os.path.basename(path))[0]
    x, sr = sf.read(path, always_2d=True)
    mono = x.mean(axis=1)
    p = {"nombre": nombre, "archivo": os.path.basename(path), "rol": rol(nombre), "sr": sr,
         "duracion": round(len(mono) / sr, 3), "canales": x.shape[1]}
    p["pico"] = round(float(db(np.max(np.abs(x)))), 2)
    try:
        lufs = pyln.Meter(sr).integrated_loudness(x)
        p["lufs"] = round(float(lufs), 2) if np.isfinite(lufs) else None
    except Exception:
        p["lufs"] = None
    activo = np.where(np.abs(mono) > 10 ** (UMBRAL / 20))[0]
    p["silencio"] = len(activo) == 0
    p["empieza"] = round(activo[0] / sr, 3) if len(activo) else None
    # graves en estéreo: lado/medio por debajo de 120 Hz
    if x.shape[1] == 2 and not p["silencio"]:
        sos = signal.butter(4, 120, "low", fs=sr, output="sos")
        bajo = signal.sosfilt(sos, x, axis=0)
        medio, lado = (bajo[:, 0] + bajo[:, 1]) / 2, (bajo[:, 0] - bajo[:, 1]) / 2
        rm, rl = np.sqrt(np.mean(medio ** 2)), np.sqrt(np.mean(lado ** 2))
        p["graves_estereo"] = round(float(db(rl) - db(rm)), 1) if rm > 1e-5 else None
    # energía por banda y por trozo de tiempo (~46 ms)
    f, _, Z = signal.stft(mono, fs=sr, nperseg=4096, noverlap=2048, boundary=None)
    pot = np.abs(Z) ** 2
    bandas = np.stack([pot[(f >= lo) & (f < hi)].sum(axis=0) for _, lo, hi in BANDAS])  # (bandas, tramos)
    total = bandas.sum(axis=0)
    p["_bandas"] = bandas
    p["_activo"] = db(np.sqrt(total / (4096 / 2))) > UMBRAL - 10
    reparto = bandas.sum(axis=1)
    p["reparto"] = {b[0]: round(float(100 * v / max(reparto.sum(), 1e-20)), 1) for b, v in zip(BANDAS, reparto)}
    return p


def choques(pistas):
    """Para cada par de pistas, en qué banda se pisan más (las dos fuertes a la vez en esa zona)."""
    out = []
    for i, a in enumerate(pistas):
        for b in pistas[i + 1:]:
            if a["silencio"] or b["silencio"] or "fx" in (a["rol"], b["rol"]):
                continue
            n = min(a["_bandas"].shape[1], b["_bandas"].shape[1])
            juntos = a["_activo"][:n] & b["_activo"][:n]
            if juntos.sum() < 20:
                continue
            mejor = None
            for k, (banda, _, _) in enumerate(BANDAS):
                ea, eb = a["_bandas"][k, :n][juntos], b["_bandas"][k, :n][juntos]
                ta, tb = a["_bandas"][:, :n][:, juntos].sum(axis=0), b["_bandas"][:, :n][:, juntos].sum(axis=0)
                # la banda pesa en las dos pistas (más del 10 % de su energía) y tienen nivel parecido (±8 dB)
                fuerte = (ea > 0.1 * ta) & (eb > 0.1 * tb) & (np.abs(db(ea) - db(eb)) / 2 < 8)
                frac = float(fuerte.mean())
                if mejor is None or frac > mejor[1]:
                    mejor = (banda, frac)
            if mejor and mejor[1] >= 0.25:
                ra, rb = PRIORIDAD.index(a["rol"]), PRIORIDAD.index(b["rol"])
                manda, cede = (a, b) if ra <= rb else (b, a)
                out.append({"a": a["nombre"], "b": b["nombre"], "banda": mejor[0], "nivel": round(mejor[1], 2),
                            "manda": manda["nombre"], "cede": cede["nombre"],
                            "consejo": consejo(manda, cede, mejor[0])})
    return sorted(out, key=lambda c: -c["nivel"])


def consejo(manda, cede, banda):
    roles = {manda["rol"], cede["rol"]}
    if roles == {"bombo", "808"} or roles == {"bombo", "bajo"}:
        return (f"El bombo y el {cede['nombre'] if cede['rol'] != 'bombo' else manda['nombre']} se pisan en {NOMBRE_BANDA[banda]}. "
                "Pon un sidechain: Fruity Limiter en modo compresor en el 808 con el bombo como sidechain "
                "(o Fruity Peak Controller), que baje 3–6 dB durante 60–120 ms en cada golpe. "
                "Si siguen chocando, afina el bombo a la tonalidad o recorta el sub del bombo por debajo de 40 Hz.")
    if manda["rol"] == "voz":
        return (f"«{cede['nombre']}» tapa a la voz en {NOMBRE_BANDA[banda]}. Recorta 2–4 dB en ~{CENTRO[banda]} en "
                f"«{cede['nombre']}» con Parametric EQ 2 (Q ancho) o usa sidechain dinámico desde la voz "
                "(baja solo cuando la voz canta).")
    return (f"«{manda['nombre']}» y «{cede['nombre']}» se pisan en {NOMBRE_BANDA[banda]}. Deja esa zona a "
            f"«{manda['nombre']}»: recorta 2–3 dB en ~{CENTRO[banda]} en «{cede['nombre']}».")


def avisos(pistas, ref):
    out = []
    srs = {p["sr"] for p in pistas}
    if len(srs) > 1:
        out.append(["mal", f"Las pistas tienen distinto sample rate ({', '.join(str(s) for s in sorted(srs))} Hz). Expórtalas todas igual."])
    duraciones = [p["duracion"] for p in pistas]
    if max(duraciones) - min(duraciones) > 0.5:
        cortas = [p["nombre"] for p in pistas if p["duracion"] < max(duraciones) - 0.5]
        out.append(["ojo", f"No todas duran lo mismo ({', '.join(cortas[:5])} más cortas). Exporta todas desde el compás 1 hasta el final, "
                           "aunque empiecen con silencio, para que se alineen solas."])
    for p in pistas:
        if p["silencio"]:
            out.append(["ojo", f"«{p['nombre']}» está en silencio. ¿Se exportó vacía?"])
            continue
        if p["pico"] > -0.3:
            out.append(["mal", f"«{p['nombre']}» llega a {p['pico']} dBFS: puede estar saturada. Baja su volumen en el mixer y vuelve a exportar (picos por debajo de -6)."])
        elif p["pico"] > -3:
            out.append(["ojo", f"«{p['nombre']}» tiene poco margen (pico {p['pico']} dBFS). Mejor por debajo de -6 dBFS."])
        if p["rol"] in ("808", "bombo", "bajo") and (p.get("graves_estereo") or -99) > -12:
            out.append(["ojo", f"«{p['nombre']}» tiene los graves en estéreo. Los graves deben ir en mono: en FL, Stereo Shaper o el panel del mixer con la separación a mono por debajo de 120 Hz."])
    if ref is None:
        out.append(["ojo", "No encuentro la voz principal (ninguna pista se llama voz/vocal/vox). Los volúmenes se comparan con la pista más fuerte."])
    return out


def balance(pistas, ref):
    base = ref["lufs"] if ref else max((p["lufs"] for p in pistas if p["lufs"] is not None), default=None)
    for p in pistas:
        p["rel"] = round(p["lufs"] - base, 1) if base is not None and p["lufs"] is not None else None
        r = RANGO_REL.get(p["rol"])
        p["rango"] = list(r) if r and ref else None
        p["balance"] = None
        if p["rango"] and p["rel"] is not None:
            lo, hi = p["rango"]
            if p["rel"] > hi + 1:
                p["balance"] = f"Más alto de lo habitual: prueba a bajarlo {round(p['rel'] - hi)} dB"
            elif p["rel"] < lo - 1:
                p["balance"] = f"Más bajo de lo habitual: prueba a subirlo {round(lo - p['rel'])} dB"


def escribe_md(datos, ruta):
    L = ["# Mapa de la mezcla por pistas", ""]
    if datos["avisos"]:
        L += ["## Avisos de exportación", ""] + [f"- {t}" for _, t in datos["avisos"]] + [""]
    L += ["## Volúmenes", "", f"Respecto a: {datos['referencia'] or 'la pista más fuerte'}", "",
          "| Pista | Rol | LUFS | Respecto a la voz | Pico | Nota |", "| --- | --- | --- | --- | --- | --- |"]
    for p in datos["pistas"]:
        L.append(f"| {p['nombre']} | {NOMBRE_ROL[p['rol']]} | {p['lufs'] if p['lufs'] is not None else '—'} | "
                 f"{p['rel'] if p['rel'] is not None else '—'} | {p['pico']} | {p['balance'] or ''} |")
    L += ["", "## Choques entre pistas", ""]
    L += [f"- **{c['a']} ↔ {c['b']}** en {NOMBRE_BANDA[c['banda']]} ({round(100 * c['nivel'])} % del tiempo que suenan juntas). {c['consejo']}"
          for c in datos["choques"]] or ["- No hay choques fuertes."]
    with open(ruta, "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")


def main():
    args = sys.argv[1:]
    salida = None
    if "--salida" in args:
        i = args.index("--salida")
        salida = args[i + 1]
        del args[i:i + 2]
    rutas = []
    for a in args:
        rutas += sorted(glob.glob(os.path.join(a, "*.wav"))) if os.path.isdir(a) else [a]
    if not rutas:
        print("No hay pistas .wav que analizar"); sys.exit(1)
    salida = salida or os.path.join(os.path.dirname(os.path.abspath(rutas[0])), "mapa_pistas")
    os.makedirs(salida, exist_ok=True)
    pistas = []
    for r in rutas:
        print(f"Midiendo {os.path.basename(r)}…", flush=True)
        pistas.append(mide(r))
    voces = [p for p in pistas if p["rol"] == "voz" and p["lufs"] is not None]
    ref = max(voces, key=lambda p: p["lufs"]) if voces else None
    balance(pistas, ref)
    print("Buscando choques entre pistas…", flush=True)
    datos = {"referencia": ref["nombre"] if ref else None, "avisos": avisos(pistas, ref), "choques": choques(pistas),
             "pistas": [{k: v for k, v in p.items() if not k.startswith("_")} for p in pistas]}
    with open(os.path.join(salida, "mapa.json"), "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, indent=2)
    escribe_md(datos, os.path.join(salida, "MAPA.md"))
    print(f"Listo: {len(pistas)} pistas, {len(datos['choques'])} choques, {len(datos['avisos'])} avisos → {salida}")


if __name__ == "__main__":
    main()
