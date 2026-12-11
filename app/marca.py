"""Nombre y logo de la app en un solo sitio.

Para renombrar la app: cambia NOMBRE (y ESLOGAN si quieres) aquí, cambia el dibujo
en app/marca/logo.svg, ejecuta `python empaquetar/iconos.py` y publica versión.
Ventana, menú, título de la interfaz, instalador, accesos directos, nombre de la app
en el Mac y título de la release cambian solos.

Lo de "ID INTERNO" NO se cambia nunca al renombrar: de ello dependen las
actualizaciones automáticas y los datos ya guardados en cada ordenador.
"""

# ---- Nombre visible (lo que ve la gente; se puede cambiar) ----
NOMBRE = "Sonvane"
ESLOGAN = "mezcla y máster"

# ---- ID INTERNO (no cambiar al renombrar) ----
# Nombre del .exe / .app, carpeta de instalación, carpeta de datos
# (%APPDATA%\MixMaster, Application Support/MixMaster), carpeta de música por
# defecto y carpeta del Drive de cada usuario.
CARPETA = "MixMaster"
# Repo de GitHub del que se descargan las actualizaciones.
REPO = "izangallego/mixmaster"
