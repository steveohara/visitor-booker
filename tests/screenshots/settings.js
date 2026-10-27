'use strict';
// Takes the Help screenshots for the Settings tab: account-settings (the Account section), settings-sounds
//   node tests/screenshots/settings.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/settings.js     writes somewhere else, to look at them first
// (The Gestures section is taken by tests/screenshots/gestures.js.) Everything is made up, in a throwaway copy of the app.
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
    for (const [name, where, height] of [['account-settings', '/settings', 900], ['settings-sounds', '/settings/sounds', 520]]) {
      const p = await openAs(browser, S, users.sam, { viewport: { width: 430, height }, scale: 2, scheme: process.env.SCHEME || 'light', path: where });
      await p.waitForSelector('.view .seg'); await wait(1200);
      await p.evaluate(() => document.activeElement && document.activeElement.blur());
      await p.screenshot({ path: path.join(OUT, name + '.png') }); console.log('shot', name);
      await p.ctx.close();
    }
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
  process.exit(process.exitCode || 0);
})();
