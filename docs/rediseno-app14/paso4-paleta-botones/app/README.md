# APP-14 · Paso 4 · Paleta propia, botones y pulido, aplicados en la app (ENC-157)

Izan aprobó las maquetas de `../` (11/12/2026): paleta tal cual con botones en coral y logo sobre fondo oscuro.
Aquí está lo que se ha construido en la app de verdad, con capturas reales (app arrancada desde el código con temas de prueba).

## Qué cambia en la app

- **Paleta única para app y logo** (`:root` de `app/static/estilo.css`): grafito cálido de fondo, texto crema
  y las 3 pistas del logo con un papel fijo: coral = acción, turquesa = bien / por pistas, ámbar = ojo / revisión.
  Frambuesa solo para borrar y errores. Fuera el azul y el morado. Ningún color suelto fuera de `:root`.
- **Logo** (`app/marca/logo.svg`): la misma S de onda con 3 pistas, sobre fondo grafito; iconos de Windows y Mac
  rehechos con `python empaquetar/iconos.py`. El nombre «Sonvane» ya no lleva rayita de colores (la lleva el logo).
- **Botones propios** («teclas»): principal coral con texto tinta, secundario grafito, fantasma y peligro (solo contorno,
  se rellena al pasar el ratón); estados normal, hover, pulsado (se hunde 1 px), foco con teclado (anillo crema separado, que ningún estado tapa),
  cargando y desactivado; tamaños pequeño, normal y grande.
- **Pulido**: menú lateral con iconos y grupos (Música / Publicar; abajo Mi cuenta, Ajustes, buzón y la tarjetita de cuenta),
  tarjetas de tema con una pista del color de su tipo, botones grandes de «Mis temas» con icono, rótulos de sección,
  más aire, estados vacíos con las 3 pistas del logo, zona de soltar con icono, diálogo con rayita de 3 colores y botones en franja.
- **Pendientes de ENC-140**: vacío en Separar pistas, «cargando» en Comparar, pestañas con flechas (← → Inicio Fin)
  y avisos para lectores de pantalla (dice el nombre de la pantalla al cambiar).

## Capturas

- `antes-*.png` / `despues-*.png`: Mis temas, Separar pistas, un tema (paso a paso), Catálogo y el diálogo «Sugerencias y errores».
- `despues-pestanas-teclado.png`: pestaña cambiada con la flecha del teclado (foco visible).
- `botones-estados.png`: todos los botones con sus estados (hover, pulsado y foco forzados), tamaños, etiquetas
  e icono real de la app a 16, 32 y 256 px (sacado de `app/mixmaster.ico` con `iconos_png.py`).

## Comprobaciones

- `pruebas.js` (este paso): 29 bien. `node docs/rediseno-app14/paso4-paleta-botones/app/pruebas.js` con la app en el 8765.
- `paso2-componentes/pruebas.js`: 18 bien. `buzon-app/prueba_ventana.js`: 34 bien. `buzon-app/prueba_buzon_app.py`: 40 bien.
- `contraste.py` → `contraste.txt` (lee la paleta real de `estilo.css`): todo cumple (texto ≥ 4,5:1; bordes y foco ≥ 3:1).
- `VERSION` sin tocar (0.8.0): el CI no construye nada.
