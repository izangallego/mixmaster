"""
Servidor local de la app de mezcla y máster (nombre visible en marca.py).

Servidor en 127.0.0.1 que reúne los flujos del repo: temas, análisis con
analiza_mezcla.py, máster con compara_matchering.py, comparación a la misma
loudness y paquete para Claude. El audio nunca sale del PC.

Arranque:  python app/servidor.py   (o doble clic en iniciar.bat)
"""

import asyncio
import io
import urllib.error
import json
import os
import re
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
import zipfile
from datetime import datetime
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from html import escape as html_escape
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import marca  # nombre visible y logo en un solo sitio

VERSION = "0.10.1"
# CONGELADA = empaquetada con PyInstaller (instalador para otros PCs, sin Python ni repo)
CONGELADA = getattr(sys, "frozen", False)
if CONGELADA:
    BASE = Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    APP_DIR = BASE / "app"
    SCRIPTS = BASE / "scripts"
    if sys.platform == "darwin":
        DATOS = Path.home() / "Library" / "Application Support" / marca.CARPETA
    else:
        DATOS = Path(os.environ.get("APPDATA") or Path.home()) / marca.CARPETA
    DATOS.mkdir(parents=True, exist_ok=True)
    CONFIG = DATOS / "config.json"
    RAIZ_POR_DEFECTO = str(Path.home() / "Documents" / marca.CARPETA)
    PY = [sys.executable]  # el propio .exe ejecuta los scripts (ver escritorio.py)
else:
    APP_DIR = Path(__file__).resolve().parent
    SCRIPTS = APP_DIR.parent / "scripts"
    DATOS = APP_DIR
    CONFIG = APP_DIR / "config.json"
    RAIZ_POR_DEFECTO = r"C:\Izan\IA\Claude\Musica"
    PY = [sys.executable, "-u"]
SIN_VENTANA = getattr(subprocess, "CREATE_NO_WINDOW", 0)  # que no parpadeen consolas en Windows
TIPOS = ("Diagnostico", "Mix", "Pistas")
PUERTO = int(os.environ.get("MIXMASTER_PUERTO", "8765"))

sys.path.insert(0, str(SCRIPTS))


# ---------------------------------------------------------------- configuración

def leer_config():
    if CONFIG.is_file():
        try:
            return json.loads(CONFIG.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def raiz() -> Path:
    r = os.environ.get("MIXMASTER_RAIZ") or leer_config().get("raiz") or RAIZ_POR_DEFECTO
    p = Path(r).expanduser().resolve()
    if CONGELADA and r == RAIZ_POR_DEFECTO and not p.exists():
        for c in ("Diagnostico", "Mix", "Pistas", "Referencias"):
            (p / c).mkdir(parents=True, exist_ok=True)
    return p


def dentro_de_raiz(ruta: str | Path) -> Path:
    """Resuelve una ruta relativa a la raíz y comprueba que no se sale de ella."""
    base = raiz()
    p = (base / ruta).resolve()
    if p != base and base not in p.parents:
        raise HTTPException(400, "Ruta fuera de la carpeta de música")
    return p


def rel(p: Path) -> str:
    return p.resolve().relative_to(raiz()).as_posix()


NOMBRE_VALIDO = re.compile(r"^[^\\/:*?\"<>|]+$")


def carpeta_tema(tipo: str, nombre: str) -> Path:
    if tipo not in TIPOS:
        raise HTTPException(400, "Tipo de tema no válido")
    if not NOMBRE_VALIDO.match(nombre) or nombre in (".", "..") or nombre.strip() != nombre:
        raise HTTPException(400, "Nombre de tema no válido")
    return dentro_de_raiz(Path(tipo) / nombre)


# ---------------------------------------------------------------- medición

_cache_medidas: dict = {}


def medir_archivo(p: Path):
    clave = (str(p), p.stat().st_mtime)
    if clave in _cache_medidas:
        return _cache_medidas[clave]
    import compara_matchering as cm  # reutiliza la medición del repo
    import math
    m = cm.medir(p)
    out = {
        "lufs": m["LUFS integrado"], "lra": m["LRA (LU)"], "true_peak": m["True Peak (dBTP)"],
        "pico": m["Pico (dBFS)"], "rms": m["RMS (dBFS)"], "crest": m["Crest factor (dB)"],
        "duracion": m["Duración (s)"], "sample_rate": m["Sample rate"],
    }
    out = {k: (round(float(v), 2) if v is not None and math.isfinite(float(v)) else None)
           for k, v in out.items()}
    _cache_medidas[clave] = out
    return out


def info_wav(p: Path):
    d = {"nombre": p.name, "ruta": rel(p), "tamano": p.stat().st_size,
         "modificado": p.stat().st_mtime}
    try:
        import soundfile as sf
        i = sf.info(str(p))
        d.update(duracion=round(i.duration, 2), sample_rate=i.samplerate,
                 canales=i.channels, formato=i.subtype)
    except Exception as e:
        d["error"] = str(e)
    return d


RE_RESUMEN = {
    "lufs": r"LUFS integrado\s*:\s*(-?[\d.]+|nan|-inf)",
    "lra": r"LRA \(rango\)\s*:\s*(-?[\d.]+|nan)",
    "true_peak": r"True Peak\s*:\s*(-?[\d.]+|-inf)",
    "pico": r"Pico\s*:\s*(-?[\d.]+|-inf)",
    "crest": r"Crest factor\s*:\s*(-?[\d.]+|nan|inf)",
}


def _f(v):
    try:
        x = float(v)
        return x if x == x and abs(x) != float("inf") else None
    except Exception:
        return None


def leer_resumen_txt(txt_path: Path):
    """Para análisis antiguos sin medidas.json: saca los números del _resumen.txt."""
    t = txt_path.read_text(encoding="utf-8", errors="replace")
    d = {"nombre": txt_path.name[: -len("_resumen.txt")], "archivo": None}
    for k, rx in RE_RESUMEN.items():
        m = re.search(rx, t)
        d[k] = _f(m.group(1)) if m else None
    m = re.search(r"Duración:\s*([\d.]+)s\s+Sample rate:\s*(\d+)", t)
    d["duracion"] = _f(m.group(1)) if m else None
    d["sample_rate"] = int(m.group(2)) if m else None
    bandas = []
    for m in re.finditer(r"^\s{2}(.+?)\s+(-?[\d.]+)%", t, re.M):
        bandas.append({"banda": m.group(1).strip(), "pct": _f(m.group(2))})
    d["bandas"] = bandas
    return d


def leer_analisis(carpeta: Path):
    mj = carpeta / "medidas.json"
    if mj.is_file():
        medidas = json.loads(mj.read_text(encoding="utf-8"))
    else:
        medidas = [leer_resumen_txt(p) for p in sorted(carpeta.glob("*_resumen.txt"))]
    for m in medidas:
        n = m["nombre"]
        m["imagenes"] = {
            k: rel(carpeta / f"{n}_{k}.png")
            for k in ("loudness", "espectro", "espectrograma")
            if (carpeta / f"{n}_{k}.png").is_file()
        }
    return {
        "carpeta": rel(carpeta),
        "nombre": carpeta.name,
        "fecha": carpeta.stat().st_mtime,
        "medidas": medidas,
        "resumen": rel(carpeta / "RESUMEN_COMPLETO.txt") if (carpeta / "RESUMEN_COMPLETO.txt").is_file() else None,
    }


def num_version(nombre: str, prefijo: str):
    if nombre == prefijo:
        return 1
    m = re.fullmatch(re.escape(prefijo) + r"_v(\d+)", nombre)
    return int(m.group(1)) if m else None


def siguiente_carpeta(base: Path, prefijo: str) -> Path:
    usados = [num_version(p.name, prefijo) for p in base.iterdir() if p.is_dir()] if base.is_dir() else []
    usados = [u for u in usados if u]
    n = (max(usados) + 1) if usados else 1
    return base / f"{prefijo}_v{n}"


def carpetas_version(base: Path, prefijo: str):
    if not base.is_dir():
        return []
    out = [(num_version(p.name, prefijo), p) for p in base.iterdir() if p.is_dir()]
    return [p for n, p in sorted((x for x in out if x[0]), key=lambda x: x[0])]


# ---------------------------------------------------------------- trabajos

TRABAJOS: dict = {}


def lanzar(tipo: str, tema: str, cmd: list, al_terminar=None, env_extra=None):
    tid = uuid.uuid4().hex[:10]
    t = {"id": tid, "tipo": tipo, "tema": tema, "estado": "en curso", "log": [],
         "inicio": time.time(), "fin": None, "resultado": None}
    TRABAJOS[tid] = t

    def run():
        env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1", MPLBACKEND="Agg", **(env_extra or {}))
        try:
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                    text=True, encoding="utf-8", errors="replace", env=env,
                                    cwd=str(SCRIPTS), creationflags=SIN_VENTANA)
            for linea in proc.stdout:
                t["log"].append(linea.rstrip("\n"))
                del t["log"][:-400]
            code = proc.wait()
            t["estado"] = "hecho" if code == 0 else "error"
            if code == 0 and al_terminar:
                t["resultado"] = al_terminar()
        except Exception as e:
            t["log"].append(f"ERROR: {e}")
            t["estado"] = "error"
        t["fin"] = time.time()

    threading.Thread(target=run, daemon=True).start()
    return t


