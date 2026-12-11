# Buzón de sugerencias y errores (servidor)

Los usuarios mandan desde la app una sugerencia o un error; llega a la base de Notion
**Buzón de apps** (página APPS de Izan), donde la revisa el jefe de APPS.

```
app → servidor local de la app → PocketBase (mixmaster-api.gibs-ops.com, colección buzon) → hook → Notion
```

La clave de Notion **solo** está en el servidor (variable `NOTION_BUZON`). Nunca en la app ni en este repo (es público).

## Piezas

| Archivo | Qué hace |
| --- | --- |
| `pb_migrations/1796947500_buzon.js` | Crea la colección `buzon`. Cualquiera puede crear; nadie puede leer, cambiar ni borrar salvo el panel de administración. Su segunda parte la borra («deshacer»). |
| `pb_hooks/buzon.pb.js` | Al recibir un envío: pone los campos internos, recorta textos, aplica los límites, guarda y lo manda a Notion. Reintento cada 30 min y limpieza nocturna. |
| `pb_hooks/buzon_lib.js` | Las funciones que usa el hook (no se carga sola). |
| `pruebas/prueba_buzon.py` | Prueba en local con un PocketBase de prueba y un Notion falso. |

## Reglas

- **Texto**: 10 a 3.000 caracteres. **Tipo**: Error, Sugerencia u Otro.
- **Registro de errores**: opcional; se guardan como mucho los últimos 20.000 caracteres.
- **Captura**: opcional, 1 por envío, PNG/JPG/WEBP, máx. 3 MB. Se ve en Notion con un enlace largo que no se puede adivinar. La captura y la huella de la IP se **borran a los 90 días** (la fila se queda).
- **Límites**: sin cuenta, 3 por hora por IP; con cuenta, 10 por hora (por cuenta o IP); como mucho 10 al día por cuenta o IP. Si se pasa, responde **429** con un mensaje en español para enseñar al usuario.
- **Tope global**: 300 envíos al día entre todos (protege el disco del VPS); después responde 429.
- **IPv6**: se cuenta por su prefijo /64 (una conexión normal tiene millones de direcciones).
- **Tope hacia Notion**: 100 filas al día entre todos. Lo que pase de ahí se guarda aquí con `notion_estado = tope` y no se manda.
- **Si Notion falla**: queda `pendiente` y se reintenta cada 30 min (sin duplicar: antes mira si ya llegó). A los 10 intentos queda `fallido`.
- **Sin clave** (`NOTION_BUZON` vacía): los envíos se guardan como `pendiente` y salen solos cuando se ponga la clave.
- Se guarda una **huella** (sha256) de la IP, no la IP. Detrás de Caddy se usa la IP que pone Caddy en `X-Forwarded-For`.

## Para la app (cómo enviar)

`POST /api/collections/buzon/records` en `multipart/form-data` (o JSON si no hay captura), con la sesión si la hay (`Authorization`).

| Campo | Obligatorio | Nota |
| --- | --- | --- |
| `tipo` | sí | `Error`, `Sugerencia` u `Otro` |
| `mensaje` | sí | 10–3.000 caracteres |
| `version` | no | p. ej. `0.9.0` |
| `sistema` | no | p. ej. `Windows 11` |
| `registro` | no | solo si el usuario marca la casilla |
| `contacto` | no | email, solo si marca «podéis escribirme» |
| `captura` | no | archivo PNG/JPG/WEBP, máx. 3 MB |

El servidor manda la fila a Notion dentro de la misma petición (hasta 15 s): la app debe esperar **20 s o más** antes de dar el envío por fallido.

Respuestas: 2xx = recibido; 400 = algún campo no vale (detalle en `data`); 429 = límite (enseñar `message`).
Cualquier otro campo que mande la app (cuenta, estado…) se ignora: los pone el servidor.

## Variables del contenedor

| Variable | Obligatoria | Qué es |
| --- | --- | --- |
| `NOTION_BUZON` | sí (para que llegue a Notion) | Clave de la integración de Notion «Buzón de apps» (una sola para los buzones de todas las apps), conectada **solo** a la base Buzón de apps. La misma clave va en cada servidor que tenga buzón. La pega Izan. |
| `NOTION_BUZON_BASE` | no | Id de la base. Por defecto la base Buzón de apps (`4325c3f249388124a075dbf4922d9225`, no es secreto). |
| `NOTION_BUZON_APP` | no | Valor de la columna App. Por defecto `Sonvane/APP-14`. |
| `BUZON_URL_PUBLICA` | no | Dirección pública del servidor para el enlace de la captura. Por defecto `https://mixmaster-api.gibs-ops.com`. |

