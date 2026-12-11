/// <reference path="../pb_data/types.d.ts" />
// Funciones del buzón (las usa buzon.pb.js con require). No termina en .pb.js a propósito:
// PocketBase no lo carga solo, solo cuando lo pide el hook.
//
// Variables del contenedor (ninguna va en el repo):
//   NOTION_BUZON          clave de la integración de Notion «Buzón de apps» (una para todas las apps; solo conectada a la base Buzón de apps).
//                         Sin ella, los envíos se guardan aquí como «pendiente» y no se manda nada.
//   NOTION_BUZON_BASE     (opcional) id de la base de Notion. Por defecto, la base «Buzón de apps».
//   NOTION_BUZON_APP      (opcional) valor de la columna App. Por defecto «Sonvane/APP-14».
//   BUZON_URL_PUBLICA     (opcional) dirección pública de este servidor, para el enlace de la captura.
//   NOTION_BUZON_API      (solo pruebas) otra dirección en vez de https://api.notion.com.

const LIMITES = {
  horaSinCuenta: 3,   // envíos por hora y por IP sin sesión
  horaConCuenta: 10,  // envíos por hora con sesión (por cuenta o IP)
  dia: 10,            // envíos al día por cuenta o IP
  topeGlobalDia: 300, // envíos al día entre todos (protege el disco del VPS)
  topeNotionDia: 100, // filas al día hacia Notion entre todos; el resto se queda aquí («tope»)
  intentosMax: 10,    // reintentos (cada 30 min) antes de darlo por «fallido»
  diasCaptura: 90,    // a los 90 días se borran la captura y la huella de la IP
  registroMax: 20000, // caracteres del registro de errores (se quedan los últimos)
};

const BASE_DEFECTO = "4325c3f249388124a075dbf4922d9225";
const APP_DEFECTO = "Sonvane/APP-14";
const URL_DEFECTO = "https://mixmaster-api.gibs-ops.com";

function fechaPB(msAtras) {
  // Formato con el que PocketBase guarda las fechas: «2026-12-11 10:00:00.000Z».
  return new Date(Date.now() - msAtras).toISOString().replace("T", " ");
}

function contar(app, filtro, params) {
  return app.countRecords("buzon", $dbx.exp(filtro, params));
}

// Devuelve un texto de error si se pasa de algún límite, o "" si puede enviar.
function comprobarLimites(app, userId, ipHash) {
  const hora = fechaPB(3600 * 1000);
  const dia = fechaPB(24 * 3600 * 1000);
  const quien = userId ? "(user = {:u} OR ip_hash = {:h})" : "ip_hash = {:h}";
  const p = { u: userId || "", h: ipHash, hora: hora, dia: dia };
  const maxHora = userId ? LIMITES.horaConCuenta : LIMITES.horaSinCuenta;
  if (contar(app, quien + " AND created >= {:hora}", p) >= maxHora) {
    return "Has enviado varios mensajes seguidos. Prueba otra vez dentro de un rato.";
  }
  if (contar(app, quien + " AND created >= {:dia}", p) >= LIMITES.dia) {
    return "Ya has enviado " + LIMITES.dia + " mensajes hoy. Prueba otra vez mañana.";
  }
  if (contar(app, "created >= {:dia}", p) >= LIMITES.topeGlobalDia) {
    return "Hoy hemos recibido muchos mensajes. Prueba otra vez mañana.";
  }
  return "";
}

// IP del usuario. Detrás de Caddy (que llega desde una IP privada) la última entrada de
// X-Forwarded-For es la que ha puesto Caddy: esa es fiable. Si no, la IP directa.
function ipCliente(e) {
  const directa = e.remoteIP();
  const xff = String((e.requestInfo().headers || {})["x_forwarded_for"] || "");
  if (xff && /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.|::1$|f[cd])/i.test(directa)) {
    const ultima = xff.split(",").pop().trim();
    if (ultima) return agrupar(ultima);
  }
  return agrupar(e.realIP());
}

