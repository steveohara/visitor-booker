'use strict';
// Takes the Help screenshots for Wordcross: wordcross-lobby, wordcross-board, wordcross-rules, wordcross-blank, wordcross-new-game, wordcross-turn-limit, wordcross-turn-clock,
// wordcross-lucky-dip (a bought suggestion on the board)
//   node tests/screenshots/wordcross.js                     writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/wordcross.js      writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app: a ward called Rowan Ward, and Sam and Priya.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, dropGames, launch, openAs, wait, openNewGame } = require('../helpers');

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
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...as('sam') });

    // ---- the lobby, waiting for Priya to join
    const g = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id] }, as('sam'))).j;
    const lobby = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goGames(lobby);
    await openCard(lobby, 'Your Wordcross'); await wait(600);
    await shot(lobby, 'wordcross-lobby', { clip: { x: 0, y: 0, width: 430, height: 560 } });
    await lobby.ctx.close();

    // a board a few moves in, with a word part-built in Sam's hand, so the pictures show pending tiles as well as placed ones
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await call(S, '/api/game/wordcross/start', { id: g.id }, as('sam'));
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === g.id);
      game.players[users.sam.id].rack = ['V', 'I', 'S', 'I', 'T', 'O', 'R'];
      game.players[users.priya.id].rack = ['N', 'U', 'R', 'S', 'E', 'D', 'A'];
      game.bag = Array(40).fill('E');
    });
    await call(S, '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 5, letter: 'V' }, { row: 7, col: 6, letter: 'I' }, { row: 7, col: 7, letter: 'S' }, { row: 7, col: 8, letter: 'I' }, { row: 7, col: 9, letter: 'T' }] }, as('sam'));
    await S.patchDb(d => { const game = d.games.find(x => x.id === g.id); game.players[users.priya.id].rack = ['N', 'U', 'R', 'S', 'E', 'D', '?']; game.players[users.priya.id].points = 32; });   // one blank tile in the hand, for the blank pictures; and enough points for a lucky dip

    const board = await openAs(browser, S, users.priya, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goGames(board);
    await openCard(board, 'Sam.*Wordcross|Wordcross'); await wait(800);
    await board.waitForSelector('.gk .wc-cell');
    // hold the N and place it below the I at (7,6), making NI... then leave it pending so the picture shows a tile not yet played
    await board.locator('.wc-tile').filter({ hasText: /^N/i }).first().click(); await wait(300);
    await board.locator('.wc-cell[data-wc-row="8"][data-wc-col="6"]').click(); await wait(300);
    await board.mouse.move(215, 50); await wait(300);
    await shot(board, 'wordcross-board');
    // ---- the Rules sheet: the full how-to-play, the buttons, the tiles and the colours
    await board.click('.gk .tk-top button[aria-label*="Wordcross rules"]'); await wait(400);
    await board.locator('.sheet').screenshot({ path: path.join(OUT, 'wordcross-rules.png') }); console.log('shot wordcross-rules');
    await board.evaluate(() => [...document.querySelectorAll('.sheet button')].find(x => x.textContent === 'Close').click()); await wait(500);
    // ---- the blank tile: hold it, tap a square, and the mini alphabet board opens (wait out its short quiet moment first)
    await board.click('[data-act=clear]'); await wait(300);
    await board.locator('.wc-tile').filter({ hasText: /blank/ }).first().click(); await wait(300);
    await board.locator('.wc-cell[data-wc-row="6"][data-wc-col="7"]').click(); await wait(1000);
    await board.mouse.move(215, 50); await wait(300);
    await shot(board, 'wordcross-blank');
    // ---- the lucky dip: bought (the button asks twice, which the test of it covers), and its move shown on the board in dashed green
    await board.click('[data-act=cancelblank]'); await wait(300);
    await call(S, '/api/game/wordcross/luckydip', { id: g.id }, as('priya'));
    await board.waitForSelector('.wc-cell.dip', { timeout: 10000 }); await wait(600);
    await board.mouse.move(215, 50); await wait(300);
    await shot(board, 'wordcross-lucky-dip');
    await board.ctx.close();

    // ---- a game with a time limit: the clock in the board's top bar, with a minute or so left (the time is set in the data, so it is about the same each time)
    await dropGames(S, users.sam); await dropGames(S, users.priya);
    const g2 = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id], turnSeconds: 120 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g2.id }, as('priya'));
    await call(S, '/api/game/wordcross/start', { id: g2.id }, as('sam'));
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === g2.id);
      game.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N'];
      game.players[users.priya.id].rack = ['S', 'N', 'N', 'N', 'N', 'N', 'N'];
      game.bag = Array(50).fill('E');
      game.turnDeadline = Date.now() + 80_000;   // so the chip shows about a minute and a quarter when the picture is taken
    });
    const clock = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goGames(clock);
    await openCard(clock, 'Your Wordcross'); await wait(500);
    if (!(await clock.$('.gk .wc-cell'))) await clock.click('button:has-text("Open the board")');
    await clock.waitForSelector('.gk .wc-cell'); await wait(600);
    await clock.mouse.move(215, 300); await wait(300);
    await shot(clock, 'wordcross-turn-clock', { clip: { x: 0, y: 0, width: 430, height: 250 } });
    await clock.ctx.close();

    // ---- the New game sheet with Wordcross chosen
    const sheet = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await sheet.click('.tabs button[aria-label="Play"]'); await wait(900);
    await openNewGame(sheet, 'Wordcross');   // the sheet makes the game picked on the Play page
    await sheet.evaluate(() => { const b = [...document.querySelectorAll('.sheet label.check')].find(x => /Priya/.test(x.textContent)); if (b && !b.querySelector('input').checked) b.querySelector('input').click(); });
    await sheet.locator('.sheet').screenshot({ path: path.join(OUT, 'wordcross-new-game.png') }); console.log('shot wordcross-new-game');
    // ---- and with the time limit switched on, and two minutes chosen
    await sheet.locator('.sheet label.switch', { hasText: 'Limit the time for each turn' }).locator('input').check(); await wait(200);
    await sheet.locator('.sheet .wc-turn-seg button[aria-label="2 minutes"]').click(); await wait(300);
    await sheet.locator('.sheet').screenshot({ path: path.join(OUT, 'wordcross-turn-limit.png') }); console.log('shot wordcross-turn-limit');
    await sheet.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
