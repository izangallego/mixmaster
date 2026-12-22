"""
Actualización automática de MixMaster.

- Versión instalada (empaquetada): lee version.json de la última release pública de GitHub
  (la API queda de reserva: sin cuenta solo admite 60 consultas por hora y conexión),
  descarga el instalador de su sistema y lo ejecuta. La app se cierra y vuelve a abrirse.
  · Windows: instalador de Inno Setup en modo silencioso.
  · Mac: monta el .dmg, sustituye MixMaster.app y la reabre.
- Desde el código (PC de Izan con el repo): git pull de main, instala dependencias
  nuevas si las hay y reinicia la ventana.

Nunca toca la carpeta de música.
"""

import json
import os
import platform
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import marca

REPO = marca.REPO  # ID interno: no cambia al renombrar la app
API = f"https://api.github.com/repos/{REPO}/releases/latest"
WEB = f"https://github.com/{REPO}/releases"
FICHA = f"{WEB}/latest/download/version.json"  # la crea empaquetar/ficha.py al publicar
CONGELADA = getattr(sys, "frozen", False)
RAIZ_REPO = Path(__file__).resolve().parent.parent
SIN_VENTANA = getattr(subprocess, "CREATE_NO_WINDOW", 0)

ESTADO = {"fase": "inactivo", "progreso": 0, "mensaje": ""}
_cache = {"t": 0, "datos": None}


def a_tupla(v: str):
    return tuple(int(x) for x in re.findall(r"\d+", v)[:3])


def _get_json(url, timeout=6):
    req = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": "MixMaster"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _ultima_version():
    """{version, notas, archivos: [{nombre, tamano, url}]} de la última versión publicada."""
    try:
        f = _get_json(FICHA)
        base = f"{WEB}/download/v{f['version']}/"
        return {"version": f["version"], "notas": f.get("notas") or "",
                "archivos": [{"nombre": a["nombre"], "tamano": a["tamano"], "url": base + a["nombre"]}
                             for a in f["archivos"]]}
    except Exception:  # sin ficha o ilegible: se pregunta a la API
        rel = _get_json(API)
        return {"version": rel.get("tag_name", "").lstrip("v"), "notas": rel.get("body") or "",
                "archivos": [{"nombre": a["name"], "tamano": a["size"], "url": a["browser_download_url"]}
                             for a in rel.get("assets", [])]}


def _git(*args, timeout=60):
    return subprocess.run(["git", *args], cwd=RAIZ_REPO, capture_output=True, text=True,
                          encoding="utf-8", errors="replace", timeout=timeout, creationflags=SIN_VENTANA)


def modo():
    if CONGELADA:
        return "instalador"
    if (RAIZ_REPO / ".git").exists():
        return "git"
    return None


def _nombre_asset():
    if sys.platform == "win32":
        return re.compile(r"MixMaster-Instalador-.*\.exe$")
    if sys.platform == "darwin":
        arq = "AppleSilicon" if platform.machine() == "arm64" else "Intel"
        return re.compile(rf"MixMaster-Mac-{arq}\.dmg$")
    return None


def comprobar(version_actual: str, forzar=False):
    """Devuelve {disponible, version, notas, modo} o {error}."""
    if not forzar and _cache["datos"] and time.time() - _cache["t"] < 3600:
        return _cache["datos"]
    m = modo()
    datos = {"disponible": False, "actual": version_actual, "modo": m}
    try:
        if m == "instalador":
            ultima = _ultima_version()
            v = ultima["version"]
            patron = _nombre_asset()
            asset = next((a for a in ultima["archivos"] if patron and patron.search(a["nombre"])), None)
            datos.update(version=v, notas=ultima["notas"],
                         disponible=bool(asset) and a_tupla(v) > a_tupla(version_actual),
                         url=asset and asset["url"], tamano=asset and asset["tamano"])
        elif m == "git":
            f = _git("fetch", "--quiet", "origin", "main")
            if f.returncode:
                raise RuntimeError(f.stderr.strip() or "git fetch falló")
            remoto = _git("show", "origin/main:app/servidor.py").stdout
            mv = re.search(r'^VERSION = "([^"]+)"', remoto, re.M)
            v = mv.group(1) if mv else version_actual
            pendientes = _git("log", "--oneline", "HEAD..origin/main").stdout.strip().splitlines()
            datos.update(version=v, notas="\n".join(f"- {l.split(' ', 1)[-1]}" for l in pendientes[:15]),
                         disponible=bool(pendientes))
        else:
            datos["error"] = f"Esta copia de {marca.NOMBRE} no se puede actualizar sola."
    except urllib.error.HTTPError as e:
        if e.code == 404:
            datos["error"] = "Aún no hay versiones publicadas."
        elif e.code in (403, 429):
            datos.update(error="Ahora mismo no se puede comprobar. Prueba dentro de una hora o descarga la última versión.",
                         descarga=f"{WEB}/latest")
        else:
            datos.update(error=f"No se pudo comprobar: {e}", descarga=f"{WEB}/latest")
    except urllib.error.URLError:
        datos["error"] = "No se pudo comprobar. Revisa la conexión a internet y vuelve a intentarlo."
    except Exception as e:
        datos["error"] = f"No se pudo comprobar: {e}"
    if "error" not in datos:  # un fallo no se recuerda: la próxima vez se vuelve a mirar
        _cache.update(t=time.time(), datos=datos)
    return datos


