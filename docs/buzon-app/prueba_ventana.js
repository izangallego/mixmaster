// Prueba de la ventana «Sugerencias y errores» en un navegador (Chromium con Playwright), sin internet.
// Arranca un PocketBase FALSO y la app (copiada a una carpeta temporal) y hace lo que haría un usuario.
// Uso:  node docs/buzon-app/prueba_ventana.js        (guarda capturas en docs/buzon-app/)
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const REPO = path.resolve(__dirname, "..", "..");
const AQUI = __dirname;
const pb = { modo: "ok", recibidos: [] };
let bien = 0, mal = 0;
const comprobar = (nombre, ok, detalle = "") => {
  ok ? bien++ : mal++;
  console.log((ok ? "  ✔ " : "  ✘ ") + nombre + (ok ? "" : `  → ${JSON.stringify(detalle)}`));
};

function servidorFalso() {
  return http.createServer((req, res) => {
    const trozos = [];
    req.on("data", c => trozos.push(c));
    req.on("end", () => {
      const cuerpo = Buffer.concat(trozos);
      if (req.method !== "POST" || req.url !== "/api/collections/buzon/records") { res.writeHead(404, { "Content-Type": "application/json" }); return res.end("{}"); }
      if (pb.modo === "500") { res.writeHead(500, { "Content-Type": "application/json" }); return res.end('{"message":"caído"}'); }
      if (pb.modo === "429") { res.writeHead(429, { "Content-Type": "application/json" }); return res.end('{"message":"Has mandado muchos envíos seguidos. Prueba dentro de un rato."}'); }
      // multipart sencillo: campos de texto y la captura
      const limite = (req.headers["content-type"].match(/boundary=(.+)$/) || [])[1];
      const campos = {}, archivos = {};
      for (const parte of cuerpo.toString("latin1").split("--" + limite)) {
        const m = parte.match(/name="([^"]+)"(?:; filename="([^"]+)")?[\s\S]*?\r\n\r\n([\s\S]*)\r\n$/);
        if (!m) continue;
        if (m[2]) archivos[m[1]] = { nombre: m[2], datos: Buffer.from(m[3], "latin1"), tipo: (parte.match(/Content-Type: (\S+)/) || [])[1] };
        else campos[m[1]] = Buffer.from(m[3], "latin1").toString("utf8");
      }
      pb.recibidos.push({ auth: req.headers.authorization, campos, archivos });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"id":"abc"}');
    });
  });
}

const libre = () => new Promise(ok => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
const esperar = ms => new Promise(ok => setTimeout(ok, ms));

// medidas de un JPG (ancho y alto) leyendo su cabecera
function medidasJpg(b) {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    const marca = b[i + 1], largo = b.readUInt16BE(i + 2);
    if (marca >= 0xc0 && marca <= 0xc3) return { alto: b.readUInt16BE(i + 5), ancho: b.readUInt16BE(i + 7) };
    i += 2 + largo;
  }
  return null;
}

