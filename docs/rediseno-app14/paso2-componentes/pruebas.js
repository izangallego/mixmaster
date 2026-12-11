const { chromium } = require('playwright');
const BASE = 'http://127.0.0.1:8765/';
const espera = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  const ok = (n, v) => console.log((v ? 'OK   ' : 'FALLA') + ' ' + n);
  // 1. Mis cuentas con YouTube lento: no se queda en esqueleto
  await p.route('**/api/cuentas', r => r.fulfill({ json: { cuentas: { youtube: 'https://www.youtube.com/@x' }, hay_clave_youtube: true } }));
  await p.route('**/api/youtube', async r => { await espera(1200); r.fulfill({ status: 500, json: { error: 'cuota agotada' } }); });
  await p.goto(BASE + '#/cuentas'); await espera(2000);
  ok('cuentas: h1 visible tras YouTube lento', await p.locator('h1').count() > 0);
  ok('cuentas: error de YouTube con Reintentar', await p.locator('#yt .reintentar').count() === 1);
  await p.unroute('**/api/cuentas'); await p.unroute('**/api/youtube');
  // 2. zona de soltar y portada alcanzables con teclado
  await p.goto(BASE + '#/separar'); await espera(600);
  ok('zona: input enfocable', await p.evaluate(() => { const i = document.querySelector('.zona input'); i.focus(); return document.activeElement === i; }));
  const fichas = await (await p.request.get(BASE + 'api/catalogo')).json();
  await p.goto(BASE + '#/ficha/' + fichas.fichas[0].id); await espera(600);
  ok('portada: input enfocable', await p.evaluate(() => { const i = document.querySelector('.portada-zona input'); i.focus(); return document.activeElement === i; }));
  // 3. pestaña de tema lenta y con error
  await p.goto(BASE + '#/tema/Mix/Noche%20en%20vela'); await espera(600);
  await p.route('**/api/tema/**', async r => { await espera(1200); r.fulfill({ status: 500, json: { error: 'fallo de prueba' } }); });
  p.click('.pestanas button[data-p=notas]'); await espera(600);
  ok('pestaña: sale esqueleto', await p.locator('.esqueleto').count() === 1);
  await espera(1200);
  ok('pestaña: error con Reintentar', await p.locator('.error-pantalla .reintentar').count() === 1);
  await p.unroute('**/api/tema/**');
  await p.click('.reintentar'); await espera(800);
  ok('reintentar: vuelve la pestaña Notas', await p.locator('#g-notas').count() === 1);
  // 4. carrera: ruta lenta no pisa a la rápida
  await p.route('**/api/separadas', async r => { await espera(1500); r.continue().catch(() => {}); });
  await p.evaluate(() => location.hash = '#/separar'); await espera(100);
  await p.evaluate(() => location.hash = '#/exportar'); await espera(2000);
  ok('carrera: queda Checklist', (await p.locator('h1').innerText()).includes('Checklist'));
  await p.unroute('**/api/separadas');
  // 5. rol con teclado conserva el foco
  await p.goto(BASE + '#/tema/Mix/Noche%20en%20vela'); await espera(500);
  await p.click('.pestanas button[data-p=archivos]'); await espera(600);
  await p.focus('.rol'); await p.keyboard.press('Enter'); await espera(800);
  ok('rol: foco sigue en la etiqueta', await p.evaluate(() => document.activeElement.classList.contains('rol')));
  console.log('Errores JS:', JSON.stringify(errs)); await b.close();
})();