def _salir(segundos=1.5):
    def fin():
        time.sleep(segundos)
        os._exit(0)
    threading.Thread(target=fin, daemon=True).start()


def _descargar(url, destino: Path, tamano=None):
    req = urllib.request.Request(url, headers={"User-Agent": "MixMaster"})
    with urllib.request.urlopen(req, timeout=30) as r, open(destino, "wb") as out:
        total = tamano or int(r.headers.get("Content-Length") or 0)
        hecho = 0
        while True:
            bloque = r.read(1 << 20)
            if not bloque:
                break
            out.write(bloque)
            hecho += len(bloque)
            if total:
                ESTADO["progreso"] = round(100 * hecho / total)


def _instalar_windows(exe: Path):
    # /SILENT muestra solo la barra de progreso; el instalador vuelve a abrir la app al terminar
    subprocess.Popen([str(exe), "/SILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CLOSEAPPLICATIONS"],
                     creationflags=getattr(subprocess, "DETACHED_PROCESS", 0), close_fds=True)


def _instalar_mac(dmg: Path):
    bundle = Path(sys.executable).resolve().parents[2]  # .../MixMaster.app/Contents/MacOS/MixMaster
    if bundle.suffix != ".app":
        raise RuntimeError(f"No encuentro MixMaster.app ({bundle})")
    script = dmg.with_suffix(".sh")
    script.write_text(f"""#!/bin/bash
while kill -0 {os.getpid()} 2>/dev/null; do sleep 0.5; done
MNT=$(mktemp -d)
hdiutil attach -nobrowse -quiet -mountpoint "$MNT" "{dmg}" || exit 1
rm -rf "{bundle}.viejo"
mv "{bundle}" "{bundle}.viejo" && ditto "$MNT/MixMaster.app" "{bundle}" && rm -rf "{bundle}.viejo" || mv "{bundle}.viejo" "{bundle}"
hdiutil detach -quiet "$MNT"
xattr -dr com.apple.quarantine "{bundle}" 2>/dev/null
open "{bundle}"
""", encoding="utf-8")
    script.chmod(0o755)
    subprocess.Popen(["/bin/bash", str(script)], start_new_session=True, close_fds=True)


def _actualizar_git():
    ESTADO["mensaje"] = "Descargando cambios…"
    if _git("status", "--porcelain", "--untracked-files=no").stdout.strip():
        raise RuntimeError("Hay cambios sin guardar en el código; no actualizo para no perderlos.")
    req_antes = (RAIZ_REPO / "app" / "requirements.txt").read_bytes() + (RAIZ_REPO / "scripts" / "requirements.txt").read_bytes()
    for args in (("fetch", "--quiet", "origin", "main"), ("checkout", "--quiet", "main"), ("merge", "--ff-only", "origin/main")):
        r = _git(*args, timeout=120)
        if r.returncode:
            raise RuntimeError(r.stderr.strip() or f"git {' '.join(args)} falló")
    ESTADO["progreso"] = 60
    req_despues = (RAIZ_REPO / "app" / "requirements.txt").read_bytes() + (RAIZ_REPO / "scripts" / "requirements.txt").read_bytes()
    if req_antes != req_despues:
        ESTADO["mensaje"] = "Instalando dependencias nuevas…"
        py = Path(sys.executable)
        if py.name.lower() == "pythonw.exe":
            py = py.with_name("python.exe")
        subprocess.run([str(py), "-m", "pip", "install", "-q", "-r", str(RAIZ_REPO / "app" / "requirements.txt")],
                       cwd=RAIZ_REPO / "app", creationflags=SIN_VENTANA, timeout=900)
    ESTADO["progreso"] = 100
    # Reabrir la ventana con el código nuevo
    subprocess.Popen([sys.executable, str(RAIZ_REPO / "app" / "escritorio.py")], cwd=RAIZ_REPO,
                     creationflags=getattr(subprocess, "DETACHED_PROCESS", 0), close_fds=True,
                     start_new_session=os.name != "nt")


def empezar(version_actual: str):
    if ESTADO["fase"] in ("descargando", "instalando"):
        return ESTADO
    datos = comprobar(version_actual, forzar=True)
    if not datos.get("disponible"):
        raise RuntimeError(datos.get("error") or "Ya tienes la última versión.")
    ESTADO.update(fase="descargando", progreso=0, mensaje="Descargando la versión " + datos.get("version", ""))

    def run():
        try:
            if datos["modo"] == "git":
                _actualizar_git()
            else:
                carpeta = Path(tempfile.mkdtemp(prefix="mixmaster-"))
                destino = carpeta / datos["url"].rsplit("/", 1)[-1]
                _descargar(datos["url"], destino, datos.get("tamano"))
                ESTADO.update(fase="instalando", mensaje=f"Instalando… {marca.NOMBRE} se cerrará y volverá a abrirse.")
                (_instalar_windows if sys.platform == "win32" else _instalar_mac)(destino)
            ESTADO.update(fase="reiniciando", mensaje=f"Reiniciando {marca.NOMBRE}…")
            _salir()
        except Exception as e:
            ESTADO.update(fase="error", mensaje=str(e))

    threading.Thread(target=run, daemon=True).start()
    return ESTADO
