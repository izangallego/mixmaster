/// <reference path="../pb_data/types.d.ts" />
// Archivos de cada cuenta de MixMaster: textos pequeños (notas, catálogo, análisis)
// se guardan aquí; los audios van al Google Drive del usuario y aquí solo queda su id.
migrate((app) => {
  const propio = "@request.auth.id != '' && user = @request.auth.id";
  const c = new Collection({
    type: "base",
    name: "archivos",
    listRule: propio,
    viewRule: propio,
    createRule: "@request.auth.id != '' && @request.body.user = @request.auth.id",
    updateRule: propio + " && (@request.body.user:isset = false || @request.body.user = @request.auth.id)",
    deleteRule: propio,
    fields: [
      { name: "user", type: "relation", required: true, maxSelect: 1, collectionId: "_pb_users_auth_", cascadeDelete: true },
      { name: "ruta", type: "text", required: true, max: 500 },
      { name: "hash", type: "text", max: 64 },
      { name: "tamano", type: "number" },
      { name: "modificado", type: "number" },
      { name: "archivo", type: "file", maxSelect: 1, maxSize: 5242880, protected: true },
      { name: "drive_id", type: "text", max: 200 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_archivos_user_ruta ON archivos (user, ruta)"],
  });
  app.save(c);

  const users = app.findCollectionByNameOrId("users");
  users.oauth2.enabled = false;
  app.save(users);

  const s = app.settings();
  s.meta.appName = "MixMaster";
  app.save(s);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("archivos"));
});
