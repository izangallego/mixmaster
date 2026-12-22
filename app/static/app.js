// Interfaz de la app (sin dependencias). Nombre y logo: app/marca.py y app/marca/logo.svg
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const vista = $("#vista");
let ESTADO = null;
// nombre visible de la app (viene de app/marca.py; el servidor ya lo pone en el menú)
const APP = () => (ESTADO && ESTADO.nombre) || $(".marca .nombre")?.textContent || "la app";
// carpeta del Drive de cada usuario: es ID interno y no cambia al renombrar
const CARPETA_DRIVE = () => (ESTADO && ESTADO.carpeta_drive) || "MixMaster";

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

// Aviso flotante. tipo: "ok" (por defecto), "info", "ojo" o "error" (true también vale como error).
// accion (opcional): { texto, fn } añade un botón al aviso, p. ej. «Informar de este error».
function aviso(texto, tipo = "ok", accion = null) {
  if (tipo === true) tipo = "error";
  if (tipo === false) tipo = "ok";
  const el = $("#aviso");
  el.setAttribute("aria-live", tipo === "error" ? "assertive" : "polite");  // role="status" fijo en index.html
  el.className = "aviso " + tipo;
  el.textContent = "";
  const span = document.createElement("span");
  span.textContent = texto + (accion ? " " : "");  // espacio: que el lector de pantalla no lo lea pegado al botón
  el.appendChild(span);
  if (accion) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "aviso-accion";
    b.textContent = accion.texto;
    b.onclick = () => { el.hidden = true; accion.fn(); };
    el.appendChild(b);
  }
  el.hidden = false;
  clearTimeout(aviso.t);
  const espera = accion ? 15000 : tipo === "error" ? 7000 : 3500;
  const programar = () => { clearTimeout(aviso.t); aviso.t = setTimeout(() => (el.hidden = true), espera); };
  // con el ratón encima o el foco dentro no se va (da tiempo a pulsar el botón)
  el.onmouseenter = () => clearTimeout(aviso.t);
  el.onfocusin = () => clearTimeout(aviso.t);
  el.onmouseleave = () => { if (!el.contains(document.activeElement)) programar(); };
  el.onfocusout = e => { if (!el.contains(e.relatedTarget) && !el.matches(":hover")) programar(); };
  programar();
}

// ------------------------------------------------------------ componentes y estados

// Botón ocupado mientras dura una acción: ruedita, texto «…ando» y no se puede volver a pulsar.
function accion(boton, fn, textoCargando) {
  if (!boton) return;
  boton.onclick = async e => {
    if (boton.classList.contains("cargando")) return;
    const antes = boton.innerHTML;
    const teniaFoco = document.activeElement === boton;
    // aria-disabled y no disabled: un botón deshabilitado pierde el foco del teclado
    boton.classList.add("cargando"); boton.setAttribute("aria-disabled", "true"); boton.setAttribute("aria-busy", "true");
    if (textoCargando) boton.textContent = textoCargando;
    try { await fn(e); }
    finally {
      if (boton.isConnected) {
        boton.classList.remove("cargando"); boton.removeAttribute("aria-disabled"); boton.removeAttribute("aria-busy"); boton.innerHTML = antes;
        if (teniaFoco) boton.focus();
      } else if (teniaFoco) {
        // la pantalla se ha vuelto a pintar: el foco va al mismo botón de la pantalla nueva (por id o por sus data-*)
        const sel = boton.id ? `#${CSS.escape(boton.id)}` : Object.keys(boton.dataset).map(k => `[data-${k.replace(/[A-Z]/g, m => "-" + m.toLowerCase())}="${CSS.escape(boton.dataset[k])}"]`).join("");
        if (sel) document.querySelector(sel)?.focus();
      }
    }
  };
}

// Pantallas viejas: si el usuario ya ha ido a otra pantalla, la vieja no pinta (ni engancha botones).
class Obsoleta extends Error {}
function vigente(gen) { if (gen !== router.n) throw new Obsoleta(); }
window.addEventListener("unhandledrejection", e => { if (e.reason instanceof Obsoleta) e.preventDefault(); });

// Campo con error: borde rojo y mensaje debajo, ligado al campo para los lectores de pantalla.
function errorCampo(campo, texto) {
  limpiarCampo(campo);
  const id = "err-" + Math.random().toString(36).slice(2);
  campo.classList.add("error"); campo.setAttribute("aria-invalid", "true"); campo.setAttribute("aria-describedby", id);
  (campo.closest(".fila") || campo).insertAdjacentHTML("afterend", `<div class="campo-error" id="${id}" role="alert">${esc(texto)}</div>`);
  campo.focus();
  campo.addEventListener("input", () => limpiarCampo(campo), { once: true });
}
function limpiarCampo(campo) {
  const id = campo.getAttribute("aria-describedby");
  if (id) document.getElementById(id)?.remove();
  campo.classList.remove("error"); campo.removeAttribute("aria-invalid"); campo.removeAttribute("aria-describedby");
}

// Estado vacío: título + frase + (opcional) botón para empezar.
const vacio = (titulo, texto, boton = "") => `<div class="panel vacio"><h2>${titulo}</h2>${texto ? `<p>${texto}</p>` : ""}${boton}</div>`;

// Estado cargando: barras grises en vez de pantalla en blanco.
const cargando = () => `<div class="esqueleto" aria-busy="true" aria-label="Cargando"><i class="titulo"></i><i class="corta"></i><div class="bloques"><i></i><i></i><i></i></div></div>`;

// Estado error: aviso rojo con «Reintentar».
const errorPantalla = (texto, titulo = "Algo ha fallado") => `<div class="error-pantalla"><div class="caja-aviso error" role="alert">
  <div><b>${titulo}</b><span>${esc(texto)}</span></div><div class="acciones"><button class="reintentar">Reintentar</button>
  <button class="fantasma" data-abrir-buzon="error" data-contexto="${esc(`${titulo}: ${texto}`)}">Informar de este error</button></div></div></div>`;

// Último trozo de la ruta del tema (con / o \ de Windows).
const nombreTema = tema => String(tema || "").split(/[\\/]/).at(-1);
// Qué ha fallado, dicho en sencillo, para empezar el mensaje de «Informar de este error».
const QUE_FALLO = { analisis: "el análisis", matchering: "el máster", descarga: "la descarga", mapa: "el mapa", separar: "la separación" };
const contextoFallo = t => `Ha fallado ${QUE_FALLO[t.tipo] || "un trabajo"} de «${nombreTema(t.tema)}».`;
document.addEventListener("click", e => {
  if (!e.target.closest(".reintentar")) return;
  const conTeclado = e.detail === 0;
  router().then(() => { if (conTeclado) ($(".reintentar") || $("#vista h1, #vista h2"))?.focus({ preventScroll: true }); });
});

// Lo que no es un botón pero se pulsa (role="button") también va con Intro y espacio.
document.addEventListener("keydown", e => {
  const el = e.target.closest?.('[role="button"]');
  if (el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); if (!e.repeat) el.click(); }
});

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
    lufs: { min: -22, max: -12, txt: "-18 a -12 LUFS aprox." },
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
    return `<div class="medida ${clase}" title="${esc(AYUDA[k] || "")}"><div class="k">${nom} <span class="ayuda">?</span></div><div class="v">${fmt(m[k])}<small>${ud}</small></div><div class="r">${txt || "&nbsp;"}</div></div>`;
  }).join("") + `</div>`;
}

function bloqueArchivo(m, t) {
  const rol = rolDe(m.nombre, t);
  const max = Math.max(...(m.bandas || []).map(b => b.pct || 0), 1);
  return `<div class="panel archivo">
    <div class="archivo-cab">
      <h2>${esc(m.nombre)}</h2>
      <span class="etiqueta rol" role="button" tabindex="0" data-nombre="${esc(m.nombre)}" title="Cambiar con qué rangos se evalúa">${ROLES[rol]} ↻</span>
      <span class="tenue mono">${duracion(m.duracion)} · ${m.sample_rate ? m.sample_rate / 1000 + " kHz" : ""}</span>
    </div>
    ${listaVeredicto(veredicto(m, rol))}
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
    const conTeclado = e.detail === 0, nombre = rol.dataset.nombre;
    router(true).then(() => { if (conTeclado) document.querySelector(`.rol[data-nombre="${CSS.escape(nombre)}"]`)?.focus(); });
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
    if (act.estado === "hecho") aviso(`${{ analisis: "Análisis", matchering: "Máster", descarga: "Descarga", mapa: "Mapa", separar: "Separación" }[act.tipo]} terminado: ${act.tema}`);
    else aviso(`Ha fallado: ${act.tema}. Mira el registro.`, true, { texto: "Informar de este error", fn: () => window.informarError?.(contextoFallo(act)) });
    alTerminar?.(act);
    // los que fallan se quedan más rato en el menú, con su enlace «Informar de este error»
    setTimeout(() => { vigilados.delete(t.id); pintarTrabajos(); }, act.estado === "error" ? 60000 : 8000);
  };
  setTimeout(tick, 500);
}

function pintarTrabajos() {
  // si el foco está en «Informar de este error» de un trabajo, se devuelve tras repintar
  const conFoco = document.activeElement?.closest?.("#trabajos [data-trabajo]")?.dataset.trabajo;
  $("#trabajos").innerHTML = [...vigilados.values()].map(({ t }) => `
    <div class="trabajo ${t.estado === "hecho" ? "hecho" : t.estado === "error" ? "error" : ""}">
      ${t.estado === "error" ? "Ha fallado" : { analisis: "Analizando", matchering: "Masterizando", descarga: "Descargando", mapa: "Haciendo el mapa", separar: "Separando" }[t.tipo]} · ${esc(t.tema.split("/").at(-1))}
      <div class="barra"></div>
      ${t.estado === "error" ? `<button type="button" class="trabajo-informar" data-trabajo="${esc(t.id)}" data-abrir-buzon="error" data-contexto="${esc(contextoFallo(t))}">Informar de este error</button>` : ""}
    </div>`).join("");
  if (conFoco) document.querySelector(`#trabajos [data-trabajo="${CSS.escape(conFoco)}"]`)?.focus();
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
      <input class="url" aria-label="Enlace de audio" placeholder="…o pega un enlace (YouTube, SoundCloud, Bandcamp…)" style="flex:1;min-width:260px">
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
    const campo = $(".url", p);
    const bajar = async () => {
      const url = campo.value.trim();
      if (!url) return errorCampo(campo, "Pega un enlace antes de descargar.");
      limpiarCampo(campo);
      try {
        const t = await api("/api/enlace", { method: "POST", body: { destino, url } });
        log.hidden = false; log.dataset.log = t.id; log.textContent = "Empezando…";
        $(".url", p).value = "";
        vigilar(t, act => { if (act.estado === "hecho") setTimeout(alTerminar, 1500); });
      } catch (e) { aviso(e.message, true); }
    };
    accion($(".bajar", p), bajar, "Empezando…");
    campo.onkeydown = e => { if (e.key === "Enter") $(".bajar", p).click(); };
  });
}

// ------------------------------------------------------------ ayudas en lenguaje normal

const AYUDA = {
  lufs: "Volumen que percibe el oído en todo el tema. Un máster de trap comercial suele ir entre -8 y -6 LUFS. Un premaster, mucho más bajo (-18 a -12).",
  true_peak: "El pico real que queda al convertir a MP3 o al subirlo a Spotify. Si pasa de -1, puede distorsionar.",
  lra: "Cuánto cambia el volumen entre las partes flojas y las fuertes. En trap suele estar entre 3 y 6.",
  pico: "La muestra más alta del archivo. En un premaster conviene que quede entre -6 y -3 para dejar margen al máster.",
  crest: "Diferencia entre los picos y el volumen medio. Cuanto más bajo, más aplastado. Si cae mucho del premaster al máster, se pierde pegada.",
};

const STEM = /(808|bombo|kick|hat|caja|snare|clap|voz|vocal|vox|adlib|bajo|bass|melod|synth|sinte|pad|perc|fx|guitar|piano|keys|stem)/i;
const sinWav = n => n.replace(/\.wav$/i, "");

// Qué archivo del tema es el premaster: el que elija el usuario, el que se llame «mezcla/premaster/mix»
// o, si no, el primero que no parezca una pista suelta.
function elegirPremaster(t) {
  const guardado = localStorage.getItem("pre:" + t.carpeta);
  return t.wavs.find(w => w.nombre === guardado)
    || t.wavs.find(w => adivinarRol(sinWav(w.nombre)) === "mezcla")
    || t.wavs.find(w => !STEM.test(w.nombre) && adivinarRol(sinWav(w.nombre)) !== "master")
    || t.wavs[0];
}

function rolDe(nombre, t) {
  const n = nombre.toLowerCase();
  if (rolesElegidos[n]) return rolesElegidos[n];
  if (t) {
    const pre = elegirPremaster(t);
    if (pre && sinWav(pre.nombre).toLowerCase() === n) return "mezcla";
  }
  return adivinarRol(nombre);
}

// Lista de frases [nivel, texto] que explican unas medidas sin tecnicismos
function veredicto(m, rol) {
  const out = [];
  if (!m) return out;
  if (rol === "mezcla") {
    if ((m.true_peak ?? -99) > -1 || (m.pico ?? -99) > -1) {
      out.push(["mal", `Llega casi a 0 dB (pico ${fmt(m.pico)} dB): parece que lleva el limitador del master puesto. Quítalo en FL y vuelve a exportar. Si no, el máster saldrá flojo.`]);
    } else if ((m.pico ?? -99) > -3) {
      out.push(["ojo", `Tiene poco margen (pico ${fmt(m.pico)} dB). Lo ideal es que los picos queden entre -6 y -3.`]);
    }
    if ((m.lufs ?? -99) > -12 && !out.length) out.push(["ojo", `Está bastante alto para un premaster (${fmt(m.lufs)} LUFS). Baja el master de FL unos dB antes de exportar.`]);
    if (!out.length) out.push(["ok", `Buen premaster: tiene margen (pico ${fmt(m.pico)} dB) y no parece limitado. Listo para masterizar.`]);
  } else if (rol === "master") {
    if (m.lufs != null) {
      if (m.lufs < -8.5) out.push(["ojo", `Se queda flojo (${fmt(m.lufs)} LUFS): sonará más bajo que otros temas de trap. Lo normal es -8 a -6.`]);
      else if (m.lufs > -5.5) out.push(["ojo", `Muy alto (${fmt(m.lufs)} LUFS): puede sonar aplastado. Lo normal es -8 a -6.`]);
      else out.push(["ok", `Volumen comercial de trap (${fmt(m.lufs)} LUFS).`]);
    }
    if ((m.true_peak ?? -99) > -1) out.push(["mal", `Los picos pasan de -1 dBTP (${fmt(m.true_peak)}): puede distorsionar al subirlo a plataformas.`]);
    else if (m.true_peak != null) out.push(["ok", `Picos seguros para Spotify y YouTube (${fmt(m.true_peak)} dBTP).`]);
  }
  return out;
}

