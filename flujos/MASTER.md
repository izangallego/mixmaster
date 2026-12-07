# FLUJO: MÁSTER (Ozone 12 + Matchering)

Instrucciones para masterizar los beats y temas de Izan cuando la mezcla está dada por buena. Decidido el 07/12/2026 (motivos en el Vault MIXMASTER, página `decisiones`).

- **Herramienta principal:** iZotope Ozone 12 Standard. El Master Assistant da el punto de partida; las decisiones las toma Izan a mano.
- **Segunda opinión:** Matchering (gratis, local), con `scripts/compara_matchering.py`.
- **Medición:** `scripts/analiza_mezcla.py` para todo.

---

## Estructura de carpetas

Dentro de la carpeta del tema o beat (`Diagnostico\<tema>\` o `Mix\<beat>\`):

```
<tema>\
├── mezcla_premaster.wav        ← sin limitador en el master bus (obligatorio)
├── mezcla_ref_limitada.wav     ← opcional: cómo sonaba con tu limitador, para comparar
├── master_ozone\
│   └── <tema>_master_ozone.wav
└── master_matchering\          ← lo genera compara_matchering.py
    ├── mezcla_premaster_master_matchering.wav
    ├── COMPARACION.md
    └── analisis_salida\        ← gráficas y resúmenes de mezcla, máster y referencia
```

Las referencias del género se guardan fuera de los temas (por ejemplo `Musica\Referencias\`) y se listan en `referencias/referencias.md`.

---

## FASE 0 — Exportar la premaster (Izan, en FL)

1. **Quitar el limitador de pared** del master bus (Fruity Limiter en modo limit / Maximus como limitador).
2. **Mantener** lo que es sonido de la mezcla: compresor de bus suave (1–2 dB), saturación, EQ del master.
3. Ajustar la ganancia: **picos entre -6 y -3 dBFS**, LUFS integrado aproximado entre -18 y -12.
4. WAV 24-bit o 32-bit float, al sample rate del proyecto, sin dither.
5. Opcional: exportar también `mezcla_ref_limitada.wav` con el limitador que usaba Izan.

Validar con `analiza_mezcla.py`: True Peak ≈ -3 dBTP o menos y crest factor claramente más alto que la versión limitada.

---

## FASE 1 — Máster con Ozone 12 (Izan, en FL)

### Antes de analizar (Master Assistant, flujo Custom)
- Objetivo de género Hip-Hop/Trap.
- Loudness objetivo **-7 LUFS** de partida (luego -8 o -6 según aguante el 808).
- Módulos: **EQ, Bass Control, Dynamics (o Dynamic EQ), Imager, Maximizer**. Fuera Exciter, Vintage y Clarity.

### Retoques a mano

| Módulo | Vigilar | Ajuste típico |
|---|---|---|
| EQ | Que no realce sub que ya estaba bien | Quitar realces por debajo de 40 Hz |
| Bass Control | 808 que pegue sin tapar el bombo | Subir poco a poco, validar en el drop |
| Dynamics | Multibanda que mate el punch | Máx. 1–2 dB de reducción por banda |
| Imager | Que no abra los graves | <150 Hz mono o sin tocar; abrir solo agudos |
| Maximizer | IRC 5, True Peak | Techo -1.0 dBTP; bajar gain si rompe caja u 808 |

Si el Assistant intenta arreglar algo gordo (mucha EQ en una banda, mucha compresión), el problema es de mezcla: volver a `DIAGNOSTICO.md`.

Exportar a `master_ozone\<tema>_master_ozone.wav`. Cuando una cadena funcione en 2–3 beats, guardarla en `presets/ozone/`.

---

## FASE 2 — Segunda opinión con Matchering

```
python compara_matchering.py "<tema>\mezcla_premaster.wav" "C:\...\Referencias\<referencia>.wav"
```

- Masteriza contra la referencia, corrige el True Peak a -1 dBTP (Matchering limita el pico de muestra, no el True Peak) y escribe `COMPARACION.md` con LUFS, LRA, True Peak, pico, RMS y crest factor de mezcla, máster y referencia.
- Si `analiza_mezcla.py` está en la misma carpeta, genera también las gráficas y resúmenes de los tres en `master_matchering\analisis_salida\`.
- La referencia debe ser del mismo subgénero y con un 808 parecido; si no, el resultado puede salir raro.

---

## FASE 3 — Comparar y decidir (Izan + Claude)

1. Medir los dos másters y la referencia juntos:
   ```
   python analiza_mezcla.py "<tema>\master_ozone\<tema>_master_ozone.wav" "<tema>\master_matchering\mezcla_premaster_master_matchering.wav" "<referencia>.wav" --salida "<tema>\comparacion_masters"
   ```
2. **Escuchar a la misma loudness.** Siempre gana el más fuerte si no.
3. Escuchar en móvil y en cascos baratos: el 808 se tiene que seguir oyendo.
4. Rangos objetivo para trap: **LUFS -8 a -6**, **True Peak ≤ -1 dBTP**, **LRA 3–6 LU**, crest factor sin desplomarse respecto a la mezcla.
5. Claude cruza los números con lo que oye Izan y propone, como mucho, 5 ajustes en Ozone.

---

## Reglas de este flujo

- Nunca sobrescribir la premaster ni los másters anteriores: versionar (`_v1`, `_v2`...).
- El oído de Izan manda; los números localizan el problema.
- Solo software con licencia.
- No inventar valores: si falta una medición, pedirla.