# ---------------------------------------------------------------- API

app = FastAPI(title=marca.NOMBRE, version=VERSION)


@app.get("/api/estado")
def estado():
    r = raiz()
    deps = {}
    for mod in ("numpy", "scipy", "matplotlib", "soundfile", "pyloudnorm", "matchering"):
        try:
            __import__(mod)
            deps[mod] = True
        except Exception:
            deps[mod] = False
    return {
        "version": VERSION,
        "nombre": marca.NOMBRE,
        "eslogan": marca.ESLOGAN,
        "carpeta_drive": marca.CARPETA,
        "raiz": str(r),
        "existe": r.is_dir(),
        "carpetas": {c: (r / c).is_dir() for c in (*TIPOS, "Referencias")},
        "dependencias": deps,
        "windows": os.name == "nt",
        "puede_abrir": os.name == "nt" or sys.platform == "darwin",
    }


@app.get("/api/actualizacion")
def actualizacion(forzar: bool = False):
    import actualizar
    return actualizar.comprobar(VERSION, forzar)


@app.post("/api/actualizar")
def hacer_actualizacion():
    import actualizar
    try:
        return actualizar.empezar(VERSION)
    except RuntimeError as e:
        raise HTTPException(400, str(e))


@app.get("/api/actualizar")
def estado_actualizacion():
    import actualizar
    return actualizar.ESTADO


class Config(BaseModel):
    raiz: str


@app.post("/api/config")
def guardar_config(c: Config):
    p = Path(c.raiz).expanduser()
    if not p.is_dir():
        raise HTTPException(400, f"No existe la carpeta {p}")
    cfg = leer_config()
    cfg["raiz"] = str(p.resolve())
    CONFIG.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    return estado()


@app.post("/api/preparar")
def preparar():
    r = raiz()
    if not r.is_dir():
        raise HTTPException(400, f"No existe la carpeta {r}")
    for c in (*TIPOS, "Referencias"):
        (r / c).mkdir(exist_ok=True)
    return estado()


def resumen_tema(tipo: str, d: Path):
    wavs = list(d.glob("*.wav"))
    analisis = carpetas_version(d, "analisis_salida")
    masters = carpetas_version(d, "master_matchering")
    mapas = carpetas_version(d, "mapa_pistas")
    fechas = [p.stat().st_mtime for p in [d, *wavs, *analisis, *masters, *mapas]]
    return {"tipo": tipo, "nombre": d.name, "wavs": len(wavs), "analisis": len(analisis),
            "masters": len(masters), "mapas": len(mapas), "notas": (d / "notas.txt").is_file(),
            "modificado": max(fechas)}


@app.get("/api/temas")
def temas():
    r = raiz()
    out = []
    for tipo in TIPOS:
        base = r / tipo
        if base.is_dir():
            out += [resumen_tema(tipo, d) for d in base.iterdir() if d.is_dir() and not d.name.startswith(".")]
    out.sort(key=lambda x: -x["modificado"])
    return out


class NuevoTema(BaseModel):
    tipo: str
    nombre: str


NOTAS_PLANTILLA = """Notas de {nombre} ({fecha})

Qué oigo (turbio, sin pegada, la voz se pierde, chirría...):
-

En qué parte del tema (intro, verso, estribillo, drop):
-

Referencia que quiero que se parezca:
-
"""


