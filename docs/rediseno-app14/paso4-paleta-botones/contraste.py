# Paso 4 (ENC-157): contraste de la paleta propuesta de Sonvane (WCAG: texto >= 4,5:1; bordes/iconos/foco >= 3:1)
def rgb(h): h=h.lstrip('#'); return [int(h[i:i+2],16) for i in (0,2,4)]
def mix(a,b,p):
    A,B=rgb(a),rgb(b); return '#'+''.join(f"{round(x*p+y*(1-p)):02X}" for x,y in zip(A,B))
def L(h):
    c=[x/255 for x in rgb(h)]; c=[x/12.92 if x<=0.03928 else ((x+0.055)/1.055)**2.4 for x in c]
    return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
def r(a,b): A,B=sorted([L(a),L(b)],reverse=True); return (A+0.05)/(B+0.05)
P=dict(fondo='#100F12',lateral='#141317',panel='#18171C',panel2='#211F26',panel3='#2A2830',borde='#2F2D35',bordef='#45414C',
  texto='#F3EEE7',suave='#D4CEC5',tenue='#9E978E',apagado='#6E6962',tinta='#1A0E0B',
  coral='#FF6F5B',coralh='#FF8571',coralp='#E85A46',coralc='#FF9F8F',
  turq='#3CC4B4',turqc='#7FDCD0',amar='#F5C14C',mal='#F0506E',malc='#FF7F95',ok='#3CC4B4',info='#A9B4C8')
casos=[
 ("Texto principal sobre fondo", P['texto'], P['fondo'], 4.5),
 ("Texto principal sobre panel", P['texto'], P['panel'], 4.5),
 ("Texto suave sobre panel", P['suave'], P['panel'], 4.5),
 ("Texto tenue sobre panel", P['tenue'], P['panel'], 4.5),
 ("Texto tenue sobre lateral", P['tenue'], P['lateral'], 4.5),
 ("Texto apagado (desactivado) sobre panel2 (no exige 4,5)", P['apagado'], P['panel2'], 0),
 ("Principal: tinta sobre coral", P['tinta'], P['coral'], 4.5),
 ("Principal hover: tinta sobre coral hover", P['tinta'], P['coralh'], 4.5),
 ("Principal pulsado: tinta sobre coral pulsado", P['tinta'], P['coralp'], 4.5),
 ("Secundario: texto sobre panel2", P['texto'], P['panel2'], 4.5),
 ("Secundario hover: texto sobre panel3", P['texto'], P['panel3'], 4.5),
 ("Fantasma: coral claro sobre panel", P['coralc'], P['panel'], 4.5),
 ("Fantasma hover: coral claro sobre coral 12%", P['coralc'], mix(P['coral'],P['panel'],.12), 4.5),
 ("Peligro: rojo claro sobre panel2", P['malc'], P['panel2'], 4.5),
 ("Peligro hover (relleno): blanco crema sobre rojo", '#FFFFFF', '#C8344F', 4.5),
 ("Peligro: borde rojo sobre panel2", P['mal'], P['panel2'], 3),
 ("Anillo de foco crema sobre fondo", P['texto'], P['fondo'], 3),
 ("Anillo de foco crema sobre panel", P['texto'], P['panel'], 3),
 ("Menú activo: texto sobre coral 12%", P['texto'], mix(P['coral'],P['lateral'],.12), 4.5),
 ("Marca del menú activo (rayita coral) sobre lateral", P['coral'], P['lateral'], 3),
 ("Etiqueta turquesa sobre turquesa 10%", P['turqc'], mix(P['turq'],P['panel'],.10), 4.5),
 ("Etiqueta ámbar sobre ámbar 10%", P['amar'], mix(P['amar'],P['panel'],.10), 4.5),
 ("Etiqueta coral sobre coral 10%", P['coralc'], mix(P['coral'],P['panel'],.10), 4.5),
 ("Etiqueta info sobre info 10%", P['info'], mix(P['info'],P['panel'],.10), 4.5),
 ("Error de campo: rojo claro sobre panel", P['malc'], P['panel'], 4.5),
 ("Bien: turquesa sobre panel", P['turq'], P['panel'], 4.5),
 ("Ojo: ámbar sobre panel", P['amar'], P['panel'], 4.5),
 ("Borde de campo (#6A6570) sobre panel", '#6A6570', P['panel'], 3),
 ("Borde de campo (#6A6570) sobre fondo hundido", '#6A6570', '#0C0B0E', 3),
]
if __name__=='__main__':
    malos=0
    for n,a,b,m in casos:
        v=r(a,b); ok = v>=m; malos += not ok
        print(f"{'OK ' if ok else 'MAL'} {v:5.2f}:1 (mín {m})  {n}  [{a} sobre {b}]")
    print("Todo cumple." if not malos else f"{malos} no cumplen.")
