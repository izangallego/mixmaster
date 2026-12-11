# Buzón de sugerencias y errores: el formulario de la app (APP-14 · ENC-143)

Ventana «Sugerencias y errores» dentro de Sonvane. La parte del servidor (colección `buzon` y hook a Notion)
está en `servidor-cuentas/BUZON.md`.

## Cómo funciona

```
ventana (app/static/buzon.js + buzon.css) → servidor local (POST /api/buzon en app/servidor.py) → servidor de cuentas (app/nube.py) → Notion
```

- Se abre con el botón **«Sugerencias y errores»** al pie del menú lateral (en todas las pantallas) y desde **Ajustes**.
- Campos: tipo (Error / Sugerencia / Otro), texto (10 a 3.000 caracteres, con contador), captura opcional
  (botón, arrastrar o pegar con Ctrl+V), casilla «Adjuntar el registro de errores» (desmarcada; se puede ver qué se envía)
  y casilla «Podéis escribirme» con el email (relleno si hay cuenta).
- La app añade sola la **versión** y el **sistema** (p. ej. «Windows 11 (build 22631)» o «macOS 14.5 (Apple Silicon)»).
- La **captura** se reduce en la propia ventana a JPG de 1.920 px de ancho como mucho (pesa poco y pierde los datos ocultos de la foto).
- El **registro de errores** es: el último error al arrancar (`error.log`), los últimos 3 trabajos que fallaron y los errores
  de la copia en la nube. La carpeta personal se cambia por `~` y el nombre de usuario por `<usuario>` y se mandan como mucho los últimos 20.000 caracteres.
- Funciona **con o sin cuenta**. Con cuenta va con la sesión; si la sesión ha caducado, se manda igual sin cuenta.
- Si el servidor dice que algo no vale (400) o que hay demasiados envíos (429), la ventana enseña el motivo.
- **Sin internet** o si el servidor falla (también si el buzón aún no está montado) o tarda más de 25 s: lo escrito (y la captura) se guarda en este ordenador
  (`buzon_borrador.json` y `buzon_borrador.img` en la carpeta de datos de la app) y se avisa. Al volver a abrir la ventana sale
  el borrador para enviarlo o descartarlo.

## Pruebas (sin internet, con un PocketBase falso)

- `python3 docs/buzon-app/prueba_buzon_app.py`: el servidor local (`/api/buzon`), con y sin cuenta, validaciones,
  400/429, buzón sin montar (404), servidor caído, lento y apagado, borrador y reenvío.
- `node docs/buzon-app/prueba_ventana.js`: la ventana en Chromium (Playwright), como lo usaría una persona; deja las capturas de esta carpeta.
