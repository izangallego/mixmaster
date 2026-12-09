/// <reference path="../pb_data/types.d.ts" />
// Intercambio de códigos de Google para vincular Drive desde la app de escritorio.
// El secreto del cliente OAuth vive solo aquí (variable GOOGLE_SECRETO del contenedor),
// nunca en el código público de la app. Solo pueden usarlo usuarios con sesión iniciada.
routerAdd("POST", "/api/mixmaster/google-token", (e) => {
  const b = e.requestInfo().body || {};
  const id = $os.getenv("GOOGLE_ID");
  const secreto = $os.getenv("GOOGLE_SECRETO");
  if (!id || !secreto) {
    return e.json(503, { message: "Google Drive aún no está configurado en el servidor." });
  }
  let campos;
  if (b.grant_type === "authorization_code") {
    campos = { code: b.code, code_verifier: b.code_verifier, redirect_uri: b.redirect_uri };
    if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(String(b.redirect_uri || ""))) {
      return e.json(400, { message: "Dirección de vuelta no válida." });
    }
  } else if (b.grant_type === "refresh_token") {
    campos = { refresh_token: b.refresh_token };
  } else {
    return e.json(400, { message: "Petición no válida." });
  }
  campos.grant_type = b.grant_type;
  campos.client_id = id;
  campos.client_secret = secreto;
  const cuerpo = Object.keys(campos)
    .filter((k) => campos[k] !== undefined && campos[k] !== null)
    .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(String(campos[k])))
    .join("&");
  const r = $http.send({
    url: "https://oauth2.googleapis.com/token",
    method: "POST",
    body: cuerpo,
    headers: { "content-type": "application/x-www-form-urlencoded" },
    timeout: 20,
  });
  return e.json(r.statusCode, r.json || {});
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/mixmaster/config", (e) => {
  return e.json(200, { google_id: $os.getenv("GOOGLE_ID") || "" });
});
