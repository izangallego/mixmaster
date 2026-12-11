"""Prueba del buzón en local, sin tocar el VPS ni el Notion real.

Arranca un PocketBase de prueba con las migraciones y hooks de servidor-cuentas/ y un
«Notion» falso en este mismo proceso, y comprueba: envío válido, validaciones, límites,
captura (enlace público), fallo y reintento sin duplicar, tope diario, borrado a 90 días
y el «deshacer» de la migración.

Uso:  PB_BIN=/ruta/a/pocketbase python3 servidor-cuentas/pruebas/prueba_buzon.py
(PocketBase 0.23 o posterior; probado con 0.30.0.)
"""
import http.server
import io
import json
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid

AQUI = os.path.dirname(os.path.abspath(__file__))
SERVIDOR = os.path.dirname(AQUI)
PB_BIN = os.environ.get("PB_BIN", "pocketbase")
CLAVE_FALSA = "clave-de-prueba-no-real"
BASE = "4325c3f249388124a075dbf4922d9225"

# Esquema de la base «Buzón de apps» (nombres y tipos que acepta Notion).
ESQUEMA = {
    "Título": "title", "App": "select", "Tipo": "select", "Mensaje": "rich_text",
    "Registro": "rich_text", "Versión": "rich_text", "Sistema": "rich_text",
    "Con cuenta": "checkbox", "Contacto": "email", "ID envío": "rich_text",
    "Estado": "select", "Captura": "files",
}
OPCIONES = {"App": {"Sonvane/APP-14"}, "Tipo": {"Error", "Sugerencia", "Otro"}, "Estado": {"Nuevo"}}


def libre():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


# ------------------------------------------------------------------ Notion falso
class Notion:
    paginas = []      # cuerpos recibidos en /v1/pages
    consultas = 0
    modo = "ok"       # "ok" | "falla" | "lento_ok" (crea pero responde 500)
    errores = []


