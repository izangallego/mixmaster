const { chromium } = require('playwright');
const OUT = process.argv[2];
const BASE = 'http://127.0.0.1:8765/';
(async () => {
  const b = await chromium.launch();
  // 1. hoja de componentes con estados forzados
  {
    const p = await b.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
    await p.goto('file://' + OUT + '/hoja.html');
    await p.evaluate(() => document.fonts.ready);
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-f]' });
    for (const id of nodeIds) {
      const { attributes } = await cdp.send('DOM.getAttributes', { nodeId: id });
      const f = attributes[attributes.indexOf('data-f') + 1];
      const clases = f === 'focus-visible' ? ['focus', 'focus-visible'] : [f];
      await cdp.send('CSS.forcePseudoState', { nodeId: id, forcedPseudoClasses: clases });
      // tr: el hover se aplica a sus celdas vía tr:hover > td
    }
    await p.waitForTimeout(300);
    await p.screenshot({ path: OUT + '/hoja-componentes.png', fullPage: true, animations: 'disabled' });
    await p.close();
  }
  // 2. pantallas reales
  const p = await b.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 }); const errores = []; p.on('pageerror', e => errores.push(e.message)); p.on('console', m => m.type() === 'error' && errores.push(m.text()));
  await p.route('**/api/estado', async r => { const res = await r.fetch(); const j = await res.json(); j.raiz = 'C:\\Musica'; r.fulfill({ response: res, json: j }); });
  const shot = async (n) => { await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${n}.png`, animations: 'disabled' }); };
  const ir = async (h) => { await p.goto(BASE + h); await p.waitForLoadState('networkidle'); };
  await ir('#/temas'); await shot('pantalla-temas');
  await ir('#/tema/Mix/Noche%20en%20vela'); await shot('pantalla-tema-paso-a-paso');
  await p.click('.pestanas button[data-p=analisis]'); await shot('vacio-analisis');
  await p.click('.pestanas button[data-p=master]'); await shot('vacio-masters');
  await ir('#/tema/Mix/Vac%C3%ADo'); await p.click('.pestanas button[data-p=archivos]'); await shot('vacio-archivos');
  // campo con error: Descargar sin enlace
  await p.click('.anadir .bajar'); await shot('campo-error');
  await ir('#/catalogo'); await shot('pantalla-catalogo');
  await p.click('.segmentos button[data-m=calendario]'); await shot('vacio-lanzamientos');
  await p.click('.segmentos button[data-m=tablero]');
  await ir('#/referencias'); await shot('pantalla-referencias');
  await ir('#/ajustes'); await shot('pantalla-ajustes');
  await ir('#/separar'); await shot('pantalla-separar');
  // error de pantalla
  await ir('#/tema/Mix/No%20existe'); await shot('error-pantalla');
  // cargando: la API tarda
  await p.route('**/api/temas', async r => { await new Promise(x => setTimeout(x, 3000)); r.continue().catch(() => {}); });
  await p.goto(BASE + '#/ajustes'); await p.waitForLoadState('networkidle');
  p.evaluate(() => { location.hash = '#/temas'; });
  await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/cargando-pantalla.png`, animations: 'disabled' });
  await p.unroute('**/api/temas'); await p.waitForTimeout(3000);
  // botón cargando: guardar notas lento
  await ir('#/tema/Mix/Noche%20en%20vela');
  await p.click('.pestanas button[data-p=notas]');
  await p.route('**/notas', async r => { await new Promise(x => setTimeout(x, 3000)); r.continue().catch(() => {}); });
  p.click('#g-notas'); await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/boton-cargando.png`, animations: 'disabled' });
  await p.waitForTimeout(3200); await p.screenshot({ path: `${OUT}/aviso-hecho.png`, animations: 'disabled' });
  await p.unroute('**/notas');
  // foco con teclado: tabular por el menú y la pantalla
  await ir('#/temas'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await shot('foco-teclado-menu');
  for (let i = 0; i < 30 && !(await p.evaluate(() => document.activeElement.matches('.opcion'))); i++) await p.keyboard.press('Tab');
  await shot('foco-teclado-opcion');
  for (let i = 0; i < 30 && !(await p.evaluate(() => document.activeElement.matches('a.tema'))); i++) await p.keyboard.press('Tab');
  await shot('foco-teclado-tarjeta');
  console.log('ERRORES JS:', JSON.stringify(errores)); await b.close();
})();
