'use strict';
// Takes the Help screenshots for the gallery on the Photos tab: gallery-by-month and gallery-no-grouping.
//   node tests/screenshots/gallery.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/gallery.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app: the pictures are drawn colour gradients, with dates spread over three months.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, startApp, call, launch, openAs, wait, makePng, tenantDir } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const S = await startApp();
  const browser = await launch('chrome');
  try {
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, S.adminHeaders);
    // different colours, so the pictures read as different pictures
    const tints = [[255, 170, 80], [90, 170, 255], [120, 210, 140], [230, 120, 170], [170, 140, 240], [250, 210, 90], [80, 200, 200]];
    const dates = ['2026-12-12', '2026-12-05', '2026-11-22', '2026-11-09', '2026-11-02', '2026-10-18', '2026-10-04'];
    for (let i = 0; i < dates.length; i++) {
      const file = path.join(os.tmpdir(), `gallery-shot-${i}.png`), [r, g, b] = tints[i];
      makePng(file, 400, 300, (x, y, w, h) => [Math.round(r * (0.55 + 0.45 * x / w)), Math.round(g * (0.55 + 0.45 * y / h)), Math.round(b * (1 - 0.3 * x / w))]);
      const res = await call(S, '/api/admin/pictures/add', { photo: 'data:image/png;base64,' + fs.readFileSync(file).toString('base64') }, S.adminHeaders);
      fs.rmSync(file, { force: true });
      const d = new Date(dates[i] + 'T12:00:00Z');
      fs.utimesSync(path.join(tenantDir(S.DATA), 'pictures', res.j.name), d, d);
    }
    const page = await openAs(browser, S, null, { viewport: { width: 430, height: 820 }, scale: 2, path: '/photos' });
    await page.waitForSelector('.mosaic button.loaded', { timeout: 10000 }); await wait(1200);
    await page.screenshot({ path: path.join(OUT, 'gallery-by-month.png'), clip: { x: 0, y: 152, width: 430, height: 640 } }); console.log('shot gallery-by-month');
    await page.click('.gal-none'); await wait(1200);
    await page.screenshot({ path: path.join(OUT, 'gallery-no-grouping.png'), clip: { x: 0, y: 152, width: 430, height: 640 } }); console.log('shot gallery-no-grouping');
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close().catch(() => {}); await S.close(); }
})();
