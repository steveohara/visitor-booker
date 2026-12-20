'use strict';
// Takes the Help screenshots for Banter: banter-bubble (a speech bubble over a game) and banter-sheet (the sheet of quips).
//   node tests/screenshots/banter.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/banter.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...as('sam') });
    const g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });
    await call(S, '/api/game/guess', { id: g.id, word: 'horse' }, as('priya'));

    const sam = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2, path: '/play/game/' + g.id });
    await sam.waitForSelector('.gk .bn-chip:not([hidden])', { timeout: 10000 });
    await wait(3500);   // her page has had its first look, so the next quip is a new one
    await call(S, '/api/game/banter', { id: g.id, text: "A good game's a fast game!" }, as('priya'));
    await until(() => sam.$('.bn-bubble'), 8000);
    await wait(900);    // the bubble has finished popping up
    await sam.screenshot({ path: path.join(OUT, 'banter-bubble.png'), clip: { x: 0, y: 0, width: 430, height: 520 } });
    console.log('shot banter-bubble');
    await sam.waitForSelector('.bn-bubble', { state: 'detached', timeout: 12000 }).catch(() => {});

    // some lines Sam wrote before, kept on his device, which the sheet shows first in a different colour
    await sam.evaluate(key => localStorage.setItem(key, JSON.stringify(['Is the kettle on?', 'Go on, surprise me', 'Mind the clock, Priya'])), 'vbanter:' + users.sam.id);
    await sam.setViewportSize({ width: 430, height: 1000 });   // tall enough for the whole sheet, so it is not cut off
    await sam.click('.bn-chip');
    await sam.waitForSelector('.sheet .bn-quips'); await wait(900);
    await sam.evaluate(() => document.activeElement && document.activeElement.blur());
    await sam.locator('.sheet').screenshot({ path: path.join(OUT, 'banter-sheet.png') });
    console.log('shot banter-sheet');
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close().catch(() => {}); await S.close(); }
})();
