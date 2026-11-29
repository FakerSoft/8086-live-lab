// Generates the README screenshots into docs/screenshots (app UI only).
import { chromium } from 'playwright';
const OUT = 'docs/screenshots';
const URL = process.argv[2] ?? 'http://127.0.0.1:5173/';
const b = await chromium.launch();
async function page(w, h, touch = false, intro = false) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch });
  await p.goto(URL + (intro ? '' : '?nointro'));
  await p.waitForTimeout(1800);
  return p;
}
const ev = (p, js) => p.evaluate(js);
const wait = (p, ms) => p.waitForTimeout(ms);

let p = await page(1440, 900, false, true);
await p.screenshot({ path: `${OUT}/intro.png` }); await p.close();

p = await page(1440, 900);
await ev(p, "lab.loadExample('l3-modes'); lab.setSpeed(0.25)");
for (let i = 0; i < 6; i++) { await p.keyboard.press('Space'); await wait(p, 120); }
await p.keyboard.press('Space'); await wait(p, 300);
await ev(p, 'lab.stageIdx = 3; lab.emit()'); await wait(p, 900);
await p.screenshot({ path: `${OUT}/desktop.png` });
await ev(p, "lab.loadExample('l6-add-vs-inc'); lab.setSpeed(4)"); await wait(p, 300);
await p.keyboard.press('Space'); await wait(p, 2400);
await p.keyboard.press('m'); await wait(p, 7000);
await p.screenshot({ path: `${OUT}/microscope.png` });
await p.keyboard.press('Escape'); await wait(p, 400);
await ev(p, "lab.loadExample('l4-stack'); lab.setSpeed(0.3); lab.setView3d(true)"); await wait(p, 2500);
await p.keyboard.press('Space'); await wait(p, 7500);
await p.screenshot({ path: `${OUT}/3d.png` });
await ev(p, "lab.setView3d(false); lab.setMode('predict'); lab.loadExample('l3-little-endian')"); await wait(p, 400);
await ev(p, 'lab.continueAfterPredict()'); await wait(p, 200); await ev(p, 'lab.forward()'); await wait(p, 200);
await p.keyboard.press('Space'); await wait(p, 700);
await p.fill('.pred-q:nth-child(1) input', '29'); await p.fill('.pred-q:nth-child(2) input', '29');
await p.click('.modal-foot .btn.primary'); await wait(p, 700);
await p.screenshot({ path: `${OUT}/predict.png` });
await p.close();

p = await page(390, 844, true);
await ev(p, "lab.loadExample('l4-stack'); lab.setSpeed(0.3)"); await wait(p, 300);
await p.keyboard.press('Space'); await wait(p, 7000);
await p.screenshot({ path: `${OUT}/mobile.png` });
await p.close();
await b.close();
console.log('done');