function listaVeredicto(v) {
  if (!v.length) return "";
  const ico = { ok: "✓", ojo: "!", mal: "✕" };
  return `<ul class="veredicto">${v.map(([n, t]) => `<li class="${n}"><span>${ico[n]}</span>${esc(t)}</li>`).join("")}</ul>`;
}

// Resultado de un máster de Matchering explicado: compara mezcla, máster y referencia
function veredictoMaster(m) {
  const med = m.analisis?.medidas || [];
  const master = med.find(x => /_master_matchering/i.test(x.nombre));
  if (!master) return [];
  const mezcla = med.find(x => master.nombre.startsWith(x.nombre) && x !== master);
  const ref = med.find(x => x !== master && x !== mezcla);
  const out = veredicto(master, "master");
  if (ref && master.lufs != null && ref.lufs != null) {
    const d = master.lufs - ref.lufs;
    if (Math.abs(d) <= 1) out.unshift(["ok", `Ha llegado al volumen de la referencia (${fmt(d)} LU de diferencia).`]);
    else out.unshift(["ojo", `Se queda ${fmt(Math.abs(d))} LU ${d < 0 ? "por debajo" : "por encima"} de la referencia.`]);
  }
  if (mezcla && ((mezcla.true_peak ?? -99) > -1 || (mezcla.pico ?? -99) > -1)) {
    out.push(["mal", "Motivo probable: el premaster ya venía limitado y Matchering no tiene margen. Exporta sin el limitador del master y vuelve a masterizar."]);
  }
  if (mezcla && master.crest != null && mezcla.crest != null && mezcla.crest - master.crest > 6) {
    out.push(["ojo", `Pierde bastante pegada (el crest factor baja ${fmt(mezcla.crest - master.crest)} dB). Escúchalo a la misma loudness antes de darlo por bueno.`]);
  }
  return out;
}

// ------------------------------------------------------------ inicio

const TIPO_TXT = { Mix: "Máster", Diagnostico: "Revisión de mezcla", Pistas: "Mezcla por pistas" };
// iconos de línea (mismo trazo que los del menú lateral)
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONO = {
  master: svg('<path d="M3 12h3l3-8 4 16 3-8h5"/>'),
  revisar: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  pistas: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
};
const TIPO_CLASE = { Mix: "mix", Diagnostico: "diag", Pistas: "pistas" };

async function vistaTemas() {
  const gen = router.n;
  const temas = await api("/api/temas");
  const progreso = t => t.tipo === "Mix"
    ? [t.wavs > 0, t.analisis > 0, t.masters > 0].filter(Boolean).length / 3
    : t.tipo === "Pistas" ? [t.wavs > 1, t.mapas > 0, t.mapas > 1].filter(Boolean).length / 3
    : [t.wavs > 0, t.analisis > 0].filter(Boolean).length / 2;
  const estadoTxt = t => t.tipo === "Pistas" ? (t.wavs < 2 ? "Falta subir las pistas" : !t.mapas ? "Falta hacer el mapa" : t.mapas > 1 ? "Mapa repetido" : "Mapa hecho")
    : !t.wavs ? "Falta subir el audio" : !t.analisis ? "Falta analizar"
    : t.tipo === "Mix" && !t.masters ? "Listo para masterizar" : t.tipo === "Mix" ? "Masterizado" : "Analizado";
  vigente(gen), vista.innerHTML = `
    <div class="hero">
      <div>
        <h1>Hola 👋</h1>
        <p>Sube tu tema, analízalo y masterízalo contra una referencia. Cada tema te guía paso a paso.</p>
      </div>
    </div>
    <div class="nuevo">
      <button class="opcion t-mix" data-tipo="Mix"><span class="ico">${ICONO.master}</span><b>Masterizar un tema</b><span>Sube el premaster de FL, elige una referencia y saca el máster.</span></button>
      <button class="opcion t-diag" data-tipo="Diagnostico"><span class="ico">${ICONO.revisar}</span><b>Revisar una mezcla</b><span>Analiza la mezcla y pide a Claude hasta 5 ajustes concretos para FL.</span></button>
      <button class="opcion t-pistas" data-tipo="Pistas"><span class="ico">${ICONO.pistas}</span><b>Mezclar por pistas</b><span>Sube los stems: la app te dice qué choca con qué y cómo arreglarlo en FL.</span></button>
    </div>
    <div class="panel" id="nt" hidden>
      <h2 id="nt-titulo"></h2>
      <div class="fila" style="margin-top:10px">
        <input id="nt-nombre" aria-label="Nombre del tema" placeholder="Nombre del tema o beat" style="flex:1;min-width:240px">
        <button class="primario" id="nt-crear">Crear y seguir</button>
        <button id="nt-cancelar" class="fantasma">Cancelar</button>
      </div>
    </div>
    <div class="seccion"><h2 class="rotulo">Mis temas</h2><span class="tenue mono">${temas.length}</span></div>
    ${temas.length ? `<div class="rejilla">${temas.map(t => `
      <a class="panel tema t-${TIPO_CLASE[t.tipo]}" href="#/tema/${encodeURIComponent(t.tipo)}/${encodeURIComponent(t.nombre)}">
        <span class="etiqueta ${TIPO_CLASE[t.tipo]}">${TIPO_TXT[t.tipo]}</span>
        <h3>${esc(t.nombre)}</h3>
        <div class="progreso"><i style="width:${Math.round(progreso(t) * 100)}%"></i></div>
        <div class="contadores"><span>${estadoTxt(t)}</span><span class="tenue mono">${fecha(t.modificado)}</span></div>
      </a>`).join("")}</div>`
      : vacio("Aún no hay temas", "Empieza con uno de los tres botones de arriba: masterizar, revisar una mezcla o mezclar por pistas.")}`;
  let tipo = "Mix";
  vista.querySelectorAll(".opcion").forEach(b => (b.onclick = () => {
    tipo = b.dataset.tipo;
    vista.querySelectorAll(".opcion").forEach(x => x.classList.toggle("activa", x === b));
    $("#nt").hidden = false;
    $("#nt-titulo").textContent = { Mix: "¿Cómo se llama el tema que vas a masterizar?", Diagnostico: "¿Cómo se llama la mezcla que quieres revisar?", Pistas: "¿Cómo se llama el tema que vas a mezclar?" }[tipo];
    $("#nt-nombre").focus();
  }));
  $("#nt-cancelar").onclick = () => { $("#nt").hidden = true; vista.querySelectorAll(".opcion").forEach(x => x.classList.remove("activa")); };
  const crear = async () => {
    const nombre = $("#nt-nombre").value.trim();
    if (!nombre) return errorCampo($("#nt-nombre"), "Ponle nombre al tema.");
    try {
      const t = await api("/api/temas", { method: "POST", body: { tipo, nombre } });
      location.hash = `#/tema/${encodeURIComponent(t.tipo)}/${encodeURIComponent(t.nombre)}`;
    } catch (e) { aviso(e.message, true); }
  };
  accion($("#nt-crear"), crear, "Creando…");
  $("#nt-nombre").onkeydown = e => { if (e.key === "Enter") $("#nt-crear").click(); };
}

// ------------------------------------------------------------ tema

let pestanaTema = "guia";

