'use strict';
// Takes the Help screenshots for the collapsible phone header: header-collapsed, header-expanded
//   node tests/screenshots/header.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/header.js     writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...asUser(users.sam) });
    const p = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 500 }, scale: 2, scheme: process.env.SCHEME || 'light' });
    await p.waitForSelector('.hero-toggle'); await wait(700);
    await p.locator('.hero').screenshot({ path: path.join(OUT, 'header-collapsed.png') }); console.log('shot header-collapsed');
    await p.click('.hero-toggle'); await wait(500);
    await p.locator('.hero').screenshot({ path: path.join(OUT, 'header-expanded.png') }); console.log('shot header-expanded');
    await p.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
  process.exit(process.exitCode || 0);
})();