@app.post("/api/temas")
def crear_tema(t: NuevoTema):
    d = carpeta_tema(t.tipo, t.nombre)
    if d.exists():
        raise HTTPException(409, "Ya existe un tema con ese nombre")
    d.mkdir(parents=True)
    (d / "notas.txt").write_text(
        NOTAS_PLANTILLA.format(nombre=t.nombre, fecha=datetime.now().strftime("%d/%m/%Y")),
        encoding="utf-8")
    return resumen_tema(t.tipo, d)


@app.get("/api/tema/{tipo}/{nombre}")
def tema(tipo: str, nombre: str):
    d = carpeta_tema(tipo, nombre)
    if not d.is_dir():
        raise HTTPException(404, "No existe el tema")
    analisis = [leer_analisis(p) for p in carpetas_version(d, "analisis_salida")]
    masters = []
    for p in carpetas_version(d, "master_matchering"):
        comp = p / "COMPARACION.md"
        sub = p / "analisis_salida"
        masters.append({
            "carpeta": rel(p), "nombre": p.name, "fecha": p.stat().st_mtime,
            "wavs": [info_wav(w) for w in sorted(p.glob("*.wav"))],
            "comparacion": comp.read_text(encoding="utf-8") if comp.is_file() else None,
            "analisis": leer_analisis(sub) if sub.is_dir() else None,
        })
    mapas = []
    for p in carpetas_version(d, "mapa_pistas"):
        mj = p / "mapa.json"
        if mj.is_file():
            mapas.append({"carpeta": rel(p), "nombre": p.name, "fecha": p.stat().st_mtime,
                          **json.loads(mj.read_text(encoding="utf-8")),
                          "md": rel(p / "MAPA.md") if (p / "MAPA.md").is_file() else None})
    notas = d / "notas.txt"
    otros = sorted(x.name for x in d.iterdir()
                   if x.is_file() and x.suffix.lower() not in (".wav", ".txt"))
    return {
        "tipo": tipo, "nombre": nombre, "carpeta": rel(d),
        "wavs": [info_wav(w) for w in sorted(d.glob("*.wav"))],
        "otros": otros,
        "notas": notas.read_text(encoding="utf-8", errors="replace") if notas.is_file() else "",
        "analisis": analisis,
        "masters": masters,
        "mapas": mapas,
    }


class Notas(BaseModel):
    texto: str


@app.put("/api/tema/{tipo}/{nombre}/notas")
def guardar_notas(tipo: str, nombre: str, n: Notas):
    d = carpeta_tema(tipo, nombre)
    if not d.is_dir():
        raise HTTPException(404, "No existe el tema")
    (d / "notas.txt").write_text(n.texto, encoding="utf-8")
    return {"ok": True}


class Analizar(BaseModel):
    tipo: str
    nombre: str
    archivos: list[str] | None = None  # nombres de WAV del tema; vacío = todos


@app.post("/api/analizar")
def analizar(a: Analizar):
    d = carpeta_tema(a.tipo, a.nombre)
    wavs = sorted(d.glob("*.wav"))
    if a.archivos:
        wavs = [w for w in wavs if w.name in set(a.archivos)]
    if not wavs:
        raise HTTPException(400, "No hay WAV que analizar en este tema")
    salida = siguiente_carpeta(d, "analisis_salida")
    cmd = [*PY, str(SCRIPTS / "analiza_mezcla.py"), *map(str, wavs), "--salida", str(salida)]
    return lanzar("analisis", f"{a.tipo}/{a.nombre}", cmd,
                  al_terminar=lambda: {"carpeta": rel(salida)})


@app.post("/api/mapa")
def mapa(a: Analizar):
    """Mapa de la mezcla por pistas: volúmenes, choques entre pistas y avisos de exportación."""
    d = carpeta_tema(a.tipo, a.nombre)
    wavs = sorted(d.glob("*.wav"))
    if a.archivos:
        wavs = [w for w in wavs if w.name in set(a.archivos)]
    if len(wavs) < 2:
        raise HTTPException(400, "Sube al menos dos pistas")
    salida = siguiente_carpeta(d, "mapa_pistas")
    cmd = [*PY, str(SCRIPTS / "mapa_pistas.py"), *map(str, wavs), "--salida", str(salida)]
    return lanzar("mapa", f"{a.tipo}/{a.nombre}", cmd, al_terminar=lambda: {"carpeta": rel(salida)})


class Master(BaseModel):
    tipo: str
    nombre: str
    mezcla: str          # nombre del WAV dentro del tema
    referencia: str      # ruta relativa a la raíz (normalmente Referencias/x.wav)
    techo_tp: float = -1.0


@app.post("/api/matchering")
def matchering(m: Master):
    d = carpeta_tema(m.tipo, m.nombre)
    mezcla = d / m.mezcla
    ref = dentro_de_raiz(m.referencia)
    if mezcla.parent != d or not mezcla.is_file():
        raise HTTPException(400, "No encuentro la mezcla en el tema")
    if not ref.is_file():
        raise HTTPException(400, "No encuentro la referencia")
    salida = siguiente_carpeta(d, "master_matchering")
    cmd = [*PY, str(SCRIPTS / "compara_matchering.py"), str(mezcla), str(ref),
           "--salida", str(salida), "--techo-tp", str(m.techo_tp)]
    return lanzar("matchering", f"{m.tipo}/{m.nombre}", cmd,
                  al_terminar=lambda: {"carpeta": rel(salida)})


@app.get("/api/trabajos/{tid}")
def trabajo(tid: str):
    if tid not in TRABAJOS:
        raise HTTPException(404, "No existe ese trabajo")
    return TRABAJOS[tid]


@app.get("/api/trabajos")
def trabajos():
    return sorted(({k: v for k, v in t.items() if k != "log"} for t in TRABAJOS.values()),
                  key=lambda t: -t["inicio"])


@app.get("/api/referencias")
def referencias():
    base = raiz() / "Referencias"
    if not base.is_dir():
        return []
    return [info_wav(w) for w in sorted(base.rglob("*.wav"))]


@app.get("/api/medir")
def medir(ruta: str):
    p = dentro_de_raiz(ruta)
    if not p.is_file() or p.suffix.lower() != ".wav":
        raise HTTPException(400, "No es un WAV")
    return {"ruta": rel(p), **medir_archivo(p)}


