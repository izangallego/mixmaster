# mixmaster

Mezcla y máster asistidos por IA para los beats de trap de Izan en FL Studio (Windows).

Este repo es la **fuente de verdad** del código y de los flujos del proyecto. El audio no está aquí: vive solo en `C:\Izan\IA\Claude\Musica\`.

| Dónde | Qué |
|---|---|
| Este repo | Scripts, flujos completos, presets, lista de referencias |
| Proyecto de Claude «Mix/Master Assistant» | Copia de `flujos/` que lee Claude en el chat (se actualiza desde aquí) |
| Notion: MIX/MASTER > Vault MIXMASTER | Resumen vigente, decisiones y `_PENDIENTE`; enlaza aquí |

## Estructura

```
app/          app de escritorio (MixMaster.bat la abre)
scripts/      analiza_mezcla.py, comprobar.py, compara_matchering.py, requirements.txt
flujos/       INSTRUCCIONES_PROYECTO.md, DIAGNOSTICO.md, MEZCLA_BEATS_IA.md, MASTER.md
presets/fl/     plantillas de mixer y cadenas de canal (.fst)
presets/ozone/  presets de Ozone 12 que funcionan
referencias/  referencias.md: temas de referencia por subgénero (sin audio)
```

## App de escritorio

Doble clic en `MixMaster.bat`: instala lo necesario la primera vez, deja un acceso directo en el escritorio y abre la app (temas, análisis, máster con Matchering, comparación a la misma loudness y paquete para Claude). Detalle en [`app/README.md`](app/README.md).

## Instalación (Windows, solo scripts)

```
pip install -r scripts\requirements.txt
python scripts\comprobar.py
```

## Uso rápido

Diagnóstico de una mezcla (todos los WAV de la carpeta):

```
python scripts\analiza_mezcla.py "C:\Izan\IA\Claude\Musica\Diagnostico\<tema>"
```

Máster con Matchering contra una referencia + tabla comparativa:

```
python scripts\compara_matchering.py "<tema>\mezcla_premaster.wav" "<referencia>.wav"
```

Opciones: `--salida CARPETA`, `--sin-graficas`, `--techo-tp -1.0`.

## Reglas

- Nunca se sube audio (`.wav`, `.flac`, `.mp3`…) ni proyectos `.flp`.
- Los scripts nunca borran ni sobrescriben los WAV de Izan: escriben en carpetas de salida nuevas.
- Claves nunca en el repo.
- Cambios por PR cuando los haga Claude en la nube (sistema de agentes); directos cuando Izan esté delante.
