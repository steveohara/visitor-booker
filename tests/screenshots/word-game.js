'use strict';
// Takes the Help screenshots for the plain word game: game-screen, game-board, game-board-newgame, game-finished, and the cup shown
// when a round ends: game-winner (Sam) and game-loser (Priya, who came 2nd).
// (game-board-menu is taken by tests/screenshots/gestures.js, and the game picker/league shots by tests/screenshots/games.js.)
//   node tests/screenshots/word-game.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/word-game.js     writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app: a ward called Rowan Ward, and Sam, Priya and Tom.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, dropGames, launch, openAs, wait, until, closeCup } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const shot = async (page, name, opts = {}) => { await page.screenshot({ path: path.join(OUT, name + '.png'), ...opts }); console.log('shot', name); };
const goGames = async page => {
  await page.click('.tabs button[aria-label="Play"]'); await wait(900);
  await page.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
};
const openCard = (page, re) => page.evaluate(src => [...document.querySelectorAll('.wg-card')].find(c => new RegExp(src).test(c.innerText)).click(), re);

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]);
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...as('sam') });

    // ---- game-board, game-board-newgame: Sam and Priya playing against each other, Tom invited but never joins.
    // "End the round as soon as someone finishes it" is ticked (the default), so Sam solving it ends the round for
    // everyone at once -- the thing the board itself now shows, without closing it.
    let g = (await call(S, '/api/game/create', { invited: [users.priya.id, users.tom.id], minutes: 60, raceToFinish: true }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });
    await call(S, '/api/game/guess', { id: g.id, word: 'slate' }, as('sam'));
    await call(S, '/api/game/guess', { id: g.id, word: 'trace' }, as('sam'));
    await call(S, '/api/game/guess', { id: g.id, word: 'horse' }, as('priya'));

    const tablet = await openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1.5 });
    await goGames(tablet);
    await openCard(tablet, 'Your game');
    await tablet.waitForSelector('.gk .tk-key.letter'); await wait(600);
    await tablet.mouse.move(1180, 820); await wait(300);
    await shot(tablet, 'game-board');

    // Priya is watching on her phone, still playing, when Sam solves it
    const priyaPhone = await openAs(browser, S, users.priya, { viewport: { width: 430, height: 900 }, scale: 2, path: '/play/game/' + g.id });
    await priyaPhone.waitForSelector('.gk .tk-key.letter'); await wait(600);
    await call(S, '/api/game/guess', { id: g.id, word: 'crane' }, as('sam'));   // Sam solves it: the round ends there and then
    await until(() => tablet.evaluate(() => /won the round|solved it first/.test(document.querySelector('.gk-result')?.textContent || '')), 8000);
    await tablet.waitForSelector('.cup-scrim .cup-go'); await priyaPhone.waitForSelector('.cup-scrim .cup-go');
    await wait(2200);   // the cup has finished zooming out and its words are in
    await tablet.mouse.move(1180, 820); await priyaPhone.mouse.move(430, 900);
    await shot(tablet, 'game-winner');
    await shot(priyaPhone, 'game-loser');
    await closeCup(tablet); await closeCup(priyaPhone);
    await wait(500);
    await shot(tablet, 'game-board-newgame');
    await priyaPhone.ctx.close();
    await tablet.ctx.close();

    // ---- game-screen: the device keyboard, mid-round, on a phone
    await dropGames(S, users.sam); await dropGames(S, users.priya); await dropGames(S, users.tom);
    g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 60 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'house'; });
    await call(S, '/api/game/guess', { id: g.id, word: 'slate' }, as('sam'));

    const phone = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2, init: () => localStorage.setItem('vgameboard', 'off') });
    await goGames(phone);
    await openCard(phone, 'Your game');
    await phone.waitForSelector('.wg-input'); await wait(400);
    await shot(phone, 'game-screen', { clip: { x: 0, y: 0, width: 430, height: 1000 } });
    await phone.ctx.close();

    // ---- game-finished: finished your own round (solved it) but still waiting for the round to end, because
    // someone invited (Tom) has not joined yet and "race to finish" is off, so the round stays open for him.
    await dropGames(S, users.sam); await dropGames(S, users.priya);
    g = (await call(S, '/api/game/create', { invited: [users.tom.id], minutes: 60, raceToFinish: false }, as('sam'))).j;
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'house'; });
    await call(S, '/api/game/guess', { id: g.id, word: 'slate' }, as('sam'));
    await call(S, '/api/game/guess', { id: g.id, word: 'house' }, as('sam'));

    const res = await openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1.5, init: () => localStorage.setItem('vgameboard', 'off') });
    await goGames(res);
    await openCard(res, 'Your game');
    await res.waitForSelector('.wg-game'); await wait(500);
    await shot(res, 'game-finished', { clip: { x: 0, y: 0, width: 1180, height: 420 } });
    await res.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