@app.get("/api/archivo")
def archivo(ruta: str):
    p = dentro_de_raiz(ruta)
    if not p.is_file():
        raise HTTPException(404, "No existe")
    return FileResponse(str(p))


class Ruta(BaseModel):
    ruta: str


@app.post("/api/abrir")
def abrir(r: Ruta):
    """Abre una carpeta del tema en el Explorador de Windows."""
    p = dentro_de_raiz(r.ruta)
    carpeta = str(p if p.is_dir() else p.parent)
    if os.name == "nt":
        os.startfile(carpeta)  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        subprocess.run(["open", carpeta])
    else:
        raise HTTPException(400, "Solo disponible en Windows y Mac")
    return {"ok": True}


# ---------------------------------------------------------------- añadir audio

EXT_AUDIO = {".wav", ".mp3", ".flac", ".aif", ".aiff", ".m4a", ".ogg", ".opus", ".aac", ".wma", ".webm", ".mp4"}


def carpeta_destino(destino: str) -> Path:
    """Solo se puede añadir audio a Referencias o a la carpeta de un tema."""
    partes = Path(destino).parts
    if partes == ("Referencias",):
        d = dentro_de_raiz("Referencias")
        d.mkdir(exist_ok=True)
        return d
    if partes == ("Separadas",):
        d = dentro_de_raiz("Separadas") / "Originales"
        d.mkdir(parents=True, exist_ok=True)
        return d
    if len(partes) == 2 and partes[0] in TIPOS:
        d = carpeta_tema(partes[0], partes[1])
        if d.is_dir():
            return d
    raise HTTPException(400, "Destino no válido")


def nombre_seguro(nombre: str) -> str:
    n = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", Path(nombre).name).strip(" .")
    return n or "audio"


def ruta_libre(carpeta: Path, nombre: str) -> Path:
    """Nunca sobrescribe: si existe, añade (2), (3)..."""
    p = carpeta / nombre
    n = 2
    while p.exists():
        p = carpeta / f"{Path(nombre).stem} ({n}){Path(nombre).suffix}"
        n += 1
    return p


def ffmpeg():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def a_wav(origen: Path, carpeta: Path, nombre: str | None = None) -> Path:
    """Convierte cualquier audio a WAV 24-bit (mismo sample rate) sin tocar el original."""
    destino = ruta_libre(carpeta, nombre_seguro((nombre or origen.stem) + ".wav"))
    r = subprocess.run([ffmpeg(), "-hide_banner", "-loglevel", "error", "-i", str(origen),
                        "-vn", "-c:a", "pcm_s24le", str(destino)], capture_output=True, text=True,
                       creationflags=SIN_VENTANA)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip() or "ffmpeg no pudo convertir el archivo")
    return destino


@app.post("/api/subir")
def subir(destino: str, archivos: list[UploadFile] = File(...)):
    import shutil
    carpeta = carpeta_destino(destino)
    hechos, avisos = [], []
    for f in archivos:
        ext = Path(f.filename or "").suffix.lower()
        if ext not in EXT_AUDIO:
            avisos.append(f"{f.filename}: no es un archivo de audio")
            continue
        guardado = ruta_libre(carpeta, nombre_seguro(f.filename))
        with open(guardado, "wb") as out:
            shutil.copyfileobj(f.file, out, 1024 * 1024)
        hechos.append(guardado.name)
        if ext != ".wav":
            try:
                wav = a_wav(guardado, carpeta)
                hechos.append(wav.name)
                avisos.append(f"{guardado.name} convertido a {wav.name} (al venir comprimido, "
                              "sirve de referencia pero no como premaster)")
            except Exception as e:
                avisos.append(f"{guardado.name}: no se pudo convertir a WAV ({e})")
    return {"guardados": hechos, "avisos": avisos}


class Enlace(BaseModel):
    destino: str
    url: str


@app.post("/api/enlace")
def enlace(e: Enlace):
    carpeta = carpeta_destino(e.destino)
    url = e.url.strip()
    if not re.match(r"^https?://", url):
        raise HTTPException(400, "Pega un enlace que empiece por http:// o https://")
    script = APP_DIR / "descargar.py"
    cmd = [*PY, str(script), url, str(carpeta), ffmpeg()]
    resultado = {}

    def fin():
        return {"carpeta": rel(carpeta), **resultado}
    t = lanzar("descarga", rel(carpeta), cmd, al_terminar=fin)
    return t


PARA_CLAUDE = """# Paquete de diagnóstico — {tema}

Generado por {app} el {fecha}. Flujo: DIAGNOSTICO.md (fases 3 y 4).

Claude: lee RESUMEN_COMPLETO.txt y las gráficas, cruza con las notas del
productor (su oído manda) y devuelve: diagnóstico en 2-4 frases, máximo 5 ajustes
concretos en FL Studio priorizados por impacto, qué NO tocar y el siguiente paso.

Contenido:
{contenido}
"""


