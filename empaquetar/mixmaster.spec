# PyInstaller: MixMaster.exe con todo dentro (Python, librerías, ffmpeg, interfaz y scripts).
# Windows: empaquetar\construir.bat. Mac: .github/workflows/mac.yml (crea MixMaster.app).
import os
import re
import sys
from PyInstaller.utils.hooks import collect_all, collect_submodules

datas = [("../app/static", "app/static"), ("../app/mixmaster.ico", "app"),
         ("../app/descargar.py", "app"), ("../scripts/analiza_mezcla.py", "scripts"),
         ("../scripts/compara_matchering.py", "scripts"), ("../scripts/mapa_pistas.py", "scripts"), ("../scripts/separar_pistas.py", "scripts")]
binaries, hidden = [], ["servidor", "actualizar", "nube", "uvicorn.logging", "uvicorn.loops.auto", "uvicorn.protocols.http.auto",
                        "uvicorn.protocols.websockets.auto", "uvicorn.lifespan.on", "multipart",
                        "pyloudnorm", "soundfile", "scipy.signal", "matplotlib.backends.backend_agg",
                        # los pesos de Demucs están guardados con pickle y citan numpy.core.multiarray
                        "numpy.core", "numpy.core.multiarray", "numpy.core._multiarray_umath", "numpy._core.multiarray"]
for paquete in ("matchering", "soundfile", "imageio_ffmpeg", "webview", "pyloudnorm", "resampy",
                "demucs", "dora", "openunmix", "julius", "einops", "torchaudio",
                "bs_roformer", "beartype", "rotary_embedding_torch", "librosa"):
    try:
        d, b, h = collect_all(paquete)
        datas += d; binaries += b; hidden += h
    except Exception:
        pass
hidden += collect_submodules("yt_dlp")

VERSION = re.search(r'^VERSION = "([^"]+)"', open(os.path.join(SPECPATH, "..", "app", "servidor.py"), encoding="utf-8").read(), re.M).group(1)
a = Analysis(["../app/escritorio.py"], pathex=["../app", "../scripts"], binaries=binaries,
             datas=datas, hiddenimports=hidden, excludes=["tkinter", "PyQt5", "PyQt6", "PySide2", "PySide6"])
pyz = PYZ(a.pure)
icono = "../app/mixmaster.icns" if sys.platform == "darwin" else "../app/mixmaster.ico"
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="MixMaster", console=False,
          icon=icono, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name="MixMaster", upx=False)
if sys.platform == "darwin":
    app = BUNDLE(coll, name="MixMaster.app", icon=icono, bundle_identifier="com.izangallego.mixmaster",
                 info_plist={"CFBundleShortVersionString": VERSION, "NSHighResolutionCapable": True,
                             "LSMinimumSystemVersion": "11.0"})