// Una conexión IPv6 normal tiene millones de direcciones: se cuentan por su prefijo /64.
function agrupar(ip) {
  if (ip.indexOf(":") < 0) return ip;
  const partes = ip.split("::");
  const izq = partes[0] ? partes[0].split(":") : [];
  const der = partes.length > 1 && partes[1] ? partes[1].split(":") : [];
  const todo = partes.length > 1 ? izq.concat(new Array(Math.max(0, 8 - izq.length - der.length)).fill("0"), der) : izq;
  return todo.slice(0, 4).map((x) => x.toLowerCase().replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

function trozos(texto) {
  // Notion acepta como mucho 2.000 caracteres por trozo de texto.
  const t = String(texto || "");
  const out = [];
  for (let i = 0; i < t.length && out.length < 90; i += 1900) {
    out.push({ type: "text", text: { content: t.slice(i, i + 1900) } });
  }
  return out;
}

function titulo(mensaje) {
  const t = String(mensaje || "").replace(/\s+/g, " ").trim();
  return t.length > 80 ? t.slice(0, 79) + "…" : t;
}

function propiedades(rec) {
  const props = {
    "Título": { title: trozos(titulo(rec.getString("mensaje"))) },
    "App": { select: { name: $os.getenv("NOTION_BUZON_APP") || APP_DEFECTO } },
    "Tipo": { select: { name: rec.getString("tipo") || "Otro" } },
    "Mensaje": { rich_text: trozos(rec.getString("mensaje")) },
    "Registro": { rich_text: trozos(rec.getString("registro")) },
    "Versión": { rich_text: trozos(rec.getString("version")) },
    "Sistema": { rich_text: trozos(rec.getString("sistema")) },
    "Con cuenta": { checkbox: !!rec.getString("user") },
    "ID envío": { rich_text: trozos(rec.id) },
    "Estado": { select: { name: "Nuevo" } },
  };
  const contacto = rec.getString("contacto");
  if (contacto) props["Contacto"] = { email: contacto };
  const captura = rec.getString("captura");
  if (captura) {
    const base = ($os.getenv("BUZON_URL_PUBLICA") || URL_DEFECTO).replace(/\/+$/, "");
    props["Captura"] = {
      files: [{
        name: captura.slice(0, 100),
        type: "external",
        external: { url: base + "/api/files/buzon/" + rec.id + "/" + encodeURIComponent(captura) },
      }],
    };
  }
  return props;
}

function notion(metodo, ruta, cuerpo, clave) {
  const api = ($os.getenv("NOTION_BUZON_API") || "https://api.notion.com").replace(/\/+$/, "");
  return $http.send({
    url: api + ruta,
    method: metodo,
    body: JSON.stringify(cuerpo),
    headers: {
      "Authorization": "Bearer " + clave,
      "Notion-Version": "2022-06-28",
      "Content-Type": "application/json",
    },
    timeout: 15,
  });
}

// ¿Ya hay en Notion una fila con este ID envío? (por si un intento anterior llegó
// pero no recibimos la respuesta). Devuelve el id de la fila o "".
function yaEnNotion(rec, base, clave) {
  const r = notion("POST", "/v1/databases/" + base + "/query", {
    filter: { property: "ID envío", rich_text: { equals: rec.id } },
    page_size: 1,
  }, clave);
  if (r.statusCode === 200 && r.json && r.json.results && r.json.results.length) {
    return r.json.results[0].id || "";
  }
  return "";
}

// Manda un envío a Notion y guarda cómo ha ido. Nunca lanza errores hacia fuera.
function enviar(app, rec) {
  try {
    const clave = $os.getenv("NOTION_BUZON");
    if (!clave) return "sin clave"; // se queda «pendiente» y lo coge el reintento
    const base = $os.getenv("NOTION_BUZON_BASE") || BASE_DEFECTO;

    if (contar(app, "notion_estado = 'enviado' AND created >= {:dia}", { dia: fechaPB(24 * 3600 * 1000) }) >= LIMITES.topeNotionDia) {
      rec.set("notion_estado", "tope");
      rec.set("ultimo_error", "Tope de " + LIMITES.topeNotionDia + " al día hacia Notion: se queda solo en el servidor.");
      app.save(rec);
      return "tope";
    }

    if (rec.getInt("intentos") > 0) {
      const previo = yaEnNotion(rec, base, clave);
      if (previo) {
        rec.set("notion_estado", "enviado");
        rec.set("notion_id", previo);
        rec.set("ultimo_error", "");
        app.save(rec);
        return "enviado";
      }
    }

    const r = notion("POST", "/v1/pages", { parent: { database_id: base }, properties: propiedades(rec) }, clave);
    if (r.statusCode === 200 && r.json && r.json.id) {
      rec.set("notion_estado", "enviado");
      rec.set("notion_id", r.json.id);
      rec.set("ultimo_error", "");
      app.save(rec);
      return "enviado";
    }
    const motivo = "Notion " + r.statusCode + ": " + ((r.json && r.json.message) || "");
    return fallo(app, rec, motivo);
  } catch (err) {
    return fallo(app, rec, "Error: " + err);
  }
}

function fallo(app, rec, motivo) {
  try {
    const n = rec.getInt("intentos") + 1;
    rec.set("intentos", n);
    rec.set("notion_estado", n >= LIMITES.intentosMax ? "fallido" : "pendiente");
    rec.set("ultimo_error", String(motivo).slice(0, 500));
    app.save(rec);
    return rec.getString("notion_estado");
  } catch (err) {
    app.logger().error("buzon: no se pudo guardar el fallo", "id", rec.id, "error", String(err));
    return "error";
  }
}

// Reintenta los pendientes (cada 30 min). Devuelve cuántos ha mirado.
function reintentar(app) {
  if (!$os.getenv("NOTION_BUZON")) return 0;
  const lista = app.findRecordsByFilter(
    "buzon",
    "notion_estado = 'pendiente' && created <= {:hace}",
    "created", 20, 0,
    { hace: fechaPB(60 * 1000) }, // no tocar los recién llegados (los manda su propio envío)
  );
  lista.forEach((rec) => enviar(app, rec));
  return lista.length;
}

// Borra capturas y huellas de IP de más de 90 días. La fila (y la de Notion) se queda.
function limpiar(app) {
  let total = 0;
  for (let vuelta = 0; vuelta < 50; vuelta++) {
    const lista = app.findRecordsByFilter(
      "buzon",
      "created < {:limite} && (captura != '' || ip_hash != '')",
      "created", 200, 0,
      { limite: fechaPB(LIMITES.diasCaptura * 24 * 3600 * 1000) },
    );
    lista.forEach((rec) => {
      rec.set("captura", null);
      rec.set("ip_hash", "");
      app.save(rec);
    });
    total += lista.length;
    if (lista.length < 200) break;
  }
  return total;
}

module.exports = { LIMITES, ipCliente, agrupar, comprobarLimites, enviar, reintentar, limpiar, titulo };
