'use strict';
// Makes the A4 poster that advertises the site (site/visiting-time-poster.pdf, linked from the front page) from docs/poster/poster.html.
// The result is committed, so a deploy needs none of this. Run it again after changing the poster or the screenshot it shows:
//   node scripts/make-poster.js
// It needs Chrome (as the tests do), `playwright-core` and `qrcode-generator` (both dev dependencies). The font, Nunito, is under the SIL Open Font
// Licence (docs/poster/OFL.txt), so it may be embedded in the PDF. The QR code points at the site's address.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const qrcode = require('qrcode-generator');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'docs', 'poster');
const OUT = process.env.OUT || path.join(ROOT, 'site', 'visiting-time-poster.pdf');
const SITE = 'https://visitingtime.org/';

// A QR code as one SVG path (square corners, so it prints crisply at any size). Level Q mends up to about a quarter of a damaged code.
function qrSvg(text) {
  const qr = qrcode(0, 'Q'); qr.addData(text); qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code for ${text}"><path d="${d}" fill="#2a2140"/></svg>`;
}

(async () => {
  const html = fs.readFileSync(path.join(SRC, 'poster.html'), 'utf8')
    .replaceAll('{{FONT}}', pathToFileURL(path.join(SRC, 'Nunito-Variable.ttf')).href)
    .replaceAll('{{PHONE}}', pathToFileURL(path.join(ROOT, 'help', 'src', 'assets', 'screenshots', 'week-overview.png')).href)
    .replaceAll('{{QR}}', qrSvg(SITE));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'visiting-time-poster-'));
  const page_ = path.join(tmp, 'poster.html');
  fs.writeFileSync(page_, html);
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(page_).href);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.images].every(i => i.complete));
    const bad = await page.evaluate(() => [...document.images].filter(i => !i.naturalWidth).map(i => i.src));
    if (bad.length) throw new Error('a picture did not load: ' + bad.join(' '));
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    await page.pdf({ path: OUT, preferCSSPageSize: true, printBackground: true });
    console.log('wrote', path.relative(ROOT, OUT), Math.round(fs.statSync(OUT).size / 1024) + ' KB');
  } finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exit(1); });
