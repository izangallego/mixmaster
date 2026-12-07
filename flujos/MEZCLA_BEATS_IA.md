# FLUJO: MEZCLA IA DE BEATS (RoEx Automix)

Instrucciones para mezclar **beats** de Izan de forma rápida usando la IA de mezcla de **RoEx Automix**, y rematar el resultado con criterio de trap en FL Studio. Este flujo NO masteriza: solo mezcla. El objetivo es sacar beats **listos para una sesión de escucha**, cohesionados y potentes, pero con **hueco central reservado para una voz futura**.

El paso de mezcla IA lo opera **Claude en el navegador** sobre la web de Automix, con la sesión ya iniciada por Izan. El análisis del resultado lo hace `scripts/analiza_mezcla.py`, y el diagnóstico/remate lo hace Claude en el chat.

---

## Principio rector del flujo

Esto son **beats, no canciones**. No hay voz que mezclar: la voz es **hueco reservado**, no material.

- La mezcla IA debe dejar el beat **cohesionado, con pegada y balanceado**, pero con el **centro-medio (aprox. 1–4 kHz) despejado** para que una voz futura encaje sin pelear.
- Se mezcla **sin máster**: nada de limitador agresivo ni loudness de release. Loudness razonable y **dinámica viva** (LRA no aplastado) para sesión de escucha.
- La IA deja el beat al ~80%. El **último 20% con criterio de trap lo pone Izan** (oyendo) y Claude (sobre las mediciones), en FL Studio.
- **Adaptación por caso:** el planteamiento base es "cohesionado con hueco central para voz", pero se ajusta según las indicaciones de Izan o el tipo de sonido del beat concreto (ver "Adaptación por tipo de sonido").

---

## Estructura de carpetas

Carpeta raíz de mezcla:

```
C:\Izan\IA\Claude\Musica\Mix\
```

Dentro, **una subcarpeta por beat**:

```
Mix\
└── <NombreDelBeat>\
    ├── stems\                    ← lo que Izan exporta y Claude sube a Automix
    │   ├── 808.wav
    │   ├── bombo.wav             (kick)
    │   ├── percusion.wav         (hats, snares/claps, perc, fills)
    │   ├── melodia.wav           (lead melódico / sample principal)
    │   └── ambiente.wav          (pads, fx, texturas, risers — OPCIONAL)
    ├── mezcla_ia\                ← descargas de Automix aquí
    │   ├── mezcla_automix_v1.wav
    │   └── stems_procesados\     (opcional, si se descargan los mixed stems)
    └── analisis_salida\          ← la genera analiza_mezcla.py; no crearla a mano
```

**Agrupación por defecto: 4–5 grupos, SIN ninguna pista de voz.** Separan las tres batallas de frecuencia del trap (sub 808/bombo · medios melodía · agudos percusión) sin fragmentar de más. Si un beat pide otra agrupación, Izan lo indica y se adapta.

Convención de nombres: Izan nombra cada stem por su rol. Si un nombre es ambiguo, preguntar antes de subir nada a Automix.

---

## FASE 0 — Exportación de stems (Izan, en FL Studio)

1. **Cada stem desde el inicio del proyecto (tiempo 0)**, misma longitud todos, aunque haya silencios.
2. **Sin máster ni limitador en el bus** al exportar. Nada de Fruity Limiter ni Maximus en el master.
3. **Con el procesado de canal SÍ** (el 808 ya saturado, el EQ de diseño de cada pista).
4. **Headroom:** picos de cada stem por debajo de **-6 dBFS**. Sin clipping en ningún canal.
5. **WAV 24-bit**, 44.1 o 48 kHz (el mismo que use el proyecto).
6. Si Izan ya sabe que va voz encima, **dejar el centro-medio de la melodía limpio** en producción.

