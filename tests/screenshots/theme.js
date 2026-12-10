'use strict';
// Takes the Help screenshots for the board's theme (Admin → Board → Theme): admin-theme-card, admin-theme, theme-picture, theme-green, theme-rnoh, theme-rnoh-dark
//   node tests/screenshots/theme.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/theme.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app. The background picture is a landscape drawn here, pixel by pixel.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, startApp, call, launch, openAs, wait, until, makePng } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const soon = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

// A soft evening landscape: sky, a low sun, two lines of hills.
function scene(x, y, w, h) {
  const fx = x / w, fy = y / h;
  const far = h * (0.64 + 0.05 * Math.sin(fx * 6 + 1)), near = h * (0.76 + 0.06 * Math.sin(fx * 4 + 3));
  if (y > near) return mix([52, 112, 78], [30, 78, 58], (y - near) / (h - near));
  if (y > far) return mix([96, 150, 112], [70, 128, 96], (y - far) / (near - far));
  const sun = Math.hypot(fx - 0.7, (fy - 0.42) * (h / w)) < 0.055;
  if (sun) return [255, 238, 196];
  return mix([118, 168, 232], [252, 214, 176], Math.min(1, fy / 0.64));
}

(async () => {
  const S = await startApp();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-theme-shot-'));
  const PICTURE = path.join(tmp, 'evening.png');
  makePng(PICTURE, 1280, 800, scene);
  const browser = await launch('chrome');
  try {
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital", notice: 'Please use the hand gel on the way in.' } }, S.adminHeaders);
    await S.patchDb(d => {
      d.bookings.push(
        { id: 'shot-1', key: 'guest-shot-priya', name: 'Priya Nair', partySize: 2, date: soon(1), start: '15:00', createdAt: new Date().toISOString() },
        { id: 'shot-2', key: 'guest-shot-tom', name: 'Tom Becker', partySize: 1, date: soon(1), start: '17:00', createdAt: new Date().toISOString() },
        { id: 'shot-3', key: 'guest-shot-jean', name: 'Aunt Jean', partySize: 1, date: soon(2), start: '15:00', createdAt: new Date().toISOString() });
    });

    // ---------- the admin: the card, then the sheet with Rose and the picture chosen
    const p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 1300 }, scale: 2 });
    await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
    await p.click('.seg button:has-text("Board")');
    const card = p.locator('.help:has(b:text-is("Theme"))');
    await card.waitFor();
    await card.locator('button:has-text("Change theme")').click();
    await p.waitForSelector('.sheet h3:has-text("Theme")'); await wait(500);
    await p.locator('.sheet .th-opt:has-text("Rose")').click();
    await p.setInputFiles('.sheet input[type=file]', PICTURE);
    await until(() => p.$('#bgpic'), 8000); await wait(600);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-theme.png') }); console.log('shot admin-theme');
    await p.locator('.sheet button:has-text("Save")').click();
    await until(async () => /config-image\/background/.test((await call(S, '/api/week', undefined, { 'x-key': 'q'.repeat(20) })).j.config.backgroundUrl), 8000);
    await wait(1200);
    await card.scrollIntoViewIfNeeded(); await wait(300);
    await card.screenshot({ path: path.join(OUT, 'admin-theme-card.png') }); console.log('shot admin-theme-card');
    await p.ctx.close();

    // ---------- a visitor: the picture at 40% see-through, then Green with no picture
    let v = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 2 });
    await v.waitForSelector('.day .slot'); await wait(1200);
    await v.screenshot({ path: path.join(OUT, 'theme-picture.png') }); console.log('shot theme-picture');
    await v.ctx.close();

    await call(S, '/api/admin/config', { config: { theme: 'green', backgroundUrl: '' } }, S.adminHeaders);
    v = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 2 });
    await v.waitForSelector('.day .slot'); await wait(1200);
    await v.screenshot({ path: path.join(OUT, 'theme-green.png') }); console.log('shot theme-green');
    await v.ctx.close();

    // ---------- RNOH, which brings its own picture: light, then dark
    await call(S, '/api/admin/config', { config: { theme: 'rnoh', backgroundPreset: 'rnoh', backgroundUrl: '' } }, S.adminHeaders);
    for (const scheme of ['light', 'dark']) {
      v = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 2, scheme });
      await v.waitForSelector('.day .slot'); await until(() => v.$('#bgpic'), 8000); await wait(1200);
      await v.screenshot({ path: path.join(OUT, scheme === 'light' ? 'theme-rnoh.png' : 'theme-rnoh-dark.png') }); console.log('shot theme-rnoh ' + scheme);
      await v.ctx.close();
    }
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
})();
