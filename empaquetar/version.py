"""Imprime la versión de MixMaster (la de app/servidor.py)."""
import re
from pathlib import Path

texto = (Path(__file__).resolve().parent.parent / "app" / "servidor.py").read_text(encoding="utf-8")
print(re.search(r'^VERSION = "([^"]+)"', texto, re.M).group(1))
