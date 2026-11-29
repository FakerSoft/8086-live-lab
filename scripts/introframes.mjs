// Renders frozen frames of the intro dive: node scripts/introframes.mjs outDir [w h]
import { chromium } from 'playwright';
const [out, w = 1440, h = 900] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +w, height: +h } });
for (const t of [0.2, 0.45, 0.6, 0.75, 0.9, 1]) {
  await p.goto(`http://127.0.0.1:5173/?introfreeze=${t}`);
  await p.waitForTimeout(1800);
  await p.screenshot({ path: `${out}/f-${t}.png` });
}
await b.close();
