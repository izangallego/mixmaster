// Sonvane — ventana «Sugerencias y errores» (buzón). Sin dependencias.
// Se abre con el botón del pie del menú lateral o con cualquier elemento con data-abrir-buzon (p. ej. en Ajustes).
// Con data-abrir-buzon="error" (botón «Informar de un error» y enlaces «Informar de este error») se abre ya como Error,
// con el registro de errores marcado y, si el elemento lleva data-contexto, ese texto al principio del mensaje.
// Manda el envío al servidor local (POST /api/buzon), que lo reenvía al servidor de cuentas.
"use strict";

(() => {
  const MIN = 10, MAX = 3000, MAX_CAPTURA = 3 * 1024 * 1024, ANCHO_MAX = 1920, ALTO_MAX = 8000;
  const TIPOS_IMAGEN = ["image/png", "image/jpeg", "image/webp"];
  const q = s => document.querySelector(s);
  const escapar = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const miles = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");  // 3.000 (toLocaleString da «3000»)

  // captura: { blob, url, deBorrador } o null
  // auto: texto que puso la app sola (qué falló); si sigue igual, no cuenta como escrito por el usuario
  const B = { abierta: false, enviando: false, captura: null, datos: null, volverA: null, auto: "" };

  function montar() {
    const velo = document.createElement("div");
    velo.id = "buzon";
    velo.className = "buzon-velo";
    velo.hidden = true;
    velo.innerHTML = `
      <form class="buzon" role="dialog" aria-modal="true" aria-labelledby="buzon-titulo" novalidate>
        <div class="buzon-cab">
          <h2 id="buzon-titulo">Sugerencias y errores</h2>
          <button type="button" class="buzon-cerrar" data-cerrar aria-label="Cerrar">✕</button>
        </div>
        <p class="buzon-nota">Lo leerá el equipo de Sonvane. No pongas contraseñas ni datos personales en el texto ni en la captura.</p>
        <div id="buzon-msg" class="buzon-msg" role="status" aria-live="polite" hidden></div>

        <fieldset class="buzon-tipos">
          <legend>¿Qué nos cuentas?</legend>
          <div class="buzon-seg">
            <label><input type="radio" name="tipo" value="Error"><span>Error</span></label>
            <label><input type="radio" name="tipo" value="Sugerencia" checked><span>Sugerencia</span></label>
            <label><input type="radio" name="tipo" value="Otro"><span>Otro</span></label>
          </div>
        </fieldset>

        <label class="buzon-campo">Cuéntanoslo
          <textarea id="buzon-texto" name="mensaje" maxlength="${MAX}" rows="6"
            placeholder="Qué ha pasado o qué te gustaría. Si es un error: qué estabas haciendo y qué esperabas que pasara."></textarea>
          <span class="buzon-contador"><span id="buzon-pista"></span><span id="buzon-cuenta" class="mono">0 / ${miles(MAX)}</span></span>
        </label>

        <div class="buzon-campo">
          <span>Captura (opcional)</span>
          <div id="buzon-zona" class="buzon-zona" tabindex="0" role="button" aria-label="Añadir imagen: pulsa, arrastra o pega una captura">
            <input id="buzon-archivo" type="file" accept="image/png,image/jpeg,image/webp" hidden>
            <span><b>Añadir imagen</b> · arrástrala aquí o pégala con Ctrl+V</span>
            <small>PNG, JPG o WEBP. Se reduce antes de enviarla.</small>
          </div>
          <div id="buzon-captura" class="buzon-captura" hidden>
            <img alt="Captura que se enviará">
            <span><b id="buzon-captura-txt"></b><button type="button" class="buzon-quitar" id="buzon-quitar">Quitar</button></span>
          </div>
        </div>

        <label class="buzon-casilla"><input type="checkbox" id="buzon-registro"> Adjuntar el registro de errores</label>
        <details class="buzon-ver" id="buzon-ver-registro" hidden>
          <summary>Ver qué se envía</summary>
          <pre class="log" id="buzon-registro-txt"></pre>
        </details>

        <label class="buzon-casilla"><input type="checkbox" id="buzon-escribirme"> Podéis escribirme</label>
        <label class="buzon-campo" id="buzon-email-campo" hidden>Tu email
          <input type="email" id="buzon-email" autocomplete="email" placeholder="tu@email.com">
        </label>

        <p class="buzon-extra" id="buzon-extra">Se enviará también: versión y sistema.</p>

        <div class="buzon-pie">
          <button type="button" data-cerrar>Cancelar</button>
          <button type="submit" class="primario" id="buzon-enviar">Enviar</button>
        </div>
      </form>`;
    document.body.appendChild(velo);

    const form = velo.querySelector("form");
    velo.addEventListener("mousedown", e => { if (e.target === velo) cerrar(); });
    velo.querySelectorAll("[data-cerrar]").forEach(b => (b.onclick = cerrar));
    form.addEventListener("submit", e => { e.preventDefault(); enviar(); });
    q("#buzon-texto").addEventListener("input", contar);
    velo.querySelectorAll("input[name=tipo]").forEach(r => r.addEventListener("change", ponerTitulo));
    q("#buzon-registro").onchange = () => (q("#buzon-ver-registro").hidden = !q("#buzon-registro").checked);
    q("#buzon-escribirme").onchange = () => {
      const si = q("#buzon-escribirme").checked;
      q("#buzon-email-campo").hidden = !si;
      if (si) q("#buzon-email").focus();
    };
    q("#buzon-email").addEventListener("input", () => q("#buzon-email").removeAttribute("aria-invalid"));

    const zona = q("#buzon-zona"), archivo = q("#buzon-archivo");
    zona.onclick = () => archivo.click();
    zona.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); archivo.click(); } };
    archivo.onchange = () => { if (archivo.files[0]) ponerCaptura(archivo.files[0]); archivo.value = ""; };
    zona.ondragover = e => { e.preventDefault(); zona.classList.add("encima"); };
    zona.ondragleave = () => zona.classList.remove("encima");
    zona.ondrop = e => {
      e.preventDefault(); zona.classList.remove("encima");
      const f = [...(e.dataTransfer?.files || [])].find(f => f.type.startsWith("image/"));
      if (f) ponerCaptura(f); else mensaje("Eso no es una imagen.", "error");
    };
    q("#buzon-quitar").onclick = () => { quitarCaptura(); zona.focus(); };
    velo.addEventListener("paste", e => {
      const it = [...(e.clipboardData?.items || [])].find(i => i.kind === "file" && i.type.startsWith("image/"));
      if (it) { e.preventDefault(); ponerCaptura(it.getAsFile()); }
    });
    velo.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); cerrar(); }
      if (e.key === "Tab") atraparFoco(e, form);
    });
  }

  function atraparFoco(e, caja) {
    const f = [...caja.querySelectorAll("button, input, textarea, summary, [tabindex='0']")]
      .filter(el => !el.disabled && el.offsetParent !== null && !(el.type === "radio" && !el.checked));
    if (!f.length) return;
    const primero = f[0], ultimo = f[f.length - 1];
    if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
  }

  function mensaje(texto, tipo = "info", html = false) {
    const m = q("#buzon-msg");
    if (!texto) { m.hidden = true; m.innerHTML = ""; return; }
    m.className = "buzon-msg " + tipo;
    m.innerHTML = html ? texto : escapar(texto);
    m.hidden = false;
  }

  function contar() {
    const n = q("#buzon-texto").value.trim().length;
    q("#buzon-cuenta").textContent = `${miles(n)} / ${miles(MAX)}`;
    q("#buzon-pista").textContent = n > 0 && n < MIN ? `Escribe al menos ${MIN} caracteres` : "";
    q("#buzon-texto").removeAttribute("aria-invalid");
  }

  // Reduce la imagen (ancho máx. 1.920 px) y la pasa a JPG: pesa poco y se quitan los datos ocultos de la foto.
  async function reducir(archivo) {
    const url = URL.createObjectURL(archivo);
    try {
      const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
      const escala = Math.min(1, ANCHO_MAX / img.naturalWidth, ALTO_MAX / img.naturalHeight);  // también capturas muy largas
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * escala));
      c.height = Math.max(1, Math.round(img.naturalHeight * escala));
      const ctx = c.getContext("2d");
      // fondo para las partes transparentes de un PNG (el JPG no tiene transparencia)
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--fondo-grafica").trim() || "white";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      for (const calidad of [0.85, 0.7, 0.55, 0.4]) {
        const blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", calidad));
        if (blob && blob.size <= MAX_CAPTURA) return blob;
      }
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function ponerCaptura(archivo) {
    if (!TIPOS_IMAGEN.includes(archivo.type)) return mensaje("La captura tiene que ser una imagen PNG, JPG o WEBP.", "error");
    let blob;
    try { blob = await reducir(archivo); } catch { blob = null; }
    if (!blob) return mensaje("No se ha podido leer la imagen. Prueba con otra.", "error");
    quitarCaptura();
    B.captura = { blob, url: URL.createObjectURL(blob), deBorrador: false };
    pintarCaptura(`${(blob.size / 1024).toFixed(0)} KB`);
    mensaje("");
  }

  function pintarCaptura(texto) {
    q("#buzon-captura img").src = B.captura.url;
    q("#buzon-captura-txt").textContent = texto;
    q("#buzon-captura").hidden = false;
    q("#buzon-zona").hidden = true;
  }

  function quitarCaptura() {
    if (B.captura && !B.captura.deBorrador) URL.revokeObjectURL(B.captura.url);
    B.captura = null;
    q("#buzon-captura").hidden = true;
    q("#buzon-zona").hidden = false;
  }

  function vaciar() {
    q("#buzon form").reset();
    B.auto = "";
    B.deBorrador = false;
    ponerTitulo();
    quitarCaptura();
    q("#buzon-ver-registro").hidden = true;
    q("#buzon-email-campo").hidden = true;
    q("#buzon-ver-registro").open = false;
    mensaje("");
    contar();
  }

  // op: { tipo: "Error", registro: true, contexto: "Ha fallado la separación de «…»." } (todo opcional)
  async function abrir(op = {}) {
    if (!q("#buzon")) montar();
    B.op = op;  // cómo se abrió esta vez (lo usa «Descartarlo»)
    const velo = q("#buzon");
    if (!B.abierta) B.volverA = document.activeElement;
    B.abierta = true;
    velo.hidden = false;
    const t = q("#buzon-texto");
    // lo que no escribió el usuario (vacío o solo el texto automático) se vuelve a preparar según cómo se abre
    if (!t.value.trim() || t.value === B.auto) {
      t.value = "";
      B.auto = "";
      B.deBorrador = false;
      mensaje("");
      if (!op.tipo) aplicar({ tipo: "Sugerencia", registro: false });
      contar();
    }
    if (B.deBorrador) ponerTitulo();  // el envío sin mandar sigue en pantalla: se respeta su tipo y registro
    else aplicar(op);
    (op.tipo === "Error" ? t : q("#buzon input[name=tipo]:checked")).focus();
    let d = null;
    try {
      const r = await fetch("/api/buzon");
      if (r.ok) d = await r.json();
    } catch { d = null; }
    B.datos = d;
    if (!d) { q("#buzon-extra").textContent = "Se enviará también: versión y sistema."; ponerContexto(op.contexto); return; }
    q("#buzon-extra").innerHTML = `Se enviará también: versión <span class="mono">${escapar(d.version)}</span> · ${escapar(d.sistema)}`;
    q("#buzon-registro-txt").textContent = d.registro || "No hay errores apuntados en esta sesión (se enviará vacío).";
    if (d.email && !q("#buzon-email").value) q("#buzon-email").value = d.email;
    const b = d.borrador;
    const conBorrador = !!(b && !q("#buzon-texto").value.trim());
    if (conBorrador) {
      B.deBorrador = true;
      const radio = q(`#buzon input[name=tipo][value="${b.tipo}"]`);
      if (radio) radio.checked = true;
      q("#buzon-texto").value = b.mensaje || "";
      q("#buzon-registro").checked = !!b.registro;
      q("#buzon-ver-registro").hidden = !b.registro;
      if (b.contacto) { q("#buzon-escribirme").checked = true; q("#buzon-email-campo").hidden = false; q("#buzon-email").value = b.contacto; }
      if (b.con_captura) {
        quitarCaptura();
        B.captura = { blob: null, url: "/api/buzon/borrador/captura?t=" + Date.now(), deBorrador: true };
        pintarCaptura("Guardada en este ordenador");
      }
      contar();
      const cuando = b.guardado ? new Date(b.guardado * 1000).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
      mensaje(`Tienes un envío sin mandar${cuando ? " del " + escapar(cuando) : ""}. Revísalo y pulsa Enviar${op.tipo === "Error" && b.tipo !== "Error" ? ", o descártalo para informar del error" : ""}. <button type="button" class="buzon-quitar" id="buzon-descartar">Descartarlo</button>`, "ojo", true);
      q("#buzon-descartar").onclick = async () => {
        await fetch("/api/buzon/borrador", { method: "DELETE" }).catch(() => {});
        vaciar();
        if (B.datos?.email) q("#buzon-email").value = B.datos.email;
        aplicar(B.op || {});
        ponerContexto(B.op?.contexto);
        q("#buzon-texto").focus();
      };
    }
    // un envío sin mandar se respeta tal cual (tipo y registro los eligió el usuario)
    if (B.deBorrador) ponerTitulo();
    else { aplicar(op); ponerContexto(op.contexto); }
  }

  // Marca el tipo y el registro pedidos (si se piden) y pone el título que toca.
  function aplicar(op) {
    if (op.tipo) {
      const radio = q(`#buzon input[name=tipo][value="${op.tipo}"]`);
      if (radio) radio.checked = true;
    }
    if (op.registro !== undefined) {
      q("#buzon-registro").checked = !!op.registro;
      q("#buzon-ver-registro").hidden = !op.registro;
    }
    ponerTitulo();
  }

  function ponerTitulo() {
    const error = q("#buzon input[name=tipo]:checked")?.value === "Error";
    q("#buzon-titulo").textContent = error ? "Informar de un error" : "Sugerencias y errores";
  }

  // Qué falló, al principio del mensaje, para que solo haga falta añadir qué se estaba haciendo.
  // Si ya hay algo escrito (o se ha recuperado un envío sin mandar) no se toca.
  function ponerContexto(contexto) {
    const t = q("#buzon-texto");
    if (!contexto || t.value.trim()) return;
    t.value = String(contexto).slice(0, MAX - 200) + "\n\n";
    B.auto = t.value;
    contar();
    if (document.activeElement === t) t.setSelectionRange(t.value.length, t.value.length);
  }

  function cerrar() {
    if (B.enviando) return;  // que no se cierre a mitad de envío
    q("#buzon").hidden = true;
    B.abierta = false;
    // si el botón que lo abrió ya no se ve (aviso cerrado, trabajo repintado), el foco va al botón del menú
    const volver = B.volverA && B.volverA.isConnected && B.volverA.offsetParent !== null ? B.volverA : q(".buzon-boton-error");
    volver?.focus();
  }

  async function enviar() {
    if (B.enviando) return;
    const texto = q("#buzon-texto").value.trim();
    if (B.auto && texto === B.auto.trim()) {
      q("#buzon-texto").setAttribute("aria-invalid", "true");
      q("#buzon-texto").focus();
      return mensaje("Añade qué estabas haciendo cuando falló: así podremos arreglarlo.", "error");
    }
    if (texto.length < MIN || texto.length > MAX) {
      q("#buzon-texto").setAttribute("aria-invalid", "true");
      q("#buzon-texto").focus();
      return mensaje(`El texto tiene que tener entre ${MIN} y ${miles(MAX)} caracteres.`, "error");
    }
    const escribirme = q("#buzon-escribirme").checked;
    const email = q("#buzon-email").value.trim();
    if (escribirme && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      q("#buzon-email").setAttribute("aria-invalid", "true");
      q("#buzon-email").focus();
      return mensaje("Pon un email válido o desmarca «Podéis escribirme».", "error");
    }
    const fd = new FormData();
    fd.append("tipo", q("#buzon input[name=tipo]:checked").value);
    fd.append("mensaje", texto);
    if (q("#buzon-registro").checked) fd.append("registro", "1");
    if (escribirme) fd.append("contacto", email);
    if (B.captura?.blob) fd.append("captura", B.captura.blob, "captura.jpg");
    else if (B.captura?.deBorrador) fd.append("usar_borrador", "1");

    const boton = q("#buzon-enviar");
    B.enviando = true;
    boton.disabled = true; boton.classList.add("cargando"); boton.textContent = "Enviando…";
    mensaje("Enviando… puede tardar unos segundos.", "info");
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), 120000);  // más que lo que puede tardar el servidor local (2 intentos de 25 s + subida lenta)
    try {
      const r = await fetch("/api/buzon", { method: "POST", body: fd, signal: corte.signal });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        B.enviando = false;
        vaciar();
        if (B.datos?.email) q("#buzon-email").value = B.datos.email;
        cerrar();
        if (typeof aviso === "function") aviso("¡Gracias! Lo hemos recibido.");
        return;
      }
      if (r.status === 502) mensaje(d.error || "No se ha podido enviar. Inténtalo más tarde.", "ojo");
      else mensaje(d.error || `No se ha podido enviar (error ${r.status}).`, "error");
    } catch {
      mensaje("No se ha podido enviar: la app no responde. Inténtalo más tarde (lo escrito sigue aquí).", "ojo");
    } finally {
      clearTimeout(reloj);
      B.enviando = false;
      boton.disabled = false; boton.classList.remove("cargando"); boton.textContent = "Enviar";
    }
  }

  document.addEventListener("click", e => {
    const el = e.target.closest("[data-abrir-buzon]");
    if (!el) return;
    e.preventDefault();
    if (el.dataset.abrirBuzon === "error") informarError(el.dataset.contexto);
    else abrir();
  });
  const informarError = contexto => abrir({ tipo: "Error", registro: true, contexto });
  window.abrirBuzon = abrir;
  window.informarError = informarError;
})();
