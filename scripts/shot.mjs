// Screenshot helper: node scripts/shot.mjs <outDir> [url]
// Captures the main screens and records console errors.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'shots';
const url = process.argv[3] ?? 'http://127.0.0.1:5173/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const VW = Number(process.env.VW ?? 1440), VH = Number(process.env.VH ?? 900);
const touch = process.env.TOUCH === '1';
const page = await browser.newPage({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
await page.goto(url + (process.env.INTRO === '1' ? '' : (url.includes('?') ? '&' : '?') + 'nointro'));
await page.waitForSelector('#boot', { state: 'detached', timeout: 15000 }).catch(() => {});
await page.waitForTimeout(600);
const shot = async (name) => { await page.screenshot({ path: path.join(out, name + '.png') }); console.log('saved', name); };
const steps = process.argv[4] ? JSON.parse(fs.readFileSync(process.argv[4], 'utf8')) : [];
if (steps.length === 0) {
  await shot('01-idle');
  // step 3 instructions instantly, then animate the 4th and capture stages
  for (let i = 0; i < 2; i++) { await page.keyboard.press('Space'); await page.waitForTimeout(80); await page.keyboard.press('Space'); await page.waitForTimeout(80); }
  await page.evaluate(() => { globalThis.lab.setSpeed(0.25); });
  await page.keyboard.press('Space');
  for (const t of [300, 3600, 3600, 3600]) { await page.waitForTimeout(t); await shot('02-stage-' + t + '-' + Date.now() % 1000); }
} else {
  for (const s of steps) {
    if (s.eval) await page.evaluate(s.eval);
    if (s.key) await page.keyboard.press(s.key);
    if (s.click) await page.click(s.click);
    if (s.hover) await page.hover(s.hover);
    await page.waitForTimeout(s.wait ?? 300);
    if (s.shot) await shot(s.shot);
    fs.writeFileSync(path.join(out, 'console.txt'), errors.join(String.fromCharCode(10)));
  }
}
fs.writeFileSync(path.join(out, 'console.txt'), errors.join('\n'));
console.log('console messages:', errors.length);
await browser.close();
