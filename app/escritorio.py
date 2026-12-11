"""
La app en ventana propia (app de escritorio).

Arranca el servidor local en un puerto libre y lo muestra en una ventana de
Windows (WebView2, el motor de Edge) en vez del navegador. Al cerrar la
ventana se cierra todo.

Uso:  .venv\\Scripts\\pythonw.exe app\\escritorio.py   (lo hace el acceso directo)
"""

import socket
import sys
import threading
import time
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent
if getattr(sys, "frozen", False):
    APP_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent)) / "app"
sys.path.insert(0, str(APP_DIR))

import marca  # noqa: E402  nombre visible y logo en un solo sitio


def puerto_libre():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def esperar(puerto, segundos=20):
    fin = time.time() + segundos
    while time.time() < fin:
        try:
            with socket.create_connection(("127.0.0.1", puerto), timeout=0.3):
                return True
        except OSError:
            time.sleep(0.1)
    return False


def main():
    import uvicorn
    import webview
    from servidor import app

    puerto = puerto_libre()
    servidor = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=puerto, log_level="warning"))
    threading.Thread(target=servidor.run, daemon=True).start()
    if not esperar(puerto):
        raise SystemExit("No arrancó el servidor local")

    webview.settings["ALLOW_DOWNLOADS"] = True  # paquete para Claude (.zip)
    webview.create_window(
        marca.NOMBRE, f"http://127.0.0.1:{puerto}/",
        width=1360, height=900, min_size=(900, 600),
        background_color="#100F12", text_select=True,  # = --fondo de estilo.css (evita un destello de otro tono al abrir)
    )
    icono = APP_DIR / "mixmaster.ico"
    webview.start(icon=str(icono) if icono.is_file() else None)
    servidor.should_exit = True


def ejecutar_script():
    """En la versión empaquetada no hay python.exe: el propio MixMaster.exe ejecuta
    los scripts cuando se le pasa un .py (python MixMaster.exe script.py args...)."""
    import runpy
    script = sys.argv[1]
    sys.argv = sys.argv[1:]
    sys.path.insert(0, str(Path(script).parent))
    if sys.stdout:
        sys.stdout.reconfigure(line_buffering=True, encoding="utf-8", errors="replace")
    runpy.run_path(script, run_name="__main__")


if __name__ == "__main__":
    import multiprocessing
    multiprocessing.freeze_support()
    if len(sys.argv) > 1 and sys.argv[1].endswith(".py"):
        ejecutar_script()
        sys.exit(0)
    try:
        main()
    except Exception:
        # pythonw no tiene consola: dejar el error donde Izan (o Claude) lo pueda leer
        import traceback
        import os
        destino = APP_DIR
        if getattr(sys, "frozen", False):
            destino = (Path.home() / "Library" / "Application Support" / marca.CARPETA if sys.platform == "darwin"
                       else Path(os.environ.get("APPDATA") or Path.home()) / marca.CARPETA)
            destino.mkdir(parents=True, exist_ok=True)
        (destino / "error.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
