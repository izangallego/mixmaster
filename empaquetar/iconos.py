"""Genera los iconos de la app desde el logo (app/marca/logo.svg).

Crea app/mixmaster.ico (Windows: ventana, .exe, instalador y acceso directo) y
app/mixmaster.icns (Mac). El nombre de los archivos es interno y no cambia al
renombrar la app. Ejecutar tras cambiar el logo y subir los archivos generados:

    pip install cairosvg pillow
    python empaquetar/iconos.py

(cairosvg necesita la librería cairo; en la nube o en Mac/Linux ya suele estar.)
"""
import io
from pathlib import Path

import cairosvg
from PIL import Image

APP = Path(__file__).resolve().parent.parent / "app"
LOGO = APP / "marca" / "logo.svg"


def dibujo(lado):
    png = cairosvg.svg2png(url=str(LOGO), output_width=lado, output_height=lado)
    return Image.open(io.BytesIO(png)).convert("RGBA")


def main():
    grande = dibujo(1024)
    tamanos = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    # cada tamaño se dibuja desde el SVG (más nítido que reducir el grande)
    dibujo(256).save(APP / "mixmaster.ico", sizes=tamanos,
                     append_images=[dibujo(w) for w, _ in tamanos if w != 256])
    grande.save(APP / "mixmaster.icns")
    print("Iconos listos:", APP / "mixmaster.ico", APP / "mixmaster.icns")


if __name__ == "__main__":
    main()