## Puesta en marcha en el VPS (la lanza Izan desde su PC)

Al VPS solo se llega desde el PC de Izan (Claude Code con Remote Control). Solo se toca `~/mixmaster-pb`. Caddy no cambia.

1. **Notion (Izan)**: Ajustes → Conexiones → Desarrollar o gestionar integraciones → **Nueva integración interna** «Buzón de apps» (una sola para todas las apps; si ya existe, no se crea otra), con permisos de leer, insertar y actualizar contenido y **sin** información de usuarios. Copiar la clave **sin pegarla en ningún chat**.
2. **Notion (Izan)**: abrir la base **Buzón de apps** → menú ··· → Conexiones → añadir «Buzón de apps» (solo en esa base).
3. **PC de Izan (Claude)**: con la PR ya fusionada (o su rama), en el VPS:
   1. Mirar cómo está montado: versión de PocketBase (`docker exec <contenedor> /pb/pocketbase --version` o la que salga en el panel) — tiene que ser 0.23 o posterior (probado con 0.30.0) —, dónde están `pb_hooks` y `pb_migrations`, dónde está la variable `GOOGLE_SECRETO` y que el puerto de PocketBase solo escucha en 127.0.0.1 (si no, cualquiera podría falsear su IP).
   2. Copia antes de tocar nada: copia de seguridad desde el panel de PocketBase (Ajustes → Copias de seguridad) y, con el contenedor parado, `cp -a ~/mixmaster-pb ~/mixmaster-pb.copia-$(date +%Y%m%d-%H%M)`.
   3. Copiar `pb_hooks/buzon.pb.js`, `pb_hooks/buzon_lib.js` y `pb_migrations/1796947500_buzon.js` a las mismas carpetas de `~/mixmaster-pb` (donde ya están `mixmaster_google.pb.js` y `1796780000_archivos.js`).
   4. En el archivo donde está `GOOGLE_SECRETO`, añadir la línea `NOTION_BUZON=` (vacía). **Izan pega él la clave** detrás del `=` y guarda. Nadie la copia a ningún chat.
   5. Volver a crear el contenedor para que lea la variable nueva (`docker compose up -d` en su carpeta; un simple `docker restart` no la lee). Comprobar que existe sin enseñarla: `docker exec <contenedor> sh -c 'test -n "$NOTION_BUZON" && echo puesta'`. Mirar el registro: sin errores, y en el panel aparece la colección `buzon`.
4. **Prueba real (Claude)**: desde el VPS o el PC
   `curl -X POST https://mixmaster-api.gibs-ops.com/api/collections/buzon/records -F tipo=Otro -F "mensaje=Prueba de puesta en marcha del buzón" -F version=prueba -F sistema=VPS`
   → en 1-2 s aparece la fila en Buzón de apps (Estado = Nuevo). Probar otra con `-F captura=@imagen.png` y abrir el enlace de la captura. Después marcar las dos filas de prueba como Descartado.
5. Si la fila no aparece: en el panel de PocketBase, colección `buzon`, el campo `ultimo_error` dice por qué (p. ej. «Notion 401» = clave mal pegada; «Notion 404» = la integración no está conectada a la base).

## Cómo se deshace

- **Dejar de mandar a Notion al momento**: quitar `NOTION_BUZON` y reiniciar el contenedor (los envíos se siguen guardando como pendientes).
- **Quitar el buzón**: borrar `buzon.pb.js` y `buzon_lib.js` de `~/mixmaster-pb/pb_hooks` y reiniciar. Para borrar también la colección y sus capturas (con copia antes y el contenedor parado): `docker compose run --rm <servicio> /pb/pocketbase migrate down 1 --dir=/pb/pb_data` (rutas según cómo esté montado; deshace la última migración, que tiene que ser la del buzón) y quitar el archivo de la migración.
- **Notion**: revocar la integración «Buzón de apps» en Ajustes → Conexiones (ojo: corta el buzón de **todas** las apps; para cortar solo este, basta con quitar `NOTION_BUZON` de este servidor).
- Volver atrás del todo: restaurar la copia `~/mixmaster-pb.copia-…`.
