# MixMaster (app de escritorio)

App de Windows que reúne los flujos del repo sin usar la terminal. Ventana propia (WebView2, el motor de Edge) sobre un servidor local en `127.0.0.1`. **El audio nunca sale del PC.**

## Instalar y abrir

1. Tener Python 3.11+ instalado (python.org, marcando *Add to PATH*).
2. Doble clic en `MixMaster.bat` (raíz del repo). La primera vez crea `.venv`, instala dependencias y deja un acceso directo **MixMaster** en el escritorio.
3. Desde entonces, abrir con el acceso directo (pasa por `MixMaster.bat` minimizado e instala solo lo que falte tras una actualización).

Carpeta de música por defecto: `C:\Izan\IA\Claude\Musica` (con `Diagnostico\`, `Mix\`, `Referencias\`). Se cambia en Ajustes (se guarda en `app/config.json`, fuera del repo).

Modo navegador (para depurar): `.venv\Scripts\python.exe app\servidor.py` y abre `http://127.0.0.1:8765`. Si la ventana no abre, el error queda en `app/error.log`.

## Qué hace (v0.1)

| Pantalla | Qué hace |
|---|---|
| Temas | Lista `Diagnostico\` y `Mix\`, crea temas nuevos (carpeta + `notas.txt`) |
| + Añadir audio / + Añadir referencia | Sube archivos (WAV, MP3, FLAC, AIFF, M4A… arrastrando o eligiendo) o descarga el audio de un enlace (YouTube, SoundCloud, Bandcamp… con yt-dlp). Lo que no es WAV se guarda también convertido a WAV 24-bit (ffmpeg de `imageio-ffmpeg`). Nunca sobrescribe: añade «(2)» |
| Tema › Resumen | WAV del tema, rol de cada uno (premaster, máster, pista), último análisis y siguiente paso |
| Tema › Análisis | Lanza `analiza_mezcla.py` en `analisis_salida_vN` (nunca sobrescribe). Números con los rangos de trap en verde/rojo, bandas y las 3 gráficas |
| Tema › Máster | Lanza `compara_matchering.py` contra una referencia en `master_matchering_vN`. Tabla, avisos y escucha |
| Tema › Comparar | A/B de hasta 4 archivos **igualados en loudness**, cambio sin cortes (teclas 1–4, espacio) |
| Tema › Versiones | Qué cambió entre dos análisis (métricas y bandas) |
| Tema › Notas | Edita `notas.txt` (lo que oye Izan) |
| Paquete para Claude | Zip con resúmenes, gráficas, notas y la última comparación, más `PARA_CLAUDE.md` |
| Referencias | WAV de `Referencias\` con LUFS, True Peak, LRA y crest |
| Checklist de exportación | Reglas de exportación de FL marcables |

Rangos: máster −8 a −6 LUFS, True Peak ≤ −1 dBTP, LRA 3–6 LU. Premaster −18 a −12 LUFS, picos −6 a −3 dBFS.

## Instalador para otro PC

`empaquetar\construir.bat` (en el PC de Izan, con `.venv` e Inno Setup 6) genera `dist\MixMaster-Instalador-x.y.z.exe`: lleva Python, librerías y ffmpeg dentro. Quien lo instale no necesita nada más. Sin firma: Windows avisa la primera vez («Más información» → «Ejecutar de todas formas»). En ese PC la carpeta de música por defecto es `Documentos\MixMaster` y los ajustes van en `%APPDATA%\MixMaster`.

## Mac

El workflow `.github/workflows/mac.yml` (GitHub Actions, en cada cambio de `app/`, `scripts/` o `empaquetar/`) construye `MixMaster.app` para Apple Silicon y para Intel, prueba un máster con el propio `.app` y deja `MixMaster-Mac-AppleSilicon.dmg` y `MixMaster-Mac-Intel.dmg` como artefactos (30 días). En Intel se fijan `numba==0.62.1` y `llvmlite==0.45.1` (últimas con ruedas x86_64). Sin firma de Apple: la primera vez hay que permitirla en Ajustes del Sistema › Privacidad y seguridad › «Abrir igualmente». Ajustes en `~/Library/Application Support/MixMaster`; música en `Documentos/MixMaster`.

## Reglas

- No borra ni sobrescribe WAV: todo sale en carpetas versionadas nuevas.
- Solo lee y escribe dentro de la carpeta de música.
- No controla FL Studio ni Ozone; el diagnóstico lo sigue dando Claude con el paquete.

## Piezas

```
MixMaster.bat              instala (primera vez) y abre la app
app/escritorio.py          ventana (pywebview) + servidor en un puerto libre
app/servidor.py            API (FastAPI): temas, subir audio, análisis, Matchering, medir, paquete
app/descargar.py           descarga de enlaces (yt-dlp; si falla, se actualiza y reintenta)
app/static/                interfaz (HTML, CSS, JS sin dependencias)
app/crear_acceso_directo.ps1
```
