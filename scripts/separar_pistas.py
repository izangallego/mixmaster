#!/usr/bin/env python3
"""
separar_pistas.py — Saca las pistas de una canción: voz, batería, bajo, melodías…

Uso:
    python separar_pistas.py cancion.wav --salida CARPETA [--modo voz|completo|completo6] [--calidad rapida|maxima]

Modos (qué pistas salen; todos incluyen también «instrumental»):
  voz        Voz + instrumental.
  completo   Voz, batería, bajo y melodías.
  completo6  Igual, más guitarra y piano.

Calidad:
  rapida     (por defecto) Todo de una pasada con Demucs (htdemucs / htdemucs_6s). En un ordenador
             normal tarda más o menos una cuarta parte de lo que dura la canción (1-2 min por tema).
  maxima     La voz con BS-RoFormer (el modelo «viperx 1297» que usan UVR y los mejores servicios:
             ~12,9 dB SDR en voz, frente a ~8-9 de Demucs) y el resto con Demucs. Mucho más lento
             sin tarjeta gráfica: unas 5 veces lo que dura la canción.

Si el equipo tiene tarjeta gráfica compatible (NVIDIA con CUDA o Mac con Apple Silicon) se usa sola;
si algo falla en ella, se sigue en el procesador.

La primera vez se descargan los modelos a la carpeta de modelos (TORCH_HOME): ~80-320 MB los de Demucs
y ~640 MB el de la voz (solo en calidad máxima). Todo se hace en el ordenador: el audio no sale de él.
Nunca sobrescribe. Si el modelo de voz no está disponible en este equipo, se usa Demucs y se avisa.
"""

import os
import sys
import time
import urllib.request

import numpy as np
import soundfile as sf

SR = 44100
NOMBRES = {"vocals": "voz", "drums": "bateria", "bass": "bajo", "other": "melodias", "guitar": "guitarra", "piano": "piano"}

# BS-RoFormer viperx 1297 (vocals SDR 12.97 en el multisong de MVSEP). Pesos publicados por UVR.
ROFORMER_ARCHIVO = "model_bs_roformer_ep_317_sdr_12.9755.ckpt"
ROFORMER_URL = "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/" + ROFORMER_ARCHIVO
ROFORMER_TAM = 639331213
ROFORMER_CONFIG = dict(
    dim=512, depth=12, stereo=True, num_stems=1, time_transformer_depth=1, freq_transformer_depth=1,
    freqs_per_bands=(2,) * 24 + (4,) * 12 + (12,) * 8 + (24,) * 8 + (48,) * 8 + (128, 129),
    dim_head=64, heads=8, attn_dropout=0.1, ff_dropout=0.1, flash_attn=True, dim_freqs_in=1025,
    stft_n_fft=2048, stft_hop_length=441, stft_win_length=2048, stft_normalized=False, mask_estimator_depth=2,
)
TROZO = 352800       # 8 s, como se entrenó
FUNDIDO = TROZO // 10  # los trozos se solapan solo 0,8 s con fundido cruzado (antes la mitad: el doble de trabajo)
DISPOSITIVO = "cpu"


def elegir_dispositivo():
    """Tarjeta gráfica si la hay (CUDA o Apple Silicon); si no, procesador."""
    import torch
    try:
        if torch.cuda.is_available():
            return "cuda"
        if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
            return "mps"
    except Exception:  # noqa: BLE001
        pass
    return "cpu"


def log(t):
    print(t, flush=True)


def carpeta_modelos():
    base = os.environ.get("TORCH_HOME") or os.path.join(os.path.expanduser("~"), ".cache", "torch")
    d = os.path.join(base, "roformer")
    os.makedirs(d, exist_ok=True)
    return d


def descargar_roformer():
    destino = os.path.join(carpeta_modelos(), ROFORMER_ARCHIVO)
    if os.path.isfile(destino) and os.path.getsize(destino) == ROFORMER_TAM:
        return destino
    log("Descargando el modelo de voz (BS-RoFormer, 640 MB, solo la primera vez)…")
    tmp = destino + ".descargando"
    with urllib.request.urlopen(ROFORMER_URL, timeout=60) as r, open(tmp, "wb") as f:
        total = int(r.headers.get("Content-Length") or ROFORMER_TAM)
        hecho, aviso = 0, 0
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
            hecho += len(b)
            if hecho * 10 // total > aviso:
                aviso = hecho * 10 // total
                log(f"  {aviso * 10} %")
    if os.path.getsize(tmp) != ROFORMER_TAM:
        os.remove(tmp)
        raise RuntimeError("La descarga del modelo de voz llegó incompleta. Vuelve a intentarlo.")
    os.replace(tmp, destino)
    return destino


