'use strict';
// Takes the Help screenshots that show the game picker and the leagues:
//   new-game-sheet, countdown-new-game, league, countdown-league, admin-clear-league
//   node tests/screenshots/games.js                        writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/games.js         writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app: a ward called Rowan Ward, and Sam, Priya, Tom, Dev and Margaret.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const shot = async (page, name, opts = {}) => { await page.screenshot({ path: path.join(OUT, name + '.png'), ...opts }); console.log('shot', name); };
const sheetShot = async (page, name) => {
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.locator('.sheet').screenshot({ path: path.join(OUT, name + '.png') }); console.log('shot', name);
};
const pickKind = (page, label) => page.evaluate(l => [...document.querySelectorAll('.kind-seg button')].find(x => x.textContent === l).click(), label);
const openNewGame = async page => {
  await page.evaluate(() => [...document.querySelectorAll('button')].find(x => /New game/.test(x.textContent)).click()); await wait(700);
};
const tick = (page, names) => page.evaluate(names => { for (const b of [...document.querySelectorAll('.sheet .jn-list label.check')]) if (names.includes(b.querySelector('.jn-name').textContent.trim())) b.querySelector('input').click(); }, names);   // by name: the list is in alphabetical order

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker', dev: 'Dev Shah', margaret: 'Margaret Hughes' });
    const as = k => asUser(users[k]);
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...as('sam') });

    // league figures: the word game (played, wins, points, guesses used) and a first Letters round
    const word = { sam: [6, 4, 380, 21], priya: [5, 3, 310, 19], tom: [4, 2, 150, 17], dev: [3, 1, 90, 14] };
    await S.patchDb(d => {
      for (const [k, [played, wins, points, guesses]] of Object.entries(word)) d.users.find(u => u.id === users[k].id).gameStats = { played, wins, points, guesses };
      d.users.find(u => u.id === users.sam.id).leagueStats = { letters: { played: 1, wins: 1, points: 7, sum: 7, n: 1 } };
      d.users.find(u => u.id === users.priya.id).leagueStats = { letters: { played: 1, wins: 0, points: 0, sum: 6, n: 1 } };
    });

    // ---- as Priya: the word game league, then the Letters league
    const pg = await openAs(browser, S, users.priya, { viewport: { width: 430, height: 1200 }, scale: 2 });
    await pg.click('.tabs button[aria-label="Play"]'); await wait(1200);
    await pg.click('.wg-score summary'); await wait(400);
    await shot(pg, 'league', { clip: { x: 0, y: 0, width: 430, height: 1200 } });
    await pickKind(pg, 'Letters'); await wait(500);
    await pg.click('.wg-score summary'); await wait(400);
    await shot(pg, 'countdown-league', { clip: { x: 0, y: 0, width: 430, height: 915 } });
    await pg.ctx.close();

    // ---- as Sam: the New game sheet opens on whichever game the League page is showing
    const sm = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await sm.click('.tabs button[aria-label="Play"]'); await wait(1200);
    await openNewGame(sm); await tick(sm, ['Priya Nair', 'Tom Becker']);
    await sheetShot(sm, 'new-game-sheet');
    await sm.click('.sheet >> text=Cancel'); await wait(500);
    await pickKind(sm, 'Letters'); await wait(300);
    await openNewGame(sm); await tick(sm, ['Priya Nair']);
    await sheetShot(sm, 'countdown-new-game');
    await sm.ctx.close();

    // ---- as the admin: clearing the leagues
    const ad = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2, path: '/admin' });
    await ad.fill('input[placeholder="Admin password"]', 'test-admin'); await ad.keyboard.press('Enter'); await wait(1400);
    await ad.click('.tabs button[aria-label="Play"]'); await wait(1200);
    await ad.click('button:has-text("Clear the league tables")'); await wait(800);
    await sheetShot(ad, 'admin-clear-league');
    await ad.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
