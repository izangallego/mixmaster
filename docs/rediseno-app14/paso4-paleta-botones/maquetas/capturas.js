// Saca las capturas de las maquetas: node capturas.js (desde esta carpeta)
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  for (const [f, alto] of [['temas', 860], ['separar', 860], ['dialogo', 860], ['botones', 900]]) {
    await p.setViewportSize({ width: 1280, height: alto });
    await p.goto('file://' + path.resolve(__dirname, f + '.html')); await p.waitForTimeout(400);
    await p.screenshot({ path: path.resolve(__dirname, '..', `maqueta-${f}.png`), fullPage: f === 'botones' });
  }
  await b.close();
})();
