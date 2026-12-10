def L(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    c=[x/12.92 if x<=0.03928 else ((x+0.055)/1.055)**2.4 for x in c]
    return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
def r(a,b):
    A,B=sorted([L(a),L(b)],reverse=True); return (A+0.05)/(B+0.05)
fondos={'fondo':'#0B0D14','lateral':'#0E1019','panel':'#12151F','panel2':'#191D2A','panel3':'#20253A'}
textos={'texto':'#E6E8F0','texto-suave':'#C5C9D6','tenue':'#8A90A6','acento-claro':'#93A4FF','acento2-claro':'#A78BFA','ok':'#34D399','ojo':'#FBBF24','mal':'#F87171','info':'#60A5FA'}
peor=99
for t,tc in textos.items():
    fila=[f"{r(tc,fc):5.2f}" for fc in fondos.values()]; m=min(r(tc,fc) for fc in fondos.values()); peor=min(peor,m)
    print(f"{t:14s}", *fila, "OK" if m>=4.5 else "BAJO")
for bg in ['#3D6BF0','#3563E8','#2F56D0']:
    print(f"blanco sobre {bg}: {r('#FFFFFF',bg):.2f}")
print('apagado (deshabilitado, no exige 4,5) sobre panel2:', round(r('#5B6178','#191D2A'),2))
print("cabeceras:", list(fondos))
