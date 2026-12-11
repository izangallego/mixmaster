/// <reference path="../pb_data/types.d.ts" />
// Buzón de sugerencias y errores de la app (Sonvane, id interno «mixmaster»).
// Cualquiera puede enviar (con o sin cuenta); nadie puede leer, cambiar ni borrar
// desde fuera: solo el panel de administración. Los campos internos (user, ip_hash,
// notion_*) los pone siempre el hook buzon.pb.js, nunca la app.
// Deshacer: la segunda función borra la colección (y sus capturas).
migrate((app) => {
  const c = new Collection({
    type: "base",
    name: "buzon",
    listRule: null,
    viewRule: null,
    createRule: "",
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "tipo", type: "select", required: true, maxSelect: 1, values: ["Error", "Sugerencia", "Otro"] },
      { name: "mensaje", type: "text", required: true, min: 10, max: 3000 },
      { name: "registro", type: "text", max: 20000 },
      { name: "version", type: "text", max: 40 },
      { name: "sistema", type: "text", max: 120 },
      { name: "contacto", type: "email" },
      {
        name: "captura", type: "file", maxSelect: 1, maxSize: 3145728, protected: false,
        mimeTypes: ["image/png", "image/jpeg", "image/webp"],
      },
      { name: "user", type: "relation", maxSelect: 1, collectionId: "_pb_users_auth_", cascadeDelete: false },
      { name: "ip_hash", type: "text", max: 64, hidden: true },
      { name: "notion_estado", type: "select", maxSelect: 1, values: ["pendiente", "enviado", "tope", "fallido"] },
      { name: "notion_id", type: "text", max: 64 },
      { name: "intentos", type: "number", onlyInt: true, min: 0 },
      { name: "ultimo_error", type: "text", max: 500 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_buzon_created ON buzon (created)",
      "CREATE INDEX idx_buzon_ip ON buzon (ip_hash, created)",
      "CREATE INDEX idx_buzon_estado ON buzon (notion_estado)",
    ],
  });
  app.save(c);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("buzon"));
});
