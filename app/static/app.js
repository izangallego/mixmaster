// MixMaster — interfaz (sin dependencias)
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const vista = $("#vista");
let ESTADO = null;

// ------------------------------------------------------------ utilidades

async function api(ruta, opciones = {}) {
  const r = await fetch(ruta, {
    headers: opciones.body ? { "Content-Type": "application/json" } : {},
    ...opciones,
    body: opciones.body ? JSON.stringify(opciones.body) : undefined,
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos.error || `Error ${r.status}`);
  return datos;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const archivoUrl = ruta => `/api/archivo?ruta=${encodeURIComponent(ruta)}`;
const fmt = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? "—" : Number(v).toFixed(d));
const fecha = t => new Date(t * 1000).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const duracion = s => (s == null ? "—" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const mb = b => `${(b / 1048576).toFixed(1)} MB`;

function aviso(texto, error = false) {
  const el = $("#aviso");
  el.textContent = texto;
  el.className = "aviso" + (error ? " error" : "");
  el.hidden = false;
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => (el.hidden = true), error ? 7000 : 3500);
}

function md(texto) {
  // Markdown mínimo para COMPARACION.md
  const lineas = texto.split("\n");
  let html = "", tabla = [], lista = [];
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>");
  const cerrar = () => {
    if (tabla.length) {
      const filas = tabla.filter(l => !/^\|[-|\s]+\|$/.test(l)).map(l => l.slice(1, -1).split("|").map(c => c.trim()));
      html += "<table><tr>" + filas[0].map((c, i) => `<th class="${i ? "n" : ""}">${inline(c)}</th>`).join("") + "</tr>" +
        filas.slice(1).map(f => "<tr>" + f.map((c, i) => `<td class="${i ? "n" : ""}">${inline(c)}</td>`).join("") + "</tr>").join("") + "</table>";
      tabla = [];
    }
    if (lista.length) { html += "<ul>" + lista.map(l => `<li>${inline(l)}</li>`).join("") + "</ul>"; lista = []; }
  };
  for (const l of lineas) {
    if (l.startsWith("|")) { tabla.push(l.trim()); continue; }
    if (l.startsWith("- ")) { lista.push(l.slice(2)); continue; }
    cerrar();
    if (l.startsWith("## ")) html += `<h2>${inline(l.slice(3))}</h2>`;
    else if (l.startsWith("# ")) html += `<h1>${inline(l.slice(2))}</h1>`;
    else if (l.trim()) html += `<p>${inline(l)}</p>`;
  }
  cerrar();
  return `<div class="md">${html}</div>`;
}

// ------------------------------------------------------------ rangos de trap

const RANGOS = {
  master: {
    lufs: { min: -8, max: -6, txt: "-8 a -6 LUFS" },
    true_peak: { max: -1, txt: "≤ -1 dBTP" },
    lra: { min: 3, max: 6, txt: "3–6 LU" },
  },
  mezcla: {
    lufs: { min: -18, max: -12, txt: "-18 a -12 LUFS" },
    pico: { min: -6, max: -3, txt: "-6 a -3 dBFS" },
    true_peak: { max: -1, txt: "≤ -1 dBTP (si no, lleva limitador)" },
  },
  pista: {},
};
const ROLES = { master: "Máster", mezcla: "Premaster", pista: "Pista / stem" };
const rolesElegidos = JSON.parse(localStorage.getItem("roles") || "{}");

function adivinarRol(nombre) {
  const n = nombre.toLowerCase();
  if (rolesElegidos[n]) return rolesElegidos[n];
  if (n.includes("master") && !n.includes("premaster")) return "master";
  if (/(mezcla|premaster|mix)/.test(n)) return "mezcla";
  return "pista";
}

function evalua(rol, k, v) {
  const r = RANGOS[rol]?.[k];
  if (!r || v == null) return ["", ""];
  const fuera = (r.min != null && v < r.min) || (r.max != null && v > r.max);
  return [fuera ? "mal" : "ok", r.txt];
}

const METRICAS = [
  ["lufs", "LUFS integrado", "LUFS"],
  ["true_peak", "True Peak", "dBTP"],
  ["lra", "LRA", "LU"],
  ["pico", "Pico", "dBFS"],
  ["crest", "Crest factor", "dB"],
];

function tarjetasMedidas(m, rol) {
  return `<div class="medidas">` + METRICAS.map(([k, nom, ud]) => {
    const [clase, txt] = evalua(rol, k, m[k]);
    return `<div class="medida ${clase}"><div class="k">${nom}</div><div class="v">${fmt(m[k])}<small>${ud}</small></div><div class="r">${txt || "&nbsp;"}</div></div>`;
  }).join("") + `</div>`;
}

function bloqueArchivo(m) {
  const rol = adivinarRol(m.nombre);
  const max = Math.max(...(m.bandas || []).map(b => b.pct || 0), 1);
  return `<div class="panel archivo">
    <div class="archivo-cab">
      <h2>${esc(m.nombre)}</h2>
      <span class="etiqueta rol" data-nombre="${esc(m.nombre)}" title="Cambiar con qué rangos se evalúa">${ROLES[rol]} ↻</span>
      <span class="tenue mono">${duracion(m.duracion)} · ${m.sample_rate ? m.sample_rate / 1000 + " kHz" : ""}</span>
    </div>
    ${tarjetasMedidas(m, rol)}
    ${(m.bandas || []).length ? `<div class="bandas">${m.bandas.map(b => `
      <div class="banda"><span class="tenue">${esc(b.banda)}</span><span class="b"><i style="width:${(100 * (b.pct || 0)) / max}%"></i></span><span class="mono n">${fmt(b.pct)}%</span></div>`).join("")}</div>` : ""}
    <div class="graficas">${Object.values(m.imagenes || {}).map(r => `<img loading="lazy" src="${archivoUrl(r)}" alt="">`).join("")}</div>
  </div>`;
}

document.addEventListener("click", e => {
  const img = e.target.closest(".graficas img");
  if (img) { const v = $("#visor"); $("img", v).src = img.src; v.hidden = false; return; }
  if (e.target.closest("#visor")) { $("#visor").hidden = true; return; }
  const rol = e.target.closest(".rol");
  if (rol) {
    const n = rol.dataset.nombre.toLowerCase();
    const orden = ["mezcla", "master", "pista"];
    rolesElegidos[n] = orden[(orden.indexOf(adivinarRol(n)) + 1) % 3];
    localStorage.setItem("roles", JSON.stringify(rolesElegidos));
    router();
  }
});

// ------------------------------------------------------------ trabajos en curso

const vigilados = new Map();

function vigilar(t, alTerminar) {
  vigilados.set(t.id, { t, alTerminar });
  pintarTrabajos();
  const tick = async () => {
    const act = await api(`/api/trabajos/${t.id}`).catch(() => null);
    if (!act) return;
    vigilados.get(t.id).t = act;
    pintarTrabajos();
    const log = document.querySelector(`[data-log="${t.id}"]`);
    if (log) { log.textContent = act.log.join("\n"); log.scrollTop = log.scrollHeight; }
    if (act.estado === "en curso") return setTimeout(tick, 800);
    if (act.estado === "hecho") aviso(`${{ analisis: "Análisis", matchering: "Máster", descarga: "Descarga" }[act.tipo]} terminado: ${act.tema}`);
    else aviso(`Ha fallado: ${act.tema}. Mira el registro.`, true);
    alTerminar?.(act);
    setTimeout(() => { vigilados.delete(t.id); pintarTrabajos(); }, 8000);
  };
  setTimeout(tick, 500);
}

function pintarTrabajos() {
  $("#trabajos").innerHTML = [...vigilados.values()].map(({ t }) => `
    <div class="trabajo ${t.estado === "hecho" ? "hecho" : t.estado === "error" ? "error" : ""}">
      ${{ analisis: "Analizando", matchering: "Masterizando", descarga: "Descargando" }[t.tipo]} · ${esc(t.tema.split("/").at(-1))}
      <div class="barra"></div>
    </div>`).join("");
}

// ------------------------------------------------------------ añadir audio (archivos o enlaces)

function panelAnadir(destino, titulo, ayuda) {
  return `<div class="panel anadir" data-destino="${esc(destino)}">
    <h2>${esc(titulo)}</h2>
    <p class="tenue">${ayuda}</p>
    <label class="zona">
      <input type="file" multiple accept="audio/*,.wav,.mp3,.flac,.aif,.aiff,.m4a,.ogg,.opus">
      <b>Elige archivos</b> o arrástralos aquí
      <span class="tenue">WAV, MP3, FLAC, AIFF, M4A… Los que no son WAV se guardan también convertidos a WAV.</span>
    </label>
    <div class="fila enlace">
      <input class="url" placeholder="…o pega un enlace (YouTube, SoundCloud, Bandcamp…)" style="flex:1;min-width:260px">
      <button class="primario bajar">Descargar</button>
    </div>
    <pre class="log" hidden></pre>
  </div>`;
}

function activarAnadir(raizEl, alTerminar) {
  raizEl.querySelectorAll(".anadir").forEach(p => {
    const destino = p.dataset.destino;
    const log = $(".log", p);
    const escribe = t => { log.hidden = false; log.textContent = t; };
    const subir = async files => {
      if (!files.length) return;
      const fd = new FormData();
      [...files].forEach(f => fd.append("archivos", f));
      escribe(`Subiendo ${files.length} archivo(s)…`);
      try {
        const r = await fetch(`/api/subir?destino=${encodeURIComponent(destino)}`, { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || r.status);
        escribe([`Guardado: ${d.guardados.join(", ") || "nada"}`, ...d.avisos].join("\n"));
        aviso("Audio añadido");
        if (d.guardados.length) setTimeout(alTerminar, 900);
      } catch (e) { escribe("Error: " + e.message); aviso(e.message, true); }
    };
    $("input[type=file]", p).onchange = e => subir(e.target.files);
    const zona = $(".zona", p);
    zona.ondragover = e => { e.preventDefault(); zona.classList.add("encima"); };
    zona.ondragleave = () => zona.classList.remove("encima");
    zona.ondrop = e => { e.preventDefault(); zona.classList.remove("encima"); subir(e.dataTransfer.files); };
    const bajar = async () => {
      const url = $(".url", p).value.trim();
      if (!url) return aviso("Pega un enlace", true);
      try {
        const t = await api("/api/enlace", { method: "POST", body: { destino, url } });
        log.hidden = false; log.dataset.log = t.id; log.textContent = "Empezando…";
        $(".url", p).value = "";
        vigilar(t, act => { if (act.estado === "hecho") setTimeout(alTerminar, 1500); });
      } catch (e) { aviso(e.message, true); }
    };
    $(".bajar", p).onclick = bajar;
    $(".url", p).onkeydown = e => { if (e.key === "Enter") bajar(); };
  });
}

// ------------------------------------------------------------ vistas

async function vistaTemas() {
  const temas = await api("/api/temas");
  vista.innerHTML = `
    <div class="cabecera">
      <h1>Temas</h1>
      <span class="tenue">${esc(ESTADO.raiz)}</span>
      <div class="acciones">
        <select id="nt-tipo"><option value="Mix">Mix (mezcla y máster)</option><option value="Diagnostico">Diagnóstico</option></select>
        <input id="nt-nombre" placeholder="Nombre del tema o beat">
        <button class="primario" id="nt-crear">Nuevo tema</button>
      </div>
    </div>
    ${temas.length ? `<div class="rejilla">${temas.map(t => `
      <a class="panel tema" href="#/tema/${encodeURIComponent(t.tipo)}/${encodeURIComponent(t.nombre)}">
        <span class="etiqueta ${t.tipo === "Mix" ? "mix" : "diag"}">${t.tipo === "Mix" ? "Mix" : "Diagnóstico"}</span>
        <h3>${esc(t.nombre)}</h3>
        <div class="contadores"><span><b>${t.wavs}</b> WAV</span><span><b>${t.analisis}</b> análisis</span><span><b>${t.masters}</b> másters</span></div>
        <div class="tenue" style="font-size:12px;margin-top:8px">Último cambio ${fecha(t.modificado)}</div>
      </a>`).join("")}</div>`
      : `<div class="panel vacio"><h2>Aún no hay temas</h2>Crea uno arriba y exporta desde FL Studio a su carpeta (premaster sin limitador, WAV 24-bit).</div>`}`;
  $("#nt-crear").onclick = async () => {
    const nombre = $("#nt-nombre").value.trim();
    if (!nombre) return aviso("Ponle nombre al tema", true);
    try {
      const t = await api("/api/temas", { method: "POST", body: { tipo: $("#nt-tipo").value, nombre } });
      location.hash = `#/tema/${encodeURIComponent(t.tipo)}/${encodeURIComponent(t.nombre)}`;
    } catch (e) { aviso(e.message, true); }
  };
}

let pestanaTema = "resumen";

async function vistaTema(tipo, nombre) {
  const t = await api(`/api/tema/${encodeURIComponent(tipo)}/${encodeURIComponent(nombre)}`);
  const ultimo = t.analisis.at(-1);
  const pestanas = [["resumen", "Resumen"], ["analisis", `Análisis (${t.analisis.length})`], ["master", `Máster (${t.masters.length})`],
    ["comparar", "Comparar"], ["versiones", "Versiones"], ["notas", "Notas"]];
  vista.innerHTML = `
    <div class="cabecera">
      <a href="#/temas" class="tenue" style="text-decoration:none">← Temas</a>
      <h1>${esc(t.nombre)}</h1>
      <span class="etiqueta ${tipo === "Mix" ? "mix" : "diag"}">${tipo === "Mix" ? "Mix" : "Diagnóstico"}</span>
      <div class="acciones">
        <button id="anadir">+ Añadir audio</button>
        ${ESTADO.puede_abrir ? `<button id="abrir">Abrir carpeta</button>` : ""}
        <a class="boton" href="/api/paquete/${encodeURIComponent(tipo)}/${encodeURIComponent(nombre)}" ${ultimo ? "" : 'style="pointer-events:none;opacity:.5"'}>Paquete para Claude</a>
        <button class="primario" id="analizar" ${t.wavs.length ? "" : "disabled"}>Analizar</button>
      </div>
    </div>
    <div id="caja-anadir" ${t.wavs.length && !vistaTema.anadir ? "hidden" : ""}>${panelAnadir(t.carpeta, "Añadir audio al tema",
      "Tu premaster o mezcla exportada de FL (mejor WAV 24-bit sin limitador), stems o un máster de Ozone para comparar. Nunca se sobrescribe nada: si el nombre existe, se guarda como «(2)».")}</div>
    <div class="pestanas">${pestanas.map(([k, n]) => `<button data-p="${k}" class="${k === pestanaTema ? "activa" : ""}">${n}</button>`).join("")}</div>
    <div id="contenido"></div>`;
  vista.querySelectorAll(".pestanas button").forEach(b => (b.onclick = () => { pestanaTema = b.dataset.p; vistaTema(tipo, nombre); }));
  $("#anadir").onclick = () => { vistaTema.anadir = !vistaTema.anadir; $("#caja-anadir").hidden = !$("#caja-anadir").hidden; };
  activarAnadir(vista, () => vistaTema(tipo, nombre));
  if ($("#abrir")) $("#abrir").onclick = () => api("/api/abrir", { method: "POST", body: { ruta: t.carpeta } }).catch(e => aviso(e.message, true));
  $("#analizar").onclick = async () => {
    try {
      const tr = await api("/api/analizar", { method: "POST", body: { tipo, nombre } });
      pestanaTema = "analisis";
      vigilar(tr, () => vistaTema(tipo, nombre));
      vistaTema(tipo, nombre);
    } catch (e) { aviso(e.message, true); }
  };
  const c = $("#contenido");
  ({ resumen: pResumen, analisis: pAnalisis, master: pMaster, comparar: pComparar, versiones: pVersiones, notas: pNotas })[pestanaTema](c, t);
}

function trabajoEnCurso(t, tipo) {
  return [...vigilados.values()].map(v => v.t).find(x => x.tema === `${t.tipo}/${t.nombre}` && x.tipo === tipo && x.estado === "en curso");
}

function pResumen(c, t) {
  const ultimo = t.analisis.at(-1);
  const principal = ultimo?.medidas.find(m => adivinarRol(m.nombre) !== "pista") || ultimo?.medidas[0];
  c.innerHTML = `
    <div class="panel">
      <h2>Archivos del tema</h2>
      ${t.wavs.length ? `<table><tr><th>Archivo</th><th>Rol</th><th class="n">Duración</th><th class="n">Formato</th><th class="n">Tamaño</th></tr>
        ${t.wavs.map(w => `<tr><td>${esc(w.nombre)}</td><td><span class="etiqueta rol" data-nombre="${esc(w.nombre.replace(/\.wav$/i, ""))}">${ROLES[adivinarRol(w.nombre.replace(/\.wav$/i, ""))]} ↻</span></td>
          <td class="n">${duracion(w.duracion)}</td><td class="n">${w.sample_rate ? w.sample_rate / 1000 + " kHz" : ""} ${esc(w.formato || "")}</td><td class="n">${mb(w.tamano)}</td></tr>`).join("")}</table>`
      : `<div class="vacio">Exporta desde FL Studio a la carpeta del tema:<br><span class="mono">${esc(ESTADO.raiz)}\\${esc(t.carpeta.replaceAll("/", "\\"))}</span></div>`}
      ${t.otros.length ? `<p class="tenue">Otros archivos: ${t.otros.map(esc).join(", ")}</p>` : ""}
    </div>
    ${principal ? `<div class="panel"><div class="fila"><h2>Último análisis · ${esc(principal.nombre)}</h2><span class="tenue">${esc(ultimo.nombre)} · ${fecha(ultimo.fecha)}</span></div><div class="sep"></div>${tarjetasMedidas(principal, adivinarRol(principal.nombre))}</div>` : ""}
    <div class="panel"><h2>Siguiente paso</h2><p class="tenue">${siguientePaso(t)}</p></div>`;
}

function siguientePaso(t) {
  if (!t.wavs.length) return "Exporta la mezcla (y las pistas sospechosas) desde FL Studio a la carpeta del tema. Repasa antes el checklist de exportación.";
  if (!t.analisis.length) return "Pulsa «Analizar» para medir loudness, picos, dinámica y balance por bandas.";
  if (t.tipo === "Diagnostico") return "Rellena las notas con lo que oyes y descarga el «Paquete para Claude» para el diagnóstico (máximo 5 ajustes por ronda). Tras aplicar ajustes, re-exporta y vuelve a analizar: la app guarda cada ronda como una versión nueva.";
  if (!t.masters.length) return "Cuando des la mezcla por buena, ve a la pestaña Máster y lanza Matchering contra una referencia del subgénero.";
  return "Compara el máster con la referencia en la pestaña Comparar, siempre a la misma loudness, y escucha en móvil y cascos baratos.";
}

function pAnalisis(c, t) {
  const tr = trabajoEnCurso(t, "analisis");
  if (!t.analisis.length && !tr) { c.innerHTML = `<div class="panel vacio"><h2>Sin análisis todavía</h2>Pulsa «Analizar». Cada análisis se guarda en una carpeta nueva (analisis_salida_v1, v2…) y nunca se sobrescribe.</div>`; return; }
  const sel = c.dataset.sel && t.analisis.find(a => a.carpeta === c.dataset.sel) ? c.dataset.sel : t.analisis.at(-1)?.carpeta;
  const a = t.analisis.find(x => x.carpeta === sel);
  c.innerHTML = `
    ${tr ? `<div class="panel"><h2>Analizando…</h2><pre class="log" data-log="${tr.id}">${esc(tr.log.join("\n"))}</pre></div>` : ""}
    ${a ? `<div class="fila"><select id="ver">${t.analisis.map(x => `<option value="${esc(x.carpeta)}" ${x.carpeta === sel ? "selected" : ""}>${esc(x.nombre)} · ${fecha(x.fecha)}</option>`).join("")}</select>
      ${a.resumen ? `<button id="ver-resumen">Ver RESUMEN_COMPLETO.txt</button>` : ""}</div><pre class="log" id="resumen-txt" hidden></pre>
      ${a.medidas.map(bloqueArchivo).join("")}` : ""}`;
  if ($("#ver", c)) $("#ver", c).onchange = e => { c.dataset.sel = e.target.value; pAnalisis(c, t); };
  if ($("#ver-resumen", c)) $("#ver-resumen", c).onclick = async () => {
    const pre = $("#resumen-txt", c);
    if (pre.hidden) pre.textContent = await fetch(archivoUrl(a.resumen)).then(r => r.text());
    pre.hidden = !pre.hidden;
  };
}

async function pMaster(c, t) {
  const refs = await api("/api/referencias").catch(() => []);
  const tr = trabajoEnCurso(t, "matchering");
  const premaster = t.wavs.find(w => adivinarRol(w.nombre.replace(/\.wav$/i, "")) === "mezcla") || t.wavs[0];
  const refGuardada = localStorage.getItem("ref:" + t.carpeta);
  c.innerHTML = `
    <div class="panel">
      <h2>Masterizar con Matchering</h2>
      <p class="tenue">Segunda opinión gratis frente a Ozone 12. Iguala curva, RMS, picos y anchura a la referencia y baja el True Peak al techo. Se guarda en master_matchering_vN, sin tocar tu premaster.</p>
      ${t.wavs.length ? `<div class="fila" style="align-items:flex-end">
        <label>Premaster (sin limitador)<select id="m-mezcla">${t.wavs.map(w => `<option value="${esc(w.nombre)}" ${w === premaster ? "selected" : ""}>${esc(w.nombre)}</option>`).join("")}</select></label>
        <label>Referencia${refs.length ? `<select id="m-ref">${refs.map(r => `<option value="${esc(r.ruta)}" ${r.ruta === refGuardada ? "selected" : ""}>${esc(r.ruta.replace(/^Referencias\//, ""))}</option>`).join("")}</select>` : `<a class="boton" href="#/referencias">+ Añadir referencia</a>`}</label>
        <label>Techo True Peak<input id="m-tp" type="number" step="0.1" value="-1.0" style="width:90px"></label>
        <button class="primario" id="m-lanzar" ${refs.length && !tr ? "" : "disabled"}>Masterizar</button>
      </div>` : `<p>Primero exporta el premaster a la carpeta del tema.</p>`}
      ${tr ? `<pre class="log" data-log="${tr.id}">${esc(tr.log.join("\n"))}</pre>` : ""}
    </div>
    ${t.masters.slice().reverse().map(m => `
      <div class="panel">
        <div class="fila"><h2>${esc(m.nombre)}</h2><span class="tenue">${fecha(m.fecha)}</span>
          ${m.wavs.map(w => `<audio controls preload="none" src="${archivoUrl(w.ruta)}" style="height:32px;margin-left:auto"></audio>`).join("")}</div>
        ${m.comparacion ? md(m.comparacion) : `<p class="tenue">Sin COMPARACION.md (¿falló el proceso?)</p>`}
        ${m.analisis ? `<details><summary class="tenue" style="cursor:pointer;margin-top:10px">Gráficas de mezcla, máster y referencia</summary>${m.analisis.medidas.map(bloqueArchivo).join("")}</details>` : ""}
      </div>`).join("")}`;
  const b = $("#m-lanzar", c);
  if (b) b.onclick = async () => {
    const referencia = $("#m-ref", c).value;
    localStorage.setItem("ref:" + t.carpeta, referencia);
    try {
      const tr = await api("/api/matchering", { method: "POST", body: { tipo: t.tipo, nombre: t.nombre, mezcla: $("#m-mezcla", c).value, referencia, techo_tp: parseFloat($("#m-tp", c).value) } });
      vigilar(tr, () => vistaTema(t.tipo, t.nombre));
      vistaTema(t.tipo, t.nombre);
    } catch (e) { aviso(e.message, true); }
  };
}

// ---------------- comparador A/B a la misma loudness (Web Audio)

const AB = { ctx: null, pistas: [], activa: 0, inicio: 0, offset: 0, sonando: false, igualar: true, raf: 0 };

function pararAB() {
  AB.pistas.forEach(p => { try { p.src?.stop(); } catch { } p.src = null; });
  AB.sonando = false;
  cancelAnimationFrame(AB.raf);
}

function posAB() { return AB.sonando ? AB.offset + (AB.ctx.currentTime - AB.inicio) : AB.offset; }

function ganancias() {
  const lufs = AB.pistas.map(p => p.lufs).filter(v => v != null);
  const objetivo = Math.min(...lufs);
  AB.pistas.forEach((p, i) => {
    p.ajuste = AB.igualar && p.lufs != null ? objetivo - p.lufs : 0;
    const g = i === AB.activa ? Math.pow(10, p.ajuste / 20) : 0;
    p.gain?.gain.setTargetAtTime(g, AB.ctx.currentTime, 0.008);
  });
}

function playAB(desde) {
  pararAB();
  AB.offset = Math.max(0, desde ?? AB.offset);
  AB.inicio = AB.ctx.currentTime + 0.05;
  AB.pistas.forEach(p => {
    p.gain = p.gain || AB.ctx.createGain();
    p.gain.connect(AB.ctx.destination);
    p.src = AB.ctx.createBufferSource();
    p.src.buffer = p.buffer;
    p.src.connect(p.gain);
    if (AB.offset < p.buffer.duration) p.src.start(AB.inicio, AB.offset);
  });
  AB.sonando = true;
  ganancias();
  const pinta = () => {
    const s = $("#ab-pos");
    if (!s) return pararAB();
    const max = Math.max(...AB.pistas.map(p => p.buffer.duration));
    const pos = posAB();
    if (pos >= max) { pararAB(); AB.offset = 0; }
    if (!s.matches(":active")) s.value = pos;
    $("#ab-tiempo").textContent = `${duracion(pos)} / ${duracion(max)}`;
    AB.raf = requestAnimationFrame(pinta);
  };
  pinta();
}

async function pComparar(c, t) {
  pararAB();
  const refs = await api("/api/referencias").catch(() => []);
  const candidatos = [
    ...t.wavs.map(w => ({ ruta: w.ruta, nombre: w.nombre })),
    ...t.masters.flatMap(m => m.wavs.map(w => ({ ruta: w.ruta, nombre: `${m.nombre} / ${w.nombre}` }))),
    ...refs.map(r => ({ ruta: r.ruta, nombre: r.ruta })),
  ];
  const ultimoMaster = t.masters.at(-1)?.wavs[0]?.ruta;
  const ref = localStorage.getItem("ref:" + t.carpeta) || refs[0]?.ruta;
  const premaster = t.wavs.find(w => adivinarRol(w.nombre.replace(/\.wav$/i, "")) === "mezcla")?.ruta;
  const marcados = new Set([premaster, ultimoMaster, ref].filter(Boolean));
  c.innerHTML = `
    <div class="panel">
      <h2>Comparar a la misma loudness</h2>
      <p class="tenue">Sin igualar, siempre gana el que suena más fuerte. Elige hasta 4 archivos; la app baja los más fuertes hasta el más flojo y cambia entre ellos sin cortar (teclas 1–4, espacio para reproducir).</p>
      <div class="candidatos">${candidatos.map(x => `<label><input type="checkbox" value="${esc(x.ruta)}" ${marcados.has(x.ruta) ? "checked" : ""}> ${esc(x.nombre)}</label>`).join("") || `<span class="tenue">No hay audio en este tema.</span>`}</div>
      <div class="sep"></div>
      <button class="primario" id="ab-cargar">Cargar</button>
    </div>
    <div id="ab"></div>`;
  $("#ab-cargar", c).onclick = async () => {
    const rutas = [...c.querySelectorAll(".candidatos input:checked")].map(i => i.value).slice(0, 4);
    if (rutas.length < 1) return aviso("Elige al menos un archivo", true);
    const caja = $("#ab", c);
    caja.innerHTML = `<div class="panel"><p class="tenue">Midiendo y cargando audio…</p></div>`;
    AB.ctx = AB.ctx || new AudioContext();
    try {
      AB.pistas = await Promise.all(rutas.map(async ruta => {
        const [m, buf] = await Promise.all([
          api(`/api/medir?ruta=${encodeURIComponent(ruta)}`),
          fetch(archivoUrl(ruta)).then(r => r.arrayBuffer()).then(b => AB.ctx.decodeAudioData(b)),
        ]);
        return { ruta, nombre: candidatos.find(x => x.ruta === ruta).nombre, lufs: m.lufs, tp: m.true_peak, buffer: buf };
      }));
    } catch (e) { caja.innerHTML = ""; return aviso("No se pudo cargar: " + e.message, true); }
    AB.activa = 0; AB.offset = 0;
    pintarAB(caja);
  };
}

function pintarAB(caja) {
  const max = Math.max(...AB.pistas.map(p => p.buffer.duration));
  ganancias();
  caja.innerHTML = `
    <div class="panel">
      <div class="pistas-ab">${AB.pistas.map((p, i) => `
        <button class="pista-ab ${i === AB.activa ? "activa" : ""}" data-i="${i}">
          <span class="tecla">${i + 1}</span><span class="nom">${esc(p.nombre)}</span>
          <span class="dat">${fmt(p.lufs)} LUFS · TP ${fmt(p.tp)} · ajuste ${p.ajuste > 0 ? "+" : ""}${fmt(p.ajuste)} dB</span>
        </button>`).join("")}</div>
      <div class="transporte">
        <button class="primario" id="ab-play">${AB.sonando ? "Pausa" : "Reproducir"}</button>
        <input type="range" id="ab-pos" min="0" max="${max}" step="0.1" value="${posAB()}">
        <span class="mono tenue" id="ab-tiempo">${duracion(posAB())} / ${duracion(max)}</span>
        <label class="interruptor"><input type="checkbox" id="ab-igualar" ${AB.igualar ? "checked" : ""}> Igualar loudness</label>
      </div>
    </div>`;
  caja.querySelectorAll(".pista-ab").forEach(b => (b.onclick = () => elegirAB(+b.dataset.i)));
  $("#ab-play").onclick = () => togglePlay();
  $("#ab-pos").oninput = e => { if (AB.sonando) playAB(+e.target.value); else AB.offset = +e.target.value; };
  $("#ab-igualar").onchange = e => { AB.igualar = e.target.checked; pintarAB(caja); };
}

function elegirAB(i) {
  if (i >= AB.pistas.length) return;
  AB.activa = i;
  ganancias();
  document.querySelectorAll(".pista-ab").forEach((b, j) => b.classList.toggle("activa", j === i));
}
function togglePlay() {
  if (!AB.pistas.length) return;
  if (AB.sonando) { AB.offset = posAB(); pararAB(); } else playAB();
  const b = $("#ab-play"); if (b) b.textContent = AB.sonando ? "Pausa" : "Reproducir";
}
document.addEventListener("keydown", e => {
  if (!$("#ab-pos") || e.target.matches("input[type=text], input:not([type]), textarea, select")) return;
  if (e.code === "Space") { e.preventDefault(); togglePlay(); }
  if (/^Digit[1-4]$/.test(e.code)) elegirAB(+e.code.slice(5) - 1);
});

// ---------------- versiones

function pVersiones(c, t) {
  if (t.analisis.length < 2) { c.innerHTML = `<div class="panel vacio"><h2>Hace falta más de un análisis</h2>Aplica los ajustes, re-exporta y vuelve a analizar: aquí verás qué cambió entre rondas.</div>`; return; }
  const a = c.dataset.a || t.analisis.at(-2).carpeta, b = c.dataset.b || t.analisis.at(-1).carpeta;
  const A = t.analisis.find(x => x.carpeta === a), B = t.analisis.find(x => x.carpeta === b);
  const opciones = sel => t.analisis.map(x => `<option value="${esc(x.carpeta)}" ${x.carpeta === sel ? "selected" : ""}>${esc(x.nombre)} · ${fecha(x.fecha)}</option>`).join("");
  const comunes = B.medidas.filter(m => A.medidas.some(x => x.nombre === m.nombre));
  c.innerHTML = `
    <div class="fila"><select id="va">${opciones(a)}</select><span class="tenue">→</span><select id="vb">${opciones(b)}</select></div>
    ${comunes.length ? comunes.map(mb_ => {
      const ma = A.medidas.find(x => x.nombre === mb_.nombre);
      const rol = adivinarRol(mb_.nombre);
      const filas = METRICAS.map(([k, nom, ud]) => {
        const d = mb_[k] != null && ma[k] != null ? mb_[k] - ma[k] : null;
        const [ea] = evalua(rol, k, ma[k]), [eb] = evalua(rol, k, mb_[k]);
        const mejora = ea === "mal" && eb === "ok" ? "sube" : ea === "ok" && eb === "mal" ? "baja" : "";
        return `<tr><td>${nom}</td><td class="n">${fmt(ma[k])}</td><td class="n">${fmt(mb_[k])}</td><td class="n ${mejora}">${d == null ? "—" : (d > 0 ? "+" : "") + fmt(d)} ${ud}</td></tr>`;
      }).join("");
      const bandas = (mb_.bandas || []).map((bb, i) => {
        const ba = ma.bandas?.[i]; const d = ba ? bb.pct - ba.pct : null;
        return `<tr><td class="tenue">${esc(bb.banda)}</td><td class="n">${fmt(ba?.pct)}%</td><td class="n">${fmt(bb.pct)}%</td><td class="n">${d == null ? "—" : (d > 0 ? "+" : "") + fmt(d)}</td></tr>`;
      }).join("");
      return `<div class="panel archivo"><h2>${esc(mb_.nombre)}</h2><table><tr><th></th><th class="n">${esc(A.nombre)}</th><th class="n">${esc(B.nombre)}</th><th class="n">Cambio</th></tr>${filas}${bandas}</table></div>`;
    }).join("") : `<div class="panel vacio">Esos dos análisis no tienen archivos con el mismo nombre.</div>`}`;
  $("#va", c).onchange = e => { c.dataset.a = e.target.value; pVersiones(c, t); };
  $("#vb", c).onchange = e => { c.dataset.b = e.target.value; pVersiones(c, t); };
}

function pNotas(c, t) {
  c.innerHTML = `<div class="panel"><h2>Tus notas</h2><p class="tenue">Lo que oyes manda: los datos solo localizan la causa. Se guardan en notas.txt y van en el paquete para Claude.</p>
    <textarea id="notas">${esc(t.notas)}</textarea><div class="sep"></div><button class="primario" id="g-notas">Guardar notas</button></div>`;
  $("#g-notas", c).onclick = async () => {
    try { await api(`/api/tema/${encodeURIComponent(t.tipo)}/${encodeURIComponent(t.nombre)}/notas`, { method: "PUT", body: { texto: $("#notas", c).value } }); aviso("Notas guardadas"); }
    catch (e) { aviso(e.message, true); }
  };
}

async function vistaReferencias() {
  const refs = await api("/api/referencias");
  vista.innerHTML = `
    <div class="cabecera"><h1>Referencias</h1><span class="tenue">${esc(ESTADO.raiz)}\\Referencias</span>
      <div class="acciones"><button class="primario" id="anadir-ref">+ Añadir referencia</button></div></div>
    <div id="caja-ref" ${refs.length ? "hidden" : ""}>${panelAnadir("Referencias", "Añadir referencia",
      "Temas del subgénero que quieres que se parezcan (rage, pluggnb, dark plugg, trap Atlanta). Mejor en WAV o FLAC; de YouTube vale para orientarse, pero llega comprimido.")}</div>
    <div class="panel">
      ${refs.length ? `<table><tr><th>Archivo</th><th class="n">Duración</th><th class="n">LUFS</th><th class="n">True Peak</th><th class="n">LRA</th><th class="n">Crest</th><th></th></tr>
        ${refs.map((r, i) => `<tr data-i="${i}"><td>${esc(r.ruta.replace(/^Referencias\//, ""))}</td><td class="n">${duracion(r.duracion)}</td>
          <td class="n" data-k="lufs">—</td><td class="n" data-k="true_peak">—</td><td class="n" data-k="lra">—</td><td class="n" data-k="crest">—</td>
          <td><audio controls preload="none" src="${archivoUrl(r.ruta)}" style="height:30px"></audio></td></tr>`).join("")}</table>
        <div class="sep"></div><button id="medir-todo">Medir todas</button>`
      : `<div class="vacio"><h2>No hay referencias</h2>Guarda en la carpeta Referencias WAV de temas del subgénero (rage, pluggnb, dark plugg, trap Atlanta). Matchering las usa como objetivo.</div>`}
    </div>`;
  $("#anadir-ref").onclick = () => ($("#caja-ref").hidden = !$("#caja-ref").hidden);
  activarAnadir(vista, vistaReferencias);
  const b = $("#medir-todo");
  if (b) b.onclick = async () => {
    b.disabled = true; b.textContent = "Midiendo…";
    for (const [i, r] of refs.entries()) {
      try {
        const m = await api(`/api/medir?ruta=${encodeURIComponent(r.ruta)}`);
        const fila = vista.querySelector(`tr[data-i="${i}"]`);
        for (const k of ["lufs", "true_peak", "lra", "crest"]) fila.querySelector(`[data-k="${k}"]`).textContent = fmt(m[k]);
      } catch (e) { aviso(e.message, true); }
    }
    b.textContent = "Medidas listas";
  };
}

const CHECKLIST = [
  ["Quitar el limitador de pared del master bus", "Mantén compresor de bus suave, saturación y EQ."],
  ["Picos del premaster entre -6 y -3 dBFS", "LUFS aproximado entre -18 y -12."],
  ["WAV 24-bit o 32-bit float, sin dither", "Mismo sample rate que el proyecto."],
  ["Stems desde el tiempo 0", "Todos con la misma duración, para que se alineen."],
  ["Stems con el procesado de canal", "Sin el procesado del master bus."],
  ["Picos de los stems por debajo de -6 dBFS", "Deja margen para la mezcla IA y el máster."],
  ["Nombrar las pistas por su rol", "voz, caja, 808, bombo, hats, sintes, adlibs…"],
  ["Exportar a la carpeta del tema", "Diagnostico\\<tema> o Mix\\<beat>. Nunca sobrescribas: la app versiona."],
  ["Opcional: versión con tu limitador", "Como referencia de pegada para comparar con el máster."],
];

function vistaExportar() {
  const hechos = JSON.parse(localStorage.getItem("checklist") || "[]");
  vista.innerHTML = `
    <div class="cabecera"><h1>Checklist de exportación (FL Studio)</h1><div class="acciones"><button id="ck-reset">Empezar de nuevo</button></div></div>
    <div class="panel">${CHECKLIST.map(([t, d], i) => `<label class="check"><input type="checkbox" data-i="${i}" ${hechos.includes(i) ? "checked" : ""}><span>${esc(t)}<small>${esc(d)}</small></span></label>`).join("")}</div>`;
  vista.querySelectorAll(".check input").forEach(i => (i.onchange = () => {
    const sel = [...vista.querySelectorAll(".check input:checked")].map(x => +x.dataset.i);
    localStorage.setItem("checklist", JSON.stringify(sel));
  }));
  $("#ck-reset").onclick = () => { localStorage.removeItem("checklist"); vistaExportar(); };
}

function vistaAjustes() {
  const e = ESTADO;
  vista.innerHTML = `
    <div class="cabecera"><h1>Ajustes</h1><span class="tenue">MixMaster ${esc(e.version)}</span></div>
    <div class="panel">
      <h2>Carpeta de música</h2>
      <p class="tenue">Donde están Diagnostico, Mix y Referencias.</p>
      <div class="fila"><input id="raiz" value="${esc(e.raiz)}" style="flex:1;min-width:300px"><button class="primario" id="g-raiz">Guardar</button></div>
      <div class="sep"></div>
      <table>${["Diagnostico", "Mix", "Referencias"].map(c => `<tr><td>${c}</td><td>${e.carpetas[c] ? '<span class="sube">existe</span>' : '<span class="baja">falta</span>'}</td></tr>`).join("")}</table>
      ${Object.values(e.carpetas).some(v => !v) && e.existe ? `<div class="sep"></div><button id="preparar">Crear las carpetas que faltan</button>` : ""}
    </div>
    <div class="panel">
      <h2>Dependencias de Python</h2>
      <table>${Object.entries(e.dependencias).map(([k, v]) => `<tr><td class="mono">${k}</td><td>${v ? '<span class="sube">instalada</span>' : '<span class="baja">falta</span>'}</td></tr>`).join("")}</table>
      ${Object.values(e.dependencias).some(v => !v) ? `<p class="tenue">Cierra la app y vuelve a abrir <span class="mono">iniciar.bat</span>: instala lo que falte.</p>` : ""}
    </div>`;
  $("#g-raiz").onclick = async () => {
    try { ESTADO = await api("/api/config", { method: "POST", body: { raiz: $("#raiz").value } }); aviso("Carpeta guardada"); vistaAjustes(); }
    catch (er) { aviso(er.message, true); }
  };
  if ($("#preparar")) $("#preparar").onclick = async () => { ESTADO = await api("/api/preparar", { method: "POST" }); vistaAjustes(); };
}

// ------------------------------------------------------------ router

async function router() {
  const partes = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const ruta = partes[0] || "temas";
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("activa", a.dataset.ruta === ruta || (ruta === "tema" && a.dataset.ruta === "temas")));
  try {
    ESTADO = ESTADO || (await api("/api/estado"));
    if (!ESTADO.existe && ruta !== "ajustes") {
      vista.innerHTML = `<div class="panel vacio"><h2>No encuentro la carpeta de música</h2><span class="mono">${esc(ESTADO.raiz)}</span><div class="sep"></div><a class="boton primario" href="#/ajustes">Elegir carpeta</a></div>`;
      return;
    }
    if (ruta === "tema") {
      if (router.ultimo !== location.hash) pestanaTema = "resumen";
      router.ultimo = location.hash;
      return await vistaTema(partes[1], partes[2]);
    }
    if (ruta !== "tema") pararAB();
    ({ temas: vistaTemas, referencias: vistaReferencias, exportar: vistaExportar, ajustes: vistaAjustes }[ruta] || vistaTemas)();
  } catch (e) {
    vista.innerHTML = `<div class="panel vacio"><h2>Algo ha fallado</h2>${esc(e.message)}</div>`;
  }
}

window.addEventListener("hashchange", router);
router();
