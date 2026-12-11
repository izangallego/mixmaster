/// <reference path="../pb_data/types.d.ts" />
// Buzón de sugerencias y errores: la app hace POST /api/collections/buzon/records
// (con o sin sesión). Aquí se valida, se aplican los límites, se guarda y se crea
// la fila en la base de Notion «Buzón de apps». La clave de Notion vive solo en el
// servidor (variable NOTION_BUZON); las funciones están en buzon_lib.js.

onRecordCreateRequest((e) => {
  const lib = require(`${__hooks}/buzon_lib.js`);
  const r = e.record;

  // Los campos internos los decide el servidor, nunca la app.
  const auth = e.auth;
  const userId = auth && auth.collection().name === "users" ? auth.id : "";
  const ipHash = $security.sha256("buzon:" + lib.ipCliente(e));
  r.set("user", userId);
  r.set("ip_hash", ipHash);
  r.set("notion_estado", "pendiente");
  r.set("notion_id", "");
  r.set("intentos", 0);
  r.set("ultimo_error", "");

  // Limpiar textos: el mensaje sin espacios de sobra; del registro, solo el final.
  r.set("mensaje", r.getString("mensaje").trim());
  const reg = r.getString("registro");
  if (reg.length > lib.LIMITES.registroMax) r.set("registro", reg.slice(reg.length - lib.LIMITES.registroMax));
  r.set("version", r.getString("version").trim().slice(0, 40));
  r.set("sistema", r.getString("sistema").trim().slice(0, 120));

  const aviso = lib.comprobarLimites(e.app, userId, ipHash);
  if (aviso) throw new ApiError(429, aviso);

  e.next();
}, "buzon");

onRecordAfterCreateSuccess((e) => {
  e.next();
  const lib = require(`${__hooks}/buzon_lib.js`);
  lib.enviar(e.app, e.record);
}, "buzon");

// Reintento cada 30 minutos de lo que no llegó a Notion.
cronAdd("buzon_reintento", "*/30 * * * *", () => {
  const lib = require(`${__hooks}/buzon_lib.js`);
  lib.reintentar($app);
});

// Cada noche: borrar capturas y huellas de IP de más de 90 días.
cronAdd("buzon_limpieza", "20 4 * * *", () => {
  const lib = require(`${__hooks}/buzon_lib.js`);
  lib.limpiar($app);
});

// Solo administradores: hacer ahora el reintento y la limpieza (para la puesta en marcha y las pruebas).
routerAdd("POST", "/api/mixmaster/buzon/mantenimiento", (e) => {
  const lib = require(`${__hooks}/buzon_lib.js`);
  return e.json(200, { reintentados: lib.reintentar($app), limpiados: lib.limpiar($app) });
}, $apis.requireSuperuserAuth());
