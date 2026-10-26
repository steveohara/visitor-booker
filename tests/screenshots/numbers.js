'use strict';
// Takes the Help screenshot of a Numbers round part-way through: numbers-live.
//   node tests/screenshots/numbers.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/numbers.js        writes somewhere else, to look at it first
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
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...as('sam') });
    const g = (await call(S, '/api/game/create', { type: 'numbers', invited: [users.priya.id] }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await call(S, '/api/game/start', { id: g.id }, as('sam'));
    await S.patchDb(d => { const x = d.games.find(y => y.id === g.id); x.numbers = [100, 7, 3, 25, 4, 10]; x.target = 523; });

    const p = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await p.click('.tabs button[aria-label="Play"]'); await wait(900);
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
    await p.evaluate(() => [...document.querySelectorAll('.wg-card')].find(c => /Numbers/.test(c.innerText)).click());
    await p.waitForSelector('.tg-num'); await wait(600);
    const tile = async v => { await p.evaluate(v => [...document.querySelectorAll('.tg-tile.tg-num:not(:disabled)')].find(x => x.textContent === String(v)).click(), v); await wait(300); };
    const op = async sym => { await p.evaluate(s => [...document.querySelectorAll('.tg-op')].find(x => x.textContent === s).click(), sym); await wait(300); };
    // 100 x 4 = 400, then 400 + 25 = 425: the 425 is the running total, picked for the next step
    await tile(100); await op('×'); await tile(4);
    await op('+'); await tile(25);
    await wait(900);
    await p.mouse.move(430, 900);
    await p.screenshot({ path: path.join(OUT, 'numbers-live.png'), clip: { x: 0, y: 0, width: 430, height: 800 } }); console.log('shot numbers-live');
    await p.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