async function vistaTema(tipo, nombre) {
  const gen = router.n;
  const t = await api(`/api/tema/${encodeURIComponent(tipo)}/${encodeURIComponent(nombre)}`);
  t.refs = await api("/api/referencias").catch(() => []);
  const pestanas = tipo === "Pistas"
    ? [["guia", "Paso a paso"], ["archivos", `Pistas (${t.wavs.length})`], ["mapa", `Mapa (${t.mapas.length})`], ["comparar", "Comparar"], ["notas", "Notas"]]
    : [["guia", "Paso a paso"], ["archivos", `Archivos (${t.wavs.length})`], ["analisis", `Análisis (${t.analisis.length})`],
      ...(tipo === "Mix" ? [["master", `Másters (${t.masters.length})`]] : []), ["comparar", "Comparar"], ["versiones", "Versiones"], ["notas", "Notas"]];
  if (!pestanas.some(([k]) => k === pestanaTema)) pestanaTema = "guia";
  vigente(gen), vista.innerHTML = `
    <div class="cabecera">
      <a href="#/temas" class="tenue" style="text-decoration:none">← Mis temas</a>
      <h1>${esc(t.nombre)}</h1>
      <span class="etiqueta ${TIPO_CLASE[tipo]}">${TIPO_TXT[tipo]}</span>
      <div class="acciones">
        ${ESTADO.puede_abrir ? `<button id="abrir" title="Abre la carpeta del tema en tu ordenador">Abrir carpeta</button>` : ""}
      </div>
    </div>
    <div class="pestanas" role="tablist" aria-label="Partes del tema">${pestanas.map(([k, n]) => `<button role="tab" id="tab-${k}" aria-controls="contenido" aria-selected="${k === pestanaTema}" tabindex="${k === pestanaTema ? 0 : -1}" data-p="${k}" class="${k === pestanaTema ? "activa" : ""}">${n}</button>`).join("")}</div>
    <div id="contenido" role="tabpanel" aria-labelledby="tab-${pestanaTema}"></div>`;
  vista.querySelectorAll(".pestanas button").forEach(b => (b.onclick = async e => {
    pestanaTema = b.dataset.p;
    const conTeclado = e.detail === 0;
    await router();
    if (conTeclado) $(`.pestanas button[data-p="${pestanaTema}"]`)?.focus();
  }));
  // flechas izquierda/derecha, Inicio y Fin: van a la pestaña de al lado (y la abren), como en cualquier programa
  $(".pestanas", vista).onkeydown = e => {
    const botones = [...vista.querySelectorAll(".pestanas button")];
    const i = botones.indexOf(document.activeElement);
    if (i < 0) return;
    const j = { ArrowRight: (i + 1) % botones.length, ArrowLeft: (i - 1 + botones.length) % botones.length, Home: 0, End: botones.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    botones[j].focus();
    botones[j].click();
  };
  if ($("#abrir")) $("#abrir").onclick = () => api("/api/abrir", { method: "POST", body: { ruta: t.carpeta } }).catch(e => aviso(e.message, true));
  const c = $("#contenido");
  ({ guia: pGuia, mapa: pMapa, archivos: pArchivos, analisis: pAnalisis, master: pMaster, comparar: pComparar, versiones: pVersiones, notas: pNotas })[pestanaTema](c, t);
}

// Volver a pintar el tema por el router: así también salen «cargando» y el error con «Reintentar».
const recargar = t => () => {
  if (location.hash === `#/tema/${encodeURIComponent(t.tipo)}/${encodeURIComponent(t.nombre)}`) return router(true);
};

function trabajoEnCurso(t, tipo) {
  return [...vigilados.values()].map(v => v.t).find(x => x.tema === `${t.tipo}/${t.nombre}` && x.tipo === tipo && x.estado === "en curso");
}

async function lanzarAnalisis(t) {
  try {
    const tr = await api("/api/analizar", { method: "POST", body: { tipo: t.tipo, nombre: t.nombre } });
    vigilar(tr, recargar(t));
    await recargar(t)();
  } catch (e) { aviso(e.message, true); }
}

function ultimoAnalisisDe(t, wav) {
  for (const a of t.analisis.slice().reverse()) {
    const m = a.medidas.find(x => x.nombre === sinWav(wav.nombre));
    if (m) return { a, m };
  }
  return null;
}

function refElegida(t) {
  const r = localStorage.getItem("ref:" + t.carpeta);
  const usada = (t.masters.at(-1)?.analisis?.medidas || []).map(m => m.nombre);
  return t.refs.find(x => x.ruta === r) || (t.refs.length === 1 ? t.refs[0] : null)
    || t.refs.find(x => usada.includes(sinWav(x.nombre)));
}

function notasEscritas(t) {
  return t.notas.split("\n").some(l => /^-\s*\S/.test(l)) || (t.notas.trim() && !t.notas.includes("Qué oigo"));
}

// Pasos del flujo de cada tipo de tema
function pasos(t) {
  const pre = elegirPremaster(t);
  const analizado = pre && ultimoAnalisisDe(t, pre);
  const analisisAlDia = analizado && analizado.a.fecha >= pre.modificado - 1;
  if (t.tipo === "Pistas") {
    const m = t.mapas.at(-1);
    return [
      { id: "pistas", titulo: "Sube las pistas", hecho: t.wavs.length > 1, resumen: t.wavs.length ? `${t.wavs.length} pistas` : "Los stems exportados de FL" },
      { id: "mapa", titulo: "Haz el mapa", hecho: !!m, resumen: m ? `${m.choques.length} choques, ${m.avisos.length} avisos` : "Qué choca con qué" },
      { id: "arreglar", titulo: "Arréglalo en FL", hecho: t.mapas.length > 1, resumen: "Aplica y vuelve a mirar" },
      { id: "amaster", titulo: "Pásalo a máster", hecho: !!localStorage.getItem("pmx:" + t.carpeta), resumen: "Exporta la mezcla y masteriza" },
    ];
  }
  if (t.tipo === "Mix") {
    return [
      { id: "subir", titulo: "Sube el premaster", hecho: !!pre, resumen: pre ? pre.nombre : "Tu mezcla exportada de FL" },
      { id: "analizar", titulo: "Analízalo", hecho: !!analisisAlDia, resumen: analisisAlDia ? "Analizado" : "Comprueba que está bien exportado" },
      { id: "referencia", titulo: "Elige referencia", hecho: !!refElegida(t), resumen: refElegida(t) ? sinWav(refElegida(t).nombre) : "El sonido que quieres conseguir" },
      { id: "masterizar", titulo: "Masteriza", hecho: t.masters.length > 0, resumen: t.masters.length ? `${t.masters.length} máster(s)` : "Matchering, en 1–2 minutos" },
      { id: "comparar", titulo: "Escucha y compara", hecho: !!localStorage.getItem("cmp:" + t.carpeta), resumen: "Al mismo volumen, sin trampas" },
    ];
  }
  return [
    { id: "subir", titulo: "Sube la mezcla", hecho: !!pre, resumen: pre ? pre.nombre : "Mezcla y pistas sospechosas" },
    { id: "notas", titulo: "Escribe lo que oyes", hecho: notasEscritas(t), resumen: "Tu oído manda" },
    { id: "analizar", titulo: "Analízala", hecho: !!analisisAlDia, resumen: analisisAlDia ? "Analizada" : "Números y gráficas" },
    { id: "claude", titulo: "Pide ajustes a Claude", hecho: !!localStorage.getItem("paq:" + t.carpeta), resumen: "Hasta 5 ajustes para FL" },
    { id: "repetir", titulo: "Aplica y repite", hecho: t.analisis.length > 1, resumen: "Compara versiones" },
  ];
}

function pGuia(c, t) {
  const ps = pasos(t);
  const actual = ps.find(p => !p.hecho) || ps.at(-1);
  const sel = ps.find(p => p.id === c.dataset.paso) || actual;
  c.innerHTML = `
    <div class="pasos">${ps.map((p, i) => `
      <button class="paso ${p.hecho ? "hecho" : ""} ${p === actual ? "actual" : ""} ${p === sel ? "sel" : ""}" data-paso="${p.id}">
        <span class="num">${p.hecho ? "✓" : i + 1}</span>
        <span class="txt"><b>${p.titulo}</b><small>${esc(p.resumen)}</small></span>
      </button>`).join("")}</div>
    <div id="paso"></div>`;
  c.querySelectorAll(".paso").forEach(b => (b.onclick = e => {
    c.dataset.paso = b.dataset.paso; pGuia(c, t);
    if (e.detail === 0) c.querySelector(`.paso[data-paso="${b.dataset.paso}"]`)?.focus();
  }));
  const caja = $("#paso", c);
  const siguiente = () => {
    const i = ps.indexOf(sel);
    return ps[i + 1] ? `<button class="enlace-sig" data-ir="${ps[i + 1].id}">Siguiente: ${ps[i + 1].titulo} →</button>` : "";
  };
  const html = PASOS[sel.id](t, caja);
  if (typeof html === "string") caja.innerHTML = `<div class="panel paso-detalle">${html}<div class="pie-paso">${sel.hecho ? siguiente() : ""}</div></div>`;
  caja.querySelectorAll("[data-ir]").forEach(b => (b.onclick = () => { c.dataset.paso = b.dataset.ir; pGuia(c, t); }));
  PASOS_ACTIVAR[sel.id]?.(caja, t, c);
}

const PASOS = {
  subir: t => {
    const pre = elegirPremaster(t);
    const mix = t.tipo === "Mix";
    return `
      <h2>${mix ? "1. Sube el premaster" : "1. Sube la mezcla"}</h2>
      <p>${mix ? "El premaster es tu mezcla terminada, exportada de FL Studio <b>sin el limitador del master</b>. Así el máster tiene margen para sonar fuerte sin aplastarse."
        : "Sube la mezcla completa. Si alguna pista te da problemas (la voz, el 808…), súbela también por separado: así se ve qué choca con qué."}</p>
      <ul class="consejos">
        <li>Quita el limitador (o Maximus) del master de FL. Deja el compresor suave y la EQ.</li>
        <li>Que los picos queden entre -6 y -3 dB en el medidor de FL.</li>
        <li>Exporta en WAV de 24 bits. Archivo › Exportar › WAV.</li>
      </ul>
      ${panelAnadir(t.carpeta, "Añadir audio", "Arrastra aquí el archivo o elígelo. También vale un enlace. Nunca se sobrescribe nada.")}
      ${t.wavs.length > 1 ? `<label class="eleccion">¿Cuál es ${mix ? "el premaster" : "la mezcla completa"}?
        <select id="g-pre">${t.wavs.map(w => `<option value="${esc(w.nombre)}" ${w === pre ? "selected" : ""}>${esc(w.nombre)}</option>`).join("")}</select></label>` : ""}
      ${pre ? `<p class="hecho-txt">✓ ${mix ? "Premaster" : "Mezcla"}: <b>${esc(pre.nombre)}</b> · ${duracion(pre.duracion)} · ${pre.sample_rate ? pre.sample_rate / 1000 + " kHz" : ""} ${esc(pre.formato || "")}</p>` : ""}`;
  },
  analizar: t => {
    const pre = elegirPremaster(t);
    const tr = trabajoEnCurso(t, "analisis");
    const r = pre && ultimoAnalisisDe(t, pre);
    const rol = t.tipo === "Mix" ? "mezcla" : rolDe(sinWav(pre?.nombre || ""), t);
    return `
      <h2>${t.tipo === "Mix" ? "2. Analiza el premaster" : "3. Analiza la mezcla"}</h2>
      <p>La app mide el volumen, los picos, la dinámica y el reparto de graves, medios y agudos. ${t.tipo === "Mix" ? "Sirve para comprobar que el premaster está bien exportado antes de masterizar." : "Con esos datos, Claude localiza la causa de lo que oyes."}</p>
      ${!pre ? `<p class="tenue">Primero sube el audio.</p>` : tr ? `<p>Analizando… tarda unos segundos por archivo.</p><pre class="log" data-log="${tr.id}">${esc(tr.log.join("\n"))}</pre>`
        : `<button class="primario grande" id="g-analizar">${r ? "Analizar otra vez" : "Analizar"}</button>`}
      ${r ? `<h3 style="margin-top:20px">Qué dice el análisis de «${esc(pre.nombre)}»</h3>
        ${listaVeredicto(veredicto(r.m, rol))}
        ${tarjetasMedidas(r.m, rol)}
        <p class="tenue" style="margin-top:10px">Gráficas y detalle en la pestaña <a href="#" data-pestana="analisis">Análisis</a>.</p>` : ""}`;
  },
  referencia: t => {
    const elegida = refElegida(t);
    return `
      <h2>3. Elige una referencia</h2>
      <p>Una referencia es un tema ya publicado que suena como quieres que suene el tuyo. Matchering copia su color (graves, brillo, anchura) y su volumen. Elige uno del mismo estilo y con un tempo y una instrumentación parecidos.</p>
      ${t.refs.length ? `<div class="refs">${t.refs.map(r => `
        <label class="ref ${r === elegida ? "activa" : ""}"><input type="radio" name="ref" value="${esc(r.ruta)}" ${r === elegida ? "checked" : ""}>
          <span><b>${esc(sinWav(r.nombre))}</b><small>${duracion(r.duracion)}</small></span></label>`).join("")}</div>` : ""}
      <details class="mas" ${t.refs.length ? "" : "open"}><summary>+ Añadir una referencia nueva</summary>
        ${panelAnadir("Referencias", "Añadir referencia", "Mejor en WAV o FLAC. Un enlace de YouTube vale para orientarse, pero llega comprimido.")}
      </details>`;
  },
  masterizar: t => {
    const pre = elegirPremaster(t);
    const ref = refElegida(t);
    const tr = trabajoEnCurso(t, "matchering");
    const r = pre && ultimoAnalisisDe(t, pre);
    const limitado = r && ((r.m.true_peak ?? -99) > -1 || (r.m.pico ?? -99) > -1);
    const ultimo = t.masters.at(-1);
    return `
      <h2>4. Masteriza</h2>
      <p>Matchering iguala tu premaster a la referencia: mismo color, mismo volumen y picos seguros para plataformas. Tarda 1–2 minutos. Cada máster se guarda aparte; tu premaster no se toca.</p>
      <div class="resumen-master">
        <div><small>Premaster</small><b>${pre ? esc(pre.nombre) : "—"}</b></div>
        <div><small>Referencia</small><b>${ref ? esc(ref.nombre) : "—"}</b></div>
      </div>
      ${limitado ? `<div class="alerta">${listaVeredicto([veredicto(r.m, "mezcla")[0]])}<span class="tenue">Puedes masterizar igualmente, pero el resultado saldrá más flojo que la referencia.</span></div>` : ""}
      ${!pre ? `<p class="tenue">Falta el premaster (paso 1).</p>` : !ref ? `<p class="tenue">Falta elegir la referencia (paso 3).</p>`
        : tr ? `<p>Masterizando… no cierres la app.</p><pre class="log" data-log="${tr.id}">${esc(tr.log.join("\n"))}</pre>`
        : `<button class="primario grande" id="g-master">${t.masters.length ? "Masterizar otra vez" : "Masterizar"}</button>
           <details class="mas"><summary>Opciones avanzadas</summary><label>Techo de picos (dBTP)<input id="g-tp" type="number" step="0.1" value="-1.0" style="width:90px"></label>
           <p class="tenue">-1 es lo seguro para Spotify, Apple Music y YouTube.</p></details>`}
      ${ultimo ? `<h3 style="margin-top:20px">Resultado de ${esc(ultimo.nombre.replace("master_matchering_", "máster "))}</h3>
        ${listaVeredicto(veredictoMaster(ultimo))}
        ${ultimo.wavs.map(w => `<audio controls preload="none" src="${archivoUrl(w.ruta)}"></audio>`).join("")}
        <p class="tenue">Tabla completa y gráficas en la pestaña <a href="#" data-pestana="master">Másters</a>.</p>` : ""}`;
  },
  comparar: t => `
      <h2>5. Escucha y compara</h2>
      <p>El oído engaña: lo que suena más fuerte siempre parece mejor. Aquí escuchas premaster, máster y referencia <b>al mismo volumen</b> y cambias entre ellos sin cortes con las teclas 1, 2 y 3.</p>
      <ul class="consejos">
        <li>Fíjate en el 808 y el bombo: ¿siguen pegando en el máster?</li>
        <li>¿La voz se entiende igual o mejor que en el premaster?</li>
        <li>Pruébalo también en el móvil y en cascos baratos.</li>
      </ul>
      <button class="primario grande" data-pestana="comparar">Abrir el comparador</button>`,
  notas: t => `
      <h2>2. Escribe lo que oyes</h2>
      <p>Tu oído manda: los números solo sirven para encontrar la causa. Describe con tus palabras qué no te gusta y en qué parte del tema (verso, estribillo, drop).</p>
      <p class="tenue">Ejemplos: «la voz se pierde en el estribillo», «el 808 retumba», «suena turbio», «los hats chirrían».</p>
      <textarea id="g-notas">${esc(t.notas)}</textarea><div class="sep"></div>
      <button class="primario" id="g-guardar-notas">Guardar notas</button>`,
  claude: t => `
      <h2>4. Pide ajustes a Claude</h2>
      <p>Descarga el paquete (números, gráficas y tus notas) y pásaselo a Claude en el chat. Te devolverá un diagnóstico corto y hasta 5 ajustes concretos para FL: qué pista, qué plugin, qué valor y qué escuchar para comprobarlo.</p>
      ${t.analisis.length ? `<a class="boton primario grande" id="g-paquete" href="/api/paquete/${encodeURIComponent(t.tipo)}/${encodeURIComponent(t.nombre)}">Descargar paquete para Claude</a>`
        : `<p class="tenue">Primero analiza la mezcla (paso 3).</p>`}`,
  repetir: t => `
      <h2>5. Aplica los ajustes y repite</h2>
      <p>Aplica los ajustes en FL, vuelve a exportar la mezcla con el mismo nombre (se guardará como «(2)») y analiza otra vez. En <a href="#" data-pestana="versiones">Versiones</a> verás qué ha mejorado entre una ronda y otra.</p>
      <p class="tenue">Cuando la mezcla te convenza, crea un tema de «Masterizar» y súbela como premaster.</p>
      ${panelAnadir(t.carpeta, "Subir la nueva versión", "Arrastra aquí la mezcla re-exportada.")}`,
};

const PASOS_ACTIVAR = {
  subir: (caja, t) => {
    activarAnadir(caja, recargar(t));
    const s = $("#g-pre", caja);
    if (s) s.onchange = () => { localStorage.setItem("pre:" + t.carpeta, s.value); recargar(t)(); };
  },
  analizar: (caja, t) => accion($("#g-analizar", caja), () => lanzarAnalisis(t), "Empezando…"),
  referencia: (caja, t) => {
    caja.querySelectorAll("input[name=ref]").forEach(i => (i.onchange = () => { localStorage.setItem("ref:" + t.carpeta, i.value); recargar(t)(); }));
    activarAnadir(caja, recargar(t));
  },
  masterizar: (caja, t) => {
    accion($("#g-master", caja), async () => {
      const ref = refElegida(t);
      localStorage.setItem("ref:" + t.carpeta, ref.ruta);
      try {
        const tr = await api("/api/matchering", { method: "POST", body: { tipo: t.tipo, nombre: t.nombre, mezcla: elegirPremaster(t).nombre, referencia: ref.ruta, techo_tp: parseFloat($("#g-tp", caja)?.value || "-1") } });
        vigilar(tr, recargar(t));
        await recargar(t)();
      } catch (e) { aviso(e.message, true); }
    }, "Empezando…");
  },
  notas: (caja, t) => {
    accion($("#g-guardar-notas", caja), async () => {
      try {
        await api(`/api/tema/${encodeURIComponent(t.tipo)}/${encodeURIComponent(t.nombre)}/notas`, { method: "PUT", body: { texto: $("#g-notas", caja).value } });
        aviso("Notas guardadas"); await recargar(t)();
      } catch (e) { aviso(e.message, true); }
    }, "Guardando…");
  },
  claude: (caja, t) => { const a = $("#g-paquete", caja); if (a) a.onclick = () => { localStorage.setItem("paq:" + t.carpeta, "1"); setTimeout(recargar(t), 800); }; },
  repetir: (caja, t) => activarAnadir(caja, recargar(t)),
};

// ------------------------------------------------------------ mezcla por pistas

const NOMBRE_ROL_P = { voz: "Voz", adlibs: "Adlibs", "808": "808", bombo: "Bombo", caja: "Caja/clap", hats: "Hats", perc: "Percusión", bajo: "Bajo", fx: "FX", melodia: "Melodía", otro: "Otro" };
const BANDA_TXT = { sub: "sub (20–60 Hz)", graves: "graves (60–120 Hz)", "graves-medios": "graves-medios (120–250 Hz)", barro: "medios-bajos (250–500 Hz)", medios: "medios (500 Hz–2 kHz)", presencia: "presencia (2–6 kHz)", brillo: "brillo (6–12 kHz)", aire: "aire (12–20 kHz)" };

async function lanzarMapa(t) {
  try {
    const tr = await api("/api/mapa", { method: "POST", body: { tipo: t.tipo, nombre: t.nombre } });
    vigilar(tr, recargar(t));
    await recargar(t)();
  } catch (e) { aviso(e.message, true); }
}

function resumenMapa(m) {
  const malos = m.avisos.filter(a => a[0] === "mal").length;
  const v = [];
  if (malos) v.push(["mal", `${malos} problema(s) de exportación: arréglalos primero, cambian todo lo demás.`]);
  const fuera = m.pistas.filter(p => p.balance);
  v.push(fuera.length ? ["ojo", `${fuera.length} pista(s) con un volumen poco habitual para trap.`] : ["ok", "Los volúmenes están en rangos normales de trap."]);
  v.push(m.choques.length ? ["ojo", `${m.choques.length} choque(s) entre pistas. El más fuerte: ${m.choques[0].a} ↔ ${m.choques[0].b} en ${BANDA_TXT[m.choques[0].banda]}.`]
    : ["ok", "No hay choques fuertes entre pistas."]);
  return v;
}

function recetaMapa(m) {
  const items = [
    ...m.avisos.filter(a => a[0] === "mal").map(a => a[1]),
    ...m.pistas.filter(p => p.balance).map(p => `«${p.nombre}» (${NOMBRE_ROL_P[p.rol]}): ${p.balance.charAt(0).toLowerCase() + p.balance.slice(1)} con el fader del mixer.`),
    ...m.choques.slice(0, 6).map(c => c.consejo),
    ...m.avisos.filter(a => a[0] === "ojo").map(a => a[1]),
  ];
  return items;
}

Object.assign(PASOS, {
  pistas: t => `
      <h2>1. Sube las pistas</h2>
      <p>Exporta cada pista del mixer de FL por separado (stems) y súbelas todas. La app reconoce cada una por su nombre: llámalas <b>voz, adlibs, 808, bombo, caja, hats, melodía…</b></p>
      <ul class="consejos">
        <li>En FL: Archivo › Exportar › WAV, marca «Split mixer tracks». Todas salen desde el compás 1, así se alinean solas.</li>
        <li>Quita el limitador del master y deja picos por debajo de -6 dB en cada pista.</li>
        <li>Con el procesado de cada canal, pero sin el del master.</li>
      </ul>
      ${panelAnadir(t.carpeta, "Añadir pistas", "Arrastra aquí todas las pistas a la vez. Nunca se sobrescribe nada.")}
      ${t.wavs.length ? `<p class="hecho-txt">✓ ${t.wavs.length} pistas: ${t.wavs.map(w => esc(sinWav(w.nombre))).join(", ")}</p>` : ""}`,
  mapa: t => {
    const tr = trabajoEnCurso(t, "mapa");
    const m = t.mapas.at(-1);
    return `
      <h2>2. Haz el mapa de la mezcla</h2>
      <p>La app escucha todas las pistas juntas y te dice qué está demasiado alto o bajo para un tema de trap, qué pistas se pisan entre sí (y en qué frecuencias) y si algo se exportó mal. Tarda unos segundos.</p>
      ${t.wavs.length < 2 ? `<p class="tenue">Primero sube al menos dos pistas.</p>` : tr ? `<p>Haciendo el mapa…</p><pre class="log" data-log="${tr.id}">${esc(tr.log.join("\n"))}</pre>`
        : `<button class="primario grande" id="g-mapa">${m ? "Hacer el mapa otra vez" : "Hacer el mapa"}</button>`}
      ${m ? `<h3 style="margin-top:20px">Lo que ha encontrado</h3>${listaVeredicto(resumenMapa(m))}
        <p class="tenue">Detalle pista a pista en la pestaña <a href="#" data-pestana="mapa">Mapa</a>.</p>` : ""}`;
  },
  arreglar: t => {
    const m = t.mapas.at(-1);
    if (!m) return `<h2>3. Arréglalo en FL</h2><p class="tenue">Primero haz el mapa (paso 2).</p>`;
    const items = recetaMapa(m);
    const hechos = JSON.parse(localStorage.getItem("rec:" + m.carpeta) || "[]");
    return `
      <h2>3. Arréglalo en FL</h2>
      <p>Tu receta, por orden de importancia. Ve marcando lo que hagas. Después vuelve a exportar las pistas que hayas cambiado, súbelas y repite el mapa para comprobar que ha mejorado.</p>
      ${items.length ? `<div class="tareas">${items.map((x, i) => `<label class="tarea ${hechos.includes(i) ? "hecha" : ""}"><input type="checkbox" data-rec="${i}" ${hechos.includes(i) ? "checked" : ""}><span>${esc(x)}</span></label>`).join("")}</div>`
        : `<p class="hecho-txt">✓ Nada importante que arreglar. Confía en tu oído y pasa al máster.</p>`}
      <details class="mas"><summary>+ Subir las pistas cambiadas</summary>${panelAnadir(t.carpeta, "Subir pistas nuevas", "Si el nombre ya existe se guarda como «(2)». Borra o aparta las viejas en la carpeta del tema si no quieres que cuenten.")}</details>`;
  },
  amaster: t => `
      <h2>4. Pásalo a máster</h2>
      <p>Cuando la mezcla te convenza, exporta la mezcla completa desde FL <b>sin el limitador del master</b> y masterízala contra una referencia. Te creo un tema de máster con el mismo nombre y te llevo a él.</p>
      <button class="primario grande" id="g-amaster">Crear el tema de máster</button>`,
});

Object.assign(PASOS_ACTIVAR, {
  pistas: (caja, t) => activarAnadir(caja, recargar(t)),
  mapa: (caja, t) => { const b = $("#g-mapa", caja); if (b) b.onclick = () => lanzarMapa(t); },
  arreglar: (caja, t) => {
    const m = t.mapas.at(-1);
    caja.querySelectorAll("[data-rec]").forEach(i => (i.onchange = () => {
      const sel = [...caja.querySelectorAll("[data-rec]:checked")].map(x => +x.dataset.rec);
      localStorage.setItem("rec:" + m.carpeta, JSON.stringify(sel));
      i.closest(".tarea").classList.toggle("hecha", i.checked);
    }));
    activarAnadir(caja, recargar(t));
  },
  amaster: (caja, t) => {
    $("#g-amaster", caja).onclick = async () => {
      localStorage.setItem("pmx:" + t.carpeta, "1");
      try { await api("/api/temas", { method: "POST", body: { tipo: "Mix", nombre: t.nombre } }); }
      catch (e) { if (!/existe/i.test(e.message)) return aviso(e.message, true); }
      location.hash = `#/tema/Mix/${encodeURIComponent(t.nombre)}`;
    };
  },
});

function pMapa(c, t) {
  const tr = trabajoEnCurso(t, "mapa");
  if (!t.mapas.length && !tr) {
    c.innerHTML = `<div class="panel vacio"><h2>Sin mapa todavía</h2><p>Analiza todas las pistas juntas: volúmenes, choques entre pistas y avisos de exportación.</p>
      <button class="primario" id="m-lanzar" ${t.wavs.length > 1 ? "" : "disabled"}>Hacer el mapa</button></div>`;
    accion($("#m-lanzar", c), () => lanzarMapa(t), "Empezando…");
    return;
  }
  const sel = c.dataset.sel && t.mapas.find(a => a.carpeta === c.dataset.sel) ? c.dataset.sel : t.mapas.at(-1)?.carpeta;
  const m = t.mapas.find(x => x.carpeta === sel);
  c.innerHTML = `
    ${tr ? `<div class="panel en-curso"><h2>Haciendo el mapa…</h2><pre class="log" data-log="${tr.id}">${esc(tr.log.join("\n"))}</pre></div>` : ""}
    ${m ? `<div class="fila"><select id="ver">${t.mapas.map(x => `<option value="${esc(x.carpeta)}" ${x.carpeta === sel ? "selected" : ""}>${esc(x.nombre.replace("mapa_pistas_", "Mapa "))} · ${fecha(x.fecha)}</option>`).join("")}</select>
      <button id="m-lanzar">Hacer el mapa otra vez</button>
      ${m.md ? `<a class="boton" href="${archivoUrl(m.md)}" download>Descargar MAPA.md (para Claude)</a>` : ""}</div>
      ${m.avisos.length ? `<div class="panel"><h2>Avisos de exportación</h2>${listaVeredicto(m.avisos)}</div>` : ""}
      <div class="panel">
        <h2>Volúmenes</h2>
        <p class="tenue">Cada pista comparada con ${m.referencia ? `la voz («${esc(m.referencia)}»)` : "la pista más fuerte"}. Los rangos son orientativos de trap actual: sirven para encontrar lo que se sale, no para mezclar por números.</p>
        <table><tr><th>Pista</th><th>Rol</th><th class="n">Respecto a la voz</th><th class="n">Habitual</th><th class="n">Pico</th><th>Nota</th></tr>
          ${m.pistas.map(p => `<tr><td>${esc(p.nombre)}</td><td>${NOMBRE_ROL_P[p.rol]}</td>
            <td class="n ${p.balance ? "baja" : ""}">${p.rel == null ? "—" : (p.rel > 0 ? "+" : "") + fmt(p.rel)} dB</td>
            <td class="n tenue">${p.rango ? `${p.rango[0]} a ${p.rango[1]}` : "—"}</td>
            <td class="n ${p.pico > -0.3 ? "baja" : ""}">${fmt(p.pico)}</td><td>${esc(p.balance || "")}</td></tr>`).join("")}</table>
      </div>
      <div class="panel">
        <h2>Choques entre pistas</h2>
        <p class="tenue">Dos pistas fuertes en la misma zona de frecuencias a la vez se tapan y la mezcla suena turbia. Se respeta la pista más importante (voz, bombo, 808…) y se recorta la otra.</p>
        ${m.choques.length ? `<div class="choques">${m.choques.map(ch => `<div class="choque">
            <div class="fila"><b>${esc(ch.a)} ↔ ${esc(ch.b)}</b><span class="etiqueta">${BANDA_TXT[ch.banda]}</span><span class="tenue">${Math.round(ch.nivel * 100)} % del tiempo que suenan juntas</span></div>
            <p>${esc(ch.consejo)}</p></div>`).join("")}</div>` : `<p class="hecho-txt">✓ No hay choques fuertes.</p>`}
      </div>` : ""}`;
  if ($("#ver", c)) $("#ver", c).onchange = e => { c.dataset.sel = e.target.value; pMapa(c, t); };
  accion($("#m-lanzar", c), () => lanzarMapa(t), "Empezando…");
}

document.addEventListener("click", e => {
  const p = e.target.closest("[data-pestana]");
  if (!p) return;
  e.preventDefault();
  pestanaTema = p.dataset.pestana;
  router();
});

function pArchivos(c, t) {
  const pre = elegirPremaster(t);
  c.innerHTML = `
    <div class="panel">
      <h2>Archivos del tema</h2>
      <p class="tenue">Pulsa en el tipo de cada archivo para cambiarlo: así la app sabe con qué valores compararlo.</p>
      ${t.wavs.length ? `<table><tr><th>Archivo</th><th>Tipo</th><th class="n">Duración</th><th class="n">Formato</th><th class="n">Tamaño</th><th></th></tr>
        ${t.wavs.map(w => `<tr><td>${esc(w.nombre)}${w === pre && t.tipo !== "Pistas" ? ` <span class="etiqueta mix">${t.tipo === "Mix" ? "premaster" : "mezcla"}</span>` : ""}</td>
          <td><span class="etiqueta rol" role="button" tabindex="0" data-nombre="${esc(sinWav(w.nombre))}" title="Cambiar con qué rangos se evalúa">${ROLES[rolDe(sinWav(w.nombre), t)]} ↻</span></td>
          <td class="n">${duracion(w.duracion)}</td><td class="n">${w.sample_rate ? w.sample_rate / 1000 + " kHz" : ""} ${esc(w.formato || "")}</td><td class="n">${mb(w.tamano)}</td>
          <td><audio controls preload="none" src="${archivoUrl(w.ruta)}" style="height:30px"></audio></td></tr>`).join("")}</table>`
      : `<div class="vacio"><h2>Todavía no hay audio</h2><p>Añádelo en el recuadro de abajo: archivos o un enlace.</p></div>`}
      ${t.otros.length ? `<p class="tenue">Otros archivos: ${t.otros.map(esc).join(", ")}</p>` : ""}
    </div>
    ${panelAnadir(t.carpeta, "Añadir audio", "Premaster, pistas sueltas o un máster de Ozone para comparar. Si el nombre ya existe, se guarda como «(2)».")}`;
  activarAnadir(c, recargar(t));
}

function pAnalisis(c, t) {
  const tr = trabajoEnCurso(t, "analisis");
  if (!t.analisis.length && !tr) {
    c.innerHTML = `<div class="panel vacio"><h2>Sin análisis todavía</h2><p>Mide volumen, picos, dinámica y reparto de frecuencias de cada archivo del tema.</p>
      <button class="primario" id="a-lanzar" ${t.wavs.length ? "" : "disabled"}>Analizar</button></div>`;
    accion($("#a-lanzar", c), () => lanzarAnalisis(t), "Empezando…");
    return;
  }
  const sel = c.dataset.sel && t.analisis.find(a => a.carpeta === c.dataset.sel) ? c.dataset.sel : t.analisis.at(-1)?.carpeta;
  const a = t.analisis.find(x => x.carpeta === sel);
  c.innerHTML = `
    ${tr ? `<div class="panel en-curso"><h2>Analizando…</h2><pre class="log" data-log="${tr.id}">${esc(tr.log.join("\n"))}</pre></div>` : ""}
    ${a ? `<div class="fila"><select id="ver">${t.analisis.map(x => `<option value="${esc(x.carpeta)}" ${x.carpeta === sel ? "selected" : ""}>${esc(x.nombre.replace("analisis_salida_", "Análisis "))} · ${fecha(x.fecha)}</option>`).join("")}</select>
      <button id="a-lanzar">Analizar otra vez</button>
      ${a.resumen ? `<button id="ver-resumen" class="fantasma">Ver texto completo</button>` : ""}</div><pre class="log" id="resumen-txt" hidden></pre>
      ${a.medidas.map(m => bloqueArchivo(m, t)).join("")}
      ${glosario()}` : ""}`;
  if ($("#ver", c)) $("#ver", c).onchange = e => { c.dataset.sel = e.target.value; pAnalisis(c, t); };
  accion($("#a-lanzar", c), () => lanzarAnalisis(t), "Empezando…");
  if ($("#ver-resumen", c)) $("#ver-resumen", c).onclick = async () => {
    const pre = $("#resumen-txt", c);
    if (pre.hidden) pre.textContent = await fetch(archivoUrl(a.resumen)).then(r => r.text());
    pre.hidden = !pre.hidden;
  };
}

function glosario() {
  return `<details class="panel glosario"><summary><h2 style="display:inline">¿Qué significa cada número?</h2></summary>
    <dl>${METRICAS.map(([k, nom]) => `<dt>${nom}</dt><dd>${AYUDA[k]}</dd>`).join("")}
      <dt>Bandas</dt><dd>Qué parte de la energía cae en cada zona de frecuencias. En trap es normal que el sub (20–60 Hz) se lleve mucho. Si los medios-bajos (250–500 Hz) suben demasiado, suena turbio.</dd>
      <dt>Gráficas</dt><dd>Volumen a lo largo del tema (¿crece el estribillo?), espectro medio (dónde hay más energía) y espectrograma (qué suena en cada momento). Haz clic para ampliarlas.</dd></dl></details>`;
}

async function pMaster(c, t) {
  if (!t.masters.length) {
    c.innerHTML = `<div class="panel vacio"><h2>Todavía no hay másters</h2><p>Sigue los pasos de la pestaña «Paso a paso» para hacer el primero.</p><button class="primario" data-pestana="guia">Ir al paso a paso</button></div>`;
    return;
  }
  c.innerHTML = t.masters.slice().reverse().map(m => `
      <div class="panel">
        <div class="fila"><h2>${esc(m.nombre.replace("master_matchering_", "Máster "))}</h2><span class="tenue">${fecha(m.fecha)}</span>
          ${m.wavs.map(w => `<audio controls preload="none" src="${archivoUrl(w.ruta)}" style="height:32px;margin-left:auto"></audio>`).join("")}</div>
        ${listaVeredicto(veredictoMaster(m))}
        ${m.comparacion ? `<details class="mas"><summary>Tabla de comparación</summary>${md(m.comparacion)}</details>` : `<p class="tenue">Sin informe (¿falló el proceso?)</p>`}
        ${m.analisis ? `<details class="mas"><summary>Gráficas de premaster, máster y referencia</summary>${m.analisis.medidas.map(x => bloqueArchivo(x, t)).join("")}</details>` : ""}
      </div>`).join("");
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
  c.innerHTML = `<div class="panel">${cargando()}</div>`;
  const refs = await api("/api/referencias").catch(() => []);
  const candidatos = [
    ...t.wavs.map(w => ({ ruta: w.ruta, nombre: w.nombre })),
    ...t.masters.flatMap(m => m.wavs.map(w => ({ ruta: w.ruta, nombre: `${m.nombre} / ${w.nombre}` }))),
    ...refs.map(r => ({ ruta: r.ruta, nombre: r.ruta })),
  ];
  const ultimoMaster = t.masters.at(-1)?.wavs[0]?.ruta;
  const ref = refElegida(t)?.ruta;
  const premaster = elegirPremaster(t)?.ruta;
  const marcados = new Set([premaster, ultimoMaster, ref].filter(Boolean));
  c.innerHTML = `
    <div class="panel">
      <h2>Comparar a la misma loudness</h2>
      <p class="tenue">Sin igualar, siempre gana el que suena más fuerte. Elige hasta 4 archivos; la app baja los más fuertes hasta el más flojo y cambia entre ellos sin cortar (teclas 1–4, espacio para reproducir).</p>
      <div class="candidatos">${candidatos.map(x => `<label><input type="checkbox" value="${esc(x.ruta)}" ${marcados.has(x.ruta) ? "checked" : ""}> ${esc(x.nombre)}</label>`).join("") || `<div class="vacio"><h2>No hay audio en este tema</h2><p>Súbelo en la pestaña de archivos y vuelve aquí.</p></div>`}</div>
      <div class="sep"></div>
      <button class="primario" id="ab-cargar" ${candidatos.length ? "" : "disabled"}>Cargar</button>
    </div>
    <div id="ab"></div>`;
  accion($("#ab-cargar", c), async () => {
    const rutas = [...c.querySelectorAll(".candidatos input:checked")].map(i => i.value).slice(0, 4);
    if (rutas.length < 1) return aviso("Elige al menos un archivo", true);
    const caja = $("#ab", c);
    caja.innerHTML = `<div class="panel">${cargando()}<p class="tenue">Midiendo y cargando audio…</p></div>`;
    AB.ctx = AB.ctx || new AudioContext();
    try {
      AB.pistas = await Promise.all(rutas.map(async ruta => {
        const [m, buf] = await Promise.all([
          api(`/api/medir?ruta=${encodeURIComponent(ruta)}`),
          fetch(archivoUrl(ruta)).then(r => r.arrayBuffer()).then(b => AB.ctx.decodeAudioData(b)),
        ]);
        return { ruta, nombre: candidatos.find(x => x.ruta === ruta).nombre, lufs: m.lufs, tp: m.true_peak, buffer: buf };
      }));
    } catch (e) { caja.innerHTML = errorPantalla(e.message, "No se pudo cargar el audio"); $(".reintentar", caja).onclick = ev => { ev.stopPropagation(); $("#ab-cargar", c).click(); }; return; }
    AB.activa = 0; AB.offset = 0;
    localStorage.setItem("cmp:" + t.carpeta, "1");
    pintarAB(caja);
  }, "Cargando…");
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
  if (e.code === "Space" && e.target.matches("button, a, [role=button], input[type=checkbox], input[type=range]")) return;
  if (e.code === "Space") { e.preventDefault(); togglePlay(); }
  if (/^Digit[1-4]$/.test(e.code)) elegirAB(+e.code.slice(5) - 1);
});

