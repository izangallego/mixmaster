// Capturas reales de la app (APP-14 paso 4). Necesita la app arrancada con temas de prueba.
// Uso:  node capturas.js despues [http://127.0.0.1:8765/]   → despues-*.png y botones-estados.png
//       node capturas.js antes   http://127.0.0.1:8766/     → antes-*.png (app sin el paso 4, en otro puerto)
const { chromium } = require('playwright');
const path = require('path');
const OUT = __dirname;
const QUE = process.argv[2] || 'despues';
const BASE = process.argv[3] || 'http://127.0.0.1:8765/';
const espera = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 2 });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const foto = async (nombre, completa = false) => p.screenshot({ path: path.join(OUT, `${QUE}-${nombre}.png`), fullPage: completa, animations: 'disabled' });
  for (const [n, h] of [['mis-temas', '#/temas'], ['separar-pistas', '#/separar'], ['tema', '#/tema/Mix/Noche%20en%20vela'], ['catalogo', '#/catalogo']]) {
    await p.goto(BASE + h); await espera(1200); await foto(n);
  }
  // diálogo «Sugerencias y errores» sobre un tema
  await p.goto(BASE + '#/tema/Mix/Noche%20en%20vela'); await espera(1000);
  await p.click('[data-abrir-buzon]'); await espera(500); await foto('dialogo');
  // foco con teclado en las pestañas (solo después: flechas)
  if (QUE === 'despues') {
    await p.keyboard.press('Escape'); await espera(300);
    await p.focus('.pestanas button.activa'); await p.keyboard.press('ArrowRight'); await espera(900);
    await foto('pestanas-teclado');
    // hoja de botones con estados forzados (hover, pulsado y foco) y el icono a 16, 32 y 256 px
    await p.goto('file://' + path.join(OUT, 'botones.html')); await espera(500);
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-f]' });
    for (const id of nodeIds) {
      const { attributes } = await cdp.send('DOM.getAttributes', { nodeId: id });
      const f = attributes[attributes.indexOf('data-f') + 1];
      await cdp.send('CSS.forcePseudoState', { nodeId: id, forcedPseudoClasses: f === 'focus-visible' ? ['focus', 'focus-visible'] : [f] });
    }
    await espera(300);
    await p.screenshot({ path: path.join(OUT, 'botones-estados.png'), fullPage: true, animations: 'disabled' });
  }
  console.log('capturas', QUE, 'errores JS:', errs);
  await b.close();
})();
