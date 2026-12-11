# Contraste de los textos nuevos del paso 2 (WCAG: >= 4,5:1 para texto normal)
def rgb(h): h=h.lstrip('#'); return [int(h[i:i+2],16) for i in (0,2,4)]
def mix(a,b,p):  # color-mix(in srgb, a p%, b)
    A,B=rgb(a),rgb(b); return '#'+''.join(f"{round(x*p+y*(1-p)):02X}" for x,y in zip(A,B))
def L(h):
    c=[x/255 for x in rgb(h)]; c=[x/12.92 if x<=0.03928 else ((x+0.055)/1.055)**2.4 for x in c]
    return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
def r(a,b): A,B=sorted([L(a),L(b)],reverse=True); return (A+0.05)/(B+0.05)
P=dict(fondo='#0B0D14',panel='#12151F',panel2='#191D2A',panel3='#20253A',texto='#E6E8F0',suave='#C5C9D6',tenue='#8A90A6',
       acento='#3D6BF0',pulsado='#2F56D0',claro='#93A4FF',claro2='#A78BFA',ok='#34D399',ojo='#FBBF24',mal='#F87171',info='#60A5FA')
casos=[
 ("Botón peligro: rojo sobre su fondo", P['mal'], mix(P['mal'],P['panel2'],.10)),
 ("Botón peligro hover", P['mal'], mix(P['mal'],P['panel2'],.18)),
 ("Botón peligro pulsado", P["mal"], mix(P["mal"],P["panel"],.06)),
 ("Botón fantasma: azul claro sobre panel", P['claro'], P['panel']),
 ("Botón fantasma hover (sobre panel)", P['claro'], mix(P['acento'],P['panel'],.12)),
 ("Botón fantasma pulsado (sobre panel)", P['claro'], mix(P['acento'],P['panel'],.20)),
 ("Botón principal cargando: blanco sobre pulsado", '#FFFFFF', P['pulsado']),
 ("Botón secundario cargando: texto suave sobre panel2", P['suave'], P['panel2']),
 ("Botón secundario pulsado: texto sobre panel", P['texto'], P['panel']),
 ("Etiqueta bien", P['ok'], mix(P['ok'],P['panel'],.08)),
 ("Etiqueta ojo", P['ojo'], mix(P['ojo'],P['panel'],.08)),
 ("Etiqueta mal", P['mal'], mix(P['mal'],P['panel'],.08)),
 ("Etiqueta info", P['info'], mix(P['info'],P['panel'],.08)),
 ("Mensaje de error del campo (sobre panel)", P['mal'], P['panel']),
 ("Aviso: texto sobre panel2", P['texto'], P['panel2']),
 ("Vacío: texto tenue sobre panel", P['tenue'], P['panel']),
 ("Columna vacía «Arrastra aquí» (normal)", P['tenue'], P['panel']),
 ("Columna vacía «Arrastra aquí» al arrastrar encima", P['claro'], mix(P['acento'],P['panel'],.06)),
 ("Menú activo: texto sobre azul 14%", P['texto'], mix(P['acento'],'#0E1019',.14)),
 ("Fila de tabla con hover: texto", P['texto'], mix(P['panel3'],P['panel'],.45)),
 ("Paso con hover: texto tenue sobre panel2", P['tenue'], P['panel2']),
]
mal=0
for n,t,f in casos:
    v=r(t,f); mal+=v<4.5; print(f"{v:5.2f}  {'OK  ' if v>=4.5 else 'BAJO'}  {n}  ({t} sobre {f})")
print("Anillo de foco #93A4FF sobre fondo:", round(r(P['claro'],P['fondo']),2), "(se pide >= 3:1)")
print("Sin pasar:", mal)
