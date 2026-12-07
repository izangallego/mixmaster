"""
comprobar.py — Comprueba que el entorno puede ejecutar los scripts de mixmaster.

Uso:
    python comprobar.py
"""

import importlib
import sys

NECESARIOS = [
    # (módulo a importar, paquete de pip, para qué)
    ("numpy", "numpy", "cálculo (todos los scripts; analiza_mezcla.py necesita numpy 2.0 o superior)"),
    ("scipy", "scipy", "espectro, True Peak (todos)"),
    ("matplotlib", "matplotlib", "gráficas (analiza_mezcla.py)"),
    ("soundfile", "soundfile", "leer y escribir WAV (todos)"),
    ("pyloudnorm", "pyloudnorm", "LUFS y LRA (todos)"),
    ("matchering", "matchering", "máster por referencia (compara_matchering.py)"),
]

def main():
    print(f"Python {sys.version.split()[0]}")
    if sys.version_info < (3, 9):
        print("  ! Se recomienda Python 3.9 o superior.")

    faltan = []
    for modulo, paquete, uso in NECESARIOS:
        try:
            m = importlib.import_module(modulo)
            version = getattr(m, "__version__", "?")
            print(f"  OK   {modulo:<11} {version:<10} {uso}")
            if modulo == "numpy" and not hasattr(m, "trapezoid"):
                print("       ! numpy demasiado antiguo para analiza_mezcla.py: pip install -U numpy")
        except ImportError:
            print(f"  FALTA {modulo:<10} {'':<10} {uso}")
            faltan.append(paquete)

    if faltan:
        print("\nInstala lo que falta con:")
        print(f"  python -m pip install {' '.join(faltan)}")
        print("o todo de una vez desde la carpeta scripts:")
        print("  python -m pip install -r requirements.txt")
        sys.exit(1)
    print("\nTodo listo.")

if __name__ == "__main__":
    main()