Izan exporta a `Mix\<NombreDelBeat>\stems\`.

---

## FASE 1 — Preparación de la sesión (Izan)

1. Abrir `automix.roexaudio.com` en el navegador y **dejar la sesión iniciada**.
2. Confirmar que los stems están en `Mix\<NombreDelBeat>\stems\` y son los correctos.
3. Indicar a Claude el nombre del beat y cualquier nota de intención ("melodía muy densa, límpiala", "quiero el 808 al frente", "hats ya van anchos, no los toques", etc.).

Claude **no** crea cuenta ni introduce credenciales nunca. La sesión la pone Izan.

---

## FASE 2 — Mezcla IA (Claude en el navegador)

1. Abrir/enfocar la pestaña de Automix.
2. **Subir los stems** desde `stems\`. → **Confirmar con Izan antes de subir**.
3. **Etiquetar cada stem**:
   | Stem            | Etiqueta en Automix                        |
   |-----------------|--------------------------------------------|
   | 808.wav         | Bass / 808                                 |
   | bombo.wav       | Kick / Drums                               |
   | percusion.wav   | Drums / Percussion (hats, claps, perc)     |
   | melodia.wav     | Instrument / Lead / Melody                 |
   | ambiente.wav    | Instrument / FX / Pad (si existe)          |
4. **Género:** rap / hip-hop / trap (el más cercano disponible).
5. **Cuestionario de vibe** (si aparece): cohesión y pegada, con medios despejados, ajustado a la intención de Izan.
6. **Lanzar el procesado.** → Si algún paso **gasta crédito o dispara pago**, avisar a Izan y esperar OK.
7. **Máster:** si Automix fuerza un paso de máster, dejarlo lo más neutro posible o priorizar la descarga de la mezcla / stems procesados sin máster agresivo.
8. Dejar el **primer output en pantalla** para que Izan lo revise. Descargar a `mezcla_ia\` como `mezcla_automix_v1.wav` (→ confirmar la descarga con Izan).

### Puntos donde Claude SIEMPRE se detiene a pedir OK
- Antes de **subir** los archivos (primera vez).
- Antes de **aceptar términos, permisos o consentimientos** (cookies no esenciales: rechazar por defecto).
- Antes de cualquier acción que **gaste crédito o dispare un pago**.
- Antes de **descargar** el resultado.

### Nota de fiabilidad
La automatización de navegador sobre UIs complejas puede atascarse: puede requerir un par de intentos, o que Izan arrastre un archivo puntualmente.

---

## FASE 3 — Análisis del resultado

```
python analiza_mezcla.py "C:\Izan\IA\Claude\Musica\Mix\<NombreDelBeat>\mezcla_ia"
```

Leer `RESUMEN_COMPLETO.txt` y las imágenes de `analisis_salida\`.

---

## FASE 4 — Diagnóstico y remate en FL (Claude, en el chat)

**La observación de Izan manda.** Comprobar de oficio, orientado a beat con hueco para voz:
- **Pegada 808 + bombo:** ¿compiten en 40–100 Hz? ¿crest factor con vida? ¿sub del 808 presente (40–60 Hz)?
- **Centro-medio despejado:** ¿hay hueco real en ~1–4 kHz para la voz futura? Punto crítico.
- **Melodía vs groove:** ¿la melodía tapa la percusión?
- **Brillo de hats:** presencia en 8–12 kHz **sin taladrar**.
- **Ancho estéreo:** centro potente (808, bombo) y laterales anchos (hats, sintes, fx).
- **Loudness y dinámica:** razonable y viva, NO de máster. Si la IA aplastó la dinámica (LRA muy bajo), señalarlo.
- **True Peak:** si supera -1.0 dBTP, avisar.

Formato de entrega: diagnóstico en 2–4 frases → máximo 5 ajustes (pista → plugin nativo de FL → parámetro → valor → qué escuchar) → qué NO tocar → siguiente paso.

---

## Adaptación por tipo de sonido

- **Rage / dark plugg:** 808 más distorsionado y al frente; vigilar que la distorsión no invada los medios de la voz.
- **Pluggnb / melódico:** extremar la limpieza del centro-medio.
- **Beat solo para escucha:** llenar algo más el centro y priorizar impacto.
- **La indicación explícita de Izan manda siempre.**

---

## Iteración

1. Tras retocar y re-exportar, re-analizar y comparar (renombrar `analisis_salida` a `_v1`, `_v2`...).
2. Confirmar qué mejoró y proponer la siguiente ronda (máximo 5 ajustes).
3. Este flujo termina en la mezcla. El máster es `MASTER.md`.

---

## Reglas de este flujo

- **Solo mezcla, no máster.**
- **Nunca crear cuenta ni meter credenciales.**
- **Detenerse siempre** en subir, aceptar términos, gastar crédito/pago y descargar.
- **No inventar valores de análisis.**
- **Resolver primero con nativos de FL.**
- Si el beat tiene un problema de origen (stem con clipping, sample malo), decirlo.
- Automix es una vía rápida al 80%; el criterio de trap lo ponen Izan y Claude.
