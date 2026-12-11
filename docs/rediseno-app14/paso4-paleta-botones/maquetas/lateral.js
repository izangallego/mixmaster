// Menú lateral común de las maquetas (iconos de línea, simples). data-activa en <body> marca la pantalla.
const I = {
  temas: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  separar: '<path d="M4 6h10M4 12h16M4 18h7"/><circle cx="18" cy="6" r="2"/><circle cx="14" cy="18" r="2"/>',
  catalogo: '<rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="10" rx="2"/>',
  cuentas: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  refs: '<path d="M2 12h3l2-6 4 12 3-9 2 3h6"/>',
  check: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};
const ico = k => `<svg viewBox="0 0 24 24">${I[k]}</svg>`;
const act = document.body.dataset.activa;
const a = (k, t) => `<a class="${act === k ? 'activa' : ''}">${ico(k)}${t}</a>`;
document.body.insertAdjacentHTML('afterbegin', `<aside class="lateral">
  <div class="marca"><img src="../logo-propuesto.svg" alt="">Sonvane</div>
  <nav>
    <span class="rotulo grupo" style="margin-top:0">Música</span>
    ${a('temas', 'Mis temas')}${a('separar', 'Separar pistas')}${a('catalogo', 'Catálogo')}${a('refs', 'Referencias')}
    <span class="rotulo grupo">Publicar</span>
    ${a('cuentas', 'Mis cuentas')}${a('check', 'Checklist de exportación')}
  </nav>
  <div class="pie-lateral">
    <nav>${a('ajustes', 'Ajustes')}</nav>
    <div class="cuenta"><span class="avatar">I</span><span>Solo en este PC<br><span class="tenue">Crear cuenta</span></span></div>
  </div>
</aside>`);
