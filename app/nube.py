"""Cuenta de MixMaster y copia en la nube.

- La cuenta vive en el servidor de MixMaster (PocketBase en el VPS de Izan).
  Ahí se guardan los archivos pequeños: notas, catálogo, análisis, mapas, portadas.
- Los audios van al Google Drive de cada usuario, dentro de una carpeta «MixMaster»
  que crea la propia app (permiso drive.file: la app solo ve lo que ella crea).
- Sincronizar = subir lo nuevo o cambiado y bajar lo que falta en este ordenador.
  Nunca se borra nada y un audio nunca se sobrescribe: si hay dos versiones
  distintas, la de la nube se guarda al lado como «nombre (nube).wav».

Solo usa la biblioteca estándar (urllib) para no añadir dependencias.
"""
from __future__ import annotations

import base64
import hashlib
import json
import mimetypes
import os
import secrets
import shutil
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import webbrowser
from pathlib import Path

import marca

SERVIDOR = os.environ.get("MIXMASTER_NUBE", "https://mixmaster-api.gibs-ops.com").rstrip("/")

# El cliente OAuth de Google lo da el servidor (/api/mixmaster/config) y los códigos se
# canjean a través de él (/api/mixmaster/google-token): el secreto nunca está en la app.
GOOGLE_PERMISO = "https://www.googleapis.com/auth/drive.file"

AUDIO = {".wav", ".mp3", ".flac", ".aif", ".aiff", ".m4a", ".ogg", ".opus", ".aac", ".wma", ".webm", ".mp4"}
MAX_CUENTA = 5 * 1024 * 1024        # lo que no es audio y pesa menos de esto va a la cuenta
MAX_DRIVE = 4 * 1024 ** 3           # tope de seguridad por archivo
IGNORAR = {"Thumbs.db", "desktop.ini", ".DS_Store"}
TROZO = 8 * 1024 * 1024             # subidas a Drive en trozos de 8 MB (múltiplo de 256 KB)

_bloqueo = threading.Lock()
_estado_lock = threading.Lock()
progreso = {"activo": False, "fase": "", "hechos": 0, "total": 0, "ultimo": None, "errores": [], "resumen": None}


# ------------------------------------------------------------------ estado local