// ---------------- versiones

function pVersiones(c, t) {
  if (t.analisis.length < 2) { c.innerHTML = vacio("Hace falta más de un análisis", "Aplica los ajustes, re-exporta y vuelve a analizar: aquí verás qué cambió entre rondas."); return; }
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
    }).join("") : vacio("Nada que comparar", "Esos dos análisis no tienen archivos con el mismo nombre.")}`;
  $("#va", c).onchange = e => { c.dataset.a = e.target.value; pVersiones(c, t); };
  $("#vb", c).onchange = e => { c.dataset.b = e.target.value; pVersiones(c, t); };
}

function pNotas(c, t) {
  c.innerHTML = `<div class="panel"><h2>Tus notas</h2><p class="tenue">Lo que oyes manda: los datos solo localizan la causa. Se guardan en notas.txt y van en el paquete para Claude.</p>
    <textarea id="notas">${esc(t.notas)}</textarea><div class="sep"></div><button class="primario" id="g-notas">Guardar notas</button></div>`;
  accion($("#g-notas", c), async () => {
    try { await api(`/api/tema/${encodeURIComponent(t.tipo)}/${encodeURIComponent(t.nombre)}/notas`, { method: "PUT", body: { texto: $("#notas", c).value } }); aviso("Notas guardadas"); }
    catch (e) { aviso(e.message, true); }
  }, "Guardando…");
}

async function vistaReferencias() {
  const gen = router.n;
  const refs = await api("/api/referencias");
  vigente(gen), vista.innerHTML = `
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
      : `<div class="vacio"><h2>No hay referencias</h2><p>Añade temas del subgénero (rage, pluggnb, dark plugg, trap Atlanta) en el recuadro de arriba o en la carpeta Referencias. Matchering las usa como objetivo.</p></div>`}
    </div>`;
  $("#anadir-ref").onclick = () => ($("#caja-ref").hidden = !$("#caja-ref").hidden);
  activarAnadir(vista, vistaReferencias);
  const b = $("#medir-todo");
  accion(b, async () => {
    for (const [i, r] of refs.entries()) {
      try {
        const m = await api(`/api/medir?ruta=${encodeURIComponent(r.ruta)}`);
        const fila = vista.querySelector(`tr[data-i="${i}"]`);
        for (const k of ["lufs", "true_peak", "lra", "crest"]) fila.querySelector(`[data-k="${k}"]`).textContent = fmt(m[k]);
      } catch (e) { aviso(e.message, true); }
    }
    aviso("Medidas listas");
  }, "Midiendo…");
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
  const gen = router.n;
  const hechos = JSON.parse(localStorage.getItem("checklist") || "[]");
  vigente(gen), vista.innerHTML = `
    <div class="cabecera"><h1>Checklist de exportación (FL Studio)</h1><div class="acciones"><button id="ck-reset">Empezar de nuevo</button></div></div>
    <div class="panel">${CHECKLIST.map(([t, d], i) => `<label class="check"><input type="checkbox" data-i="${i}" ${hechos.includes(i) ? "checked" : ""}><span>${esc(t)}<small>${esc(d)}</small></span></label>`).join("")}</div>`;
  vista.querySelectorAll(".check input").forEach(i => (i.onchange = () => {
    const sel = [...vista.querySelectorAll(".check input:checked")].map(x => +x.dataset.i);
    localStorage.setItem("checklist", JSON.stringify(sel));
  }));
  $("#ck-reset").onclick = () => { localStorage.removeItem("checklist"); vistaExportar(); aviso("Checklist vacía", "info"); };
}

function vistaAjustes() {
  const gen = router.n;
  const e = ESTADO;
  vigente(gen), vista.innerHTML = `
    <div class="cabecera"><h1>Ajustes</h1><span class="tenue">${esc(APP())} ${esc(e.version)}</span>
      <div class="acciones"><button id="buscar-act">Buscar actualizaciones</button></div></div>
    <div class="panel">
      <h2>Carpeta de música</h2>
      <p class="tenue">Donde están Diagnostico, Mix, Pistas y Referencias.</p>
      <div class="fila"><input id="raiz" value="${esc(e.raiz)}" style="flex:1;min-width:300px"><button class="primario" id="g-raiz">Guardar</button></div>
      <div class="sep"></div>
      <table>${["Diagnostico", "Mix", "Pistas", "Referencias"].map(c => `<tr><td>${c}</td><td>${e.carpetas[c] ? '<span class="etiqueta ok">existe</span>' : '<span class="etiqueta mal">falta</span>'}</td></tr>`).join("")}</table>
      ${Object.values(e.carpetas).some(v => !v) && e.existe ? `<div class="sep"></div><button id="preparar">Crear las carpetas que faltan</button>` : ""}
    </div>
    <div class="panel">
      <h2>Dependencias de Python</h2>
      <table>${Object.entries(e.dependencias).map(([k, v]) => `<tr><td class="mono">${k}</td><td>${v ? '<span class="etiqueta ok">instalada</span>' : '<span class="etiqueta mal">falta</span>'}</td></tr>`).join("")}</table>
      ${Object.values(e.dependencias).some(v => !v) ? `<p class="tenue">Cierra la app y vuelve a abrir <span class="mono">iniciar.bat</span>: instala lo que falte.</p>` : ""}
    </div>
    <div class="panel">
      <h2>Sugerencias y errores</h2>
      <p class="tenue">¿Algo no funciona o se te ocurre una mejora? Cuéntanoslo desde aquí.</p>
      <div class="fila">
        <button data-abrir-buzon>Enviar una sugerencia</button>
        <button data-abrir-buzon="error">Informar de un error</button>
      </div>
    </div>`;
  accion($("#buscar-act"), async () => {
    const d = await comprobarActualizacion(true);
    if (d.error) aviso(d.error, true, d.descarga ? { texto: "Descargar", fn: () => window.open(d.descarga, "_blank") } : null);
    else if (!d.disponible) aviso(`Ya tienes la última versión (${d.actual})`);
    else aviso("Hay una versión nueva: mira el aviso del menú de la izquierda", "info");
  }, "Buscando…");
  accion($("#g-raiz"), async () => {
    try { ESTADO = await api("/api/config", { method: "POST", body: { raiz: $("#raiz").value } }); aviso("Carpeta guardada"); vistaAjustes(); }
    catch (er) { aviso(er.message, true); }
  }, "Guardando…");
  accion($("#preparar"), async () => {
    try { ESTADO = await api("/api/preparar", { method: "POST" }); vistaAjustes(); } catch (er) { aviso(er.message, true); }
  }, "Creando…");
}

// ------------------------------------------------------------ catálogo y lanzamientos

const NOMBRE_ESTADO = { idea: "Idea", mezcla: "En mezcla", master: "Masterizado", listo: "Listo para salir", programado: "Programado", publicado: "Publicado" };
const AYUDA_ESTADO = {
  idea: "Beats o maquetas que quieres terminar.",
  mezcla: "Tienes el audio y estás mezclando.",
  master: "Ya tiene máster; falta decidir si es el final.",
  listo: "Máster, portada y datos listos, sin fecha.",
  programado: "Subido a la distribuidora con fecha.",
  publicado: "Ya está en las plataformas.",
};

// Tareas de un lanzamiento: [clave, tarea, días respecto a la salida, cómo hacerla]
const TAREAS = [
  ["master", "Máster final elegido", -28, "Escucha los másters en el comparador del tema y quédate con uno."],
  ["portada", "Portada lista (3000×3000 px)", -28, "JPG o PNG cuadrado. Sin logos de plataformas ni texto diminuto: las distribuidoras lo rechazan."],
  ["metadatos", "Datos completos", -25, "Título exacto, artistas, productores, género y letra. Si hay featuring, decide cómo aparece cada uno."],
  ["distribuidora", "Subido a la distribuidora", -21, "Con 3–4 semanas de margen llega a todas las tiendas a la vez y te deja hacer el pitch."],
  ["pitch", "Pitch a playlists de Spotify", -14, "Spotify for Artists › Música › Próximos lanzamientos. Mínimo 7 días antes; mejor con 2–4 semanas."],
  ["presave", "Enlace de pre-save en la bio", -10, "La mayoría de distribuidoras te dan uno al subir el tema."],
  ["snippet", "Snippet para redes", -7, "15–30 s del mejor momento, en vertical, para TikTok, Reels y Shorts."],
  ["anuncio", "Anunciar la fecha", -5, "Portada y fecha en historias y en un post."],
  ["salida", "Día de salida: compartir enlaces", 0, "Pega abajo los enlaces de Spotify, YouTube y SoundCloud y compártelos."],
  ["revision", "Revisar cómo va", 7, "Una semana después: oyentes, guardados y de dónde vienen en Spotify for Artists."],
];

const hoy = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const dia = s => { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d); };
const masDias = (f, n) => { const d = new Date(f); d.setDate(d.getDate() + n); return d; };
const diasHasta = f => Math.round((f - hoy()) / 86400000);
const fechaCorta = d => d.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
const fechaLarga = d => d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
const cuenta = n => n === 0 ? "hoy" : n === 1 ? "mañana" : n > 0 ? `en ${n} días` : n === -1 ? "ayer" : `hace ${-n} días`;

function tareasDe(f) {
  if (!f.fecha) return [];
  const salida = dia(f.fecha);
  return TAREAS.map(([k, t, n, como]) => ({ k, t, como, fecha: masDias(salida, n), hecha: !!f.tareas?.[k] }));
}

function siguienteTarea(f) {
  const t = tareasDe(f).find(x => !x.hecha);
  if (!t) return "";
  const n = diasHasta(t.fecha);
  return `<span class="${n < 0 ? "baja" : n <= 3 ? "ojo-txt" : "tenue"}">${esc(t.t)} · ${cuenta(n)}</span>`;
}

const fichaUrl = f => `#/ficha/${encodeURIComponent(f.id)}`;
const portada = (f, cls = "") => f.portada ? `<img class="portada ${cls}" src="${archivoUrl(f.portada)}" alt="">`
  : `<span class="portada vacia ${cls}">${esc((f.titulo || "?").slice(0, 1).toUpperCase())}</span>`;

