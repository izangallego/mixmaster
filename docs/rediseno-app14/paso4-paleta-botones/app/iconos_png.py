"""Saca del icono REAL de Windows (app/mixmaster.ico) las imágenes de 16, 32 y 256 px para las capturas."""
from pathlib import Path
from PIL import Image
AQUI = Path(__file__).resolve().parent
ico = Image.open(AQUI.parents[3] / "app" / "mixmaster.ico")
for lado in (16, 32, 256):
    ico.size = (lado, lado)
    ico.load()
    ico.convert("RGBA").save(AQUI / f"icono-{lado}px.png")
print("ok")
