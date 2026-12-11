# APP-14 · Paso 2 · Componentes y estados (ENC-138)

Va encima del paso 1 (PR #9, colores y letras). Usa el hover #3563E8 del paso 1.

## Qué hay aquí

- `hoja.html` + `hoja-componentes.png`: hoja de componentes hecha con la hoja de estilo REAL de la app (`app/static/estilo.css`). Hover, pulsado y foco se fuerzan con las herramientas del navegador para la captura.
  - Botones principal, secundario, fantasma y peligro × normal, hover, pulsado, foco con teclado, cargando y deshabilitado.
  - Campos: normal, hover, foco, error con mensaje debajo, deshabilitado; casillas, desplegable, deslizador.
  - Avisos bien / info / ojo / error (dentro de la página y flotante).
  - Etiquetas, tabla con fila resaltada, paneles y tarjetas (normal, hover, seleccionado, foco, arrastrando, arrastrando encima), menú, pestañas, segmentos y pasos.
  - Estados de pantalla: vacío, cargando, error con «Reintentar», trabajo en curso y hecho.
- Capturas de la app arrancada desde el código con temas de prueba (sin cuenta ni nube):
  - `pantalla-*.png`: pantallas con los componentes nuevos.
  - `vacio-*.png`: pantallas vacías (análisis, másters, archivos, lanzamientos).
  - `cargando-pantalla.png`: la API tarda y sale el esqueleto gris.
  - `error-pantalla.png`: tema que no existe → aviso rojo con «Reintentar».
  - `campo-error.png`: «Descargar» sin enlace → campo en rojo con mensaje.
  - `boton-cargando.png` y `aviso-hecho.png`: guardar notas (ruedita + «Guardando…», luego aviso verde).
  - `foco-teclado-*.png`: navegando solo con el tabulador.
- `contraste.py` → `contraste.txt`: todos los textos nuevos ≥ 4,5:1; anillo de foco 8,3:1.

## Comprobaciones

- `pruebas.js` (Playwright, contra la app arrancada en el puerto 8765): 18 pruebas, todas bien:
  - «Mis cuentas» con YouTube lento no se queda en gris y su error sale con «Reintentar».
  - La zona de soltar audio y la portada se pueden usar con el teclado.
  - Las pestañas de un tema muestran que cargan y, si fallan, el error con «Reintentar», que vuelve a cargarlas.
  - Una pantalla vieja y lenta ya no pinta encima de la nueva (ni borra lo que se está escribiendo).
  - Los botones que cargan, los pasos y «Reintentar» no pierden el foco del teclado.
  - Al volver a pintar un tema (tras guardar, cambiar tipo…) no salen barras grises ni salta arriba.
  - Crear tema sin nombre o idea sin título marca el campo en rojo con su mensaje.
  - Al cambiar el tipo de un archivo con el teclado, el foco se queda en la etiqueta.
- `capturas.js` saca todas las capturas de esta carpeta.

- Sin errores de JavaScript en ninguna pantalla (el único 404 es el del tema que no existe, a propósito).
- Sin colores sueltos: todos salen de las variables de `:root` (lo pide el paso 1).
- Si el sistema pide «menos movimiento», se paran las animaciones.
- `VERSION` sin tocar (0.8.0): el CI no construye nada.

## Límites conocidos

- Las pestañas se cambian con Tab + Intro, no con las flechas.
- En el tablero del catálogo, cambiar de columna solo se hace arrastrando con el ratón. Con el teclado se cambia el estado dentro de la ficha.