class Nube:
    def __init__(self, datos: Path, raiz_fn):
        self.archivo = Path(datos) / "nube.json"
        self.copias = Path(datos) / "nube_copias"
        self.raiz_fn = raiz_fn
        self._pkce = {}
        self._google_id = None

    def google_id(self):
        if self._google_id is None:
            try:
                self._google_id = self._http("GET", SERVIDOR + "/api/mixmaster/config", timeout=10).get("google_id", "")
            except ErrorNube:
                return ""
        return self._google_id

    def _token_google(self, campos):
        """Canjea un código o renueva el acceso a Drive a través del servidor de MixMaster."""
        return self._pb("POST", "/api/mixmaster/google-token", json_=campos, timeout=30)

    # -- estado en disco (tokens y lo que se sincronizó la última vez)
    def leer(self):
        with _estado_lock:
            if self.archivo.is_file():
                try:
                    return json.loads(self.archivo.read_text(encoding="utf-8"))
                except Exception:
                    pass
            return {}

    def guardar(self, e):
        with _estado_lock:
            tmp = self.archivo.with_suffix(".tmp")
            tmp.write_text(json.dumps(e, ensure_ascii=False, indent=1), encoding="utf-8")
            os.replace(tmp, self.archivo)

    def cambiar(self, **campos):
        e = self.leer()
        e.update(campos)
        self.guardar(e)
        return e

    # ---------------------------------------------------------------- HTTP

    @staticmethod
    def _http(metodo, url, datos=None, cabeceras=None, json_=None, timeout=60, crudo=False):
        cab = dict(cabeceras or {})
        if json_ is not None:
            datos = json.dumps(json_).encode()
            cab["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=datos, method=metodo, headers=cab)
        try:
            r = urllib.request.urlopen(req, timeout=timeout)
        except urllib.error.HTTPError as ex:
            cuerpo = ex.read().decode("utf-8", "replace")
            try:
                j = json.loads(cuerpo)
            except Exception:
                j = {"message": cuerpo[:300]}
            raise ErrorNube(ex.code, j)
        except urllib.error.URLError as ex:
            raise ErrorNube(0, {"message": f"Sin conexión con el servidor ({ex.reason})"})
        if crudo:
            return r
        with r:
            cuerpo = r.read()
        return json.loads(cuerpo) if cuerpo else {}

    # ---------------------------------------------------------------- cuenta (PocketBase)

    def _pb(self, metodo, ruta, **kw):
        e = self.leer()
        cab = kw.pop("cabeceras", {})
        if e.get("token"):
            cab["Authorization"] = e["token"]
        return self._http(metodo, SERVIDOR + ruta, cabeceras=cab, **kw)

    def crear_cuenta(self, email, clave, nombre=""):
        self._http("POST", SERVIDOR + "/api/collections/users/records",
                   json_={"email": email, "password": clave, "passwordConfirm": clave, "name": nombre})
        return self.entrar(email, clave)

    def entrar(self, email, clave):
        r = self._http("POST", SERVIDOR + "/api/collections/users/auth-with-password",
                       json_={"identity": email, "password": clave})
        u = r["record"]
        self.cambiar(token=r["token"], usuario={"id": u["id"], "email": u.get("email", email), "nombre": u.get("name", "")})
        return self.cuenta()

    def salir(self):
        e = self.leer()
        for k in ("token", "usuario", "remoto", "sincronizado"):
            e.pop(k, None)
        self.guardar(e)

    def renovar(self):
        """Renueva el token de la cuenta (dura 14 días por defecto en PocketBase)."""
        e = self.leer()
        if not e.get("token"):
            return False
        try:
            r = self._pb("POST", "/api/collections/users/auth-refresh")
            self.cambiar(token=r["token"])
            return True
        except ErrorNube as ex:
            if ex.codigo in (401, 403, 404):
                self.salir()
            return False

    def cuenta(self):
        e = self.leer()
        d = e.get("drive") or {}
        return {
            "servidor": SERVIDOR,
            "conectado": bool(e.get("token")),
            "usuario": e.get("usuario"),
            "drive": {"disponible": bool(self.google_id()), "vinculado": bool(d.get("refresh")), "email": d.get("email"),
                      "carpeta": d.get("carpeta_nombre", marca.CARPETA)},
            "subir_audios": e.get("subir_audios", True),
            "auto": e.get("auto", True),
            "ultima": e.get("ultima"),
            "progreso": progreso,
        }

    # ---------------------------------------------------------------- Google Drive

    def url_vincular_drive(self, vuelta):
        gid = self.google_id()
        if not self.leer().get("token"):
            raise ErrorNube(401, {"message": "Inicia sesión antes de vincular Google Drive."})
        if not gid:
            raise ErrorNube(400, {"message": "Falta configurar el acceso a Google Drive en esta versión."})
        verificador = base64.urlsafe_b64encode(secrets.token_bytes(32)).rstrip(b"=").decode()
        reto = base64.urlsafe_b64encode(hashlib.sha256(verificador.encode()).digest()).rstrip(b"=").decode()
        estado = secrets.token_urlsafe(16)
        self._pkce = {"estado": estado, "verificador": verificador, "vuelta": vuelta}
        q = {"client_id": gid, "redirect_uri": vuelta, "response_type": "code", "scope": GOOGLE_PERMISO + " email",
             "code_challenge": reto, "code_challenge_method": "S256", "state": estado,
             "access_type": "offline", "prompt": "consent"}
        return "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode(q)

    def vincular_drive(self, codigo, estado):
        if not self._pkce or estado != self._pkce.get("estado"):
            raise ErrorNube(400, {"message": "El enlace con Google ha caducado. Vuelve a pulsar «Vincular Google Drive»."})
        r = self._token_google({"grant_type": "authorization_code", "code": codigo,
                                "code_verifier": self._pkce["verificador"], "redirect_uri": self._pkce["vuelta"]})
        self._pkce = {}
        if not r.get("refresh_token"):
            raise ErrorNube(400, {"message": "Google no ha dado permiso permanente. Inténtalo otra vez."})
        if GOOGLE_PERMISO not in r.get("scope", ""):
            raise ErrorNube(400, {"message": "Hay que marcar la casilla de Google Drive al dar permiso."})
        drive = {"refresh": r["refresh_token"], "acceso": r["access_token"], "caduca": time.time() + r.get("expires_in", 3600) - 60}
        e = self.cambiar(drive=drive)
        try:
            info = self._drive("GET", "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)")
            drive["email"] = info.get("user", {}).get("emailAddress")
        except ErrorNube:
            pass
        e["drive"] = drive
        e.pop("carpetas", None)
        self.guardar(e)
        return self.cuenta()

    def desvincular_drive(self):
        e = self.leer()
        d = e.pop("drive", None) or {}
        e.pop("carpetas", None)
        self.guardar(e)
        if d.get("refresh"):
            try:
                self._http("POST", "https://oauth2.googleapis.com/revoke",
                           datos=urllib.parse.urlencode({"token": d["refresh"]}).encode(),
                           cabeceras={"Content-Type": "application/x-www-form-urlencoded"})
            except ErrorNube:
                pass

    def _token_drive(self):
        e = self.leer()
        d = e.get("drive") or {}
        if not d.get("refresh"):
            raise ErrorNube(400, {"message": "Google Drive no está vinculado."})
        if d.get("acceso") and d.get("caduca", 0) > time.time():
            return d["acceso"]
        try:
            r = self._token_google({"grant_type": "refresh_token", "refresh_token": d["refresh"]})
        except ErrorNube as ex:
            if ex.codigo == 400 and "invalid_grant" in str(ex.datos):  # permiso retirado desde la cuenta de Google
                e = self.leer()
                e.pop("drive", None)
                self.guardar(e)
                raise ErrorNube(401, {"message": "Google Drive se ha desvinculado. Vuelve a vincularlo."})
            raise
        e = self.leer()
        e.setdefault("drive", {}).update(acceso=r["access_token"], caduca=time.time() + r.get("expires_in", 3600) - 60)
        self.guardar(e)
        return r["access_token"]

    def _drive(self, metodo, url, **kw):
        cab = kw.pop("cabeceras", {})
        cab["Authorization"] = "Bearer " + self._token_drive()
        return self._http(metodo, url, cabeceras=cab, **kw)

    def espacio_drive(self):
        r = self._drive("GET", "https://www.googleapis.com/drive/v3/about?fields=storageQuota")
        q = r.get("storageQuota", {})
        return {"usado": int(q.get("usage", 0)), "limite": int(q["limit"]) if q.get("limit") else None}

    def _carpeta_drive(self, partes):
        """Id de la carpeta de Drive para MixMaster/<partes...>; la crea si falta."""
        e = self.leer()
        cache = e.setdefault("carpetas", {})
        clave = "/".join(partes)
        if clave in cache:
            return cache[clave]
        if partes:
            padre = self._carpeta_drive(partes[:-1])
            nombre = partes[-1]
        else:
            padre, nombre = "root", marca.CARPETA
        q = (f"name = '{nombre.replace(chr(92), chr(92) * 2).replace(chr(39), chr(92) + chr(39))}' and '{padre}' in parents "
             "and mimeType = 'application/vnd.google-apps.folder' and trashed = false")
        r = self._drive("GET", "https://www.googleapis.com/drive/v3/files?" + urllib.parse.urlencode(
            {"q": q, "fields": "files(id)", "spaces": "drive"}))
        if r.get("files"):
            fid = r["files"][0]["id"]
        else:
            fid = self._drive("POST", "https://www.googleapis.com/drive/v3/files?fields=id", json_={
                "name": nombre, "mimeType": "application/vnd.google-apps.folder", "parents": [padre]})["id"]
        e = self.leer()
        e.setdefault("carpetas", {})[clave] = fid
        self.guardar(e)
        return fid

    def subir_drive(self, ruta_rel, p: Path, drive_id=None):
        tam = p.stat().st_size
        tipo = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        partes = ruta_rel.split("/")
        if drive_id:
            url = f"https://www.googleapis.com/upload/drive/v3/files/{drive_id}?uploadType=resumable&fields=id"
            meta, metodo = {}, "PATCH"
        else:
            url = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id"
            meta, metodo = {"name": partes[-1], "parents": [self._carpeta_drive(partes[:-1])]}, "POST"
        req = urllib.request.Request(url, data=json.dumps(meta).encode(), method=metodo, headers={
            "Authorization": "Bearer " + self._token_drive(), "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": tipo, "X-Upload-Content-Length": str(tam)})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                sesion = r.headers["Location"]
        except urllib.error.HTTPError as ex:
            if ex.code == 404 and drive_id:  # lo borraron de Drive: se sube de nuevo
                return self.subir_drive(ruta_rel, p)
            raise ErrorNube(ex.code, {"message": ex.read().decode("utf-8", "replace")[:300]})
        enviado = 0
        with open(p, "rb") as f:
            while True:
                trozo = f.read(TROZO)
                fin = enviado + len(trozo)
                cab = {"Content-Length": str(len(trozo))}
                if tam:
                    cab["Content-Range"] = f"bytes {enviado}-{fin - 1}/{tam}"
                req = urllib.request.Request(sesion, data=trozo, method="PUT", headers=cab)
                try:
                    with urllib.request.urlopen(req, timeout=300) as r:
                        return json.loads(r.read())["id"]
                except urllib.error.HTTPError as ex:
                    if ex.code != 308:
                        raise ErrorNube(ex.code, {"message": ex.read().decode("utf-8", "replace")[:300]})
                enviado = fin

    def bajar_drive(self, drive_id, destino: Path):
        r = self._drive("GET", f"https://www.googleapis.com/drive/v3/files/{drive_id}?alt=media", crudo=True, timeout=300)
        self._guardar_flujo(r, destino)

    @staticmethod
    def _guardar_flujo(r, destino: Path):
        destino.parent.mkdir(parents=True, exist_ok=True)
        tmp = destino.with_name(destino.name + ".descargando")
        with r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f, 1024 * 1024)
        os.replace(tmp, destino)

    # ---------------------------------------------------------------- sincronizar

    def _local(self, estado):
        """{ruta: (Path, tamaño, mtime, hash)} de la carpeta de música (hash en caché por tamaño+fecha)."""
        base = self.raiz_fn()
        hashes = estado.setdefault("hashes", {})
        res = {}
        if not base.is_dir():
            return res
        for p in base.rglob("*"):
            try:
                if not p.is_file() or p.is_symlink():
                    continue
                r = p.relative_to(base).as_posix()
                if any(s.startswith((".", "~")) for s in r.split("/")) or p.name in IGNORAR \
                        or p.name.endswith((".descargando", ".tmp")):
                    continue
                st = p.stat()
                if st.st_size > MAX_DRIVE:
                    continue
                c = hashes.get(r)
                if c and c[0] == st.st_size and c[1] == st.st_mtime:
                    h = c[2]
                else:
                    h = _sha1(p)
                    hashes[r] = [st.st_size, st.st_mtime, h]
                res[r] = (p, st.st_size, st.st_mtime, h)
            except OSError:
                continue
        return res

    def _remoto(self):
        res, pagina = {}, 1
        while True:
            r = self._pb("GET", "/api/collections/archivos/records?" + urllib.parse.urlencode(
                {"page": pagina, "perPage": 500, "skipTotal": "1", "fields": "id,ruta,hash,tamano,archivo,drive_id"}))
            for it in r.get("items", []):
                res[it["ruta"]] = it
            if len(r.get("items", [])) < 500:
                return res
            pagina += 1

    @staticmethod
    def va_a_drive(ruta, tam):
        return Path(ruta).suffix.lower() in AUDIO or tam > MAX_CUENTA

    def _subir(self, ruta, info, remoto, estado):
        p, tam, mtime, h = info
        campos = {"ruta": ruta, "hash": h, "tamano": str(tam), "modificado": str(int(mtime))}
        e = self.leer()
        if self.va_a_drive(ruta, tam):
            if not (e.get("drive") or {}).get("refresh") or not estado.get("subir_audios", True):
                return "sin_drive"
            campos["drive_id"] = self.subir_drive(ruta, p, (remoto or {}).get("drive_id") or None)
            archivo = None
        else:
            archivo = p
            if remoto and remoto.get("drive_id"):
                campos["drive_id"] = ""
        campos["user"] = e["usuario"]["id"]
        cuerpo, tipo = _multipart(campos, ("archivo", archivo) if archivo else None)
        if remoto:
            self._pb("PATCH", f"/api/collections/archivos/records/{remoto['id']}", datos=cuerpo,
                     cabeceras={"Content-Type": tipo}, timeout=120)
        else:
            self._pb("POST", "/api/collections/archivos/records", datos=cuerpo,
                     cabeceras={"Content-Type": tipo}, timeout=120)
        return "subido"

    def _bajar(self, ruta, remoto, destino: Path):
        if remoto.get("drive_id"):
            if not (self.leer().get("drive") or {}).get("refresh"):
                return "sin_drive"
            self.bajar_drive(remoto["drive_id"], destino)
        elif remoto.get("archivo"):
            ft = self._pb("POST", "/api/files/token")["token"]
            url = (f"{SERVIDOR}/api/files/archivos/{remoto['id']}/{urllib.parse.quote(remoto['archivo'])}"
                   f"?token={urllib.parse.quote(ft)}")
            self._guardar_flujo(self._http("GET", url, crudo=True, timeout=120), destino)
        else:
            return "vacio"
        return "bajado"

    def sincronizar(self):
        if not _bloqueo.acquire(blocking=False):
            return False
        errores = []
        progreso.update(activo=True, fase="Comprobando cambios…", hechos=0, total=0, errores=errores, resumen=None)
        cuenta = {"subidos": 0, "bajados": 0, "conflictos": 0, "sin_drive": 0}
        try:
            if not self.leer().get("token"):
                raise ErrorNube(401, {"message": "Inicia sesión para guardar en tu cuenta."})
            self.renovar()
            estado = self.leer()
            if not estado.get("token"):
                raise ErrorNube(401, {"message": "La sesión ha caducado. Vuelve a entrar."})
            local = self._local(estado)
            self.cambiar(hashes=estado["hashes"])
            remoto = self._remoto()
            sinc = estado.get("sincronizado", {})  # ruta -> hash en la última sincronización
            base = self.raiz_fn()
            tareas = []
            for ruta in sorted(set(local) | set(remoto)):
                l, r = local.get(ruta), remoto.get(ruta)
                hl, hr, h0 = (l[3] if l else None), (r.get("hash") if r else None), sinc.get(ruta)
                if l and r and hl == hr:
                    if (r.get("drive_id") or r.get("archivo")):
                        sinc[ruta] = hl
                        continue
                    tareas.append(("subir", ruta))  # quedó a medias (sin archivo): se sube otra vez
                elif l and not r:
                    tareas.append(("subir", ruta))
                elif r and not l:
                    if h0 is None:            # nunca estuvo aquí: se baja
                        tareas.append(("bajar", ruta))
                    # si estuvo y ya no está, lo borraste en este PC: no se baja ni se borra en la nube
                elif hr == h0:
                    tareas.append(("subir", ruta))
                elif hl == h0 and Path(ruta).suffix.lower() not in AUDIO:
                    tareas.append(("bajar_encima", ruta))
                else:
                    tareas.append(("conflicto", ruta))
            progreso.update(total=len(tareas), fase="Sincronizando…")
            for i, (que, ruta) in enumerate(tareas):
                progreso.update(hechos=i, ultimo=ruta)
                try:
                    if que == "subir":
                        res = self._subir(ruta, local[ruta], remoto.get(ruta), estado)
                        if res == "subido":
                            cuenta["subidos"] += 1
                            sinc[ruta] = local[ruta][3]
                        else:
                            cuenta["sin_drive"] += 1
                    elif que in ("bajar", "bajar_encima"):
                        destino = base / ruta
                        if que == "bajar_encima" and destino.exists():
                            copia = self.copias / time.strftime("%Y%m%d-%H%M%S") / ruta
                            copia.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(destino, copia)
                        elif destino.exists():
                            continue
                        res = self._bajar(ruta, remoto[ruta], destino)
                        if res == "bajado":
                            cuenta["bajados"] += 1
                            sinc[ruta] = remoto[ruta]["hash"]
                        elif res == "sin_drive":
                            cuenta["sin_drive"] += 1
                    else:  # las dos versiones cambiaron: se guarda la de la nube al lado
                        destino = _nombre_nube(base / ruta)
                        if not destino.exists():
                            res = self._bajar(ruta, remoto[ruta], destino)
                            if res == "bajado":
                                cuenta["conflictos"] += 1
                        # la versión de este PC pasa a ser la buena en la nube
                        if self._subir(ruta, local[ruta], remoto.get(ruta), estado) == "subido":
                            sinc[ruta] = local[ruta][3]
                except ErrorNube as ex:
                    errores.append(f"{ruta}: {ex}")
                    if ex.codigo in (401, 403) and "drive" not in str(ex).lower():
                        break
                except OSError as ex:
                    errores.append(f"{ruta}: {ex}")
                if i % 20 == 0:
                    self.cambiar(sincronizado=sinc)
            self.cambiar(sincronizado=sinc, ultima=time.time())
            progreso.update(hechos=len(tareas))
        except ErrorNube as ex:
            errores.append(str(ex))
        except Exception as ex:  # que un fallo raro no deje la sincronización colgada
            errores.append(f"Error inesperado: {ex}")
        finally:
            progreso.update(activo=False, fase="", resumen=cuenta, ultimo=None)
            _bloqueo.release()
        return True

    def sincronizar_en_segundo_plano(self):
        if progreso["activo"]:
            return False
        threading.Thread(target=self.sincronizar, daemon=True).start()
        return True

    def bucle_automatico(self, cada=600):
        def run():
            time.sleep(20)
            while True:
                e = self.leer()
                if e.get("token") and e.get("auto", True):
                    self.sincronizar()
                time.sleep(cada)
        threading.Thread(target=run, daemon=True).start()


    # ---------------------------------------------------------------- buzón de sugerencias y errores

    def enviar_buzon(self, campos: dict, captura=None):
        """Manda un envío a la colección «buzon» del servidor (ver servidor-cuentas/BUZON.md).
        captura = (nombre, bytes, tipo) o None. Va con la sesión si la hay, pero no hace falta cuenta.
        El servidor lo apunta en Notion dentro de la misma petición: se esperan hasta 25 s."""
        cuerpo, tipo = _multipart(campos, ("captura", captura) if captura else None)
        cab = {"Content-Type": tipo}
        token = self.leer().get("token")
        if token:
            try:
                return self._http("POST", SERVIDOR + "/api/collections/buzon/records", datos=cuerpo,
                                  cabeceras={**cab, "Authorization": token}, timeout=25)
            except ErrorNube as ex:
                if ex.codigo not in (401, 403):
                    raise
                # sesión caducada: se manda igual, sin cuenta
        return self._http("POST", SERVIDOR + "/api/collections/buzon/records", datos=cuerpo, cabeceras=cab, timeout=25)


