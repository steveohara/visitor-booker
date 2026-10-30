'use strict';
// Takes the Help screenshots for Connections: connections-new-game, connections-lobby, connections-board, connections-results, connections-league.
//   node tests/screenshots/connections.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/connections.js         writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app. The puzzle is fixed by patching the database so the pictures read well.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const shot = async (page, name, opts = {}) => { await page.screenshot({ path: path.join(OUT, name + '.png'), ...opts }); console.log('shot', name); };

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]), id = k => users[k].id;
    const post = (k, url, body) => call(S, url, body, as(k));
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...as('sam') });

    // the New game sheet with Connections chosen, and the mistake limit field
    const sheet = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 1000 }, scale: 2 });
    await sheet.click('.tabs button[aria-label="Play"]'); await wait(900);
    await sheet.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    await sheet.evaluate(() => [...document.querySelectorAll('button')].find(x => /^New .*game/.test(x.textContent.trim())).click());
    await sheet.waitForSelector('.sheet .kind-seg');
    await sheet.click('.sheet .kind-seg button:has-text("Connections")'); await wait(300);
    await sheet.evaluate(() => { for (const b of [...document.querySelectorAll('.sheet label.check')]) if (/Priya|Tom/.test(b.textContent) && !b.querySelector('input').checked) b.querySelector('input').click(); });
    await sheet.evaluate(() => document.activeElement && document.activeElement.blur());
    await sheet.locator('.sheet').screenshot({ path: path.join(OUT, 'connections-new-game.png') }); console.log('shot connections-new-game');
    await sheet.ctx.close();

    // a lobby, with one teammate already joined
    const g = (await post('sam', '/api/game/create', { type: 'connections', invited: [id('priya'), id('tom')], minutes: 10, maxMistakes: 4 })).j;
    await post('priya', '/api/game/join', { id: g.id });
    const lobby = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await lobby.click('.tabs button[aria-label="Play"]'); await wait(900);
    await lobby.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    await lobby.evaluate(() => [...document.querySelectorAll('.wg-card')].find(c => /Connections/.test(c.innerText)).click()); await wait(700);
    await shot(lobby, 'connections-lobby', { clip: { x: 0, y: 0, width: 430, height: 820 } });
    await lobby.ctx.close();

    // start the round with a known puzzle, and get its real groups
    await post('tom', '/api/game/join', { id: g.id });
    await post('sam', '/api/game/connections/start', { id: g.id });
    const answer = JSON.parse(fs.readFileSync(path.join(S.DATA, 'db.json'), 'utf8')).games.find(x => x.id === g.id).answer;
    const tilesOf = group => answer.map((a, i) => [a, i]).filter(([a]) => a === group).map(([, i]) => i);

    // the board, with one group already found and one mistake made
    const sam = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await sam.click('.tabs button[aria-label="Play"]'); await wait(900);
    await sam.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    await sam.evaluate(() => [...document.querySelectorAll('.wg-card')].find(c => /Connections/.test(c.innerText)).click());
    await sam.waitForSelector('.cg-grid'); await wait(500);
    // Tiles are clicked by the word they show (data-key, the grid index), not by position: a correct guess moves tiles
    // to the next free row, so position is not a stable way to find a tile once the board has started to fill.
    const tap = async i => { await sam.locator(`.cg-tile[data-key="${i}"]`).click(); await wait(150); };
    const wrongPick = [...tilesOf(0).slice(0, 3), tilesOf(1)[0]];
    for (const i of wrongPick) await tap(i);
    await until(async () => (await sam.$$eval('.cg-dot.used', e => e.length)) === 1, 4000);
    await wait(1700);
    for (const i of tilesOf(0)) await tap(i);
    await until(async () => (await sam.$$eval('.cg-found li', e => e.length)) === 1, 4000);
    await wait(600);
    await shot(sam, 'connections-board', { clip: { x: 0, y: 0, width: 430, height: 860 } });

    // finish the puzzle and show the results
    for (const grp of [1, 2, 3]) {
      for (const i of tilesOf(grp)) await tap(i);
      await until(async () => (await sam.$$eval('.cg-found li', e => e.length)) >= grp + 1, 4000);
      await wait(400);
    }
    await until(async () => /Solved it/.test(await sam.innerText('.wg-game')), 6000);
    await wait(600);
    await shot(sam, 'connections-results', { clip: { x: 0, y: 0, width: 430, height: 900 } });

    // the league
    await sam.click('button:has-text("All games")'); await wait(900);
    await sam.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('League')).click()); await wait(500);
    await sam.evaluate(() => [...document.querySelectorAll('.kind-seg button')].find(x => x.textContent === 'Connections').click()); await wait(500);
    await sam.click('.wg-score summary').catch(() => {}); await wait(400);
    await shot(sam, 'connections-league', { clip: { x: 0, y: 0, width: 430, height: 1100 } });
    await sam.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
