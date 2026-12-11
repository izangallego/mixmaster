"""Imprime el nombre visible de la app (el de app/marca.py). Lo usan construir.bat y el CI."""
import runpy
import sys
from pathlib import Path

marca = runpy.run_path(str(Path(__file__).resolve().parent.parent / "app" / "marca.py"))
sys.stdout.reconfigure(encoding="utf-8")
print(marca["NOMBRE"])
