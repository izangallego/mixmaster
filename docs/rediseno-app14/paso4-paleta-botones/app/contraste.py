"""Contraste de la paleta REAL de la app (lee :root de app/static/estilo.css). WCAG: texto >= 4,5:1; bordes, iconos y foco >= 3:1.
Uso: python3 contraste.py  (escribe contraste.txt al lado)"""
import re
from pathlib import Path
AQUI = Path(__file__).resolve().parent
css = (AQUI.parents[3] / "app" / "static" / "estilo.css").read_text(encoding="utf-8")
raiz = css[css.index(":root {"):css.index("\n}", css.index(":root {"))]
V = dict(re.findall(r"--([\w-]+):\s*(#[0-9A-Fa-f]{6})\b", raiz))
def rgb(h): h = h.lstrip('#'); return [int(h[i:i+2], 16) for i in (0, 2, 4)]
def mix(a, b, p): return '#' + ''.join(f"{round(x*p + y*(1-p)):02X}" for x, y in zip(rgb(a), rgb(b)))
def L(h):
    c = [x/255 for x in rgb(h)]; c = [x/12.92 if x <= 0.03928 else ((x+0.055)/1.055)**2.4 for x in c]
    return 0.2126*c[0] + 0.7152*c[1] + 0.0722*c[2]
def r(a, b): A, B = sorted([L(a), L(b)], reverse=True); return (A+.05)/(B+.05)
ok2 = V['acento2']
casos = [
 ("Texto sobre fondo", V['texto'], V['fondo'], 4.5), ("Texto sobre panel", V['texto'], V['panel'], 4.5),
 ("Texto suave sobre panel", V['texto-suave'], V['panel'], 4.5), ("Tenue sobre panel", V['tenue'], V['panel'], 4.5),
 ("Tenue sobre lateral", V['tenue'], V['lateral'], 4.5), ("Tenue sobre panel2", V['tenue'], V['panel2'], 4.5),
 ("Principal: tinta sobre coral", V['sobre-acento'], V['acento'], 4.5), ("Principal hover: tinta sobre coral hover", V['sobre-acento'], V['acento-hover'], 4.5),
 ("Principal pulsado / cargando", V['sobre-acento'], V['acento-pulsado'], 4.5),
 ("Secundario: texto sobre panel2", V['texto'], V['panel2'], 4.5), ("Secundario hover: texto sobre panel3", V['texto'], V['panel3'], 4.5),
 ("Fantasma: coral claro sobre panel", V['acento-claro'], V['panel'], 4.5), ("Fantasma hover", V['acento-claro'], mix(V['acento'], V['panel'], .12), 4.5),
 ("Peligro: texto sobre panel2", V['mal-claro'], V['panel2'], 4.5), ("Peligro: texto sobre panel", V['mal-claro'], V['panel'], 4.5),
 ("Peligro hover: blanco sobre relleno", V['blanco'], V['mal-relleno'], 4.5), ("Peligro pulsado: blanco sobre relleno oscuro", V['blanco'], V['mal-pulsado'], 4.5),
 ("Peligro: borde sobre panel2", V['mal'], V['panel2'], 3),
 ("Anillo de foco crema sobre fondo", V['texto'], V['fondo'], 3), ("Anillo de foco crema sobre panel", V['texto'], V['panel'], 3),
 ("Menú activo: texto sobre coral 12%", V['texto'], mix(V['acento'], V['lateral'], .12), 4.5), ("Rayita del menú activo", V['acento'], V['lateral'], 3),
 ("Etiqueta Máster", V['acento-claro'], mix(V['acento'], V['panel'], .12), 4.5), ("Etiqueta Revisión", V['ambar'], mix(V['ambar'], V['panel'], .12), 4.5),
 ("Etiqueta Por pistas", V['acento2-claro'], mix(V['acento2'], V['panel'], .12), 4.5),
 ("Bien: turquesa sobre panel2", ok2, V['panel2'], 4.5), ("Ojo: ámbar sobre panel2", V['ambar'], V['panel2'], 4.5),
 ("Error de campo sobre panel", V['mal-claro'], V['panel'], 4.5), ("Info sobre panel2", V['info'], V['panel2'], 4.5),
 ("Borde de campo sobre fondo hundido", V['borde-campo'], V['fondo-hundido'], 3), ("Borde de campo sobre panel", V['borde-campo'], V['panel'], 3),
 ("Desactivado (no exige mínimo)", V['apagado'], V['apagado-fondo'], 0),
]
lineas, todo = [], True
for n, a, b, m in casos:
    x = r(a, b); bueno = x >= m; todo &= bueno
    lineas.append(f"{'OK ' if bueno else 'MAL'} {x:5.2f}:1 (mín {m})  {n}  [{a} sobre {b}]")
lineas.append("Todo cumple." if todo else "HAY FALLOS.")
(AQUI / "contraste.txt").write_text("\n".join(lineas) + "\n", encoding="utf-8")
print("\n".join(lineas))
