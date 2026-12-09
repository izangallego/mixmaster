#!/usr/bin/env python3
"""
separar_pistas.py — Saca las pistas (voz, batería, bajo, resto…) de una canción con Demucs.

Uso:
    python separar_pistas.py cancion.wav --salida CARPETA [--modelo htdemucs|htdemucs_6s|htdemucs_ft]

Modelos (de Meta, libres):
  htdemucs     4 pistas: voz, batería, bajo y resto (melodías). El equilibrio entre calidad y tiempo.
  htdemucs_6s  6 pistas: además guitarra y piano.
  htdemucs_ft  4 pistas con más calidad; tarda unas 4 veces más.

La primera vez descarga el modelo (~80 MB) a la carpeta de modelos (TORCH_HOME).
Todo se hace en el ordenador: el audio no sale de él. Nunca sobrescribe.
"""

import os
import sys
import time

import numpy as np
import soundfile as sf

NOMBRES = {"vocals": "voz", "drums": "bateria", "bass": "bajo", "other": "melodias", "guitar": "guitarra", "piano": "piano"}


def main():
    args = sys.argv[1:]
    salida, modelo = None, "htdemucs"
    if "--salida" in args:
        i = args.index("--salida"); salida = args[i + 1]; del args[i:i + 2]
    if "--modelo" in args:
        i = args.index("--modelo"); modelo = args[i + 1]; del args[i:i + 2]
    if not args:
        sys.exit("Falta la canción")
    entrada = args[0]
    salida = salida or os.path.splitext(entrada)[0] + " - pistas"
    os.makedirs(salida, exist_ok=True)

    print("Cargando el modelo de separación (la primera vez se descarga, ~80 MB)…", flush=True)
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model
    torch.set_num_threads(max(1, (os.cpu_count() or 2) - 1))
    m = get_model(modelo)
    m.eval()

    x, sr = sf.read(entrada, always_2d=True, dtype="float32")
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    x = x[:, :2]
    if sr != m.samplerate:
        from scipy.signal import resample_poly
        from math import gcd
        g = gcd(sr, m.samplerate)
        x = resample_poly(x, m.samplerate // g, sr // g, axis=0).astype("float32")
    dur = len(x) / m.samplerate
    print(f"Separando {os.path.basename(entrada)} ({int(dur // 60)}:{int(dur % 60):02d}) en {len(m.sources)} pistas. "
          f"Suele tardar entre 1 y 3 veces lo que dura la canción; no cierres la app.", flush=True)

    wav = torch.from_numpy(x.T.copy())
    ref = wav.mean(0)
    media, desv = ref.mean(), ref.std() + 1e-8
    t0 = time.time()
    with torch.no_grad():
        fuentes = apply_model(m, ((wav - media) / desv)[None], device="cpu", shifts=1, split=True,
                              overlap=0.25, progress=False, num_workers=0)[0]
    fuentes = fuentes * desv + media
    print(f"Separado en {int(time.time() - t0)} s. Guardando pistas…", flush=True)

    for nombre, audio in zip(m.sources, fuentes):
        a = audio.numpy().T
        pico = float(np.max(np.abs(a))) or 1.0
        if pico > 0.999:  # sin recortar: se baja solo lo justo para que no sature
            a = a * (0.999 / pico)
        destino = os.path.join(salida, f"{NOMBRES.get(nombre, nombre)}.wav")
        n = 2
        while os.path.exists(destino):
            destino = os.path.join(salida, f"{NOMBRES.get(nombre, nombre)} ({n}).wav"); n += 1
        sf.write(destino, a, m.samplerate, subtype="PCM_24")
        print(f"  {os.path.basename(destino)}", flush=True)
    print(f"Listo: {len(m.sources)} pistas en {salida}", flush=True)


if __name__ == "__main__":
    main()
