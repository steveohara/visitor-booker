'use strict';
// Makes the pictures the front page (site/index.html) uses, from the Help's screenshots (made-up data, see help/src/assets/screenshots/README.md).
// The results are committed in site/img/, so a deploy needs no image tools. Run it again after the screenshots change:
//   node scripts/make-site-images.js
// Needs `sharp` (an optional dependency of the app, installed by a plain `npm install`).
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const SRC = path.join(__dirname, '..', 'help', 'src', 'assets', 'screenshots');
const OUT = path.join(__dirname, '..', 'site', 'img');
fs.mkdirSync(OUT, { recursive: true });

// [source file, output name, output width, rows of the source to keep (top of the picture), or 0 for all of it]
const SHOTS = [
  ['week-overview', 'week-overview', 600, 1800],
  ['book-sheet', 'book-sheet', 600, 0],
  ['photos-tab', 'photos', 600, 1800],
  ['wordz-board-phone', 'wordz', 600, 0],
  ['theme-green', 'theme-green', 600, 0],
  ['talk-board', 'talk-board', 1000, 0],
  ['boards-make', 'make-board', 520, 0],
  ['admin-settings', 'schedule-settings', 520, 1500],
  ['boards-owner-invite', 'invite-card', 640, 0],
];

const HEART = 'M32 57C10 41 3 29 3 20.5 3 11.5 10 5.5 18 5.5c6 0 11 3 14 8.5 3-5.500 8-8.500 14-8.500 8 0 15 6 15 15 0 8.500-7 20.500-29 36.500Z';

(async () => {
  for (const [src, name, width, rows] of SHOTS) {
    const file = path.join(SRC, src + '.png');
    const meta = await sharp(file).metadata();
    let img = sharp(file);
    if (rows && meta.height > rows) img = img.extract({ left: 0, top: 0, width: meta.width, height: rows });
    const info = await img.resize({ width }).webp({ quality: 82, effort: 6 }).toFile(path.join(OUT, name + '.webp'));
    console.log(name + '.webp', info.width + 'x' + info.height, Math.round(info.size / 1024) + ' KB');
  }

  // The website icon: a heart on a sunny tile.
  const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd84d"/><stop offset="1" stop-color="#ff9f43"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><path transform="translate(8 9) scale(.75)" d="${HEART}" fill="#e8402a"/></svg>\n`;
  fs.writeFileSync(path.join(__dirname, '..', 'site', 'favicon.svg'), favicon);
  await sharp(Buffer.from(favicon), { density: 384 }).resize(180, 180).png().toFile(path.join(__dirname, '..', 'site', 'apple-touch-icon.png'));

  // The picture shown when the page is shared (Open Graph / Twitter card): 1200 x 630.
  const phone = await sharp(path.join(OUT, 'week-overview.webp')).resize({ height: 500 }).png().toBuffer();
  const pm = await sharp(phone).metadata();
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pm.width}" height="${pm.height}"><rect width="${pm.width}" height="${pm.height}" rx="38" fill="#fff"/></svg>`);
  const rounded = await sharp(phone).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const frame = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pm.width + 24}" height="${pm.height + 24}"><rect width="${pm.width + 24}" height="${pm.height + 24}" rx="48" fill="#2a2140"/></svg>`);
  const font = 'font-family="Avenir Next, Helvetica Neue, Helvetica, Arial, sans-serif"';
  const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff4d6"/><stop offset="1" stop-color="#ffd9cf"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#b)"/>
<circle cx="1090" cy="80" r="210" fill="#ffc83d" opacity=".45"/><circle cx="560" cy="640" r="190" fill="#14b8a6" opacity=".22"/><circle cx="60" cy="40" r="120" fill="#ff6b57" opacity=".18"/>
<g transform="translate(70 70) scale(1.1)"><rect width="64" height="64" rx="16" fill="#fff"/><path transform="translate(8 9) scale(.75)" d="${HEART}" fill="#e8402a"/></g>
<text x="152" y="118" ${font} font-size="38" font-weight="800" fill="#2a2140">Visiting Time</text>
<text x="70" y="270" ${font} font-size="80" font-weight="800" fill="#2a2140">Everybody wants</text>
<text x="70" y="360" ${font} font-size="80" font-weight="800" fill="#2a2140">to visit. Let's</text>
<text x="70" y="450" ${font} font-size="80" font-weight="800" fill="#d23a22">make a plan.</text>
<text x="70" y="525" ${font} font-size="32" font-weight="600" fill="#5b5273">Free, friendly and private. For families</text>
<text x="70" y="568" ${font} font-size="32" font-weight="600" fill="#5b5273">taking turns to visit someone they love.</text>
</svg>`;
  await sharp(Buffer.from(bg))
    .composite([
      { input: frame, left: 818, top: 52 },
      { input: rounded, left: 830, top: 64 },
    ])
    .png({ compressionLevel: 9 })
    .toFile(path.join(__dirname, '..', 'site', 'og-image.png'));
  console.log('favicon.svg, apple-touch-icon.png, og-image.png');
})().catch(e => { console.error(e); process.exit(1); });
