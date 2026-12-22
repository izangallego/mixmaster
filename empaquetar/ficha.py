"""Crea version.json, la ficha que lee la app instalada para saber si hay versión nueva.

Uso: python empaquetar/ficha.py <carpeta de instaladores> <versión> <salida>   (notas en la variable NOTAS)
Se publica como un archivo más de la release: descargarlo no gasta el límite de la API de GitHub.
"""
import json
import os
import sys
from pathlib import Path

carpeta, version, salida = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
archivos = [{"nombre": f.name, "tamano": f.stat().st_size}
            for f in sorted(carpeta.iterdir()) if f.suffix in (".exe", ".dmg")]
if not archivos:
    sys.exit(f"No hay instaladores en {carpeta}")
salida.write_text(json.dumps({"version": version, "notas": os.environ.get("NOTAS", ""), "archivos": archivos},
                             ensure_ascii=False, indent=1), encoding="utf-8")
