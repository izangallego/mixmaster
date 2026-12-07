# PyInstaller: MixMaster.exe con todo dentro (Python, librerías, ffmpeg, interfaz y scripts).
# Lo lanza empaquetar\construir.bat desde la raíz del repo.
from PyInstaller.utils.hooks import collect_all, collect_submodules

datas = [("../app/static", "app/static"), ("../app/mixmaster.ico", "app"),
         ("../app/descargar.py", "app"), ("../scripts/analiza_mezcla.py", "scripts"),
         ("../scripts/compara_matchering.py", "scripts")]
binaries, hidden = [], ["servidor", "uvicorn.logging", "uvicorn.loops.auto", "uvicorn.protocols.http.auto",
                        "uvicorn.protocols.websockets.auto", "uvicorn.lifespan.on", "multipart",
                        "pyloudnorm", "soundfile", "scipy.signal", "matplotlib.backends.backend_agg"]
for paquete in ("matchering", "soundfile", "imageio_ffmpeg", "webview", "pyloudnorm", "resampy"):
    try:
        d, b, h = collect_all(paquete)
        datas += d; binaries += b; hidden += h
    except Exception:
        pass
hidden += collect_submodules("yt_dlp")

a = Analysis(["../app/escritorio.py"], pathex=["../app", "../scripts"], binaries=binaries,
             datas=datas, hiddenimports=hidden, excludes=["tkinter", "PyQt5", "PyQt6", "PySide2", "PySide6"])
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="MixMaster", console=False,
          icon="../app/mixmaster.ico", upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name="MixMaster", upx=False)
