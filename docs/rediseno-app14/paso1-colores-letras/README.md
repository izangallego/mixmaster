# APP-14 · Paso 1 · Colores y letras (ENC-137)

Capturas reales de la app arrancada desde el código (con dos temas y dos fichas de prueba, sin cuenta ni nube).

- `antes-*.png`: v0.8.0 (main).
- `despues-*.png`: esta rama.
- `*-hover-boton.png`: botón principal («Descargar») con el ratón encima.
- La carpeta de música de prueba se muestra como `C:\Musica` en las capturas (en la nube era una carpeta temporal).

Comprobaciones:

- Naranja: se recorrieron todos los elementos de las 9 pantallas (también `::before` y `::after`) mirando color, fondo, bordes, sombras y degradados. Antes: entre 25 y 106 elementos naranjas por pantalla. Después: 0 en todas.
- Letras: `fuentes/inter.woff2` y `fuentes/jetbrains-mono.woff2` se sirven desde la propia app (sin internet) y el navegador las da por cargadas.
- Contraste: `contraste.py` → `contraste.txt`. Todos los textos ≥ 4,5:1 sobre todos los fondos; texto blanco sobre el azul del botón 4,61:1 (hover 5,12:1, pulsado 6,24:1). El número del paso actual va en azul liso (4,61:1); con el degradado la parte morada se quedaba en 4,23:1. El gris de «deshabilitado» queda en 2,74:1 a propósito (las normas no lo exigen en elementos deshabilitados).

La pantalla de análisis con medidas y gráficas no sale con datos porque en la nube no hay audio de prueba; sus colores (bien/ojo/mal) no cambian de papel.

Las letras van recortadas al alfabeto latino (incluye ñ, tildes, €, «» y …). Símbolos como ← ✓ ✕ salen con la letra del sistema; no rompe nada.