let modoCatalogo = localStorage.getItem("modoCatalogo") || "tablero";

async function vistaCatalogo() {
  const gen = router.n;
  const c = await api("/api/catalogo");
  const fichas = c.fichas;
  vigente(gen), vista.innerHTML = `
    <div class="cabecera">
      <h1>Catálogo</h1>
      <div class="segmentos">
        <button data-m="tablero" class="${modoCatalogo === "tablero" ? "activa" : ""}">Tablero</button>
        <button data-m="calendario" class="${modoCatalogo === "calendario" ? "activa" : ""}">Lanzamientos</button>
      </div>
      <div class="acciones"><button class="primario" id="nueva-idea">+ Nueva idea</button></div>
    </div>
    <p class="tenue intro">${modoCatalogo === "tablero"
      ? `Todos tus temas, de la idea a publicado. Los temas de ${esc(APP())} aparecen solos; arrastra una tarjeta a otra columna para cambiar su estado.`
      : "Tus próximos lanzamientos con la cuenta atrás y lo que toca hacer en cada uno. Pon fecha a un tema en su ficha para que aparezca aquí."}</p>
    <div class="panel" id="ni" hidden>
      <div class="fila"><input id="ni-titulo" aria-label="Título de la idea" placeholder="Título de la idea o del tema" style="flex:1;min-width:240px">
        <button class="primario" id="ni-crear">Añadir</button><button id="ni-cancelar" class="fantasma">Cancelar</button></div>
    </div>
    <div id="cat"></div>`;
  vista.querySelectorAll(".segmentos button").forEach(b => (b.onclick = () => { modoCatalogo = b.dataset.m; localStorage.setItem("modoCatalogo", modoCatalogo); vistaCatalogo(); }));
  $("#nueva-idea").onclick = () => { $("#ni").hidden = false; $("#ni-titulo").focus(); };
  $("#ni-cancelar").onclick = () => ($("#ni").hidden = true);
  const crear = async () => {
    if (!$("#ni-titulo").value.trim()) return errorCampo($("#ni-titulo"), "Ponle título a la idea.");
    try {
      const f = await api("/api/catalogo", { method: "POST", body: { datos: { titulo: $("#ni-titulo").value } } });
      location.hash = fichaUrl(f);
    } catch (e) { aviso(e.message, true); }
  };
  accion($("#ni-crear"), crear, "Añadiendo…");
  $("#ni-titulo").onkeydown = e => { if (e.key === "Enter") $("#ni-crear").click(); };
  (modoCatalogo === "tablero" ? pintarTablero : pintarCalendario)($("#cat"), fichas, c);
}

