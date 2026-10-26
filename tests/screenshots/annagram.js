'use strict';
// Takes the Help screenshots for Annagram: annagram-new-game, annagram-playing, annagram-results, annagram-league.
//   node tests/screenshots/annagram.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/annagram.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app. The word in the game is fixed (edinburgh) so the pictures read well.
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

    // the New game sheet with Annagram chosen and the themes to pick from
    const sheet = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 1000 }, scale: 2 });
    await sheet.click('.tabs button[aria-label="Play"]'); await wait(900);
    await sheet.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    await sheet.evaluate(() => [...document.querySelectorAll('button')].find(x => /^New .*game/.test(x.textContent.trim())).click());
    await sheet.waitForSelector('.sheet .kind-seg');
    await sheet.click('.sheet .kind-seg button:has-text("Annagram")'); await wait(300);
    await sheet.click('.sheet .ag-theme:has-text("Geography")'); await wait(200);
    await sheet.evaluate(() => { for (const b of [...document.querySelectorAll('.sheet label.check')]) if (/Priya|Tom/.test(b.textContent) && !b.querySelector('input').checked) b.querySelector('input').click(); });
    await sheet.evaluate(() => document.activeElement && document.activeElement.blur());
    await sheet.locator('.sheet').screenshot({ path: path.join(OUT, 'annagram-new-game.png') }); console.log('shot annagram-new-game');
    await sheet.ctx.close();

    // a game under way, with a word we know
    const g = (await post('sam', '/api/game/create', { type: 'anagram', theme: 'geography', invited: [id('priya'), id('tom')], minutes: 5 })).j;
    await post('priya', '/api/game/join', { id: g.id }); await post('tom', '/api/game/join', { id: g.id });
    await S.patchDb(d => {
      const x = d.games.find(y => y.id === g.id);
      Object.assign(x, { word: 'edinburgh', hint: 'Scottish capital with a castle on an extinct volcano', letters: 'HDUBGRENI'.split('') });
    });
    const sam = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await sam.click('.tabs button[aria-label="Play"]'); await wait(900);
    await sam.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    await sam.evaluate(() => [...document.querySelectorAll('.wg-card')].find(c => /Annagram/.test(c.innerText)).click());
    await sam.waitForSelector('.ag-tile'); await wait(500);
    for (const ch of 'EDIN') {
      const i = await sam.evaluate(c => { const t = [...document.querySelectorAll('.ag-tile')].find(b => !b.disabled && b.getAttribute('aria-label')[0] === c); return +t.dataset.tile; }, ch);
      await sam.click(`.ag-tile[data-tile="${i}"]`); await wait(150);
    }
    await sam.mouse.move(430, 900); await wait(300);
    await shot(sam, 'annagram-playing', { clip: { x: 0, y: 0, width: 430, height: 860 } });

    // Sam solves it, then Priya a little later; Tom does not. The round ends and the results show.
    await post('sam', '/api/game/solve', { id: g.id, word: 'edinburgh' });
    await wait(2500);
    await post('priya', '/api/game/solve', { id: g.id, word: 'edinburgh' });
    await S.patchDb(d => { d.games.find(y => y.id === g.id).deadline = Date.now() - 1000; });
    await until(async () => /The word was/.test(await sam.innerText('body')), 12000);
    await wait(600);
    await shot(sam, 'annagram-results', { clip: { x: 0, y: 0, width: 430, height: 820 } });

    // the league
    await sam.click('button:has-text("All games")'); await wait(900);
    await sam.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('League')).click()); await wait(500);
    await sam.evaluate(() => [...document.querySelectorAll('.kind-seg button')].find(x => x.textContent === 'Annagram').click()); await wait(500);
    await sam.click('.wg-score summary').catch(() => {}); await wait(400);
    await shot(sam, 'annagram-league', { clip: { x: 0, y: 0, width: 430, height: 1100 } });
    await sam.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
