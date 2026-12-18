'use strict';
// Takes the Help screenshots for starting, finding, joining and leaving games:
//   new-game-search, play-games, games-you-can-join, join-request, leave-game, game-invites
//   node tests/screenshots/playing-together.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/playing-together.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app: a ward called Rowan Ward, and Sam, Priya, Tom, Dev and Margaret.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const shot = async (page, name, opts = {}) => { await page.screenshot({ path: path.join(OUT, name + '.png'), ...opts }); console.log('shot', name); };
const sheetShot = async (page, name) => {
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.locator('.sheet').last().screenshot({ path: path.join(OUT, name + '.png') }); console.log('shot', name);
};
const goGames = async page => {
  await page.click('.tabs button[aria-label="Play"]'); await page.waitForSelector('.seg'); await wait(600);
  await page.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(700);
};
const closeBoard = async page => { await page.click('.gk .tk-btn:has-text("Close game")'); await wait(900); await page.click('.gk .tk-btn.armed'); await wait(800); };

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker', dev: 'Dev Shah', margaret: 'Margaret Hughes' });
    const as = k => asUser(users[k]), id = k => users[k].id;
    const post = (k, url, body) => call(S, url, body, as(k));
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...as('sam') });

    // an earlier game that has finished: Sam, Priya and Tom played it
    const old = (await post('sam', '/api/game/create', { type: 'wordz', invited: [id('priya'), id('tom')], minutes: 5 })).j;
    await post('priya', '/api/game/join', { id: old.id }); await post('tom', '/api/game/join', { id: old.id });
    await S.patchDb(d => { const x = d.games.find(y => y.id === old.id); x.createdAt = Date.now() - 40 * 60_000; x.deadline = Date.now() - 35 * 60_000; });
    await call(S, '/api/game/state?id=' + old.id, undefined, as('sam'));

    // some history for the made-up people, and Dev is in a game of his own, so the list has something to show
    await S.patchDb(d => {
      const put = (k, played, wins) => { d.users.find(u => u.id === id(k)).gameStats = { played, wins, points: wins * 80, guesses: played * 4 }; };
      put('priya', 9, 4); put('tom', 5, 1); put('dev', 3, 0);
    });
    await post('dev', '/api/game/create', { type: 'letters', invited: [] });

    // starting another: the people from that game are ticked, and the list is in order with a search box
    const sheet = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goGames(sheet);
    await sheet.evaluate(() => [...document.querySelectorAll('button')].find(x => /^New .*game/.test(x.textContent.trim())).click());
    await sheet.waitForSelector('.sheet .jn-search'); await wait(500);
    await sheetShot(sheet, 'new-game-search');
    await sheet.ctx.close();

    // Sam's game is under way with Priya in it; Dev has a Letters lobby; Margaret has asked to join Sam's game
    const live = (await post('sam', '/api/game/create', { type: 'wordz', invited: [id('priya')], minutes: 5 })).j;
    await post('priya', '/api/game/join', { id: live.id });
    await post('margaret', '/api/game/request', { id: live.id });
    const lobby = (await call(S, '/api/game/open', undefined, as('tom'))).j.games.find(x => x.type === 'letters');
    await post('tom', '/api/game/request', { id: lobby.id });

    // Tom's list: two games to ask about, one already asked
    const tom = await openAs(browser, S, users.tom, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goGames(tom);
    await tom.waitForSelector('.jn-open'); await wait(500);
    const top = await tom.$eval('.jn-open', e => e.getBoundingClientRect().top + window.scrollY);
    await tom.mouse.move(2, 600); await wait(600);   // off the Play tab, so its tooltip is not in the picture
    await shot(tom, 'games-you-can-join', { clip: { x: 0, y: Math.max(0, top - 150), width: 430, height: 640 } });
    await tom.ctx.close();

    // Sam's list: his game with a note that someone is asking, then a game he could join, then the earlier game
    const sam = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 1000 }, scale: 2 });
    await goGames(sam);
    await sam.waitForSelector('.jn-note'); await wait(500);
    await sam.mouse.move(2, 900); await wait(600);
    await shot(sam, 'play-games', { clip: { x: 0, y: 0, width: 430, height: 880 } });

    // the game screen behind the board: who is asking, and the two answers
    await sam.evaluate(() => [...document.querySelectorAll('.wg-card')].find(c => /Your Wordz/.test(c.innerText) && /Live/.test(c.innerText)).click());
    await sam.waitForSelector('.gk .tk-key.bogtile'); await wait(800);
    await closeBoard(sam);
    await sam.waitForSelector('.jn-requests'); await wait(500);
    await shot(sam, 'join-request', { clip: { x: 0, y: 0, width: 430, height: 760 } });
    await sam.ctx.close();

    // Priya closes the game she is playing: she is asked first
    const priya = await openAs(browser, S, users.priya, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goGames(priya);
    await priya.evaluate(() => [...document.querySelectorAll('.wg-card')].find(c => /Wordz/.test(c.innerText) && /Live/.test(c.innerText)).click());
    await priya.waitForSelector('.gk .tk-key.bogtile'); await wait(800);
    await closeBoard(priya);
    await priya.click('button:has-text("All games")');
    await priya.waitForSelector('.sheet h3:has-text("Leave this game?")'); await wait(600);
    await sheetShot(priya, 'leave-game');
    await priya.ctx.close();

    // the invitations tab: Margaret, who is not in anything yet, is invited to a fresh game and the drawer slides out by itself
    // (Tom only asked to join Dev's lobby above, so he is still free to start one of his own)
    await post('tom', '/api/game/create', { type: 'wordz', invited: [id('margaret')], minutes: 5 });
    const mg = await openAs(browser, S, users.margaret, { viewport: { width: 430, height: 900 }, scale: 2 });
    await mg.goto(S.base + '/photos');
    await until(async () => (await mg.$('.jn-drawer')) !== null, 12000);
    await wait(500);
    const box = await mg.$eval('.jn-drawer', e => { const r = e.getBoundingClientRect(); return { x: Math.max(0, r.left - 56), y: 0, width: r.width + 56, height: r.bottom + 70 }; });
    await mg.screenshot({ path: path.join(OUT, 'game-invites.png'), clip: box }); console.log('shot game-invites');
    await mg.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