(async () => {
  const puertoPB = await libre(), puerto = await libre();
  const falso = servidorFalso().listen(puertoPB, "127.0.0.1");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "buzon-ventana-"));
  fs.cpSync(path.join(REPO, "app"), path.join(tmp, "app"), { recursive: true, filter: f => !/__pycache__|config\.json|nube.*\.json|buzon_borrador/.test(f) });
  fs.mkdirSync(path.join(tmp, "scripts"));
  fs.mkdirSync(path.join(tmp, "musica", "Mix"), { recursive: true });
  const app = spawn("python3", [path.join(tmp, "app", "servidor.py"), "--sin-navegador"], {
    env: { ...process.env, MIXMASTER_NUBE: `http://127.0.0.1:${puertoPB}`, MIXMASTER_SIN_NUBE: "1", MIXMASTER_RAIZ: path.join(tmp, "musica"), MIXMASTER_PUERTO: String(puerto) },
    stdio: "ignore",
  });
  const base = `http://127.0.0.1:${puerto}`;
  for (let i = 0; i < 100; i++) { try { await fetch(base + "/api/estado"); break; } catch { await esperar(100); } }

  const navegador = await chromium.launch();
  const pagina = await navegador.newPage({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  const erroresJs = [];
  pagina.on("pageerror", e => erroresJs.push(e.message));
  try {
    await pagina.goto(base + "/#/temas");
    await pagina.waitForSelector(".buzon-boton");
    await pagina.screenshot({ path: path.join(AQUI, "menu-boton.png"), clip: { x: 0, y: 560, width: 260, height: 340 } });

    console.log("Abrir y cerrar");
    await pagina.click(".buzon-boton");
    await pagina.waitForSelector("#buzon:not([hidden])");
    await pagina.waitForFunction(() => document.querySelector("#buzon-extra").textContent.includes("versión"));
    comprobar("se abre desde el menú lateral", await pagina.isVisible("#buzon .buzon"));
    comprobar("muestra versión y sistema", /versión 0\.8\.0 · \S+/.test(await pagina.textContent("#buzon-extra")), await pagina.textContent("#buzon-extra"));
    comprobar("aviso con el nombre Sonvane", (await pagina.textContent(".buzon-nota")).includes("equipo de Sonvane"));
    comprobar("foco dentro de la ventana", await pagina.evaluate(() => document.querySelector("#buzon").contains(document.activeElement)));
    comprobar("registro desmarcado por defecto", !(await pagina.isChecked("#buzon-registro")));
    await pagina.screenshot({ path: path.join(AQUI, "ventana-vacia.png") });
    await pagina.keyboard.press("Escape");
    comprobar("Escape cierra", await pagina.isHidden("#buzon"));
    comprobar("el foco vuelve al botón", await pagina.evaluate(() => document.activeElement.classList.contains("buzon-boton")));

    console.log("Validación en la ventana");
    await pagina.click(".buzon-boton");
    await pagina.fill("#buzon-texto", "corto");
    comprobar("pista de mínimo 10", (await pagina.textContent("#buzon-pista")).includes("al menos 10"));
    await pagina.click("#buzon-enviar");
    comprobar("no envía con texto corto", pb.recibidos.length === 0 && (await pagina.textContent("#buzon-msg")).includes("entre 10"));
    await pagina.fill("#buzon-texto", "x".repeat(3500));
    comprobar("no deja escribir más de 3.000", (await pagina.inputValue("#buzon-texto")).length === 3000);
    comprobar("contador 3.000 / 3.000", (await pagina.textContent("#buzon-cuenta")) === "3.000 / 3.000", await pagina.textContent("#buzon-cuenta"));

    console.log("Envío completo con captura grande (se reduce)");
    await pagina.click('label:has(input[value="Error"])');
    await pagina.fill("#buzon-texto", "Al pulsar Masterizar con un WAV de 32 bits la app se queda pensando y no termina. ñ €");
    // imagen PNG de 3000×2000 dibujada en el propio navegador
    const png = await pagina.evaluate(async () => {
      const c = document.createElement("canvas"); c.width = 3000; c.height = 2000;
      const x = c.getContext("2d"); const g = x.createLinearGradient(0, 0, 3000, 2000);
      g.addColorStop(0, "#3D6BF0"); g.addColorStop(1, "#8B5CF6"); x.fillStyle = g; x.fillRect(0, 0, 3000, 2000);
      x.fillStyle = "#fff"; x.font = "bold 160px sans-serif"; x.fillText("Captura de prueba", 300, 1000);
      return c.toDataURL("image/png").split(",")[1];
    });
    await pagina.setInputFiles("#buzon-archivo", { name: "captura.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await pagina.waitForSelector("#buzon-captura:not([hidden])");
    comprobar("se ve la miniatura", await pagina.isVisible("#buzon-captura img"));
    await pagina.check("#buzon-registro");
    comprobar("al marcar el registro se puede ver qué se envía", await pagina.isVisible("#buzon-ver-registro"));
    await pagina.check("#buzon-escribirme");
    comprobar("al marcar «Podéis escribirme» sale el email", await pagina.isVisible("#buzon-email"));
    await pagina.fill("#buzon-email", "no-es-email");
    await pagina.click("#buzon-enviar");
    comprobar("no envía con email malo", pb.recibidos.length === 0 && (await pagina.getAttribute("#buzon-email", "aria-invalid")) === "true");
    await pagina.fill("#buzon-email", "persona@ejemplo.com");
    await pagina.screenshot({ path: path.join(AQUI, "ventana-rellena.png") });
    await pagina.click("#buzon-enviar");
    await pagina.waitForSelector("#buzon", { state: "hidden" });
    await pagina.waitForSelector("#aviso:not([hidden])");
    comprobar("aviso «¡Gracias!»", (await pagina.textContent("#aviso")).includes("Gracias"));
    await pagina.screenshot({ path: path.join(AQUI, "gracias.png") });
    const r = pb.recibidos[0] || { campos: {}, archivos: {} };
    comprobar("llega al servidor", pb.recibidos.length === 1);
    comprobar("campos correctos", r.campos.tipo === "Error" && r.campos.mensaje.endsWith("ñ €") && r.campos.contacto === "persona@ejemplo.com" && "registro" in r.campos && r.campos.version === "0.8.0", r.campos);
    const cap = r.archivos.captura;
    const med = cap && medidasJpg(cap.datos);
    comprobar("captura reducida a JPG de 1.920 px de ancho", cap && cap.tipo === "image/jpeg" && med && med.ancho === 1920 && med.alto === 1280, med);
    comprobar("captura de menos de 3 MB", cap && cap.datos.length < 3 * 1024 * 1024, cap && cap.datos.length);
    await pagina.click(".buzon-boton");
    comprobar("tras enviar, la ventana vuelve vacía", (await pagina.inputValue("#buzon-texto")) === "" && (await pagina.isHidden("#buzon-captura")));
    await pagina.keyboard.press("Escape");

    console.log("Sin conexión: se guarda el borrador");
    pb.modo = "500";
    await pagina.click(".buzon-boton");
    await pagina.fill("#buzon-texto", "Esto lo escribo sin internet y no se debe perder");
    await pagina.setInputFiles("#buzon-archivo", { name: "c.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await pagina.waitForSelector("#buzon-captura:not([hidden])");
    await pagina.click("#buzon-enviar");
    await pagina.waitForFunction(() => document.querySelector("#buzon-msg").classList.contains("ojo") && !document.querySelector("#buzon-enviar").disabled);
    comprobar("avisa de que se ha guardado", (await pagina.textContent("#buzon-msg")).includes("guardado"));
    comprobar("la ventana sigue abierta con lo escrito", await pagina.isVisible("#buzon .buzon") && (await pagina.inputValue("#buzon-texto")).includes("sin internet"));
    await pagina.screenshot({ path: path.join(AQUI, "sin-conexion.png") });

    console.log("Al volver a abrir la app, el borrador sigue");
    await pagina.reload();
    await pagina.waitForSelector(".buzon-boton");
    await pagina.click(".buzon-boton");
    await pagina.waitForFunction(() => document.querySelector("#buzon-texto").value.length > 0);
    comprobar("texto recuperado", (await pagina.inputValue("#buzon-texto")).includes("sin internet"));
    comprobar("captura recuperada", await pagina.isVisible("#buzon-captura") && (await pagina.textContent("#buzon-captura-txt")).includes("Guardada"));
    comprobar("aviso de envío sin mandar", (await pagina.textContent("#buzon-msg")).includes("sin mandar"));
    await pagina.screenshot({ path: path.join(AQUI, "borrador.png") });
    pb.modo = "ok";
    await pagina.click("#buzon-enviar");
    await pagina.waitForSelector("#buzon", { state: "hidden" });
    const ult = pb.recibidos[pb.recibidos.length - 1];
    comprobar("se reenvía con la captura guardada", ult.campos.mensaje.includes("sin internet") && ult.archivos.captura && ult.archivos.captura.datos.length > 1000);
    const d = await (await fetch(base + "/api/buzon")).json();
    comprobar("borrador borrado tras enviar", d.borrador === null);

    console.log("Límite del servidor");
    pb.modo = "429";
    await pagina.click(".buzon-boton");
    await pagina.fill("#buzon-texto", "Otro mensaje más para probar el límite");
    await pagina.click("#buzon-enviar");
    await pagina.waitForFunction(() => document.querySelector("#buzon-msg").classList.contains("error"));
    comprobar("enseña el mensaje del servidor", (await pagina.textContent("#buzon-msg")).includes("muchos envíos"));
    await pagina.keyboard.press("Escape");
    pb.modo = "ok";

    console.log("Desde Ajustes y con cuenta");
    fs.writeFileSync(path.join(tmp, "app", "nube.json"), JSON.stringify({ token: "tok", usuario: { id: "u", email: "cuenta@ejemplo.com" } }));
    await pagina.goto(base + "/#/ajustes");
    await pagina.reload();
    await pagina.waitForSelector("[data-abrir-buzon]:not(.buzon-boton)");
    await pagina.screenshot({ path: path.join(AQUI, "ajustes.png"), fullPage: true });
    await pagina.click("button[data-abrir-buzon]:not(.buzon-boton)");
    await pagina.waitForFunction(() => document.querySelector("#buzon-email").value === "cuenta@ejemplo.com");
    comprobar("se abre desde Ajustes con el email de la cuenta", true);
    await pagina.fill("#buzon-texto", "Sugerencia mandada con la cuenta iniciada");
    await pagina.click("#buzon-enviar");
    await pagina.waitForSelector("#buzon", { state: "hidden" });
    comprobar("con cuenta va con la sesión y sin contacto si no se marca", pb.recibidos.at(-1).auth === "tok" && !("contacto" in pb.recibidos.at(-1).campos));

    console.log("Teclado");
    await pagina.click(".buzon-boton");
    for (let i = 0; i < 25; i++) await pagina.keyboard.press("Tab");
    comprobar("el tabulador no se sale de la ventana", await pagina.evaluate(() => document.querySelector("#buzon").contains(document.activeElement)));
    await pagina.keyboard.press("Escape");

    console.log("Ventana estrecha (900 px, el mínimo de la app)");
    await pagina.setViewportSize({ width: 900, height: 600 });
    await pagina.click(".buzon-boton");
    const cabe = await pagina.evaluate(() => { const r = document.querySelector("#buzon .buzon").getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight; });
    comprobar("la ventana cabe (con barra de desplazamiento si hace falta)", cabe);
    await pagina.screenshot({ path: path.join(AQUI, "ventana-900.png") });
    comprobar("sin errores de JavaScript", erroresJs.length === 0, erroresJs);
  } finally {
    await navegador.close();
    app.kill();
    falso.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\n${bien} bien, ${mal} mal`);
  process.exit(mal ? 1 : 0);
})();