def cargar_roformer():
    import torch
    from bs_roformer import BSRoformer
    m = BSRoformer(**ROFORMER_CONFIG)
    estado = torch.load(descargar_roformer(), map_location="cpu", weights_only=True)
    m.load_state_dict(estado)
    return m.eval()


def ventana(n, fundido):
    w = np.ones(n, dtype="float32")
    w[:fundido] = np.linspace(0, 1, fundido, dtype="float32")
    w[-fundido:] = np.linspace(1, 0, fundido, dtype="float32")
    return w


def voz_roformer(m, mezcla, disp="cpu"):
    """mezcla: (2, n) float32 a 44,1 kHz → voz (2, n). Por trozos de 8 s con fundidos cruzados."""
    import torch
    n = mezcla.shape[1]
    borde = FUNDIDO
    paso = TROZO - borde
    x = np.pad(mezcla, ((0, 0), (borde, borde)), mode="reflect" if n > borde else "constant")
    total = x.shape[1]
    w = ventana(TROZO, FUNDIDO)
    acum = np.zeros_like(x)
    peso = np.zeros(total, dtype="float32")
    inicios = list(range(0, total - borde, paso))
    t0 = time.time()
    with torch.inference_mode():
        for k, i in enumerate(inicios):
            parte = x[:, i:i + TROZO]
            largo = parte.shape[1]
            if largo < TROZO:
                parte = np.pad(parte, ((0, 0), (0, TROZO - largo)))
            y = m(torch.from_numpy(np.ascontiguousarray(parte))[None].to(disp))[0].float().cpu().numpy()
            if y.ndim == 3:  # (pistas, canales, t)
                y = y[0]
            acum[:, i:i + largo] += y[:, :largo] * w[:largo]
            peso[i:i + largo] += w[:largo]
            if k == 0 or (k + 1) % max(1, len(inicios) // 10) == 0:
                hecho = (k + 1) / len(inicios)
                falta = (time.time() - t0) / hecho * (1 - hecho)
                log(f"  voz: {int(hecho * 100)} % (quedan ~{int(falta // 60)} min {int(falta % 60)} s)")
    voz = acum / np.maximum(peso, 1e-8)
    return voz[:, borde:borde + n]


def demucs(nombre, audio, sr, disp="cpu"):
    """audio: (2, n) → dict pista -> (2, n) a la frecuencia del modelo (se devuelve también)."""
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model
    m = get_model(nombre)
    m.eval()
    x = audio
    if sr != m.samplerate:
        x = remuestrear(x, sr, m.samplerate)
    wav = torch.from_numpy(np.ascontiguousarray(x))
    ref = wav.mean(0)
    media, desv = ref.mean(), ref.std() + 1e-8
    def pasar(d):
        with torch.inference_mode():
            return apply_model(m, ((wav - media) / desv)[None], device=d, shifts=1, split=True,
                               overlap=0.25, progress=False, num_workers=0)[0]
    try:
        f = pasar(disp)
    except Exception as ex:  # noqa: BLE001 — la tarjeta gráfica falló: se sigue en el procesador
        if disp == "cpu":
            raise
        log(f"! La tarjeta gráfica falló con Demucs ({ex}). Sigo con el procesador.")
        f = pasar("cpu")
    f = (f.cpu() * desv + media).numpy()
    return {s: f[i] for i, s in enumerate(m.sources)}, m.samplerate


def remuestrear(x, de, a):
    from math import gcd
    from scipy.signal import resample_poly
    g = gcd(de, a)
    return resample_poly(x, a // g, de // g, axis=1).astype("float32")


def guardar(salida, nombre, audio, sr):
    a = audio.T
    pico = float(np.max(np.abs(a))) or 1.0
    if pico > 0.999:  # sin recortar: se baja solo lo justo para que no sature
        a = a * (0.999 / pico)
    destino = os.path.join(salida, f"{nombre}.wav")
    n = 2
    while os.path.exists(destino):
        destino = os.path.join(salida, f"{nombre} ({n}).wav"); n += 1
    sf.write(destino, a, sr, subtype="PCM_24")
    log(f"  {os.path.basename(destino)}")


def main():
    args = sys.argv[1:]
    salida, modo, calidad = None, "completo", "rapida"
    if "--salida" in args:
        i = args.index("--salida"); salida = args[i + 1]; del args[i:i + 2]
    if "--modo" in args:
        i = args.index("--modo"); modo = args[i + 1]; del args[i:i + 2]
    if "--calidad" in args:
        i = args.index("--calidad"); calidad = args[i + 1]; del args[i:i + 2]
    if "--modelo" in args:  # compatibilidad con la versión anterior
        i = args.index("--modelo"); viejo = args[i + 1]; del args[i:i + 2]
        modo = {"htdemucs_6s": "completo6"}.get(viejo, "completo")
    if modo not in ("voz", "completo", "completo6"):
        sys.exit(f"Modo desconocido: {modo}")
    if calidad not in ("rapida", "maxima"):
        sys.exit(f"Calidad desconocida: {calidad}")
    if not args:
        sys.exit("Falta la canción")
    entrada = args[0]
    salida = salida or os.path.splitext(entrada)[0] + " - pistas"
    os.makedirs(salida, exist_ok=True)

    import torch  # noqa: F401 — usa los núcleos físicos (con los hilos lógicos va más lento)
    disp = elegir_dispositivo()
    nombre_demucs = "htdemucs_6s" if modo == "completo6" else "htdemucs"

    x, sr = sf.read(entrada, always_2d=True, dtype="float32")
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    x = x[:, :2].T.copy()
    if sr != SR:
        x = remuestrear(x, sr, SR)
    dur = x.shape[1] / SR
    donde = {"cuda": "la tarjeta gráfica (NVIDIA)", "mps": "la tarjeta gráfica (Apple)"}.get(disp, "el procesador")
    if calidad == "rapida":
        aprox = "1-2 min" if disp == "cpu" else "menos de 1 min"
    else:
        aprox = f"~{max(1, round(dur * 5 / 60))} min" if disp == "cpu" else "unos minutos"
    log(f"Separando {os.path.basename(entrada)} ({int(dur // 60)}:{int(dur % 60):02d}) en calidad "
        f"{'rápida' if calidad == 'rapida' else 'máxima'} con {donde}. Tardará {aprox}; no cierres la app.")
    t0 = time.time()

    def a_sr(d, dsr):
        return {k: remuestrear(v, dsr, SR) for k, v in d.items()} if dsr != SR else d

    pistas = {}
    if calidad == "rapida":
        # Una sola pasada de Demucs saca todas las pistas a la vez
        log(f"Separando con Demucs ({nombre_demucs}; la primera vez se descarga)…")
        d, dsr = demucs(nombre_demucs, x, SR, disp)
        d = a_sr(d, dsr)
        voz = d.pop("vocals")
        pistas["voz"] = voz
        pistas["instrumental"] = x - voz
        if modo != "voz":
            for k, v in d.items():
                pistas[NOMBRES.get(k, k)] = v
        log(f"Voz separada con Demucs en {int(time.time() - t0)} s.")
    else:
        # 1) Voz con BS-RoFormer (o Demucs si este equipo no puede con él)
        try:
            log("Cargando el modelo de voz…")
            m = cargar_roformer()
            try:
                voz = voz_roformer(m.to(disp), x, disp)
            except Exception as ex:  # noqa: BLE001 — la tarjeta gráfica falló: se sigue en el procesador
                if disp == "cpu":
                    raise
                log(f"! La tarjeta gráfica falló con el modelo de voz ({ex}). Sigo con el procesador.")
                voz = voz_roformer(m.to("cpu"), x, "cpu")
            del m
            origen_voz = "BS-RoFormer"
        except Exception as ex:  # noqa: BLE001 — cualquier fallo: plan B con Demucs, avisando
            log(f"! No se pudo usar el modelo de voz BS-RoFormer ({ex}). Uso Demucs para la voz.")
            d, dsr = demucs("htdemucs", x, SR, disp)
            voz = a_sr(d, dsr)["vocals"]
            origen_voz = "Demucs"
        instrumental = x - voz
        pistas["voz"] = voz
        pistas["instrumental"] = instrumental
        log(f"Voz separada con {origen_voz} en {int(time.time() - t0)} s.")

        # 2) Del instrumental: batería, bajo, melodías (y guitarra y piano)
        if modo != "voz":
            log(f"Separando batería, bajo y melodías del instrumental ({nombre_demucs}; la primera vez se descarga)…")
            d, dsr = demucs(nombre_demucs, instrumental, SR, disp)
            d = a_sr(d, dsr)
            resto_voz = d.pop("vocals", None)
            for k, v in d.items():
                pistas[NOMBRES.get(k, k)] = v
            if resto_voz is not None:  # lo poco de voz que quede en el instrumental va con las melodías
                pistas["melodias"] = pistas["melodias"] + resto_voz

    log(f"Separado en {int(time.time() - t0)} s. Guardando pistas…")
    for nombre in ("voz", "instrumental", "bateria", "bajo", "melodias", "guitarra", "piano"):
        if nombre in pistas:
            guardar(salida, nombre, pistas[nombre], SR)
    log(f"Listo: {len(pistas)} pistas en {salida}")


if __name__ == "__main__":
    main()
