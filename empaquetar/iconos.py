"""Genera los iconos de la app desde el logo (app/marca/logo.svg).

Crea app/mixmaster.ico (Windows: ventana, .exe, instalador y acceso directo) y
app/mixmaster.icns (Mac). El nombre de los archivos es interno y no cambia al
renombrar la app. Ejecutar tras cambiar el logo y subir los archivos generados:

    pip install cairosvg pillow
    python empaquetar/iconos.py

(cairosvg necesita la librería cairo; en la nube o en Mac/Linux ya suele estar.)

En pequeño (64 px o menos) se usa la versión simple del logo: el propio SVG la
describe en su bloque «@media (max-width: 64px)» (sin rayitas y trazos más
gruesos). El navegador la aplica solo; aquí se activa a mano para esos tamaños.
"""
import io
import re
from pathlib import Path

import cairosvg
from PIL import Image

APP = Path(__file__).resolve().parent.parent / "app"
LOGO = APP / "marca" / "logo.svg"
PEQUENO = 64  # hasta este lado (px) se usa la versión simple
_MEDIA = re.compile(r"@media \(max-width: 64px\) \{(.*?)\n\s*\}", re.S)


def dibujo(lado):
    svg = LOGO.read_text(encoding="utf-8")
    if lado <= PEQUENO:
        bloque = _MEDIA.search(svg)
        if not bloque:
            raise SystemExit("logo.svg no tiene el bloque @media (max-width: 64px)")
        svg = svg.replace(bloque.group(0), bloque.group(1))  # reglas activas siempre
    png = cairosvg.svg2png(bytestring=svg.encode("utf-8"), output_width=lado, output_height=lado)
    return Image.open(io.BytesIO(png)).convert("RGBA")


def main():
    # Windows: cada tamaño se dibuja desde el SVG (más nítido que reducir el grande)
    ico = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    dibujo(256).save(APP / "mixmaster.ico", sizes=[(w, w) for w in ico],
                     append_images=[dibujo(w) for w in ico if w != 256])
    # Mac: un dibujo por tamaño (32 y 64 con la versión simple). Pillow no guarda
    # el de 16 suelto: macOS lo saca del de 32, que ya es la versión simple.
    icns = [32, 64, 128, 256, 512, 1024]
    dibujo(1024).save(APP / "mixmaster.icns", append_images=[dibujo(w) for w in icns if w != 1024])
    print("Iconos listos:", APP / "mixmaster.ico", APP / "mixmaster.icns")


if __name__ == "__main__":
    main()
