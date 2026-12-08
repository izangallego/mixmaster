"""
Descarga el audio de un enlace (YouTube, SoundCloud, Bandcamp...) y lo deja
como WAV 24-bit en la carpeta indicada. Nunca sobrescribe.

Uso: python descargar.py URL CARPETA FFMPEG
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path


def nombre_seguro(n):
    n = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", n).strip(" .")
    return n[:120] or "audio"


def ruta_libre(carpeta, nombre):
    p = carpeta / nombre
    i = 2
    while p.exists():
        p = carpeta / f"{Path(nombre).stem} ({i}){Path(nombre).suffix}"
        i += 1
    return p


def main():
    url, carpeta, ffmpeg = sys.argv[1], Path(sys.argv[2]), sys.argv[3]  # (--reintento opcional)
    import yt_dlp

    with tempfile.TemporaryDirectory(prefix="mixmaster_") as tmp:
        ultimo = {"pct": -10}

        def progreso(d):
            if d.get("status") == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                if total:
                    pct = int(100 * d.get("downloaded_bytes", 0) / total)
                    if pct >= ultimo["pct"] + 10:
                        ultimo["pct"] = pct
                        print(f"Descargando... {pct}%")
            elif d.get("status") == "finished":
                print("Descarga terminada.")

        opciones = {
            "format": "bestaudio/best",
            "noplaylist": True,
            "outtmpl": str(Path(tmp) / "audio.%(ext)s"),
            "quiet": True,
            "no_warnings": True,
            "progress_hooks": [progreso],
        }
        print(f"Buscando el audio en {url}")
        with yt_dlp.YoutubeDL(opciones) as ydl:
            info = ydl.extract_info(url, download=True)
        titulo = nombre_seguro(info.get("title") or "audio")
        bajado = next(Path(tmp).glob("audio.*"))
        print(f"«{info.get('title')}» ({info.get('acodec') or bajado.suffix[1:]}, "
              f"{int(info.get('abr') or 0)} kbps). Convirtiendo a WAV...")
        destino = ruta_libre(carpeta, titulo + ".wav")
        r = subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-i", str(bajado),
                            "-vn", "-c:a", "pcm_s24le", str(destino)], capture_output=True, text=True,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if r.returncode != 0:
            sys.exit(f"ffmpeg no pudo convertir: {r.stderr.strip()}")
        print(f"Guardado: {destino.name}")
        print("Ojo: viene comprimido de internet. Vale como referencia, no como premaster.")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:
        if "--reintento" in sys.argv or getattr(sys, "frozen", False):
            print(f"No se pudo descargar: {e}")
            sys.exit(1)
        # YouTube cambia a menudo: actualizar el descargador y probar otra vez
        print(f"Primer intento fallido ({e}). Actualizando el descargador y reintentando...")
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-U", "yt-dlp"],
                       capture_output=True)
        sys.exit(subprocess.run([sys.executable, "-u", __file__, *sys.argv[1:], "--reintento"],
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).returncode)
