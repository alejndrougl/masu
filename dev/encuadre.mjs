// Prueba del encuadre tipo Word: lienzo fijo, foto completa con bordes, ancho exacto, regla y cuadros.
// Uso: node dev/encuadre.mjs salida puerto archivo
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const [out, port, file] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
if (process.env.IDIOMA) await ctx.addInitScript((l) => { try { localStorage.setItem('masu-idioma', l); } catch {} }, process.env.IDIOMA);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await page.goto(`http://localhost:${port}/`);
await page.waitForSelector('.empty-copy');
await page.evaluate(() => window.masu.set({ theme: 'tinta' }));
await page.setInputFiles('#picker', file);
await page.waitForSelector('.stage canvas');
await page.evaluate(() => window.masu.set({ mode: 'lienzo' }));
await page.waitForTimeout(800);
const shot = async (name) => { await page.waitForTimeout(4500); await page.screenshot({ path: join(out, `${name}.png`) }); };
const info = () => page.evaluate(() => { const s = window.masu.get(); return { canvas: s.canvas, crop: s.crop, image: [s.image.w, s.image.h] }; });

// 1. Lienzo 20 × 25 elegido antes: la foto lo llena y se recorta.
await page.locator('.preset', { hasText: /^20 × 25$|^25 × 20$/ }).first().click();
// Vertical aunque la foto sea apaisada: el lienzo manda.
if ((await info()).canvas.w > (await info()).canvas.h) await page.getByRole('button', { name: /^Girar$|^Rotate$/ }).click();
await shot('1-lienzo-20x25-llenar');
console.log('1', JSON.stringify(await info()));

// 2. Foto completa: entra entera y sobran bordes.
await page.getByRole('button', { name: /Foto completa|Whole photo/ }).click();
await shot('2-foto-completa');
console.log('2', JSON.stringify(await info()), (await page.locator('.edges').textContent().catch(() => '(sin bordes)')));

// 3. Ancho exacto de 12 cm, como en Word.
const field = page.getByLabel(/Ancho de la foto|Photo width/);
await field.fill('12');
await field.press('Enter');
await shot('3-ancho-12cm');
console.log('3', (await page.locator('.edges').textContent().catch(() => '(sin bordes)')));

// 4. Arrastrar la foto hacia arriba dentro del lienzo.
const box = await page.locator('.stage canvas').first().boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 120, { steps: 8 });
await page.mouse.up();
await shot('4-arrastrada');
console.log('4', (await page.locator('.edges').textContent().catch(() => '(sin bordes)')));

// 5. Lienzo a la medida de la foto.
await page.getByRole('button', { name: /Lienzo a la medida|Canvas sized/ }).click();
await shot('5-lienzo-como-foto');
console.log('5', JSON.stringify(await info()));

// 6. Cuadros con medida exacta escrita a mano.
await page.locator('.preset', { hasText: /^20 × 25$|^25 × 20$/ }).first().click();
if ((await info()).canvas.w > (await info()).canvas.h) await page.getByRole('button', { name: /^Girar$|^Rotate$/ }).click();
await page.getByRole('button', { name: /Foto completa|Whole photo/ }).click();
await page.evaluate(() => window.masu.set({ mode: 'cuadros' }));
await page.waitForTimeout(600);
const cell = page.getByLabel(/Medida exacta|Exact square/);
await cell.fill('2.5');
await cell.press('Enter');
await shot('6-cuadros-2.5cm');
console.log('6', JSON.stringify((await page.evaluate(() => window.masu.get().grid))));
console.log('ERRORES', errors.length ? errors.join('\n') : 'ninguno');
await b.close();
