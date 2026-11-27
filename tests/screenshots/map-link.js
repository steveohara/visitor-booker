'use strict';
// Takes the Help screenshots for the map link on the ward: admin-map-location, header-map
//   node tests/screenshots/map-link.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/map-link.js     writes somewhere else, to look at them first
//   SCHEME=dark                                           takes them in dark mode (look at them; the Help uses light)
// Everything is made up, in a throwaway copy of the app. Google is never contacted.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const scheme = process.env.SCHEME || 'light';

(async () => {
  const S = await startApp();
  const browser = await launch('chrome');
  try {
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, S.adminHeaders);
    const p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 2, scheme });
    await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
    await p.click('.seg button:has-text("Board")'); await p.waitForSelector('button:has-text("Edit board details")'); await wait(600);
    await p.click('button:has-text("Edit board details")'); await p.waitForSelector('.sheet h3:has-text("Board details")'); await wait(500);
    await p.locator('.loc-btn').click(); await p.waitForSelector('.sheet h3:has-text("Map location")'); await wait(500);
    await p.fill('.sheet input[aria-label="Google Maps link"]', 'https://maps.app.goo.gl/AbC123xyz');
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-map-location.png') }); console.log('shot admin-map-location');
    await p.click('.sheet button:has-text("Use this link")'); await wait(900);
    await p.click('.sheet button:has-text("Save")'); await wait(1200);
    await p.ctx.close();

    const v = await openAs(browser, S, null, { viewport: { width: 430, height: 500 }, scale: 2, scheme });
    await v.waitForSelector('.hero-map'); await wait(700);
    await v.locator('.hero').screenshot({ path: path.join(OUT, 'header-map.png') }); console.log('shot header-map');
    await v.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
  process.exit(process.exitCode || 0);
})();