class Manejador(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _resp(self, codigo, datos):
        b = json.dumps(datos).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_POST(self):
        cuerpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        if self.headers.get("Authorization") != "Bearer " + CLAVE_FALSA or not self.headers.get("Notion-Version"):
            Notion.errores.append("cabeceras")
            return self._resp(401, {"message": "unauthorized"})
        if self.path == "/v1/pages":
            if cuerpo.get("parent", {}).get("database_id") != BASE:
                Notion.errores.append("base equivocada")
            for nombre, valor in cuerpo.get("properties", {}).items():
                tipo = ESQUEMA.get(nombre)
                if not tipo or list(valor.keys()) != [tipo]:
                    Notion.errores.append("propiedad mala: %s %s" % (nombre, valor))
                    continue
                if tipo in ("title", "rich_text"):
                    for t in valor[tipo]:
                        if len(t["text"]["content"]) > 2000:
                            Notion.errores.append("trozo > 2000 en " + nombre)
                if tipo == "select" and valor[tipo]["name"] not in OPCIONES[nombre]:
                    Notion.errores.append("opción mala en %s: %s" % (nombre, valor[tipo]["name"]))
            if Notion.modo == "falla":
                return self._resp(502, {"message": "Notion caído (simulado)"})
            Notion.paginas.append(cuerpo)
            if Notion.modo == "lento_ok":
                return self._resp(504, {"message": "timeout (simulado)"})
            return self._resp(200, {"id": str(uuid.uuid4())})
        if self.path == "/v1/databases/%s/query" % BASE:
            Notion.consultas += 1
            buscado = cuerpo["filter"]["rich_text"]["equals"]
            hay = [{"id": "pagina-previa"} for p in Notion.paginas
                   if p["properties"]["ID envío"]["rich_text"][0]["text"]["content"] == buscado]
            return self._resp(200, {"results": hay[:1]})
        return self._resp(404, {"message": "ruta desconocida " + self.path})


# ------------------------------------------------------------------ utilidades HTTP
def peticion(url, metodo="GET", datos=None, cabeceras=None, multipart=None):
    cab = dict(cabeceras or {})
    cuerpo = None
    if multipart is not None:
        limite = "----buzon" + uuid.uuid4().hex
        b = io.BytesIO()
        for k, v in multipart.items():
            b.write(("--%s\r\n" % limite).encode())
            if isinstance(v, tuple):
                nombre, contenido, tipo = v
                b.write(('Content-Disposition: form-data; name="%s"; filename="%s"\r\nContent-Type: %s\r\n\r\n' % (k, nombre, tipo)).encode())
                b.write(contenido)
            else:
                b.write(('Content-Disposition: form-data; name="%s"\r\n\r\n' % k).encode())
                b.write(str(v).encode())
            b.write(b"\r\n")
        b.write(("--%s--\r\n" % limite).encode())
        cuerpo = b.getvalue()
        cab["Content-Type"] = "multipart/form-data; boundary=" + limite
    elif datos is not None:
        cuerpo = json.dumps(datos).encode()
        cab["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=cuerpo, method=metodo, headers=cab)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            t = r.read()
            return r.status, (json.loads(t) if t and r.headers.get("Content-Type", "").startswith("application/json") else t)
    except urllib.error.HTTPError as ex:
        t = ex.read()
        try:
            return ex.code, json.loads(t)
        except Exception:
            return ex.code, t


PNG = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
       b"\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82")


# ------------------------------------------------------------------ la prueba
class Prueba:
    def __init__(self):
        self.ok = 0
        self.fallos = []
        self.dir = tempfile.mkdtemp(prefix="pb-buzon-")
        shutil.copytree(os.path.join(SERVIDOR, "pb_migrations"), os.path.join(self.dir, "pb_migrations"))
        shutil.copytree(os.path.join(SERVIDOR, "pb_hooks"), os.path.join(self.dir, "pb_hooks"))
        self.puerto_notion = libre()
        self.notion = http.server.ThreadingHTTPServer(("127.0.0.1", self.puerto_notion), Manejador)
        threading.Thread(target=self.notion.serve_forever, daemon=True).start()
        self.pb = None
        self.ip = 0

    def comprueba(self, nombre, cond, detalle=""):
        if cond:
            self.ok += 1
            print("  OK   " + nombre)
        else:
            self.fallos.append(nombre)
            print("  FALLO " + nombre + ("  -> " + str(detalle) if detalle else ""))

    def arrancar(self, con_clave):
        self.parar()
        env = dict(os.environ)
        env.pop("NOTION_BUZON", None)
        if con_clave:
            env["NOTION_BUZON"] = CLAVE_FALSA
        env["NOTION_BUZON_API"] = "http://127.0.0.1:%d" % self.puerto_notion
        self.puerto = libre()
        self.url = "http://127.0.0.1:%d" % self.puerto
        self.pb = subprocess.Popen(
            [PB_BIN, "serve", "--dir", os.path.join(self.dir, "pb_data"),
             "--hooksDir", os.path.join(self.dir, "pb_hooks"),
             "--migrationsDir", os.path.join(self.dir, "pb_migrations"),
             "--http", "127.0.0.1:%d" % self.puerto],
            env=env, stdout=subprocess.DEVNULL, stderr=open(os.path.join(self.dir, "pb.log"), "a"))
        for _ in range(100):
            try:
                if peticion(self.url + "/api/health")[0] == 200:
                    return
            except Exception:
                pass
            time.sleep(0.1)
        raise SystemExit("PocketBase no arranca; mira " + os.path.join(self.dir, "pb.log"))

    def parar(self):
        if self.pb:
            self.pb.terminate()
            self.pb.wait(10)
            self.pb = None

    def pb_cli(self, *args):
        return subprocess.run([PB_BIN, *args, "--dir", os.path.join(self.dir, "pb_data"),
                               "--migrationsDir", os.path.join(self.dir, "pb_migrations")],
                              input="y\n", capture_output=True, text=True, timeout=60)

    def db(self):
        return sqlite3.connect(os.path.join(self.dir, "pb_data", "data.db"))

    def nueva_ip(self):
        self.ip += 1
        return "203.0.113.%d" % self.ip

    def enviar(self, campos, ip=None, token=None):
        cab = {"X-Forwarded-For": ip or self.nueva_ip()}
        if token:
            cab["Authorization"] = token
        return peticion(self.url + "/api/collections/buzon/records", "POST", multipart=campos, cabeceras=cab)

    def fila(self, rid):
        c = self.db()
        c.row_factory = sqlite3.Row
        r = c.execute("SELECT * FROM buzon WHERE id = ?", (rid,)).fetchone()
        c.close()
        return dict(r) if r else None

    def ultima(self):
        c = self.db()
        r = c.execute("SELECT id FROM buzon ORDER BY created DESC, rowid DESC LIMIT 1").fetchone()
        c.close()
        return r[0] if r else None

    def admin(self):
        self.pb_cli("superuser", "upsert", "admin@prueba.local", "ContraseñaDePrueba123")
        s, r = peticion(self.url + "/api/collections/_superusers/auth-with-password", "POST",
                        {"identity": "admin@prueba.local", "password": "ContraseñaDePrueba123"})
        return r["token"]

    def correr(self):
        base = {"tipo": "Sugerencia", "mensaje": "Estaría bien poder cambiar el color del tema.",
                "version": "0.9.0", "sistema": "Windows 11"}

        print("1. Sin clave de Notion: se guarda como «pendiente» y no se manda nada")
        self.arrancar(con_clave=False)
        s, r = self.enviar(base)
        self.comprueba("envío aceptado", s in (200, 204), (s, r))
        rid = self.ultima()
        f = self.fila(rid)
        self.comprueba("queda pendiente", f and f["notion_estado"] == "pendiente", f)
        self.comprueba("Notion no recibe nada", len(Notion.paginas) == 0)
        self.comprueba("se guarda huella de IP (no la IP)", f and len(f["ip_hash"]) == 64 and "203.0" not in f["ip_hash"])

        print("2. Fuera no se puede leer, cambiar ni borrar")
        s, r = peticion(self.url + "/api/collections/buzon/records")
        self.comprueba("listar prohibido", s in (403, 404) or (s == 200 and r.get("totalItems") == 0), (s, r))
        s, r = peticion(self.url + "/api/collections/buzon/records/" + rid)
        self.comprueba("ver prohibido", s in (403, 404), s)
        s, r = peticion(self.url + "/api/collections/buzon/records/" + rid, "PATCH", {"mensaje": "cambiado por fuera"})
        self.comprueba("cambiar prohibido", s in (403, 404), s)
        s, r = peticion(self.url + "/api/collections/buzon/records/" + rid, "DELETE")
        self.comprueba("borrar prohibido", s in (403, 404), s)
        s, r = peticion(self.url + "/api/mixmaster/buzon/mantenimiento", "POST", {})
        self.comprueba("mantenimiento solo para admin", s in (401, 403), s)

        print("3. Con clave: llega a Notion con todos los campos")
        self.arrancar(con_clave=True)
        token_admin = self.admin()
        c = self.db()  # el reintento no toca lo llegado hace menos de 1 minuto
        c.execute("UPDATE buzon SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-5 minutes') WHERE id = ?", (rid,))
        c.commit()
        c.close()
        s, r = peticion(self.url + "/api/mixmaster/buzon/mantenimiento", "POST", {}, {"Authorization": token_admin})
        self.comprueba("el reintento manda el pendiente de antes", s == 200 and self.fila(rid)["notion_estado"] == "enviado", (s, r, self.fila(rid)))
        Notion.paginas.clear()
        campos = dict(base, tipo="Error", mensaje="  Al separar pistas se cierra la ventana.\nPasa siempre con WAV de 32 bits.  ",
                      registro="x" * 25000 + "FINAL", contacto="persona@ejemplo.com",
                      captura=("pantalla.png", PNG, "image/png"),
                      notion_estado="enviado", intentos=7, user="inventado1234567")
        s, r = self.enviar(campos)
        self.comprueba("envío con captura aceptado", s in (200, 204), (s, r))
        rid = self.ultima()
        f = self.fila(rid)
        self.comprueba("enviado a Notion", f["notion_estado"] == "enviado" and f["notion_id"], f)
        self.comprueba("la app no puede poner campos internos", f["intentos"] == 0 and f["user"] == "", f)
        self.comprueba("mensaje sin espacios de sobra", f["mensaje"].startswith("Al separar") and f["mensaje"].endswith("bits."))
        self.comprueba("registro recortado al final (20.000)", len(f["registro"]) == 20000 and f["registro"].endswith("FINAL"))
        self.comprueba("Notion: 1 fila y sin errores de formato", len(Notion.paginas) == 1 and not Notion.errores, Notion.errores)
        p = Notion.paginas[-1]["properties"]
        self.comprueba("Notion: Estado = Nuevo y App = Sonvane/APP-14",
                       p["Estado"]["select"]["name"] == "Nuevo" and p["App"]["select"]["name"] == "Sonvane/APP-14")
        self.comprueba("Notion: título de 80 letras como mucho", len(p["Título"]["title"][0]["text"]["content"]) <= 80)
        self.comprueba("Notion: ID envío y contacto", p["ID envío"]["rich_text"][0]["text"]["content"] == rid and p["Contacto"]["email"] == "persona@ejemplo.com")
        self.comprueba("Notion: registro troceado (<= 2000 por trozo)", sum(len(t["text"]["content"]) for t in p["Registro"]["rich_text"]) == 20000)
        enlace = p["Captura"]["files"][0]["external"]["url"]
        self.comprueba("Notion: enlace de la captura al servidor público", enlace.startswith("https://mixmaster-api.gibs-ops.com/api/files/buzon/" + rid + "/"), enlace)
        s, img = peticion(enlace.replace("https://mixmaster-api.gibs-ops.com", self.url))
        self.comprueba("la captura se abre con el enlace, sin sesión", s == 200 and img == PNG, s)

        print("4. Validaciones")
        for nombre, extra, esperado in [
            ("texto corto (<10)", {"mensaje": "hola"}, 400),
            ("texto largo (>3000)", {"mensaje": "a" * 3001}, 400),
            ("tipo no válido", {"tipo": "Queja"}, 400),
            ("captura GIF", {"captura": ("a.gif", b"GIF89a\x01\x00\x01\x00\x00\x00\x00;", "image/gif")}, 400),
            ("captura de 3,5 MB", {"captura": ("g.png", PNG + b"\x00" * (3_500_000), "image/png")}, 400),
            ("email de contacto malo", {"contacto": "no-es-email"}, 400),
        ]:
            s, r = self.enviar(dict(base, **extra))
            self.comprueba(nombre + " -> rechazado", s == esperado, (s, r))

        print("5. Límites")
        ip = self.nueva_ip()
        codigos = [self.enviar(base, ip=ip)[0] for _ in range(4)]
        self.comprueba("sin cuenta: 3 por hora y el 4.º da 429", all(c in (200, 204) for c in codigos[:3]) and codigos[3] == 429, codigos)
        self.comprueba("otra IP sí puede", self.enviar(base)[0] in (200, 204))
        codigos = [self.enviar(base, ip="2001:db8:1:2:%x::1" % i)[0] for i in range(4)]
        self.comprueba("IPv6: la misma /64 cuenta como una sola IP", all(c in (200, 204) for c in codigos[:3]) and codigos[3] == 429, codigos)
        s, r = peticion(self.url + "/api/collections/users/records", "POST",
                        {"email": "u@prueba.local", "password": "ContraseñaDePrueba123", "passwordConfirm": "ContraseñaDePrueba123"})
        s, r = peticion(self.url + "/api/collections/users/auth-with-password", "POST",
                        {"identity": "u@prueba.local", "password": "ContraseñaDePrueba123"})
        tok, uid = r["token"], r["record"]["id"]
        codigos = [self.enviar(base, token=tok)[0] for _ in range(11)]  # IP distinta cada vez
        self.comprueba("con cuenta: 10 por hora y el 11.º da 429", all(c in (200, 204) for c in codigos[:10]) and codigos[10] == 429, codigos)
        f = self.fila(self.ultima())
        self.comprueba("con cuenta: se apunta la cuenta y «Con cuenta» en Notion",
                       f["user"] == uid and Notion.paginas[-1]["properties"]["Con cuenta"]["checkbox"] is True)
        c = self.db()
        c.execute("UPDATE buzon SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-2 hours') WHERE user = ?", (uid,))
        c.commit()
        c.close()
        self.comprueba("con cuenta: 10 al día (pasada la hora sigue cerrado)", self.enviar(base, token=tok)[0] == 429)

        print("6. Si Notion falla: se reintenta sin duplicar")
        Notion.modo = "lento_ok"  # Notion la crea pero no nos llega la respuesta
        self.enviar(base)
        rid = self.ultima()
        f = self.fila(rid)
        self.comprueba("queda pendiente con 1 intento y el motivo", f["notion_estado"] == "pendiente" and f["intentos"] == 1 and "504" in f["ultimo_error"], f)
        Notion.modo = "ok"
        c = self.db()
        c.execute("UPDATE buzon SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-5 minutes') WHERE id = ?", (rid,))
        c.commit()
        c.close()
        antes = len(Notion.paginas)
        peticion(self.url + "/api/mixmaster/buzon/mantenimiento", "POST", {}, {"Authorization": token_admin})
        f = self.fila(rid)
        self.comprueba("el reintento la encuentra y no la duplica", f["notion_estado"] == "enviado" and len(Notion.paginas) == antes and Notion.consultas >= 1, (f, len(Notion.paginas), antes))
        Notion.modo = "falla"
        self.enviar(base)
        rid = self.ultima()
        c = self.db()
        c.execute("UPDATE buzon SET intentos = 9, created = strftime('%Y-%m-%d %H:%M:%fZ','now','-5 minutes') WHERE id = ?", (rid,))
        c.commit()
        c.close()
        peticion(self.url + "/api/mixmaster/buzon/mantenimiento", "POST", {}, {"Authorization": token_admin})
        self.comprueba("tras 10 intentos queda «fallido» (se deja de reintentar)", self.fila(rid)["notion_estado"] == "fallido", self.fila(rid))
        Notion.modo = "ok"

        print("7. Topes globales")
        c = self.db()
        n = c.execute("SELECT COUNT(*) FROM buzon").fetchone()[0]
        for i in range(300 - n):
            c.execute("INSERT INTO buzon (id, tipo, mensaje, notion_estado, created, updated) VALUES (?, 'Otro', 'relleno de prueba', 'tope', strftime('%Y-%m-%d %H:%M:%fZ','now'), strftime('%Y-%m-%d %H:%M:%fZ','now'))", ("global%09d" % i,))
        c.commit()
        s, r = self.enviar(base)
        self.comprueba("tope global de 300 al día: 429", s == 429, (s, r))
        c.execute("UPDATE buzon SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-2 days') WHERE id LIKE 'global%'")
        c.commit()
        c.close()
        c = self.db()
        for i in range(100):
            c.execute("INSERT INTO buzon (id, tipo, mensaje, notion_estado, created, updated) VALUES (?, 'Otro', 'relleno de prueba', 'enviado', strftime('%Y-%m-%d %H:%M:%fZ','now'), strftime('%Y-%m-%d %H:%M:%fZ','now'))",
                      ("relleno%08d" % i,))
        c.commit()
        c.close()
        antes = len(Notion.paginas)
        s, r = self.enviar(base)
        f = self.fila(self.ultima())
        self.comprueba("el 101.º se guarda pero no va a Notion («tope»)", s in (200, 204) and f["notion_estado"] == "tope" and len(Notion.paginas) == antes, f)

        print("8. Borrado de capturas a los 90 días")
        s, r = self.enviar(dict(base, captura=("vieja.png", PNG, "image/png")))
        rid = self.ultima()
        nombre = self.fila(rid)["captura"]
        archivo = os.path.join(self.dir, "pb_data", "storage")
        c = self.db()
        c.execute("UPDATE buzon SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-91 days') WHERE id = ?", (rid,))
        c.execute("UPDATE buzon SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-89 days') WHERE id = (SELECT id FROM buzon WHERE captura != '' AND id != ? LIMIT 1)", (rid,))
        c.commit()
        c.close()
        s, r = peticion(self.url + "/api/mixmaster/buzon/mantenimiento", "POST", {}, {"Authorization": token_admin})
        f = self.fila(rid)
        quedan = [os.path.join(d, x) for d, _, xs in os.walk(archivo) for x in xs if x == nombre]
        self.comprueba("captura e IP borradas; la fila se queda", f and f["captura"] == "" and f["ip_hash"] == "" and f["mensaje"], f)
        self.comprueba("el archivo desaparece del disco", not quedan, quedan)
        c = self.db()
        n = c.execute("SELECT COUNT(*) FROM buzon WHERE captura != '' AND created > strftime('%Y-%m-%d %H:%M:%fZ','now','-90 days')").fetchone()[0]
        c.close()
        self.comprueba("las de menos de 90 días se quedan", n >= 1, n)

        print("9. «Deshacer» de la migración")
        self.parar()
        r = self.pb_cli("migrate", "down", "1")
        c = self.db()
        existe = c.execute("SELECT COUNT(*) FROM _collections WHERE name = 'buzon'").fetchone()[0]
        otras = c.execute("SELECT COUNT(*) FROM _collections WHERE name = 'archivos'").fetchone()[0]
        c.close()
        self.comprueba("la colección buzon se borra y archivos sigue", existe == 0 and otras == 1, (r.stdout, r.stderr))

        print()
        print("Resultado: %d bien, %d mal" % (self.ok, len(self.fallos)))
        if self.fallos:
            print("Fallan: " + "; ".join(self.fallos))
        return not self.fallos


if __name__ == "__main__":
    p = Prueba()
    try:
        bien = p.correr()
    finally:
        p.parar()
        p.notion.shutdown()
        shutil.rmtree(p.dir, ignore_errors=True)
    sys.exit(0 if bien else 1)