function pintarTablero(caja, fichas, c) {
  caja.innerHTML = `${fichas.length ? "" : vacio("Tu catálogo está vacío", "Añade una idea con «+ Nueva idea» o crea un tema en «Mis temas»: aparecerá aquí solo.")}<div class="tablero">${c.estados.map(e => {
    const col = fichas.filter(f => f.estado === e).sort((a, b) => (a.fecha || "9").localeCompare(b.fecha || "9"));
    return `<div class="columna" data-estado="${e}">
      <div class="col-cab"><b>${NOMBRE_ESTADO[e]}</b><span class="tenue">${col.length}</span></div>
      <small class="tenue col-ayuda">${AYUDA_ESTADO[e]}</small>
      ${col.map(f => `<a class="tarjeta" draggable="true" data-id="${esc(f.id)}" href="${fichaUrl(f)}">
        ${portada(f, "mini")}
        <span class="t-txt"><b>${esc(f.titulo)}</b>
          <small>${f.fecha ? `${fechaCorta(dia(f.fecha))} · ` : ""}${f.tema ? TIPO_TXT[f.tema.tipo] : "Idea"}</small>
          ${f.fecha && e !== "publicado" ? `<small>${siguienteTarea(f)}</small>` : ""}</span></a>`).join("") || `<div class="col-vacia">Arrastra aquí</div>`}
    </div>`;
  }).join("")}</div>`;
  caja.querySelectorAll(".tarjeta").forEach(t => {
    t.ondragstart = ev => { ev.dataTransfer.setData("text/plain", t.dataset.id); t.classList.add("arrastrando"); };
    t.ondragend = () => t.classList.remove("arrastrando");
  });
  caja.querySelectorAll(".columna").forEach(col => {
    col.ondragover = ev => { ev.preventDefault(); col.classList.add("encima"); };
    col.ondragleave = () => col.classList.remove("encima");
    col.ondrop = async ev => {
      ev.preventDefault(); col.classList.remove("encima");
      const id = ev.dataTransfer.getData("text/plain");
      try { await api(`/api/catalogo/${encodeURIComponent(id)}`, { method: "PUT", body: { datos: { estado: col.dataset.estado } } }); vistaCatalogo(); }
      catch (e) { aviso(e.message, true); }
    };
  });
}

function pintarCalendario(caja, fichas) {
  const con = fichas.filter(f => f.fecha).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const proximos = con.filter(f => diasHasta(dia(f.fecha)) >= -7 && f.estado !== "publicado" || diasHasta(dia(f.fecha)) >= 0);
  const pasados = con.filter(f => !proximos.includes(f)).reverse();
  const sinFecha = fichas.filter(f => !f.fecha && ["master", "listo"].includes(f.estado));
  caja.innerHTML = `
    ${proximos.length ? proximos.map(f => {
      const n = diasHasta(dia(f.fecha));
      const ts = tareasDe(f);
      const pend = ts.filter(t => !t.hecha);
      const atrasadas = pend.filter(t => diasHasta(t.fecha) < 0);
      return `<a class="panel lanzamiento" href="${fichaUrl(f)}">
        ${portada(f)}
        <div class="l-txt">
          <div class="fila"><h2>${esc(f.titulo)}</h2><span class="etiqueta">${NOMBRE_ESTADO[f.estado]}</span></div>
          <div class="tenue">${fechaLarga(dia(f.fecha))}</div>
          <div class="progreso"><i style="width:${Math.round(100 * (ts.length - pend.length) / ts.length)}%"></i></div>
          <small>${ts.length - pend.length} de ${ts.length} tareas hechas${atrasadas.length ? ` · <span class="baja">${atrasadas.length} atrasada(s)</span>` : ""}</small>
          ${pend[0] ? `<small>Siguiente: ${siguienteTarea(f)}</small>` : `<small class="sube">Todo hecho</small>`}
        </div>
        <div class="cuenta-atras"><b>${n > 0 ? n : n === 0 ? "¡Hoy!" : "Fuera"}</b><small>${n > 0 ? (n === 1 ? "día" : "días") : n < 0 ? cuenta(n) : "sale hoy"}</small></div>
      </a>`;
    }).join("") : vacio("No hay lanzamientos con fecha", "Abre un tema del catálogo y ponle fecha de salida: aquí verás la cuenta atrás y qué hacer cada semana.")}
    ${sinFecha.length ? `<h3 class="sub">Listos para ponerles fecha</h3><div class="fila">${sinFecha.map(f => `<a class="boton" href="${fichaUrl(f)}">${esc(f.titulo)}</a>`).join("")}</div>` : ""}
    ${pasados.length ? `<h3 class="sub">Ya publicados</h3><div class="fila">${pasados.map(f => `<a class="boton" href="${fichaUrl(f)}">${esc(f.titulo)} · ${fechaCorta(dia(f.fecha))}</a>`).join("")}</div>` : ""}`;
}

const ENLACES = [["spotify", "Spotify"], ["youtube", "YouTube"], ["soundcloud", "SoundCloud"], ["apple", "Apple Music"]];

function incrustado(tipo, url) {
  if (!url) return "";
  try {
    const u = new URL(url);
    if (tipo === "spotify" && /spotify\.com$/.test(u.hostname)) {
      const m = u.pathname.match(/(track|album|artist|playlist)\/([A-Za-z0-9]+)/);
      if (m) return `<iframe class="embed" src="https://open.spotify.com/embed/${m[1]}/${m[2]}" height="${m[1] === "track" ? 152 : 352}" allow="encrypted-media" loading="lazy"></iframe>`;
    }
    if (tipo === "youtube") {
      const id = u.hostname === "youtu.be" ? u.pathname.slice(1) : u.searchParams.get("v") || (u.pathname.match(/\/(shorts|embed)\/([\w-]+)/) || [])[2];
      if (id) return `<iframe class="embed video" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}" allowfullscreen loading="lazy"></iframe>`;
    }
    if (tipo === "soundcloud" && /soundcloud\.com$/.test(u.hostname)) {
      // El color del reproductor sale de la paleta (variable --acento de estilo.css).
      const color = getComputedStyle(document.documentElement).getPropertyValue("--acento").trim() || "";
      return `<iframe class="embed" height="166" src="https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&color=${encodeURIComponent(color)}&visual=false" loading="lazy"></iframe>`;
    }
  } catch { }
  return "";
}

