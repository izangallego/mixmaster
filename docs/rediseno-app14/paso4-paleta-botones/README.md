# APP-14 · Paso 4 · Paleta propia, botones y pulido (ENC-157) — SOLO PROPUESTA

Nada de esto toca la app todavía. Son maquetas en HTML (con su propia hoja `maquetas/propuesta.css`)
para que Izan diga sí o no antes de construir.

- `maqueta-botones.png`: paleta con códigos, logo hoy vs propuesto (72, 32 y 16 px) y todos los botones
  (principal, secundario, fantasma, peligro × normal, hover, pulsado, foco, cargando, desactivado; 3 tamaños).
- `maqueta-temas.png`: Mis temas con el menú lateral nuevo (iconos y grupos) y tarjetas con la pista de color del tipo.
- `maqueta-separar.png`: Separar pistas con la zona de soltar (archivo encima) y el estado vacío nuevo.
- `maqueta-dialogo.png`: el diálogo «Sugerencias y errores» sobre Mis temas.
- `logo-propuesto.svg`: misma S de onda que se abre en 3 pistas; cambian solo los colores (fondo grafito, S crema, pistas de la paleta).
- `contraste.py` → `contraste.txt`: todos los textos ≥ 4,5:1; bordes de campo, del botón peligro y anillo de foco ≥ 3:1.
- `maquetas/capturas.js`: rehace las capturas (`node maquetas/capturas.js`).

Idea: la app y el logo comparten una sola paleta. Grafito cálido de fondo, texto crema (el crema del logo)
y las 3 pistas del logo con un papel fijo: coral = acción, turquesa = bien / por pistas, ámbar = ojo / revisión.
Rojo frambuesa (distinto del coral) solo para borrar y errores. Fuera el azul y el morado.