class ErrorNube(Exception):
    def __init__(self, codigo, datos):
        self.codigo = codigo
        self.datos = datos if isinstance(datos, dict) else {"message": str(datos)}
        super().__init__(self.mensaje())

    def mensaje(self):
        d = self.datos
        campos = d.get("data") or {}
        if isinstance(campos, dict) and campos:
            k, v = next(iter(campos.items()))
            texto = v.get("message", "") if isinstance(v, dict) else str(v)
            traducido = {
                "email": "Ese email no es válido o ya tiene cuenta.",
                "password": "La contraseña debe tener al menos 8 caracteres.",
                "passwordConfirm": "Las contraseñas no coinciden.",
                # buzón de sugerencias y errores
                "mensaje": "El texto tiene que tener entre 10 y 3.000 caracteres.",
                "tipo": "Elige si es un error, una sugerencia u otra cosa.",
                "contacto": "Ese email no parece válido.",
                "captura": "La captura tiene que ser PNG, JPG o WEBP de 3 MB como mucho.",
            }.get(k)
            return traducido or f"{k}: {texto}"
        m = d.get("message") or d.get("error_description") or d.get("error") or "Error"
        if isinstance(m, dict):
            m = m.get("message", str(m))
        return {
            "Failed to authenticate.": "Email o contraseña incorrectos.",
            "Failed to create record.": "No se ha podido crear la cuenta. Revisa el email y la contraseña.",
        }.get(m, m)


def _sha1(p: Path):
    h = hashlib.sha1()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()


def _nombre_nube(p: Path):
    return p.with_name(f"{p.stem} (nube){p.suffix}")


def _multipart(campos: dict, archivo=None):
    limite = uuid.uuid4().hex
    partes = []
    for k, v in campos.items():
        partes.append(f'--{limite}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    if archivo:
        # (campo, Path) o (campo, (nombre, bytes, tipo))
        nombre, p = archivo
        if isinstance(p, tuple):
            fn, contenido, tipo = urllib.parse.quote(p[0]), p[1], p[2]
        else:
            fn, contenido = urllib.parse.quote(p.name), p.read_bytes()
            tipo = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        partes.append(f'--{limite}\r\nContent-Disposition: form-data; name="{nombre}"; filename="{fn}"\r\n'
                      f"Content-Type: {tipo}\r\n\r\n".encode() + contenido + b"\r\n")
    partes.append(f"--{limite}--\r\n".encode())
    return b"".join(partes), f"multipart/form-data; boundary={limite}"