async function vistaFicha(id) {
  const gen = router.n;
  const c = await api("/api/catalogo");
  const f = c.fichas.find(x => x.id === id);
  if (!f) { vigente(gen), vista.innerHTML = vacio("No encuentro esa ficha", "Puede que se haya borrado.", `<a class="boton" href="#/catalogo">Volver al catálogo</a>`); return; }
  f.tareas = f.tareas || {}; f.enlaces = f.enlaces || {};
  const guardar = async datos => {
    try { Object.assign(f, await api(`/api/catalogo/${encodeURIComponent(id)}`, { method: "PUT", body: { datos } })); aviso("Guardado"); }
    catch (e) { aviso(e.message, true); }
  };
  const campo = (k, nombre, ph = "", tipo = "text") => `<label>${nombre}<input data-k="${k}" type="${tipo}" value="${esc(f[k] ?? "")}" placeholder="${esc(ph)}"></label>`;
  const ts = tareasDe(f);
  vigente(gen), vista.innerHTML = `
    <div class="cabecera">
      <a href="#/catalogo" class="tenue" style="text-decoration:none">← Catálogo</a>
      <div class="acciones">
        ${f.tema ? `<a class="boton" href="#/tema/${encodeURIComponent(f.tema.tipo)}/${encodeURIComponent(f.tema.nombre)}">Abrir el tema en ${esc(APP())}</a>` : ""}
        <button id="quitar" class="peligro">${f.tema ? "Ocultar del catálogo" : "Borrar idea"}</button>
      </div>
    </div>
    <div class="ficha-cab">
      <label class="portada-zona" title="Cambiar portada">${portada(f, "grande")}<input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Cambiar portada"><small id="portada-info" class="tenue">${f.portada ? "Cambiar portada" : "Añadir portada"}</small></label>
      <div class="ficha-txt">
        <input class="titulo-grande" data-k="titulo" value="${esc(f.titulo)}">
        <div class="fila">
          <label>Estado<select data-k="estado">${c.estados.map(e => `<option value="${e}" ${e === f.estado ? "selected" : ""}>${NOMBRE_ESTADO[e]}</option>`).join("")}</select></label>
          <label>Fecha de salida<input data-k="fecha" type="date" value="${esc(f.fecha || "")}"></label>
          ${f.fecha ? `<span class="cuenta-txt">${diasHasta(dia(f.fecha)) >= 0 ? `Sale ${cuenta(diasHasta(dia(f.fecha)))}` : `Salió ${cuenta(diasHasta(dia(f.fecha)))}`}</span>` : ""}
        </div>
        ${f.tema && f.sugerido && f.sugerido !== f.estado && ESTADOS_ORDEN(f.sugerido) > ESTADOS_ORDEN(f.estado) ? `<p class="tenue">${esc(APP())} dice que ya está «${NOMBRE_ESTADO[f.sugerido]}». <a href="#" id="aplicar-sug">Cambiar</a></p>` : ""}
      </div>
    </div>
    <div class="ficha-cuerpo">
      <div>
        <div class="panel">
          <h2>Plan de lanzamiento</h2>
          ${f.fecha ? `<p class="tenue">Fechas calculadas desde el día de salida. Marca cada tarea cuando la hagas.</p>
            <div class="tareas">${ts.map(t => {
              const n = diasHasta(t.fecha);
              return `<label class="tarea ${t.hecha ? "hecha" : n < 0 ? "atrasada" : ""}"><input type="checkbox" data-t="${t.k}" ${t.hecha ? "checked" : ""}>
                <span><b>${esc(t.t)}</b><small>${esc(t.como)}</small></span><span class="t-fecha">${fechaCorta(t.fecha)}<small>${t.hecha ? "hecho" : cuenta(n)}</small></span></label>`;
            }).join("")}</div>`
            : `<p class="tenue">Pon una fecha de salida arriba y te preparo el plan: qué hacer 4 semanas antes, 2 semanas antes, el día de salida y la semana después.</p>`}
        </div>
        <div class="panel">
          <h2>Enlaces</h2>
          <p class="tenue">Cuando el tema esté fuera, pega aquí sus enlaces: verás el reproductor de cada plataforma.</p>
          <div class="rejilla-campos">${ENLACES.map(([k, n]) => `<label>${n}<input data-e="${k}" value="${esc(f.enlaces[k] || "")}" placeholder="https://…"></label>`).join("")}</div>
          <div class="embeds">${ENLACES.map(([k]) => incrustado(k, f.enlaces[k])).join("")}</div>
        </div>
      </div>
      <div>
        <div class="panel">
          <h2>Datos del tema</h2>
          <div class="rejilla-campos">
            ${campo("artistas", "Artistas", "Tú, feat. …")}${campo("productores", "Productores")}
            ${campo("genero", "Género", "Trap, rage, pluggnb…")}${campo("bpm", "BPM", "", "number")}
            ${campo("tono", "Tonalidad", "Do# menor")}${campo("distribuidora", "Distribuidora", "DistroKid, Amuse…")}
            ${campo("isrc", "ISRC", "Te lo da la distribuidora")}${campo("upc", "UPC", "Te lo da la distribuidora")}
          </div>
        </div>
        <div class="panel">
          <h2>Letra y notas</h2>
          <label>Letra<textarea data-k="letra" style="min-height:140px">${esc(f.letra || "")}</textarea></label>
          <div class="sep"></div>
          <label>Notas<textarea data-k="notas" style="min-height:90px">${esc(f.notas || "")}</textarea></label>
        </div>
      </div>
    </div>`;
  vista.querySelectorAll("[data-k]").forEach(el => (el.onchange = async () => {
    const v = el.type === "number" ? (el.value ? Number(el.value) : null) : el.value;
    await guardar({ [el.dataset.k]: v });
    if (["fecha", "estado", "titulo"].includes(el.dataset.k)) vistaFicha(id);
  }));
  vista.querySelectorAll("[data-t]").forEach(el => (el.onchange = async () => {
    f.tareas[el.dataset.t] = el.checked;
    await guardar({ tareas: f.tareas });
    vistaFicha(id);
  }));
  vista.querySelectorAll("[data-e]").forEach(el => (el.onchange = async () => {
    f.enlaces[el.dataset.e] = el.value.trim();
    await guardar({ enlaces: f.enlaces });
    vistaFicha(id);
  }));
  if ($("#aplicar-sug")) $("#aplicar-sug").onclick = async e => { e.preventDefault(); await guardar({ estado: f.sugerido }); vistaFicha(id); };
  accion($("#quitar"), async () => {
    try {
      await api(`/api/catalogo/${encodeURIComponent(id)}`, { method: "DELETE" });
      aviso(f.tema ? `Oculto del catálogo (el tema y su audio siguen en ${APP()})` : "Idea borrada");
      location.hash = "#/catalogo";
    } catch (e) { aviso(e.message, true); }
  }, f.tema ? "Ocultando…" : "Borrando…");
  $(".portada-zona input").onchange = async ev => {
    const file = ev.target.files[0];
    if (!file) return;
    const img = new Image();
    img.src = URL.createObjectURL(file);
    await img.decode().catch(() => { });
    const fd = new FormData(); fd.append("archivo", file);
    try {
      const r = await fetch(`/api/portada?ficha=${encodeURIComponent(id)}`, { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      await guardar({ portada: d.ruta });
      if (img.naturalWidth && (img.naturalWidth < 3000 || img.naturalWidth !== img.naturalHeight)) {
        aviso(`La portada mide ${img.naturalWidth}×${img.naturalHeight}. Las distribuidoras piden 3000×3000 px.`, true);
      }
      vistaFicha(id);
    } catch (e) { aviso(e.message, true); }
  };
}

const ESTADOS_ORDEN = e => ["idea", "mezcla", "master", "listo", "programado", "publicado"].indexOf(e);

// ------------------------------------------------------------ separar pistas

const ICONO_PISTA = { instrumental: "🎶", voz: "🎤", bateria: "🥁", bajo: "🎸", melodias: "🎹", guitarra: "🎸", piano: "🎹" };
const NOMBRE_PISTA = { instrumental: "Instrumental", voz: "Voz", bateria: "Batería", bajo: "Bajo", melodias: "Melodías", guitarra: "Guitarra", piano: "Piano" };

async function vistaSeparar() {
  const gen = router.n;
  const d = await api("/api/separadas");
  const enCurso = [...vigilados.values()].map(v => v.t).filter(x => x.tipo === "separar" && x.estado === "en curso");
  vigente(gen), vista.innerHTML = `
    <div class="cabecera"><h1>Separar pistas</h1></div>
    <p class="tenue intro">Saca la voz, la batería, el bajo y las melodías de cualquier canción: para samplear, hacer un remix, practicar o estudiar cómo está mezclado un tema que te gusta. Se hace en tu ordenador. En calidad rápida tarda 1-2 minutos por canción (menos con tarjeta gráfica); la primera vez descarga el modelo (~80 MB).</p>
    ${!d.disponible ? `<div class="panel alerta">${listaVeredicto([["mal", `La separación de pistas no está instalada en este equipo. Actualiza ${APP()} a la última versión.`]])}</div>` : ""}
    ${panelAnadir("Separadas", "1. Añade la canción", "Un archivo o un enlace (YouTube, SoundCloud…). Con un WAV o FLAC sale mejor que con un enlace, que llega comprimido.")}
    ${d.originales.length ? `<div class="panel">
      <h2>2. Elige la canción y sepárala</h2>
      <div class="fila" style="margin:10px 0">
        <label>Modo<select id="sep-modelo">${Object.entries(d.modelos).map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select></label>
        <label>Calidad<select id="sep-calidad">${Object.entries(d.calidades || { rapida: "Rápida" }).map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select></label>
        <span class="tenue" style="align-self:flex-end">Rápida: todo con Demucs de una pasada. Máxima: la voz con BS-RoFormer (el modelo de las mejores herramientas, más limpio pero mucho más lento sin tarjeta gráfica; la primera vez descarga ~640 MB). Todas incluyen también la pista «instrumental».</span>
      </div>
      <table>${d.originales.slice(0, 12).map(o => `<tr><td>${esc(sinWav(o.nombre))}</td><td class="n">${duracion(o.duracion)}</td>
        <td><audio controls preload="none" src="${archivoUrl(o.ruta)}" style="height:30px"></audio></td>
        <td><button class="primario" data-sep="${esc(o.ruta)}" ${d.disponible ? "" : "disabled"}>Separar</button></td></tr>`).join("")}</table>
    </div>` : ""}
    ${!d.originales.length && !d.resultados.length && !enCurso.length ? vacio("Aún no has separado ninguna canción", "Añade una canción arriba (un archivo o un enlace) y aquí podrás elegirla y sacar sus pistas.") : ""}
    ${enCurso.map(t => `<div class="panel en-curso"><h2>Separando ${esc(t.tema.split("/").at(-1))}…</h2><pre class="log" data-log="${t.id}">${esc(t.log.join("\n"))}</pre></div>`).join("")}
    ${d.resultados.length ? `<h2 class="sub">Pistas separadas</h2>${d.resultados.map(r => `
      <div class="panel separada">
        <div class="fila"><h2>${esc(r.nombre)}</h2><span class="tenue">${fecha(r.fecha)}</span>
          <div class="acciones">
            ${ESTADO.puede_abrir ? `<button data-abrir="${esc(r.carpeta)}">Abrir carpeta</button>` : ""}
            <button data-atema="${esc(r.carpeta)}" ${r.wavs.length > 1 ? "" : "disabled"}>Mezclar estas pistas</button>
          </div></div>
        ${r.wavs.length ? `<div class="pistas-sep">${r.wavs.map(w => `<div class="pista-sep"><b>${ICONO_PISTA[sinWav(w.nombre)] || "🎵"} ${esc(NOMBRE_PISTA[sinWav(w.nombre)] || sinWav(w.nombre))}</b>
          <audio controls preload="none" src="${archivoUrl(w.ruta)}"></audio></div>`).join("")}</div>` : `<p class="tenue">Todavía sin pistas (¿sigue separando o falló?).</p>`}
      </div>`).join("")}` : ""}`;
  activarAnadir(vista, vistaSeparar);
  vista.querySelectorAll("[data-sep]").forEach(b => accion(b, async () => {
    try {
      const t = await api("/api/separar", { method: "POST", body: { ruta: b.dataset.sep, modelo: $("#sep-modelo").value, calidad: $("#sep-calidad")?.value || "rapida" } });
      vigilar(t, () => { if (location.hash.startsWith("#/separar")) vistaSeparar(); });
      await vistaSeparar();
    } catch (e) { aviso(e.message, true); }
  }, "Empezando…"));
  vista.querySelectorAll("[data-abrir]").forEach(b => (b.onclick = () => api("/api/abrir", { method: "POST", body: { ruta: b.dataset.abrir } }).catch(e => aviso(e.message, true))));
  vista.querySelectorAll("[data-atema]").forEach(b => accion(b, async () => {
    try {
      const t = await api("/api/separadas/a-tema", { method: "POST", body: { carpeta: b.dataset.atema } });
      location.hash = `#/tema/Pistas/${encodeURIComponent(t.nombre)}`;
    } catch (e) { aviso(e.message, true); }
  }, "Preparando…"));
}

// ------------------------------------------------------------ mis cuentas

const CUENTAS = [
  ["spotify", "Spotify", "https://open.spotify.com/artist/…"],
  ["youtube", "YouTube", "https://www.youtube.com/@tucanal"],
  ["soundcloud", "SoundCloud", "https://soundcloud.com/tuusuario"],
  ["apple", "Apple Music", "https://music.apple.com/…/artist/…"],
  ["instagram", "Instagram", "https://instagram.com/…"],
  ["tiktok", "TikTok", "https://tiktok.com/@…"],
  ["distribuidora", "Panel de tu distribuidora", "https://distrokid.com/mymusic/"],
];
const PANELES = {
  spotify: ["Spotify for Artists", "https://artists.spotify.com/"],
  youtube: ["YouTube Studio", "https://studio.youtube.com/"],
  soundcloud: ["SoundCloud Insights", "https://insights-ui.soundcloud.com/"],
  apple: ["Apple Music for Artists", "https://artists.apple.com/"],
};
const miles = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace(".0", "") + " M" : n >= 1e4 ? Math.round(n / 1e3) + " mil" : n.toLocaleString("es-ES");

async function vistaCuentas() {
  const gen = router.n;
  const { cuentas, hay_clave_youtube } = await api("/api/cuentas");
  const abrir = url => /^https:\/\//.test(url || "") ? url : null;
  vigente(gen), vista.innerHTML = `
    <div class="cabecera"><h1>Mis cuentas</h1></div>
    <p class="tenue intro">Pega el enlace de tus perfiles y tendrás aquí tu música, tus números de YouTube y un acceso directo a cada panel. Spotify y las distribuidoras no dejan a otras apps leer tus estadísticas: para eso, el botón te lleva a su panel.</p>
    <div class="cuentas-rejilla">
      <div class="panel">
        <h2>Tus perfiles</h2>
        <div class="rejilla-campos">${CUENTAS.map(([k, n, ph]) => `<label>${n}<input data-c="${k}" value="${esc(cuentas[k] || "")}" placeholder="${ph}"></label>`).join("")}</div>
        <details class="mas" ${cuentas.youtube && !hay_clave_youtube ? "open" : ""}><summary>Números de YouTube ${hay_clave_youtube ? "(clave guardada)" : "(opcional)"}</summary>
          <p class="tenue">Para ver suscriptores y visitas de cada vídeo hace falta una clave gratuita de Google: entra en <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank">Google Cloud</a>, activa «YouTube Data API v3» y en Credenciales crea una «Clave de API». Se guarda solo en este ordenador.</p>
          <div class="fila"><input id="clave-yt" type="password" placeholder="${hay_clave_youtube ? "••••••••  (pega otra para cambiarla)" : "Pega aquí tu clave"}" style="flex:1;min-width:240px"><button id="g-clave">Guardar clave</button></div>
        </details>
        <div class="fila paneles">${Object.entries(PANELES).map(([k, [n, url]]) => `<a class="boton" href="${url}" target="_blank">${n} ↗</a>`).join("")}
          ${abrir(cuentas.distribuidora) ? `<a class="boton" href="${esc(cuentas.distribuidora)}" target="_blank">Mi distribuidora ↗</a>` : ""}</div>
      </div>
      <div id="yt"></div>
    </div>
    <div class="embeds-cuentas">
      ${cuentas.spotify ? `<div class="panel"><h2>Spotify</h2>${incrustado("spotify", cuentas.spotify) || `<p class="tenue">No reconozco el enlace de Spotify.</p>`}</div>` : ""}
      ${cuentas.soundcloud ? `<div class="panel"><h2>SoundCloud</h2>${incrustado("soundcloud", cuentas.soundcloud).replace('height="166"', 'height="352"').replace("visual=false", "visual=false&show_comments=false")}</div>` : ""}
    </div>`;
  vista.querySelectorAll("[data-c]").forEach(el => (el.onchange = async () => {
    const datos = Object.fromEntries([...vista.querySelectorAll("[data-c]")].map(i => [i.dataset.c, i.value.trim()]));
    try { await api("/api/cuentas", { method: "PUT", body: { cuentas: datos } }); aviso("Guardado"); vistaCuentas(); } catch (e) { aviso(e.message, true); }
  }));
  accion($("#g-clave"), async () => {
    const datos = Object.fromEntries([...vista.querySelectorAll("[data-c]")].map(i => [i.dataset.c, i.value.trim()]));
    try { await api("/api/cuentas", { method: "PUT", body: { cuentas: datos, clave_youtube: $("#clave-yt").value } }); aviso("Clave guardada"); vistaCuentas(); }
    catch (e) { aviso(e.message, true); }
  }, "Guardando…");
  const caja = $("#yt");
  if (!cuentas.youtube) return;
  if (!hay_clave_youtube) { caja.innerHTML = vacio("YouTube", "Añade la clave (en «Números de YouTube») para ver tus suscriptores y visitas."); return; }
  caja.innerHTML = `<div class="panel">${cargando()}</div>`;
  try {
    const y = await api("/api/youtube");
    const h = y.historial;
    const antes = h.length > 1 ? h.find(x => x.fecha >= new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)) || h[0] : null;
    const crece = antes && antes !== h.at(-1) ? y.suscriptores - antes.suscriptores : null;
    caja.innerHTML = `<div class="panel">
      <div class="fila"><img src="${esc(y.foto)}" class="avatar" alt=""><h2>${esc(y.canal)}</h2></div>
      <div class="medidas" style="margin-top:12px">
        <div class="medida"><div class="k">Suscriptores</div><div class="v">${miles(y.suscriptores)}</div><div class="r">${crece != null ? `${crece >= 0 ? "+" : ""}${crece} desde el ${fechaCorta(dia(antes.fecha))}` : "Se guarda cada día que abres esta página"}</div></div>
        <div class="medida"><div class="k">Visitas totales</div><div class="v">${miles(y.visitas)}</div><div class="r">&nbsp;</div></div>
        <div class="medida"><div class="k">Vídeos</div><div class="v">${y.videos}</div><div class="r">&nbsp;</div></div>
      </div>
      <h3 class="sub">Últimos vídeos</h3>
      <div class="videos">${y.ultimos.map(v => `<a class="video" href="https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}" target="_blank">
        <img src="${esc(v.miniatura)}" alt=""><span><b>${esc(v.titulo)}</b><small>${miles(v.visitas)} visitas · ${miles(v.likes)} likes · ${fechaCorta(dia(v.fecha))}</small></span></a>`).join("")}</div>
    </div>`;
  } catch (e) { caja.innerHTML = errorPantalla(e.message, "No se han podido leer los números de YouTube"); $(".reintentar", caja).onclick = ev => { ev.stopPropagation(); vistaCuentas(); }; }
}

// ------------------------------------------------------------ actualización automática

async function comprobarActualizacion(forzar = false) {
  const caja = $("#actualizacion");
  try {
    const d = await api(`/api/actualizacion${forzar ? "?forzar=true" : ""}`);
    if (!d.disponible) { caja.hidden = true; return d; }
    caja.hidden = false;
    caja.innerHTML = `
      <b>${d.version && d.version !== d.actual ? `Nueva versión ${esc(d.version)}` : "Hay mejoras nuevas"}</b>
      <span class="tenue">Tienes la ${esc(d.actual)}.</span>
      ${d.notas ? `<details><summary>Novedades</summary><div class="notas">${md(d.notas)}</div></details>` : ""}
      <button class="primario" id="act-ya">Actualizar ahora</button>
      <div class="barra" hidden><i></i></div><small class="act-msg"></small>`;
    $("#act-ya").onclick = actualizarYa;
    return d;
  } catch (e) { return { error: e.message }; }
}

async function actualizarYa() {
  const caja = $("#actualizacion");
  const msg = $(".act-msg", caja), barra = $(".barra", caja), boton = $("#act-ya", caja);
  try {
    await api("/api/actualizar", { method: "POST" });
  } catch (e) { return aviso(e.message, true); }
  boton.disabled = true; barra.hidden = false;
  const paso = async () => {
    const e = await api("/api/actualizar").catch(() => null);
    if (!e) { msg.textContent = `Reiniciando ${APP()}…`; return; }
    $("i", barra).style.width = (e.progreso || 0) + "%";
    msg.textContent = e.mensaje || "";
    if (e.fase === "error") { boton.disabled = false; return aviso(e.mensaje, true); }
    setTimeout(paso, 700);
  };
  paso();
}

// Al abrir la app; si falla, reintenta a los 5 minutos. Con la app abierta vuelve a mirar cada 3 horas.
async function vigilarActualizacion() {
  const d = await comprobarActualizacion();
  if (!d.disponible) setTimeout(vigilarActualizacion, d.error ? 5 * 60e3 : 3 * 3600e3);
}
setTimeout(vigilarActualizacion, 2500);

// ------------------------------------------------------------ cuenta y nube

const hace = t => {
  if (!t) return "nunca";
  const m = Math.round((Date.now() / 1000 - t) / 60);
  return m < 1 ? "ahora mismo" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : fecha(t);
};
const gb = b => b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : mb(b);

function resumenSinc(p) {
  if (p.activo) return p.total ? `Sincronizando ${p.hechos} de ${p.total}…` : (p.fase || "Sincronizando…");
  const r = p.resumen;
  if (!r) return "";
  const t = [];
  if (r.subidos) t.push(`${r.subidos} subidos`);
  if (r.bajados) t.push(`${r.bajados} bajados`);
  if (r.conflictos) t.push(`${r.conflictos} con dos versiones (guardé la de la nube como «(nube)»)`);
  return t.length ? t.join(" · ") : "Todo al día";
}

async function pieNube() {
  const pie = $(".lateral .pie");
  try {
    const c = await api("/api/nube");
    pie.innerHTML = !c.conectado ? `<a href="#/nube">Solo en este PC · Crear cuenta</a>`
      : c.progreso.activo ? `☁ ${esc(resumenSinc(c.progreso))}`
      : `<a href="#/nube">☁ Guardado ${esc(hace(c.ultima))}${c.drive.vinculado ? "" : " · audios solo aquí"}</a>`;
    clearTimeout(pieNube.t);
    pieNube.t = setTimeout(pieNube, c.progreso.activo ? 2000 : 60000);
  } catch { /* sin servidor local: se queda el texto por defecto */ }
}

async function vistaNube() {
  const gen = router.n;
  const c = await api("/api/nube");
  if (!c.conectado) {
    vigente(gen), vista.innerHTML = `
      <div class="cabecera"><h1>Mi cuenta</h1></div>
      <p class="tenue intro">Con una cuenta, tus temas, notas, análisis, referencias y catálogo se guardan también en la nube y aparecen en cualquier ordenador donde entres. Los audios se guardan en tu propio Google Drive. Sin cuenta, todo sigue funcionando igual, solo en este PC.</p>
      <div class="panel cuenta-acceso">
        <div class="pestanas-acceso"><button class="activa" data-modo="entrar">Entrar</button><button data-modo="crear">Crear cuenta</button></div>
        <form id="f-acceso">
          <label data-solo="crear" hidden>Nombre artístico<input name="nombre" autocomplete="nickname"></label>
          <label>Email<input name="email" type="email" required autocomplete="email"></label>
          <label>Contraseña<input name="clave" type="password" required minlength="8" autocomplete="current-password"></label>
          <p class="tenue" data-solo="crear" hidden>Mínimo 8 caracteres.</p>
          <button class="primario" type="submit">Entrar</button>
        </form>
      </div>`;
    let modo = "entrar";
    const f = $("#f-acceso");
    vista.querySelectorAll("[data-modo]").forEach(b => (b.onclick = () => {
      modo = b.dataset.modo;
      vista.querySelectorAll("[data-modo]").forEach(x => x.classList.toggle("activa", x === b));
      vista.querySelectorAll("[data-solo]").forEach(x => (x.hidden = x.dataset.solo !== modo));
      f.querySelector("[type=submit]").textContent = modo === "crear" ? "Crear cuenta" : "Entrar";
      f.clave.autocomplete = modo === "crear" ? "new-password" : "current-password";
    }));
    f.onsubmit = async ev => {
      ev.preventDefault();
      const boton = f.querySelector("[type=submit]");
      boton.disabled = true;
      try {
        await api("/api/nube/entrar", { method: "POST", body: { email: f.email.value, clave: f.clave.value, nombre: f.nombre.value, crear: modo === "crear" } });
        aviso(modo === "crear" ? "Cuenta creada. Guardando tus cosas…" : "Dentro. Sincronizando…");
        vistaNube(); pieNube();
      } catch (e) { aviso(e.message, true); boton.disabled = false; }
    };
    return;
  }
  const p = c.progreso;
  vigente(gen), vista.innerHTML = `
    <div class="cabecera"><h1>Mi cuenta</h1></div>
    <div class="rejilla">
      <div class="panel">
        <h2>${esc(c.usuario.nombre || c.usuario.email)}</h2>
        <p class="tenue">${esc(c.usuario.email)}</p>
        <p>Tus temas, notas, análisis, referencias y catálogo se guardan en tu cuenta. Última vez: <b>${esc(hace(c.ultima))}</b>.</p>
        <p class="estado-sinc">${esc(resumenSinc(p))}</p>
        ${p.errores && p.errores.length ? `<details class="mas"><summary>${p.errores.length} archivo(s) no se pudieron sincronizar</summary><pre class="log">${esc(p.errores.slice(0, 30).join("\n"))}</pre></details>` : ""}
        <div class="acciones">
          <button class="primario" id="b-sinc" ${p.activo ? "disabled" : ""}>Sincronizar ahora</button>
          <button id="b-salir" class="peligro">Cerrar sesión</button>
        </div>
        <label class="opcion"><input type="checkbox" id="c-auto" ${c.auto ? "checked" : ""}> Sincronizar sola cada 10 minutos</label>
      </div>
      <div class="panel">
        <h2>Audios en Google Drive</h2>
        ${!c.drive.disponible ? `<p class="tenue">Esta versión aún no trae la conexión con Google Drive. Llegará en una actualización.</p>`
        : c.drive.vinculado ? `
          <p>Vinculado con <b>${esc(c.drive.email || "tu cuenta de Google")}</b>. Los audios se guardan en la carpeta <b>${esc(c.drive.carpeta || CARPETA_DRIVE())}</b> de tu Drive, con las mismas carpetas que aquí.</p>
          <p class="tenue" id="espacio-drive">Mirando el espacio libre…</p>
          <label class="opcion"><input type="checkbox" id="c-audios" ${c.subir_audios ? "checked" : ""}> Subir también los audios (WAV, MP3…)</label>
          <div class="acciones"><a class="boton" href="https://drive.google.com/drive/search?q=${encodeURIComponent(c.drive.carpeta || CARPETA_DRIVE())}" target="_blank">Abrir mi Drive ↗</a><button id="b-desvincular" class="peligro">Desvincular</button></div>`
        : `
          <p>Vincula tu Google Drive para guardar también los audios. Usan tu espacio de Google (15 GB gratis), no el de ${esc(APP())}.</p>
          <p class="tenue">${esc(APP())} solo podrá ver los archivos que crea ella misma en la carpeta ${esc(c.drive.carpeta || CARPETA_DRIVE())}, nunca el resto de tu Drive.</p>
          <div class="acciones"><button class="primario" id="b-drive">Vincular Google Drive</button></div>`}
      </div>
    </div>
    <div class="panel">
      <h2>Cómo funciona</h2>
      ${listaVeredicto([
        ["ok", "Lo nuevo o cambiado en este PC se sube; lo que falta aquí se baja."],
        ["ok", "Nunca se borra nada. Si borras algo en este PC, sigue guardado en la nube."],
        ["ok", "Un audio nunca se sobrescribe: si hay dos versiones distintas, la de la nube se guarda al lado como «nombre (nube)»."],
        ["ojo", "Si quitas «Subir también los audios», en otro ordenador verás tus notas y análisis pero no los WAV."],
      ])}
    </div>`;
  accion($("#b-sinc"), async () => { try { await api("/api/nube/sincronizar", { method: "POST" }); await vistaNube(); pieNube(); } catch (e) { aviso(e.message, true); } }, "Sincronizando…");
  accion($("#b-salir"), async () => { try { await api("/api/nube/salir", { method: "POST" }); aviso("Sesión cerrada. Tus archivos siguen en este PC."); await vistaNube(); pieNube(); } catch (e) { aviso(e.message, true); } }, "Cerrando…");
  $("#c-auto").onchange = e => api("/api/nube/ajustes", { method: "POST", body: { auto: e.target.checked } });
  if ($("#c-audios")) $("#c-audios").onchange = e => api("/api/nube/ajustes", { method: "POST", body: { subir_audios: e.target.checked } });
  accion($("#b-drive"), async () => {
    try {
      await api("/api/nube/drive", { method: "POST" });
      aviso("Se ha abierto Google en tu navegador. Acepta el permiso y vuelve aquí.", "info");
      esperarDrive(0);
    } catch (e) { aviso(e.message, true); }
  }, "Abriendo Google…");
  accion($("#b-desvincular"), async () => { try { await api("/api/nube/drive", { method: "DELETE" }); aviso("Drive desvinculado. Tus audios siguen en tu Drive y en este PC."); await vistaNube(); } catch (e) { aviso(e.message, true); } }, "Desvinculando…");
  if ($("#espacio-drive")) api("/api/nube/espacio").then(e => {
    $("#espacio-drive").textContent = e.limite ? `Usas ${gb(e.usado)} de ${gb(e.limite)} de tu Google Drive.` : `Usas ${gb(e.usado)} de tu Google Drive.`;
  }).catch(() => ($("#espacio-drive").textContent = ""));
  if (p.activo) { clearTimeout(vistaNube.t); vistaNube.t = setTimeout(() => location.hash === "#/nube" && vistaNube(), 2000); }
}

async function esperarDrive(n) {
  if (n > 90 || location.hash !== "#/nube") return;
  const c = await api("/api/nube").catch(() => null);
  if (c && c.drive.vinculado) { aviso("Google Drive vinculado"); vistaNube(); pieNube(); return; }
  setTimeout(() => esperarDrive(n + 1), 2000);
}

// ------------------------------------------------------------ router

// recarga = volver a pintar la misma pantalla (tras guardar, analizar…): sin esqueleto y sin saltar arriba.
async function router(recarga = false) {
  const partes = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const ruta = partes[0] || "temas";
  document.querySelectorAll("nav a").forEach(a => {
    const activa = a.dataset.ruta === ruta || (ruta === "tema" && a.dataset.ruta === "temas") || (ruta === "ficha" && a.dataset.ruta === "catalogo");
    a.classList.toggle("activa", activa);
    if (activa) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  // Si la pantalla tarda, barras grises en vez de dejar la anterior o una pantalla en blanco.
  // En cuanto la vista pinta algo (ver el observador de abajo) se cancela, aunque siga cargando una parte secundaria.
  const n = (router.n = (router.n || 0) + 1);
  const y = scrollY;
  clearTimeout(router.t);
  const t = (router.t = recarga ? 0 : setTimeout(() => { if (n === router.n) vista.innerHTML = cargando(); }, 250));
  try {
    ESTADO = ESTADO || (await api("/api/estado"));
    if (n !== router.n) return;
    if (!ESTADO.existe && ruta !== "ajustes") {
      vista.innerHTML = vacio("No encuentro la carpeta de música", `<span class="mono">${esc(ESTADO.raiz)}</span>`, `<a class="boton primario" href="#/ajustes">Elegir carpeta</a>`);
      return;
    }
    if (ruta === "tema") {
      if (router.ultimo !== location.hash) pestanaTema = "guia";
      router.ultimo = location.hash;
      return await vistaTema(partes[1], partes[2]);
    }
    if (ruta !== "tema") pararAB();
    if (ruta === "ficha") return await vistaFicha(partes.slice(1).join("/"));
    await ({ temas: vistaTemas, separar: vistaSeparar, catalogo: vistaCatalogo, cuentas: vistaCuentas, nube: vistaNube, referencias: vistaReferencias, exportar: vistaExportar, ajustes: vistaAjustes }[ruta] || vistaTemas)();
  } catch (e) {
    if (n === router.n && !(e instanceof Obsoleta)) vista.innerHTML = errorPantalla(e.message, "No se ha podido abrir esta pantalla");
  } finally {
    clearTimeout(t);
    if (recarga && n === router.n) scrollTo(0, y);
    // lectores de pantalla: dicen en qué pantalla estás al cambiar (no al volver a pintar la misma)
    if (!recarga && n === router.n) anunciar($("#vista h1")?.textContent || $("#vista h2")?.textContent || "");
  }
}

// Aviso solo para lectores de pantalla (no se ve). Se vacía antes para que repita aunque el texto sea igual.
function anunciar(texto) {
  const el = $("#lector");
  if (!el || !texto) return;
  el.textContent = "";
  setTimeout(() => (el.textContent = texto.trim()), 50);
}

// Cualquier pintado de la vista cancela el esqueleto pendiente.
new MutationObserver(() => clearTimeout(router.t)).observe(vista, { childList: true });
window.addEventListener("hashchange", () => router());
router();
pieNube();
