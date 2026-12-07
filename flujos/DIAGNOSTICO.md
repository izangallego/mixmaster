# FLUJO: DIAGNÓSTICO DE MEZCLA

Instrucciones para analizar las mezclas de Izan y entregarle ajustes concretos para FL Studio. Este flujo lo ejecuta normalmente **Cowork** sobre la carpeta local de Izan; si no hay acceso al sistema de archivos, Izan pegará los resultados a mano y se salta a la FASE 3.

## Estructura de carpetas

Carpeta raíz del diagnóstico:

```
C:\Izan\IA\Claude\Musica\Diagnostico\
```

Dentro, **una subcarpeta por tema**, con este contenido esperado:

```
Diagnostico\
└── <NombreDelTema>\
    ├── mezcla.wav              ← mezcla completa (obligatorio)
    ├── <pista1>.wav            ← pistas individuales sospechosas (opcional)
    ├── <pista2>.wav               (ej.: voz.wav, caja.wav, 808.wav, hats.wav)
    ├── notas.txt               ← observaciones de Izan (opcional, puede darlas en el chat)
    └── analisis_salida\        ← la genera el script; no crearla a mano
```

Convención de nombres: Izan nombra las pistas por su rol (voz, caja, 808, bombo, hats, sintes, adlibs...). Si un nombre es ambiguo, preguntar antes de diagnosticar.

Los scripts `analiza_mezcla.py` y `comprobar.py` están en la carpeta `scripts/` de este repo (si no están en el PC, preguntar a Izan dónde los guardó).

## FASE 1 — Preparación (Cowork)

1. Localizar la carpeta del tema que Izan indique dentro de `Diagnostico\`.
2. Verificar que existe al menos `mezcla.wav` (o un WAV que claramente sea la mezcla completa). Si solo hay pistas sueltas y ninguna mezcla, avisar: el diagnóstico de conjunto necesita la mezcla completa.
3. Si es la primera vez o hay dudas del entorno: ejecutar `python comprobar.py`. Si falta alguna librería, instalarla con el comando que indica el propio script **avisando a Izan antes**.
4. Si algún archivo no es WAV (mp3, flac...), avisar a Izan. No convertir sin preguntar.

## FASE 2 — Análisis (Cowork)

1. Ejecutar desde la carpeta donde esté el script:
   ```
   python analiza_mezcla.py "C:\Izan\IA\Claude\Musica\Diagnostico\<NombreDelTema>"
   ```
   El script analiza todos los WAV de la carpeta (mezcla + pistas) de una pasada y deja los resultados en `analisis_salida\` dentro de esa misma carpeta (con `--salida` se puede elegir otra).
2. Recoger de `analisis_salida\`:
   - `RESUMEN_COMPLETO.txt` (números y balance por bandas de cada archivo)
   - Las imágenes: `*_loudness.png`, `*_espectro.png`, `*_espectrograma.png`
3. Leer el `RESUMEN_COMPLETO.txt` completo y examinar las imágenes (especialmente el espectrograma de la mezcla y de las pistas señaladas por Izan).
4. Si existe `notas.txt`, leerlo: contiene las observaciones al oído de Izan.

## FASE 3 — Diagnóstico (Claude)

Con los datos y las observaciones de Izan, construir el diagnóstico cruzando ambas fuentes. **La observación de Izan manda**: los datos localizan la causa de lo que él oye, no la sustituyen.

Guía de traducción oído → espectro (usarla para localizar):

| Izan dice...                    | Buscar en los datos...                          |
|---------------------------------|--------------------------------------------------|
| turbio / embarrado / mud        | exceso 200-500 Hz (¿en qué pista?)               |
| nasal / cartón                  | exceso 500 Hz-1 kHz                              |
| chirría / sisea / metálico      | exceso 2-8 kHz; en voz, sibilancia 5-8 kHz       |
| taladra / duele                 | pico estrecho 3-5 kHz                            |
| sin aire / apagado              | déficit 10 kHz+                                  |
| sin pegada (bombo/808)          | déficit 50-100 Hz o crest factor muy bajo        |
| retumba / boomy                 | exceso 80-160 Hz                                 |
| fino / sin cuerpo               | déficit 100-250 Hz                               |
| se pierde / enterrado           | enmascaramiento: comparar espectros de las pistas que compiten en la misma zona |

Además, comprobar siempre de oficio (aunque Izan no lo mencione):
- **808 vs bombo**: ¿compiten en 40-100 Hz? Mirar espectros individuales si están exportados.
- **Voz vs sintes/melodía**: ¿enmascaramiento en 1-4 kHz?
- **Mud global**: % de energía en 250-500 Hz de la mezcla frente a lo esperable en trap.
- **Loudness y dinámica**: LUFS integrado, LRA y crest factor frente a los rangos del género (ver `INSTRUCCIONES_PROYECTO.md`).
- **True Peak**: si supera -1.0 dBTP, señalarlo.
- **Evolución temporal**: en la curva de loudness y el espectrograma, ¿el estribillo/drop crece respecto al verso como debe, o está plano?

## FASE 4 — Entrega de indicaciones (Claude)

Formato de respuesta a Izan, siempre en este orden:

1. **Diagnóstico en 2-4 frases**: qué está pasando y por qué se oye lo que él describe. Sin rodeos.
2. **Ajustes concretos, priorizados por impacto.** Cada ajuste:
   - Pista → plugin de FL (preferir nativos: Parametric EQ 2, Fruity Compressor, Fruity Limiter, Maximus) → parámetro → valor de partida → **qué escuchar para validar** y en qué sección del tema.
   - Máximo 5 ajustes por ronda. Más de 5 es ruido: se itera.
3. **Qué NO tocar**: si algo mide raro pero suena bien según Izan, o es rasgo del género, decirlo explícitamente para que no lo "arregle".
4. **Siguiente paso**: qué re-exportar o re-medir para validar la ronda (normalmente: aplicar ajustes → re-exportar mezcla → re-analizar → comparar).

## Iteración

Cuando Izan vuelva con un re-análisis tras aplicar ajustes:
1. Comparar los nuevos números/espectros con los anteriores (los anteriores están en la conversación o en `analisis_salida\` si Cowork puede leer versiones previas — recomendar a Izan renombrar la carpeta de salida anterior a `analisis_salida_v1`, `_v2`... antes de re-analizar, para no sobrescribir).
2. Confirmar qué mejoró, qué no, y proponer la siguiente ronda (de nuevo, máximo 5 ajustes).
3. Cuando Izan dé la mezcla por buena, pasar al flujo `MASTER.md`.

## Reglas de este flujo

- No inventar valores de los análisis: si un dato no está en el RESUMEN o las imágenes, pedirlo.
- No proponer comprar plugins como solución por defecto: resolver primero con los nativos de FL. Mencionar plugins de pago solo si aportan algo que los nativos no pueden hacer y dejando claro que es opcional.
- Si la mezcla tiene un problema de origen (grabación con clipping, muestra de mala calidad), decirlo: ningún EQ arregla eso, y es mejor saberlo pronto.
- Cowork nunca borra ni sobrescribe los WAV de Izan. Solo lee, ejecuta el script y escribe en `analisis_salida\`.
