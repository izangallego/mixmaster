"""Prueba del formulario «Sugerencias y errores» de la app, sin internet ni servidor real.

Arranca un PocketBase FALSO en este proceso (apunta lo que le llega y responde lo que se le pida)
y la app (app/servidor.py) copiada a una carpeta temporal, apuntando a ese servidor falso.
Comprueba POST /api/buzon: con y sin cuenta, captura, registro, contacto, validaciones,
respuestas 400/429 del servidor, sin conexión (borrador) y reenvío del borrador.

Uso:  python3 docs/buzon-app/prueba_buzon_app.py
(Necesita: fastapi, uvicorn, python-multipart.)
"""
import email.parser
import email.policy
import http.server
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PNG = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
       b"\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82")


def libre():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


# ------------------------------------------------------------------ PocketBase falso
class PB:
    recibidos = []          # [{"auth": ..., "campos": {...}, "archivos": {...}}]
    modo = "ok"             # ok | 400 | 429 | 500 | 401_con_token
    lento = 0.0


class ServidorPB(http.server.ThreadingHTTPServer):
    def handle_error(self, *a):  # la app corta la petición lenta a los 25 s: no es un fallo de la prueba
        pass


class Manejador(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def responder(self, codigo, datos):
        cuerpo = json.dumps(datos).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def do_POST(self):
        largo = int(self.headers.get("Content-Length", 0))
        cuerpo = self.rfile.read(largo)
        if self.path != "/api/collections/buzon/records":
            return self.responder(404, {"message": "no"})
        auth = self.headers.get("Authorization")
        if PB.modo == "401_con_token" and auth:
            return self.responder(401, {"message": "The request requires valid record authorization token."})
        if PB.modo == "400":
            return self.responder(400, {"message": "Failed to create record.", "data": {"mensaje": {"message": "Must be at least 10 character(s)."}}})
        if PB.modo == "429":
            return self.responder(429, {"message": "Has mandado muchos envíos seguidos. Prueba dentro de un rato."})
        if PB.modo == "404":
            return self.responder(404, {"message": "The requested resource wasn't found."})
        if PB.modo == "500":
            return self.responder(500, {"message": "Algo ha fallado."})
        time.sleep(PB.lento)
        tipo = self.headers.get("Content-Type", "")
        msg = email.parser.BytesParser(policy=email.policy.HTTP).parsebytes(
            b"Content-Type: " + tipo.encode() + b"\r\n\r\n" + cuerpo)
        campos, archivos = {}, {}
        for parte in msg.iter_parts():
            nombre = parte.get_param("name", header="content-disposition")
            if parte.get_filename():
                archivos[nombre] = {"nombre": parte.get_filename(), "tipo": parte.get_content_type(),
                                    "datos": parte.get_payload(decode=True)}
            else:
                campos[nombre] = parte.get_payload(decode=True).decode("utf-8")
        PB.recibidos.append({"auth": auth, "campos": campos, "archivos": archivos})
        self.responder(200, {"id": uuid.uuid4().hex[:15], **campos})


# ------------------------------------------------------------------ utilidades
def pedir(url, metodo="GET", campos=None, archivo=None, timeout=60):
    """Petición multipart sencilla a la app."""
    datos, cab = None, {}
    if campos is not None:
        limite = uuid.uuid4().hex
        partes = [f'--{limite}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in campos.items()]
        if archivo:
            nombre, contenido = archivo
            partes.append(f'--{limite}\r\nContent-Disposition: form-data; name="captura"; filename="{nombre}"\r\n'
                          f"Content-Type: application/octet-stream\r\n\r\n".encode() + contenido + b"\r\n")
        partes.append(f"--{limite}--\r\n".encode())
        datos = b"".join(partes)
        cab["Content-Type"] = f"multipart/form-data; boundary={limite}"
    req = urllib.request.Request(url, data=datos, method=metodo, headers=cab)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as ex:
        return ex.code, json.loads(ex.read() or b"{}")


BIEN, MAL = [], []


def comprobar(nombre, condicion, detalle=""):
    (BIEN if condicion else MAL).append(nombre)
    print(("  ✔ " if condicion else "  ✘ ") + nombre + ("" if condicion else f"  → {detalle}"))


def main():
    # 1. PocketBase falso
    pb_puerto = libre()
    pb = ServidorPB(("127.0.0.1", pb_puerto), Manejador)
    threading.Thread(target=pb.serve_forever, daemon=True).start()

    # 2. La app en una carpeta temporal (en modo desarrollo guarda sus datos junto al código)
    tmp = tempfile.mkdtemp(prefix="buzon-app-")
    app_dir = os.path.join(tmp, "app")
    shutil.copytree(os.path.join(REPO, "app"), app_dir, ignore=shutil.ignore_patterns("__pycache__", "config.json", "nube*.json", "buzon_borrador*"))
    os.makedirs(os.path.join(tmp, "scripts"), exist_ok=True)
    musica = os.path.join(tmp, "musica")
    os.makedirs(musica)
    casa = os.path.expanduser("~")
    with open(os.path.join(app_dir, "error.log"), "w", encoding="utf-8") as f:
        f.write(f'Traceback: File "{casa}/MixMaster/app/escritorio.py", line 1\nRuntimeError: prueba\n'
                'File "C:\\\\Users\\\\' + os.path.basename(casa).upper() + '\\\\Music\\\\x.wav"\n')
    puerto = libre()
    env = dict(os.environ, MIXMASTER_NUBE=f"http://127.0.0.1:{pb_puerto}", MIXMASTER_SIN_NUBE="1",
               MIXMASTER_RAIZ=musica, MIXMASTER_PUERTO=str(puerto))
    proc = subprocess.Popen([sys.executable, os.path.join(app_dir, "servidor.py"), "--sin-navegador"], env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    base = f"http://127.0.0.1:{puerto}"
    for _ in range(100):
        try:
            urllib.request.urlopen(base + "/api/estado", timeout=1)
            break
        except Exception:
            time.sleep(0.1)
    else:
        print(proc.stderr.read().decode())
        raise SystemExit("La app no arrancó")
    borrador = os.path.join(app_dir, "buzon_borrador.json")
    try:
        print("GET /api/buzon")
        c, d = pedir(base + "/api/buzon")
        comprobar("responde con versión y sistema", c == 200 and d.get("version") and d.get("sistema"), d)
        comprobar("registro con el error al arrancar", "RuntimeError: prueba" in d.get("registro", ""), d.get("registro"))
        comprobar("registro sin la carpeta personal (se cambia por ~)", casa not in d.get("registro", "") and "~/MixMaster" in d.get("registro", ""), d.get("registro"))
        comprobar("registro sin rutas de Windows con el usuario (con \\\\ y en mayúsculas)", os.path.basename(casa).upper() not in d.get("registro", "") and "~" in d.get("registro", "").split("Music")[0][-6:], d.get("registro"))
        comprobar("sin cuenta: sin email y sin borrador", d.get("email") == "" and d.get("con_cuenta") is False and d.get("borrador") is None, d)

        print("Envío sin cuenta, con captura, registro y contacto")
        PB.recibidos.clear()
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Error", "mensaje": "Al exportar se cierra la app, ñandú €", "registro": "1",
                                                     "contacto": "persona@ejemplo.com"}, ("x.png", PNG))
        r = PB.recibidos[-1] if PB.recibidos else {}
        comprobar("la app responde ok", c == 200 and d.get("ok"), (c, d))
        comprobar("llega al servidor sin sesión", len(PB.recibidos) == 1 and r.get("auth") is None, r.get("auth"))
        cp = r.get("campos", {})
        comprobar("campos tipo y mensaje (con acentos y €)", cp.get("tipo") == "Error" and cp.get("mensaje") == "Al exportar se cierra la app, ñandú €", cp)
        comprobar("la app añade versión y sistema", cp.get("version") and cp.get("sistema"), cp)
        comprobar("registro incluido", "RuntimeError: prueba" in cp.get("registro", ""), cp.get("registro"))
        comprobar("contacto incluido", cp.get("contacto") == "persona@ejemplo.com", cp)
        a = r.get("archivos", {}).get("captura", {})
        comprobar("captura como archivo PNG con su tipo", a.get("datos") == PNG and a.get("tipo") == "image/png" and a.get("nombre") == "captura.png", a)
        comprobar("solo campos esperados", set(cp) <= {"tipo", "mensaje", "version", "sistema", "registro", "contacto"}, set(cp))

        print("Envío mínimo (sin registro, sin contacto, sin captura)")
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Sugerencia", "mensaje": "Un modo claro estaría bien"})
        cp = PB.recibidos[-1]["campos"]
        comprobar("ok sin campos opcionales", c == 200 and "registro" not in cp and "contacto" not in cp and not PB.recibidos[-1]["archivos"], cp)

        print("Envío con cuenta")
        with open(os.path.join(app_dir, "nube.json"), "w", encoding="utf-8") as f:
            json.dump({"token": "token-de-prueba", "usuario": {"id": "u1", "email": "cuenta@ejemplo.com"}}, f)
        c, d = pedir(base + "/api/buzon")
        comprobar("GET con cuenta: email relleno", d.get("email") == "cuenta@ejemplo.com" and d.get("con_cuenta") is True, d)
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Otro", "mensaje": "Mensaje con cuenta iniciada"})
        comprobar("con cuenta: va con la sesión", c == 200 and PB.recibidos[-1]["auth"] == "token-de-prueba", PB.recibidos[-1]["auth"])
        PB.modo = "401_con_token"
        n = len(PB.recibidos)
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Otro", "mensaje": "Sesión caducada pero se manda"})
        comprobar("sesión caducada: se manda igual sin cuenta", c == 200 and len(PB.recibidos) == n + 1 and PB.recibidos[-1]["auth"] is None, (c, d))
        PB.modo = "ok"
        os.remove(os.path.join(app_dir, "nube.json"))

        print("Validaciones en la app (no llegan al servidor)")
        n = len(PB.recibidos)
        casos = [
            ("texto corto", {"tipo": "Error", "mensaje": "corto"}, None),
            ("texto largo", {"tipo": "Error", "mensaje": "x" * 3001}, None),
            ("tipo raro", {"tipo": "Spam", "mensaje": "Mensaje suficientemente largo"}, None),
            ("email malo", {"tipo": "Error", "mensaje": "Mensaje suficientemente largo", "contacto": "no-es-email"}, None),
            ("captura que no es imagen", {"tipo": "Error", "mensaje": "Mensaje suficientemente largo"}, ("a.png", b"hola que tal")),
            ("captura de más de 3 MB", {"tipo": "Error", "mensaje": "Mensaje suficientemente largo"}, ("a.png", PNG + b"0" * (3 * 1024 * 1024))),
        ]
        for nombre, campos, archivo in casos:
            c, d = pedir(base + "/api/buzon", "POST", campos, archivo)
            comprobar(f"{nombre} → 400 con mensaje", c == 400 and d.get("error"), (c, d))
        comprobar("ninguno llega al servidor", len(PB.recibidos) == n, len(PB.recibidos) - n)
        comprobar("ninguno deja borrador", not os.path.exists(borrador))

        print("Respuestas del servidor")
        PB.modo = "429"
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Error", "mensaje": "Mensaje suficientemente largo"})
        comprobar("límite → 429 con el mensaje del servidor", c == 429 and "muchos envíos" in d.get("error", ""), (c, d))
        PB.modo = "400"
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Error", "mensaje": "Mensaje suficientemente largo"})
        comprobar("campo rechazado → 400 con mensaje en español", c == 400 and d.get("error") == "El texto tiene que tener entre 10 y 3.000 caracteres.", (c, d))
        comprobar("sin borrador tras 400/429", not os.path.exists(borrador))

        print("Servidor caído (500) → borrador")
        PB.modo = "500"
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Error", "mensaje": "Esto no se tiene que perder", "contacto": "a@b.es", "registro": "1"}, ("x.png", PNG))
        comprobar("→ 502 con aviso de guardado", c == 502 and "guardado" in d.get("error", ""), (c, d))
        c, d = pedir(base + "/api/buzon")
        b = d.get("borrador") or {}
        comprobar("borrador con lo escrito", b.get("mensaje") == "Esto no se tiene que perder" and b.get("tipo") == "Error" and b.get("contacto") == "a@b.es" and b.get("registro") is True and b.get("con_captura") is True, b)
        with urllib.request.urlopen(base + "/api/buzon/borrador/captura") as r:
            comprobar("captura del borrador se puede ver", r.read() == PNG and r.headers["Content-Type"] == "image/png")

        print("Buzón aún no montado en el servidor (404) → borrador")
        PB.modo = "404"
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Error", "mensaje": "Servidor sin buzón todavía"})
        comprobar("→ 502 en español con aviso de guardado", c == 502 and "guardado" in d.get("error", ""), (c, d))
        comprobar("borrador del 404", ((pedir(base + "/api/buzon")[1].get("borrador")) or {}).get("mensaje") == "Servidor sin buzón todavía")

        print("Servidor que tarda más de 25 s → borrador (tarda medio minuto)")
        PB.modo, PB.lento = "ok", 27
        t0 = time.time()
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Error", "mensaje": "Servidor muy lento hoy"})
        comprobar("→ 502 con aviso de guardado (corta a los ~25 s)", c == 502 and "guardado" in d.get("error", "") and time.time() - t0 < 30, (c, d, time.time() - t0))
        comprobar("borrador del envío lento", ((pedir(base + "/api/buzon")[1].get("borrador")) or {}).get("mensaje") == "Servidor muy lento hoy")
        PB.lento = 0
        time.sleep(2.5)  # que el servidor falso acabe de contestar la petición anterior

        print("Sin internet (servidor apagado) → borrador")
        PB.modo = "ok"
        pb.shutdown()
        pb.server_close()
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Sugerencia", "mensaje": "Sin conexión a internet"})
        comprobar("→ 502 con aviso de guardado", c == 502 and "guardado" in d.get("error", ""), (c, d))
        c, d = pedir(base + "/api/buzon")
        comprobar("borrador sustituido por el último", (d.get("borrador") or {}).get("mensaje") == "Sin conexión a internet" and not d["borrador"]["con_captura"], d.get("borrador"))

        print("Vuelve la conexión: reenviar con la captura del borrador")
        pb = ServidorPB(("127.0.0.1", pb_puerto), Manejador)
        threading.Thread(target=pb.serve_forever, daemon=True).start()
        pedir(base + "/api/buzon", "POST", {"tipo": "Error", "mensaje": "Esto no se tiene que perder"}, ("x.png", PNG))  # deja todo enviado
        PB.modo = "500"
        pedir(base + "/api/buzon", "POST", {"tipo": "Error", "mensaje": "Con captura guardada"}, ("x.png", PNG))
        PB.modo = "ok"
        n = len(PB.recibidos)
        c, d = pedir(base + "/api/buzon", "POST", {"tipo": "Error", "mensaje": "Con captura guardada", "usar_borrador": "1"})
        r = PB.recibidos[-1]
        comprobar("reenvío ok con la captura guardada", c == 200 and len(PB.recibidos) == n + 1 and r["archivos"].get("captura", {}).get("datos") == PNG, (c, d))
        comprobar("borrador borrado tras enviar", not os.path.exists(borrador) and not os.path.exists(os.path.join(app_dir, "buzon_borrador.img")))
        c, d = pedir(base + "/api/buzon/borrador", "DELETE")
        comprobar("descartar borrador sin borrador no falla", c == 200)
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        pb.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{len(BIEN)} bien, {len(MAL)} mal")
    sys.exit(1 if MAL else 0)


if __name__ == "__main__":
    main()
