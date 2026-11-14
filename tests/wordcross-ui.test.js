'use strict';
// Wordcross in a real browser: the New game sheet offers it, the lobby and starting the round, placing a word by
// tapping a rack tile then a square, placing one with the arrow keys and the Place button instead (the hands-free
// path), Play word scoring it, and Pass.
const { dropGames, suite, startApp, call, makeUsers, asUser, launch, openAs, until, wait } = require('./helpers');

(async () => {
  const t = suite('Wordcross UI');
  const S = await startApp({ accounts: true });
  let browser;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    browser = await launch('chrome');
    const goPlay = async (p, segName) => {
      await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('.wg-card, .wg-league, .kind-seg'); await wait(500);
      await p.evaluate(n => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes(n)).click(), segName); await wait(400);
    };

    // ---- the New game sheet offers Wordcross, with no round-length field (there is no clock) and lobby wording
    const first = await openAs(browser, S, users.sam);
    await goPlay(first, 'Games');
    await first.evaluate(() => [...document.querySelectorAll('button')].find(x => /New game/.test(x.textContent)).click()); await wait(500);
    await first.evaluate(() => [...document.querySelectorAll('.sheet .kind-seg button')].find(x => x.textContent === 'Wordcross').click()); await wait(300);
    t.ok(/tile-and-board word game for 2 to 4 people/.test(await first.innerText('.sheet p.muted')), 'choosing Wordcross shows its own blurb');
    t.ok(await first.$eval('.sheet input[type=number]', e => e.offsetParent === null), 'no round-length field for Wordcross');
    t.ok((await first.innerText('.sheet button[type=submit]')) === 'Create game', 'Wordcross opens a lobby, so the button says Create game, not Start game');
    await first.evaluate(() => [...document.querySelectorAll('.sheet button')].find(x => x.textContent === 'Cancel').click());
    await first.ctx.close();

    // ---- a game with fixed racks, so the words and the scores are known
    const g = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id] }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await call(S, '/api/game/wordcross/start', { id: g.id }, as('sam'));
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === g.id);
      game.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N'];
      game.players[users.priya.id].rack = ['S', 'N', 'N', 'N', 'N', 'N', 'N'];
      game.bag = Array(50).fill('E');
    });

    const open = async u => {
      const p = await openAs(browser, S, users[u], { viewport: { width: 430, height: 900 }, scale: 2 });
      await goPlay(p, 'Games');
      const idx = (await call(S, '/api/game/mine', undefined, as(u))).j.games.findIndex(x => x.id === g.id);
      await p.click(`.wg-card >> nth=${idx}`); await wait(400);
      return p;
    };
    const sam = await open('sam');
    await sam.waitForSelector('.gk .wc-cell', { timeout: 8000 });
    t.ok(/Wordcross/.test(await sam.innerText('.gk .tk-title')), 'the board opens on Wordcross by itself');
    t.ok((await sam.$$('.gk .wc-cell')).length === 225, 'a 15 x 15 board of squares');
    t.ok((await sam.$$eval('.wc-tile', e => e.map(x => x.querySelector('.bl').textContent).sort().join())) === 'A,C,N,N,N,N,T', "Sam's rack shows his 7 tiles");
    t.ok(/points/.test(await sam.innerText('.gk-standings')), 'the standings show points while the game is live, not only once it has ended: ' + await sam.innerText('.gk-standings'));

    // ---- the Rules button opens a sheet explaining how to play, what the buttons do, and what the tiles and colours mean
    await sam.click('.gk .tk-top button[aria-label*="Wordcross rules"]'); await wait(300);
    const rulesText = await sam.innerText('.sheet .wc-rules');
    t.ok(/Build words on a shared board/.test(rulesText), 'the Rules sheet opens with the how-to-play text');
    t.ok(/Play word/.test(rulesText) && /Exchange/.test(rulesText), 'the Rules sheet explains what the buttons do');
    t.ok(/triple word/.test(rulesText) && /blank/.test(rulesText), 'the Rules sheet explains the bonus squares and the blank tile');
    await sam.evaluate(() => [...document.querySelectorAll('.sheet button')].find(x => x.textContent === 'Close').click()); await wait(300);
    t.ok(!(await sam.$('.sheet')), 'Close dismisses the Rules sheet');

    // ---- tap a rack tile, then tap a square: places it, crossing the centre (row 8, column 8 to a sighted player)
    const cell = (p, r, c) => p.locator(`.wc-cell[data-wc-row="${r}"][data-wc-col="${c}"]`);
    const rackTile = (p, letter) => p.locator('.wc-tile').filter({ hasText: new RegExp('^' + letter, 'i') }).first();
    t.ok(await cell(sam, 0, 0).innerText() === 'TW', 'a triple-word square shows its abbreviation (TW) in the corner');
    t.ok(await cell(sam, 7, 7).innerText() === 'DW', 'the centre square shows DW: it is a double-word square too');
    t.ok(await cell(sam, 0, 3).innerText() === 'DL', 'a double-letter square shows DL');
    t.ok(await cell(sam, 1, 5).innerText() === 'TL', 'a triple-letter square shows TL');
    t.ok(await cell(sam, 0, 1).innerText() === '', 'a plain square shows no abbreviation');
    await rackTile(sam, 'C').click(); await wait(300);
    await cell(sam, 7, 6).click(); await wait(300);
    t.ok(await cell(sam, 7, 6).evaluate(e => e.classList.contains('pending')), 'tapping a held tile onto a square places it there, pending');

    // ---- tapping an empty square with no tile held marks it as chosen; tapping it again cancels the choice
    await cell(sam, 7, 10).click(); await wait(250);
    t.ok(await cell(sam, 7, 10).evaluate(e => e.classList.contains('picked')), 'tapping an empty square with nothing held marks it as chosen, waiting for a tile');
    await cell(sam, 7, 10).click(); await wait(250);
    t.ok(await cell(sam, 7, 10).evaluate(e => !e.classList.contains('picked')) && (await sam.$$eval('.wc-cell.pending', e => e.length)) === 1, 'tapping the same square again cancels the choice, placing nothing');

    // ---- it also works the other way round: tap the square first, then the tile in the rack second
    await cell(sam, 7, 7).click(); await wait(250);
    t.ok(await cell(sam, 7, 7).evaluate(e => e.classList.contains('picked')), 'the square chosen first is marked, awaiting a tile');
    await rackTile(sam, 'A').click(); await wait(300);
    t.ok(await cell(sam, 7, 7).evaluate(e => e.classList.contains('pending') && !e.classList.contains('picked')), 'tapping the tile second places it on the square chosen first');
    await rackTile(sam, 'T').click(); await wait(300);
    await cell(sam, 7, 8).click(); await wait(300);
    t.ok((await sam.$$eval('.wc-cell.pending', e => e.length)) === 3, 'three tiles are pending: C, A and T');

    // ---- taking a pending tile back: tap it again
    await cell(sam, 7, 8).click(); await wait(300);
    t.ok((await sam.$$eval('.wc-cell.pending', e => e.length)) === 2 && await rackTile(sam, 'T').isVisible(), 'tapping a pending tile again returns it to the rack');
    await rackTile(sam, 'T').click(); await wait(300);
    await cell(sam, 7, 8).click(); await wait(300);

    // ---- Play word: sends CAT, scores it (doubled by the centre square)
    await sam.click('[data-act=playword]'); await wait(600);
    t.ok(await until(async () => /CAT/.test(await sam.innerText('.gk-msg'))), 'Play word sends the move and says what it scored: ' + await sam.innerText('.gk-msg'));
    t.ok((await sam.$$eval('.wc-cell.filled', e => e.length)) === 3, 'the three tiles are now locked in on the board');
    t.ok(await cell(sam, 7, 7).innerText() === 'A', 'a tile covering a bonus square hides its abbreviation (the centre square under the A shows just the letter)');

    // ---- the hands-free path: Priya moves the cursor with the arrows and places a tile with one button, no tapping a square directly
    const priya = await open('priya');
    await priya.waitForSelector('.gk .wc-cell');
    t.ok(/Your turn/.test(await priya.innerText('.gk-msg')), "it is Priya's turn on her own screen");
    await rackTile(priya, 'S').click(); await wait(300);
    // the cursor starts on the centre square (7,7); move to (7,9), just past Sam's T, and place S there to make CATS
    await priya.click('[data-act=right]'); await wait(250); await priya.click('[data-act=right]'); await wait(250);
    t.ok(await cell(priya, 7, 9).evaluate(e => e.classList.contains('cursor')), 'the highlighted square followed the two presses of the right arrow');
    await priya.click('[data-act=place]'); await wait(300);
    t.ok(await cell(priya, 7, 9).evaluate(e => e.classList.contains('pending')), 'the Place button put the held tile on the highlighted square, no tap on the board itself');
    await priya.click('[data-act=playword]'); await wait(600);
    t.ok(await until(async () => /CATS/.test(await priya.innerText('.gk-msg'))), 'CATS is accepted from the arrow keys and Place: ' + await priya.innerText('.gk-msg'));

    // ---- passing: Sam gives up his turn without playing
    await until(async () => /Your turn/.test(await sam.innerText('.gk-msg')));
    t.ok(await sam.$eval('[data-act=pass]', e => !e.disabled), "Pass is available on Sam's turn");
    await sam.click('[data-act=pass]'); await wait(500);
    t.ok(await until(async () => /Waiting for/.test(await sam.innerText('.gk-msg'))), 'passing hands the turn on without placing anything');

    // ---- on a wide screen (a PC or laptop) the rack and controls sit beside the board, not underneath it
    await sam.setViewportSize({ width: 1280, height: 900 }); await wait(400);
    t.ok((await sam.$eval('.gk .tk-main', e => getComputedStyle(e).flexDirection)) === 'row', 'the board and the keys sit side by side on a wide screen');
    const gridBox = await sam.$eval('.gk .gk-grid', e => e.getBoundingClientRect());
    const keysBox = await sam.$eval('.gk .tk-boardwrap', e => e.getBoundingClientRect());
    const mainBox = await sam.$eval('.gk .tk-main', e => e.getBoundingClientRect());
    t.ok(keysBox.x >= gridBox.x + gridBox.width - 2, `the keys sit to the right of the board grid, not below it (grid right edge ${gridBox.x + gridBox.width}, keys left edge ${keysBox.x})`);
    t.ok(keysBox.right >= mainBox.right - 5, `the keys grow to fill the space beside the board, not stop at a fixed maximum (keys right edge ${keysBox.right}, available right edge ${mainBox.right})`);
    await sam.setViewportSize({ width: 430, height: 900 }); await wait(400);
    t.ok((await sam.$eval('.gk .tk-main', e => getComputedStyle(e).flexDirection)) === 'column', 'back on a narrow screen the keys go back underneath the board');

    // ---- the League page has a Wordcross switch and does not crash on its very different scoring shape
    await dropGames(S, users.sam); await dropGames(S, users.priya);   // sam and priya are still "in" the live game above; a person is in one game at a time
    const g2 = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id] }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g2.id }, as('priya'));
    await call(S, '/api/game/wordcross/start', { id: g2.id }, as('sam'));
    await call(S, '/api/game/wordcross/pass', { id: g2.id }, as('sam'));
    await call(S, '/api/game/wordcross/pass', { id: g2.id }, as('priya'));   // a full round of passes ends it, so there is a finished round to show in the league
    const league = await openAs(browser, S, users.sam);
    await league.click('.tabs button[aria-label="Play"]'); await wait(900);
    await league.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('League')).click()); await wait(400);
    await league.evaluate(() => [...document.querySelectorAll('.kind-seg button')].find(x => x.textContent === 'Wordcross').click()); await wait(400);
    t.ok(/How the Wordcross league is scored/.test(await league.innerText('.wg-score')), 'the League page has a Wordcross league, with its own scoring panel');
    t.ok((await league.$$eval('.wg-league th', e => e.map(x => x.textContent))).includes('Avg points'), 'the table has an "Avg points" column, not a blank or the wrong one');
    t.ok(league.errs.length === 0, 'no page errors on the League page: ' + league.errs.join(' | '));
    await league.ctx.close();

    t.ok(sam.errs.length === 0 && priya.errs.length === 0, 'no page errors: ' + [...sam.errs, ...priya.errs].join(' | '));
    await sam.ctx.close(); await priya.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { if (browser) await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