@app.get("/api/paquete/{tipo}/{nombre}")
def paquete(tipo: str, nombre: str, analisis: str | None = None):
    d = carpeta_tema(tipo, nombre)
    versiones = carpetas_version(d, "analisis_salida")
    if analisis:
        carpeta = dentro_de_raiz(analisis)
        if carpeta.parent != d:
            raise HTTPException(400, "Ese análisis no es de este tema")
    elif versiones:
        carpeta = versiones[-1]
    else:
        raise HTTPException(400, "Analiza el tema antes de preparar el paquete")
    buf = io.BytesIO()
    contenido = []
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(carpeta.iterdir()):
            if f.suffix.lower() in (".txt", ".png", ".json"):
                z.write(f, f"{carpeta.name}/{f.name}")
                contenido.append(f"- {carpeta.name}/{f.name}")
        if (d / "notas.txt").is_file():
            z.write(d / "notas.txt", "notas.txt")
            contenido.insert(0, "- notas.txt (lo que oye el productor)")
        ms = carpetas_version(d, "master_matchering")
        if ms and (ms[-1] / "COMPARACION.md").is_file():
            z.write(ms[-1] / "COMPARACION.md", f"{ms[-1].name}/COMPARACION.md")
            contenido.append(f"- {ms[-1].name}/COMPARACION.md")
        z.writestr("PARA_CLAUDE.md", PARA_CLAUDE.format(
            tema=nombre, app=marca.NOMBRE, fecha=datetime.now().strftime("%d/%m/%Y %H:%M"),
            contenido="\n".join(contenido)))
    buf.seek(0)
    archivo_zip = f"{nombre}_{carpeta.name}_para_claude.zip"
    return StreamingResponse(buf, media_type="application/zip", headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{_url(archivo_zip)}"})


def _url(s):
    from urllib.parse import quote
    return quote(s)


# ---------------------------------------------------------------- separar pistas (Demucs)

MODELOS_SEPARAR = {"completo": "Completa: voz, batería, bajo y melodías", "voz": "Solo voz + instrumental",
                   "completo6": "Completa + guitarra y piano"}
CALIDADES_SEPARAR = {"rapida": "Rápida (1-2 min por canción)",
                     "maxima": "Máxima en la voz (lenta: ~5 veces lo que dura la canción)"}


def separar_disponible():
    try:
        import importlib.util
        return all(importlib.util.find_spec(m) for m in ("torch", "demucs"))
    except Exception:
        return False


@app.get("/api/separadas")
def separadas():
    base = raiz() / "Separadas"
    orig = base / "Originales"
    resultados = []
    if base.is_dir():
        for d in sorted((x for x in base.iterdir() if x.is_dir() and x.name != "Originales"),
                        key=lambda x: -x.stat().st_mtime):
            resultados.append({"nombre": d.name, "carpeta": rel(d), "fecha": d.stat().st_mtime,
                               "wavs": [info_wav(w) for w in sorted(d.glob("*.wav"))]})
    return {"disponible": separar_disponible(), "modelos": MODELOS_SEPARAR, "calidades": CALIDADES_SEPARAR,
            "originales": [info_wav(w) for w in sorted(orig.glob("*.wav"), key=lambda x: -x.stat().st_mtime)] if orig.is_dir() else [],
            "resultados": resultados}


class Separar(BaseModel):
    ruta: str
    modelo: str = "completo"
    calidad: str = "rapida"


@app.post("/api/separar")
def separar(s: Separar):
    if not separar_disponible():
        raise HTTPException(400, "La separación de pistas no está instalada en este equipo")
    if s.modelo not in MODELOS_SEPARAR:
        raise HTTPException(400, "Modelo no válido")
    if s.calidad not in CALIDADES_SEPARAR:
        raise HTTPException(400, "Calidad no válida")
    origen = dentro_de_raiz(s.ruta)
    if not origen.is_file() or origen.suffix.lower() != ".wav":
        raise HTTPException(400, "No encuentro la canción")
    base = raiz() / "Separadas"
    salida = ruta_libre(base, nombre_seguro(origen.stem))
    modelos = DATOS / "modelos"
    modelos.mkdir(parents=True, exist_ok=True)
    cmd = [*PY, str(SCRIPTS / "separar_pistas.py"), str(origen), "--salida", str(salida), "--modo", s.modelo,
           "--calidad", s.calidad]
    return lanzar("separar", rel(salida), cmd, al_terminar=lambda: {"carpeta": rel(salida)},
                  env_extra={"TORCH_HOME": str(modelos)})


class ATema(BaseModel):
    carpeta: str


@app.post("/api/separadas/a-tema")
def separadas_a_tema(a: ATema):
    """Copia las pistas separadas a un tema nuevo de «Mezclar por pistas» (no mueve ni borra nada)."""
    import shutil
    origen = dentro_de_raiz(a.carpeta)
    if origen.parent != raiz() / "Separadas" or not origen.is_dir():
        raise HTTPException(400, "Carpeta no válida")
    destino = ruta_libre(raiz() / "Pistas", nombre_seguro(origen.name))
    destino.mkdir(parents=True)
    wavs = sorted(origen.glob("*.wav"))
    if len(wavs) > 2:  # con batería, bajo y melodías, el instrumental las duplicaría en la mezcla
        wavs = [w for w in wavs if not w.stem.startswith("instrumental")]
    for w in wavs:
        shutil.copy2(w, destino / w.name)
    return {"tipo": "Pistas", "nombre": destino.name}


# ---------------------------------------------------------------- catálogo y lanzamientos
# Se guarda en <carpeta de música>/catalogo.json: va con tu música y no depende de ninguna web.

ESTADOS = ["idea", "mezcla", "master", "listo", "programado", "publicado"]
CAMPOS_FICHA = {"titulo", "estado", "fecha", "artistas", "productores", "bpm", "tono", "genero",
                "distribuidora", "isrc", "upc", "letra", "notas", "enlaces", "tareas", "master", "portada", "oculto"}


def ruta_catalogo() -> Path:
    return raiz() / "catalogo.json"


def leer_catalogo():
    p = ruta_catalogo()
    if p.is_file():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            # nunca perder el catálogo por un archivo dañado: se aparta y se empieza otro
            p.rename(ruta_libre(p.parent, "catalogo_danado.json"))
    return {"fichas": {}, "cuentas": {}}


def guardar_catalogo(c):
    p = ruta_catalogo()
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(c, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(p)


def estado_sugerido(t):
    if t["tipo"] == "Mix" and t["masters"]:
        return "master"
    return "mezcla" if t["wavs"] else "idea"


@app.get("/api/catalogo")
def catalogo():
    c = leer_catalogo()
    fichas = c.setdefault("fichas", {})
    # Cada tema de MixMaster aparece solo en el catálogo
    for t in temas():
        fid = f"{t['tipo']}/{t['nombre']}"
        f = fichas.get(fid)
        if f is None:
            fichas[fid] = {"titulo": t["nombre"], "creado": time.time()}
            f = fichas[fid]
        f["tema"] = {"tipo": t["tipo"], "nombre": t["nombre"], "wavs": t["wavs"], "masters": t["masters"]}
        f["sugerido"] = estado_sugerido(t)
    out = []
    for fid, f in fichas.items():
        f = dict(f, id=fid)
        f.setdefault("estado", f.get("sugerido", "idea"))
        out.append(f)
    return {"fichas": [f for f in out if not f.get("oculto")], "ocultas": sum(1 for f in out if f.get("oculto")),
            "cuentas": c.get("cuentas", {}), "estados": ESTADOS}


class Ficha(BaseModel):
    datos: dict


@app.post("/api/catalogo")
def nueva_ficha(f: Ficha):
    titulo = str(f.datos.get("titulo") or "").strip()
    if not titulo:
        raise HTTPException(400, "Ponle título")
    c = leer_catalogo()
    fichas = c.setdefault("fichas", {})
    fid = "idea/" + uuid.uuid4().hex[:8]
    fichas[fid] = {k: v for k, v in f.datos.items() if k in CAMPOS_FICHA}
    fichas[fid].update(titulo=titulo, creado=time.time())
    fichas[fid].setdefault("estado", "idea")
    guardar_catalogo(c)
    return dict(fichas[fid], id=fid)


@app.put("/api/catalogo/{fid:path}")
def editar_ficha(fid: str, f: Ficha):
    c = leer_catalogo()
    fichas = c.setdefault("fichas", {})
    if fid not in fichas and not re.fullmatch(r"(Mix|Diagnostico|Pistas)/[^/]+", fid):
        raise HTTPException(404, "No existe esa ficha")
    ficha = fichas.setdefault(fid, {"titulo": fid.split("/", 1)[1], "creado": time.time()})
    for k, v in f.datos.items():
        if k in CAMPOS_FICHA:
            ficha[k] = v
    if ficha.get("estado") and ficha["estado"] not in ESTADOS:
        raise HTTPException(400, "Estado no válido")
    guardar_catalogo(c)
    return dict(ficha, id=fid)


@app.delete("/api/catalogo/{fid:path}")
def borrar_ficha(fid: str):
    """Quita la ficha del catálogo. Nunca borra audio ni carpetas: los temas de MixMaster solo se ocultan."""
    c = leer_catalogo()
    fichas = c.setdefault("fichas", {})
    if fid.startswith("idea/"):
        fichas.pop(fid, None)
    elif fid in fichas:
        fichas[fid]["oculto"] = True
    guardar_catalogo(c)
    return {"ok": True}


@app.post("/api/portada")
def subir_portada(ficha: str, archivo: UploadFile = File(...)):
    import shutil
    ext = Path(archivo.filename or "").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        raise HTTPException(400, "La portada tiene que ser JPG, PNG o WEBP")
    carpeta = raiz() / "Catalogo" / "portadas"
    carpeta.mkdir(parents=True, exist_ok=True)
    destino = ruta_libre(carpeta, nombre_seguro(re.sub(r"[/\\]", "_", ficha)) + ext)
    with open(destino, "wb") as out:
        shutil.copyfileobj(archivo.file, out)
    return {"ruta": rel(destino)}


class Cuentas(BaseModel):
    cuentas: dict
    clave_youtube: str | None = None


@app.put("/api/cuentas")
def guardar_cuentas(cu: Cuentas):
    c = leer_catalogo()
    c["cuentas"] = {k: str(v).strip() for k, v in cu.cuentas.items() if k in ("spotify", "youtube", "soundcloud", "apple", "instagram", "tiktok", "distribuidora")}
    guardar_catalogo(c)
    if cu.clave_youtube is not None:  # la clave se queda en los ajustes del PC, no en la carpeta de música
        cfg = leer_config()
        cfg["clave_youtube"] = cu.clave_youtube.strip()
        CONFIG.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"cuentas": c["cuentas"], "hay_clave_youtube": bool(leer_config().get("clave_youtube"))}


@app.get("/api/cuentas")
def ver_cuentas():
    return {"cuentas": leer_catalogo().get("cuentas", {}), "hay_clave_youtube": bool(leer_config().get("clave_youtube"))}


def _yt(ruta, **params):
    import urllib.parse
    import urllib.request
    params["key"] = leer_config().get("clave_youtube", "")
    url = f"https://www.googleapis.com/youtube/v3/{ruta}?{urllib.parse.urlencode(params)}"
    try:
        with urllib.request.urlopen(url, timeout=10) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detalle = json.loads(e.read().decode("utf-8", "replace") or "{}").get("error", {}).get("message", str(e))
        raise HTTPException(400, f"YouTube: {detalle}")


@app.get("/api/youtube")
def youtube():
    """Números públicos de tu canal y tus últimos vídeos (YouTube Data API, gratis con una clave)."""
    import urllib.error  # noqa: F401  (para _yt)
    if not leer_config().get("clave_youtube"):
        raise HTTPException(400, "Falta la clave de YouTube")
    url = leer_catalogo().get("cuentas", {}).get("youtube", "")
    m = re.search(r"youtube\.com/(?:(@[\w.\-]+)|channel/(UC[\w-]+))", url)
    if not m:
        raise HTTPException(400, "Pega el enlace de tu canal (youtube.com/@tucanal)")
    filtro = {"forHandle": m.group(1)} if m.group(1) else {"id": m.group(2)}
    ch = _yt("channels", part="snippet,statistics,contentDetails", **filtro).get("items", [])
    if not ch:
        raise HTTPException(404, "No encuentro ese canal")
    ch = ch[0]
    subidas = ch["contentDetails"]["relatedPlaylists"]["uploads"]
    ids = [i["contentDetails"]["videoId"] for i in _yt("playlistItems", part="contentDetails", playlistId=subidas, maxResults=8).get("items", [])]
    videos = _yt("videos", part="snippet,statistics", id=",".join(ids)).get("items", []) if ids else []
    st = ch["statistics"]
    out = {"canal": ch["snippet"]["title"], "foto": ch["snippet"]["thumbnails"]["default"]["url"],
           "suscriptores": int(st.get("subscriberCount", 0)), "visitas": int(st.get("viewCount", 0)), "videos": int(st.get("videoCount", 0)),
           "ultimos": [{"id": v["id"], "titulo": v["snippet"]["title"], "fecha": v["snippet"]["publishedAt"][:10],
                        "miniatura": v["snippet"]["thumbnails"]["medium"]["url"],
                        "visitas": int(v["statistics"].get("viewCount", 0)), "likes": int(v["statistics"].get("likeCount", 0))} for v in videos]}
    # Guardar una foto al día para ver cómo crece
    c = leer_catalogo()
    hist = c.setdefault("historial_youtube", {})
    hist[datetime.now().strftime("%Y-%m-%d")] = {"suscriptores": out["suscriptores"], "visitas": out["visitas"]}
    guardar_catalogo(c)
    out["historial"] = [{"fecha": k, **v} for k, v in sorted(hist.items())]
    return out


# ---------------------------------------------------------------- cuenta y nube

_nube = None


def nube():
    global _nube
    if _nube is None:
        import nube as modulo
        _nube = modulo.Nube(DATOS, raiz)
    return _nube


def _en_nube(f, *a):
    import nube as modulo
    try:
        return f(*a)
    except modulo.ErrorNube as ex:
        raise HTTPException(ex.codigo if 400 <= ex.codigo < 500 else 502, str(ex))


class Acceso(BaseModel):
    email: str
    clave: str
    nombre: str = ""
    crear: bool = False


class AjustesNube(BaseModel):
    subir_audios: bool | None = None
    auto: bool | None = None


@app.on_event("startup")
def arrancar_nube():
    if not os.environ.get("MIXMASTER_SIN_NUBE"):
        nube().bucle_automatico()


@app.get("/api/nube")
def ver_nube():
    return nube().cuenta()


@app.post("/api/nube/entrar")
def entrar_nube(a: Acceso):
    n = nube()
    email = a.email.strip().lower()
    if a.crear:
        c = _en_nube(n.crear_cuenta, email, a.clave, a.nombre.strip())
    else:
        c = _en_nube(n.entrar, email, a.clave)
    n.sincronizar_en_segundo_plano()
    return c


@app.post("/api/nube/salir")
def salir_nube():
    nube().salir()
    return nube().cuenta()


@app.post("/api/nube/ajustes")
def ajustes_nube(a: AjustesNube):
    cambios = {k: v for k, v in a.model_dump().items() if v is not None}
    nube().cambiar(**cambios)
    return nube().cuenta()


@app.post("/api/nube/sincronizar")
def sincronizar_nube():
    n = nube()
    if not n.leer().get("token"):
        raise HTTPException(401, "Inicia sesión para guardar en tu cuenta.")
    n.sincronizar_en_segundo_plano()
    return n.cuenta()


@app.get("/api/nube/espacio")
def espacio_nube():
    return _en_nube(nube().espacio_drive)


@app.post("/api/nube/drive")
def vincular_drive(request: Request):
    vuelta = str(request.base_url).rstrip("/").replace("localhost", "127.0.0.1") + "/api/nube/drive/vuelta"
    url = _en_nube(nube().url_vincular_drive, vuelta)
    webbrowser.open(url)
    return {"url": url}


@app.delete("/api/nube/drive")
def desvincular_drive():
    nube().desvincular_drive()
    return nube().cuenta()


PAGINA_VUELTA = """<!doctype html><meta charset="utf-8"><title>{app}</title>
<body style="font-family:system-ui;background:#100F12;color:#F3EEE7;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center"><h1>{titulo}</h1><p>{texto}</p></div>"""


@app.get("/api/nube/drive/vuelta")
def vuelta_drive(code: str = "", state: str = "", error: str = ""):
    import nube as modulo
    if error or not code:
        return HTMLResponse(PAGINA_VUELTA.format(app=html_escape(marca.NOMBRE), titulo="No se ha vinculado", texto="Has cancelado o Google no ha dado permiso. Puedes cerrar esta pestaña."))
    try:
        nube().vincular_drive(code, state)
    except modulo.ErrorNube as ex:
        return HTMLResponse(PAGINA_VUELTA.format(app=html_escape(marca.NOMBRE), titulo="No se ha vinculado", texto=html_escape(str(ex))), status_code=400)
    nube().sincronizar_en_segundo_plano()
    return HTMLResponse(PAGINA_VUELTA.format(app=html_escape(marca.NOMBRE), titulo="Google Drive vinculado ✔", texto=f"Ya puedes cerrar esta pestaña y volver a {html_escape(marca.NOMBRE)}."))


# ---------------------------------------------------------------- buzón de sugerencias y errores
# La app manda el envío al servidor de cuentas (colección «buzon», ver servidor-cuentas/BUZON.md),
# que lo apunta en Notion. Aquí solo se añade la versión y el sistema, y el registro si el usuario lo pide.
# Si no hay conexión, lo escrito se guarda como borrador en este PC para no perderlo.

BUZON_TIPOS = ("Error", "Sugerencia", "Otro")
BUZON_MAX_CAPTURA = 3 * 1024 * 1024
BUZON_MAX_REGISTRO = 20000
BUZON_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
BORRADOR = DATOS / "buzon_borrador.json"
BORRADOR_CAPTURA = DATOS / "buzon_borrador.img"


def sistema_operativo() -> str:
    """Texto corto del sistema, p. ej. «Windows 11» o «macOS 14.5 (Apple Silicon)»."""
    import platform
    try:
        if sys.platform == "win32":
            v = sys.getwindowsversion()
            nombre = "11" if v.major == 10 and v.build >= 22000 else platform.release()
            return f"Windows {nombre} (build {v.build})"
        if sys.platform == "darwin":
            chip = "Apple Silicon" if platform.machine() == "arm64" else "Intel"
            if chip == "Intel":  # versión Intel con Rosetta en un Mac Apple Silicon
                try:
                    r = subprocess.run(["sysctl", "-n", "sysctl.proc_translated"], capture_output=True, text=True, timeout=3)
                    if r.stdout.strip() == "1":
                        chip = "Apple Silicon, con Rosetta"
                except Exception:
                    pass
            return f"macOS {platform.mac_ver()[0] or '?'} ({chip})"
        return f"{platform.system()} {platform.release()}"[:120]
    except Exception:
        return sys.platform


def registro_errores() -> str:
    """Lo que se envía si el usuario marca «Adjuntar el registro de errores»: el último error al
    arrancar, los últimos trabajos que fallaron y los errores de la copia en la nube. Sin la ruta
    de la carpeta personal (se cambia por ~) y como mucho los últimos 20.000 caracteres."""
    partes = []
    error_log = DATOS / "error.log"
    if error_log.is_file():
        try:
            partes.append("== Error al arrancar ==\n" + error_log.read_text(encoding="utf-8", errors="replace")[-4000:])
        except OSError:
            pass
    fallidos = sorted((t for t in TRABAJOS.values() if t["estado"] == "error"), key=lambda t: t["inicio"])[-3:]
    for t in fallidos:
        partes.append(f"== Trabajo con error: {t['tipo']} · {t['tema']} ==\n" + "\n".join(t["log"][-40:]))
    try:
        import nube as modulo
        errores_nube = modulo.progreso.get("errores") or []
        if errores_nube:
            partes.append("== Errores de la copia en la nube ==\n" + "\n".join(map(str, errores_nube[-20:])))
    except Exception:
        pass
    texto = "\n\n".join(partes)
    # quitar la carpeta personal y el nombre de usuario (con / o \\, en cualquier unidad y sin mirar mayúsculas)
    casa = Path.home()
    if len(str(casa)) > 3:
        texto = texto.replace(str(casa), "~")
    if len(casa.name) >= 3:
        sep = r"[\\/]+"
        texto = re.sub(r"(?:[A-Za-z]:)?" + sep + r"(?:Users|home)" + sep + re.escape(casa.name), "~", texto, flags=re.I)
        texto = re.sub(r"\b" + re.escape(casa.name) + r"\b", "<usuario>", texto, flags=re.I)
    return texto[-BUZON_MAX_REGISTRO:]


def _tipo_imagen(datos: bytes):
    if datos.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", "captura.png"
    if datos.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", "captura.jpg"
    if datos[:4] == b"RIFF" and datos[8:12] == b"WEBP":
        return "image/webp", "captura.webp"
    return None, None


def leer_borrador():
    if not BORRADOR.is_file():
        return None
    try:
        b = json.loads(BORRADOR.read_text(encoding="utf-8"))
    except Exception:
        return None
    b["con_captura"] = BORRADOR_CAPTURA.is_file()
    return b


def guardar_borrador(campos: dict, captura: bytes | None):
    BORRADOR.write_text(json.dumps({**campos, "guardado": time.time()}, ensure_ascii=False), encoding="utf-8")
    if captura:
        BORRADOR_CAPTURA.write_bytes(captura)
    else:
        BORRADOR_CAPTURA.unlink(missing_ok=True)


def borrar_borrador():
    BORRADOR.unlink(missing_ok=True)
    BORRADOR_CAPTURA.unlink(missing_ok=True)


@app.get("/api/buzon")
def ver_buzon():
    """Lo que necesita la ventana: qué se envía además del texto, la cuenta y el borrador si lo hay."""
    e = nube().leer()
    return {
        "version": VERSION,
        "sistema": sistema_operativo(),
        "registro": registro_errores(),
        "email": (e.get("usuario") or {}).get("email", "") if e.get("token") else "",
        "con_cuenta": bool(e.get("token")),
        "borrador": leer_borrador(),
    }


@app.get("/api/buzon/borrador/captura")
def captura_borrador():
    if not BORRADOR_CAPTURA.is_file():
        raise HTTPException(404, "No hay captura guardada")
    tipo, _ = _tipo_imagen(BORRADOR_CAPTURA.read_bytes()[:16])
    return FileResponse(BORRADOR_CAPTURA, media_type=tipo or "application/octet-stream")


@app.delete("/api/buzon/borrador")
def quitar_borrador():
    borrar_borrador()
    return {"ok": True}


@app.post("/api/buzon")
async def enviar_buzon(request: Request):
    import nube as modulo
    form = await request.form()
    tipo = str(form.get("tipo") or "")
    mensaje = str(form.get("mensaje") or "").strip()
    contacto = str(form.get("contacto") or "").strip()
    con_registro = str(form.get("registro") or "") in ("1", "true", "si", "on")
    if tipo not in BUZON_TIPOS:
        raise HTTPException(400, "Elige si es un error, una sugerencia u otra cosa.")
    if not 10 <= len(mensaje) <= 3000:
        raise HTTPException(400, "El texto tiene que tener entre 10 y 3.000 caracteres.")
    if contacto and not BUZON_EMAIL.match(contacto):
        raise HTTPException(400, "Ese email no parece válido.")
    captura = None
    archivo = form.get("captura")
    if archivo is not None and hasattr(archivo, "read"):
        captura = await archivo.read()
        if not captura:
            captura = None
    elif str(form.get("usar_borrador") or "") == "1" and BORRADOR_CAPTURA.is_file():
        captura = BORRADOR_CAPTURA.read_bytes()
    if captura is not None:
        if len(captura) > BUZON_MAX_CAPTURA:
            raise HTTPException(400, "La captura pesa más de 3 MB.")
        if not _tipo_imagen(captura)[0]:
            raise HTTPException(400, "La captura tiene que ser una imagen PNG, JPG o WEBP.")
    campos = {"tipo": tipo, "mensaje": mensaje, "version": VERSION, "sistema": sistema_operativo()}
    if con_registro:
        campos["registro"] = registro_errores()
    if contacto:
        campos["contacto"] = contacto
    try:
        tipo_img, nombre_img = _tipo_imagen(captura) if captura else (None, None)
        await asyncio.to_thread(nube().enviar_buzon, campos, (nombre_img, captura, tipo_img) if captura else None)
    except (modulo.ErrorNube, OSError) as ex:  # OSError: p. ej. el servidor tarda más de 25 s en contestar
        codigo = getattr(ex, "codigo", 0)
        if codigo in (400, 422, 429):
            # el servidor no lo acepta (campo mal o demasiados envíos): no sirve guardarlo para luego
            raise HTTPException(429 if codigo == 429 else 400, str(ex))
        guardar_borrador({"tipo": tipo, "mensaje": mensaje, "contacto": contacto, "registro": con_registro}, captura)
        raise HTTPException(502, "No se ha podido enviar (sin conexión o el servidor no responde). "
                                 "Lo hemos guardado en este ordenador: inténtalo más tarde.")
    borrar_borrador()
    return {"ok": True}


@app.exception_handler(HTTPException)
def error_http(_, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


@app.get("/")
@app.get("/index.html")
def portada():
    """La interfaz con el nombre visible ya puesto (sin destello del nombre viejo)."""
    html = (APP_DIR / "static" / "index.html").read_text(encoding="utf-8")
    return HTMLResponse(html.replace("{{NOMBRE}}", html_escape(marca.NOMBRE)), headers={"Cache-Control": "no-store"})


@app.get("/marca/logo.svg")
def logo():
    return FileResponse(str(APP_DIR / "marca" / "logo.svg"), media_type="image/svg+xml")


app.mount("/", StaticFiles(directory=str(APP_DIR / "static"), html=True), name="static")


if __name__ == "__main__":
    import uvicorn
    url = f"http://127.0.0.1:{PUERTO}"
    print(f"{marca.NOMBRE} {VERSION} en {url}  (Ctrl+C para cerrar)")
    print(f"Carpeta de música: {raiz()}")
    if "--sin-navegador" not in sys.argv:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    uvicorn.run(app, host="127.0.0.1", port=PUERTO, log_level="warning")
