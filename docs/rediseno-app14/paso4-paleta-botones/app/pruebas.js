// Pruebas del paso 4 (ENC-157) contra la app arrancada en el puerto 8765 con temas de prueba
// (un tema «Mix/Noche en vela» con audio, sin canciones en Separar). Uso: node pruebas.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.argv[2] || 'http://127.0.0.1:8765/';
const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const espera = ms => new Promise(r => setTimeout(r, ms));
let bien = 0, mal = 0;
const ok = (n, v, d = '') => { v ? bien++ : mal++; console.log((v ? 'OK   ' : 'FALLA') + ' ' + n + (v ? '' : '  → ' + JSON.stringify(d))); };
(async () => {
  // 0. sin colores sueltos: en las hojas solo hay colores dentro de :root
  for (const f of ['app/static/estilo.css', 'app/static/buzon.css']) {
    let s = fs.readFileSync(path.join(REPO, f), 'utf8');
    if (f.endsWith('estilo.css')) { const i = s.indexOf(':root {'); s = s.slice(0, i) + s.slice(s.indexOf('\n}', i)); }
    const sueltos = s.split('\n').filter(l => /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(l));
    ok(`${f}: sin colores fuera de :root`, sueltos.length === 0, sueltos);
  }
  const css = fs.readFileSync(path.join(REPO, 'app/static/estilo.css'), 'utf8');
  ok('sin azul ni morado de antes en la paleta', !/#3D6BF0|#8B5CF6|#0B0D14/i.test(css));
  const logo = fs.readFileSync(path.join(REPO, 'app/marca/logo.svg'), 'utf8');
  ok('logo con los colores de la paleta (grafito, crema, coral, turquesa, ámbar)', ['#18171C', '#F3EEE7', '#FF6F5B', '#3CC4B4', '#F5C14C'].every(c => logo.includes(c)));

  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1360, height: 860 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const estilo = (sel, prop) => p.evaluate(([s, q]) => getComputedStyle(document.querySelector(s))[q], [sel, prop]);

  // 1. Mis temas: menú con iconos y grupos, tarjetas con el color de su tipo
  await p.goto(BASE + '#/temas'); await espera(1200);
  ok('menú: 8 enlaces con icono', await p.locator('.lateral nav a svg').count() === 8);
  ok('menú: grupos Música y Publicar', (await p.locator('.lateral .rotulo').allInnerTexts()).join('|').toLowerCase() === 'música|publicar');
  ok('menú: activo con aria-current', await p.locator('nav a.activa[aria-current=page]').count() === 1);
  ok('tarjeta Máster con pista coral', (await estilo('.tema.t-mix', 'borderTopColor')) !== null && await p.evaluate(() => getComputedStyle(document.querySelector('.tema.t-mix'), '::before').backgroundColor) === 'rgb(255, 111, 91)');
  ok('botón principal en coral con texto tinta', await p.evaluate(() => { const b = document.createElement('button'); b.className = 'primario'; document.body.append(b); const c = getComputedStyle(b); const r = [c.color, c.backgroundImage]; b.remove(); return r; }).then(([c, bg]) => c === 'rgb(26, 14, 11)' && bg.includes('rgb(255, 111, 91)')));
  ok('botón peligro solo contorno', await p.evaluate(() => { const b = document.createElement('button'); b.className = 'peligro'; document.body.append(b); const c = getComputedStyle(b).backgroundColor; b.remove(); return c; }) === 'rgba(0, 0, 0, 0)');
  // 2. lector de pantalla: dice la pantalla al cambiar
  await p.evaluate(() => (location.hash = '#/separar')); await espera(1200);
  ok('lector: anuncia «Separar pistas»', (await p.locator('#lector').textContent()) === 'Separar pistas', await p.locator('#lector').textContent());
  ok('lector: región viva y oculta', await p.evaluate(() => { const e = document.querySelector('#lector'); return e.getAttribute('aria-live') === 'polite' && e.offsetWidth <= 1; }));
  // 3. Separar sin canciones: estado vacío
  ok('separar: estado vacío', await p.locator('#vista .vacio h2').innerText().catch(() => '') === 'Aún no has separado ninguna canción');
  // 4. Comparar: mientras carga sale el esqueleto
  await p.goto(BASE + '#/tema/Mix/Noche%20en%20vela'); await espera(1000);
  // la pestaña pide /api/referencias dos veces (el tema y luego Comparar): solo se retrasa la segunda
  let llamadas = 0;
  await p.route('**/api/referencias', async r => { if (++llamadas === 2) await espera(1200); r.continue().catch(() => {}); });
  await p.click('.pestanas button[data-p=comparar]'); await espera(500);
  ok('comparar: «cargando» mientras llegan los datos', await p.locator('#contenido .esqueleto').count() === 1);
  await espera(1500);
  ok('comparar: luego sale la lista', await p.locator('#ab-cargar').count() === 1);
  await p.unroute('**/api/referencias');
  // 5. pestañas con flechas, Inicio y Fin
  await p.click('.pestanas button[data-p=guia]'); await espera(800);
  ok('pestañas: solo la activa entra con el tabulador', await p.evaluate(() => [...document.querySelectorAll('.pestanas [role=tab]')].filter(b => b.tabIndex === 0).length) === 1);
  ok('pestañas: panel ligado a su pestaña', await p.evaluate(() => document.querySelector('#contenido').getAttribute('aria-labelledby') === 'tab-guia'));
  await p.focus('.pestanas button.activa');
  await p.keyboard.press('ArrowRight'); await espera(900);
  ok('flecha derecha: abre la siguiente y deja el foco', await p.evaluate(() => document.activeElement.dataset.p === 'archivos' && document.activeElement.getAttribute('aria-selected') === 'true'));
  await p.keyboard.press('End'); await espera(900);
  ok('Fin: va a la última', await p.evaluate(() => document.activeElement.dataset.p === 'notas'));
  await p.keyboard.press('ArrowRight'); await espera(900);
  ok('flecha derecha en la última: vuelve a la primera', await p.evaluate(() => document.activeElement.dataset.p === 'guia'));
  await p.keyboard.press('ArrowLeft'); await espera(900);
  ok('flecha izquierda en la primera: va a la última', await p.evaluate(() => document.activeElement.dataset.p === 'notas'));
  await p.keyboard.press('Home'); await espera(900);
  ok('Inicio: va a la primera', await p.evaluate(() => document.activeElement.dataset.p === 'guia'));
  // 6. foco con teclado visible (anillo crema) en un botón
  await p.keyboard.press('Tab'); await espera(200);
  const anillo = await p.evaluate(() => { const e = document.activeElement; const c = getComputedStyle(e); return c.outlineColor + ' ' + c.outlineStyle; });
  ok('foco: anillo visible', /243, 238, 231/.test(anillo), anillo);
  // el anillo no lo tapa ningún estado: segmento activo del Catálogo, pestaña activa de Mi cuenta y principal con ratón encima
  const focoEn = async sel => { await p.focus(sel); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
    return p.evaluate(s => { const e = document.activeElement; const c = getComputedStyle(e); return e.matches(s) && c.outlineStyle === 'solid' && c.outlineColor === 'rgb(243, 238, 231)'; }, sel); };
  await p.goto(BASE + '#/catalogo'); await espera(1000);
  ok('foco visible: segmento activo del Catálogo', await focoEn('.segmentos button.activa'));
  ok('foco visible: botón principal con el ratón encima', await (async () => { await p.hover('.cabecera .primario'); return focoEn('.cabecera .primario'); })());
  await p.goto(BASE + '#/nube'); await espera(1000);
  ok('foco visible: pestaña activa de Mi cuenta', await focoEn('.pestanas-acceso button.activa'));
  // 7. diálogo: rayita de 3 pistas arriba y botones en franja
  await p.click('[data-abrir-buzon]'); await espera(500);
  ok('diálogo: rayita con las 3 pistas', (await estilo('.buzon', 'backgroundImage')).includes('linear-gradient'));
  ok('diálogo: franja de botones', (await estilo('.buzon-pie', 'borderTopStyle')) === 'solid');
  ok('sin errores de JavaScript', errs.length === 0, errs);
  await b.close();
  console.log(`\n${bien} bien, ${mal} mal`);
  process.exit(mal ? 1 : 0);
})();
