'use strict';
// Wordcross in a real browser: the New game sheet offers it, the lobby and starting the round, placing a word by
// tapping a rack tile then a square, placing one with the arrow keys and the Place button instead (the hands-free
// path), Play word scoring it, and Pass.
const { dropGames, suite, startApp, call, makeUsers, asUser, launch, openAs, until, wait, openNewGame } = require('./helpers');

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
    await openNewGame(first, 'Wordcross');
    t.ok(/Wordcross/.test(await first.innerText('.sheet h3')) && await first.$('.sheet .kind-seg') === null, 'the sheet is for the game picked on the Play page and says so, with no chooser of its own');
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
    const latest = p => p.$$eval('.wc-cell.latest', e => e.map(x => x.dataset.wcRow + ',' + x.dataset.wcCol).sort().join(' '));
    t.ok(await latest(sam) === '7,6 7,7 7,8', 'the three tiles just laid are outlined as the latest word, on the screen of the person who laid them too: ' + await latest(sam));
    t.ok(await sam.$eval('.gk-msg', e => !e.classList.contains('wc-mine')) && await sam.$eval('.gk .tk-chip[role=timer]', e => !e.classList.contains('wc-mine')) && await sam.$eval('.gk', e => !e.classList.contains('wc-myturn')), 'once his turn is over the banner, the filled chip and the frame are gone');

    // ---- the hands-free path: Priya moves the cursor with the arrows and places a tile with one button, no tapping a square directly
    const priya = await open('priya');
    await priya.waitForSelector('.gk .wc-cell');
    t.ok(/Your turn/.test(await priya.innerText('.gk-msg')), "it is Priya's turn on her own screen");
    // ---- it is easy to see that it is your turn, and what the last player laid
    t.ok(await priya.$eval('.gk-msg', e => e.classList.contains('wc-mine') && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(getComputedStyle(e).fontSize) >= 17), 'on her turn the message line is a solid banner in a large type size (17 px or more on a phone, where the board needs the room)');
    t.ok(await priya.$eval('.gk .tk-chip[role=timer]', e => e.classList.contains('wc-mine') && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)') && await priya.$eval('.gk', e => e.classList.contains('wc-myturn')) && await priya.$eval('.gk-grid.wc', e => getComputedStyle(e).borderTopWidth === '3px'), 'the chip is filled in and the board is framed');
    t.ok(await latest(priya) === '7,6 7,7 7,8', "Sam's three tiles are outlined on Priya's board: " + await latest(priya));
    t.ok(await cell(priya, 7, 7).evaluate(e => getComputedStyle(e).borderTopWidth === '3px' && /laid by Sam Okafor on the last turn, outlined in orange/.test(e.getAttribute('aria-label'))), 'the outline is a border, and the square says in words who laid it');
    t.ok(/Sam Okafor played CAT\. Their tiles are outlined in orange on the board\./.test(await priya.innerText('.gk-msg')), 'the banner says who played what, so the outline is not the only clue: ' + await priya.innerText('.gk-msg'));
    await rackTile(priya, 'S').click(); await wait(300);
    // the cursor starts on the centre square (7,7); move to (7,9), just past Sam's T, and place S there to make CATS
    await priya.click('[data-act=right]'); await wait(250); await priya.click('[data-act=right]'); await wait(250);
    t.ok(await cell(priya, 7, 9).evaluate(e => e.classList.contains('cursor')), 'the highlighted square followed the two presses of the right arrow');
    await priya.click('[data-act=place]'); await wait(300);
    t.ok(await cell(priya, 7, 9).evaluate(e => e.classList.contains('pending')), 'the Place button put the held tile on the highlighted square, no tap on the board itself');
    await priya.click('[data-act=playword]'); await wait(600);
    t.ok(await until(async () => /CATS/.test(await priya.innerText('.gk-msg'))), 'CATS is accepted from the arrow keys and Place: ' + await priya.innerText('.gk-msg'));

    // ---- the outline moves on to the new word, on both screens, and Sam is now the one told it is his turn
    t.ok(await latest(priya) === '7,9', 'on Priya\'s own screen only the S she just laid is outlined now: ' + await latest(priya));
    t.ok(await until(async () => await latest(sam) === '7,9', 12000), "on Sam's screen the outline has moved to Priya's S too: " + await latest(sam));
    t.ok(await until(async () => await sam.$eval('.gk-msg', e => e.classList.contains('wc-mine')), 8000) && /Priya Nair played CATS/.test(await sam.innerText('.gk-msg')), 'and Sam gets the your-turn banner, naming her word');

    // ---- every move is read out loud, not just your own: Sam hears Priya's word with her name and score, in the next poll
    const said = p => p.evaluate(() => window.__said.slice());
    t.ok(await until(async () => (await said(sam)).some(x => /^Priya Nair played CATS, 6 points\. Priya Nair now has 6 points\.$/.test(x)), 12000), "Sam's device reads out Priya's move with her name, the word, the points and her total: " + JSON.stringify(await said(sam)));
    t.ok((await said(priya)).filter(x => /CATS/.test(x)).length === 1 && !(await said(priya)).some(x => /Priya Nair played/.test(x)), "Priya's own move is read out once, as she makes it, and not again as someone else's");
    t.ok((await said(sam)).filter(x => /^CAT, 10 points/.test(x)).length === 1 && !(await said(sam)).some(x => /Sam Okafor played/.test(x)), "Sam's own word was read out once as he played it, and is not read out again when it comes back in the poll");
    await wait(3200);
    t.ok(!(await said(priya)).some(x => /Sam Okafor played/.test(x)), 'a game opened after a move was made does not read out that old move');

    // ---- passing: Sam gives up his turn without playing
    await until(async () => /Your turn/.test(await sam.innerText('.gk-msg')));
    t.ok(await sam.$eval('[data-act=pass]', e => !e.disabled), "Pass is available on Sam's turn");
    await sam.click('[data-act=pass]'); await wait(500);
    t.ok(await until(async () => /Waiting for/.test(await sam.innerText('.gk-msg'))), 'passing hands the turn on without placing anything');
    t.ok(await until(async () => (await said(priya)).some(x => x === 'Sam Okafor passed.'), 12000), "a pass is read out to the other player too: " + JSON.stringify(await said(priya)));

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

    // ---- the blank tile: placing it opens a mini alphabet board on the board itself (never a sheet hidden behind it), and the chosen letter scores nothing
    t.ok(sam.errs.length === 0 && priya.errs.length === 0, 'no page errors: ' + [...sam.errs, ...priya.errs].join(' | '));
    await sam.ctx.close(); await priya.ctx.close();
    await dropGames(S, users.sam); await dropGames(S, users.priya);   // sam and priya are still "in" the live game above; a person is in one game at a time
    const gb = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id] }, as('sam'))).j;
    await call(S, '/api/game/join', { id: gb.id }, as('priya'));
    await call(S, '/api/game/wordcross/start', { id: gb.id }, as('sam'));
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === gb.id);
      game.players[users.sam.id].rack = ['C', '?', 'T', '?', 'N', 'N', 'N'];
      game.players[users.priya.id].rack = ['N', 'N', 'N', 'N', 'N', 'N', 'N'];
      game.bag = Array(50).fill('E');
    });
    const blankPage = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goPlay(blankPage, 'Games');
    await blankPage.click('.wg-card >> nth=0'); await blankPage.waitForSelector('.gk .wc-cell', { timeout: 8000 });
    const blankTiles = () => blankPage.locator('.wc-tile').filter({ hasText: /blank/ });
    t.ok((await blankTiles().count()) === 2, "Sam's rack shows his two blank tiles");
    await blankTiles().first().click(); await wait(250);
    await cell(blankPage, 7, 7).click(); await wait(250);
    t.ok(await blankPage.$('.sheet') === null, 'placing a blank does not open a sheet (one would sit behind the full-screen board, out of reach)');
    t.ok((await blankPage.$$('.gk .tk-row.wc-pick .tk-key[data-ch]')).length === 26, 'placing a blank opens a mini alphabet board of all 26 letters');
    t.ok((await blankPage.$$('.wc-tile')).length === 0, 'the rack gives way to the alphabet board while the letter is chosen');
    t.ok(/Choose the letter for the blank tile on row 8, column 8/.test(await blankPage.innerText('.gk-msg')), 'the message says which square the blank is going on: ' + await blankPage.innerText('.gk-msg'));
    t.ok(await cell(blankPage, 7, 7).evaluate(e => e.classList.contains('picked') && !e.classList.contains('pending')), 'the target square is marked, and nothing is placed yet');
    const inView = await blankPage.$$eval('.gk .tk-row.wc-pick .tk-key[data-ch], [data-act=cancelblank]', ks => ks.every(k => { const b = k.getBoundingClientRect(); return b.width >= 36 && b.height >= 36 && b.top >= 0 && b.bottom <= innerHeight; }));
    t.ok(inView, 'every letter key and Cancel is on screen and at least 36 px each way on a phone');

    // a press in the first moment is ignored: a dwell that was still resting on the blank or the square must not choose a letter
    await blankPage.evaluate(() => document.querySelector('.tk-row.wc-pick [data-ch="q"]').click()); await wait(150);
    t.ok((await blankPage.$$('.gk .tk-row.wc-pick')).length > 0 && (await blankPage.$$eval('.wc-cell.pending', e => e.length)) === 0, 'a press in the first instant is ignored, so a resting dwell cannot pick a letter by accident');

    // Cancel keeps the blank in hand
    await wait(800);
    await blankPage.click('[data-act=cancelblank]'); await wait(300);
    t.ok((await blankTiles().count()) === 2 && (await blankPage.$$eval('.wc-cell.pending', e => e.length)) === 0, 'Cancel puts the rack back with the blank still there and nothing placed');
    t.ok(await blankTiles().first().evaluate(e => e.classList.contains('sel')), 'the blank is still held, ready for another square');

    // the keyboard: a letter key picks, Escape cancels
    await cell(blankPage, 7, 7).click(); await wait(800);
    await blankPage.keyboard.press('Escape'); await wait(250);
    t.ok((await blankPage.$$('.wc-tile')).length === 7 && (await blankPage.$$eval('.wc-cell.pending', e => e.length)) === 0, 'Escape cancels the choice');
    await cell(blankPage, 7, 7).click(); await wait(800);
    await blankPage.keyboard.press('a'); await wait(300);
    t.ok(await cell(blankPage, 7, 7).evaluate(e => e.classList.contains('pending') && e.classList.contains('blank')) && (await cell(blankPage, 7, 7).innerText()) === 'A', 'typing A makes the blank an A on that square, shown as a blank tile');
    t.ok((await blankPage.$$('.wc-tile')).length === 6 && (await blankTiles().count()) === 1, 'the rack comes back with one tile fewer, and the other blank still in it');
    t.ok(await cell(blankPage, 7, 7).evaluate(e => e.getAttribute('aria-label').includes('blank tile')), 'a screen reader is told it is a blank tile');

    // tapping a letter key (the other, ordinary path) with the second blank, then playing the word
    await blankTiles().first().click(); await wait(250);
    await cell(blankPage, 7, 9).click(); await wait(800);
    await cell(blankPage, 7, 8).click(); await wait(250);   // tapping another empty square moves the blank there instead
    t.ok(/row 8, column 9/.test(await blankPage.innerText('.gk-msg')), 'the message follows the blank to its new square: ' + await blankPage.innerText('.gk-msg'));
    await blankPage.click('.tk-row.wc-pick [data-ch="t"]'); await wait(300);
    t.ok(await cell(blankPage, 7, 8).evaluate(e => e.classList.contains('pending') && e.classList.contains('blank')) && (await cell(blankPage, 7, 9).innerText()) === '', 'tapping another empty square while choosing moves the blank there, and tapping a letter key places it');
    await rackTile(blankPage, 'C').click(); await wait(250);
    await cell(blankPage, 7, 6).click(); await wait(300);
    t.ok((await blankPage.$$eval('.wc-cell.pending', e => e.length)) === 3, 'C, the blank A and the blank T are pending');
    await blankPage.click('[data-act=playword]');
    t.ok(await until(async () => /CAT for 6 points/.test(await blankPage.innerText('.gk-msg'))), 'C (3) with two blanks (0 each), doubled by the centre square, is CAT for 6 points: ' + await blankPage.innerText('.gk-msg'));
    t.ok(await cell(blankPage, 7, 7).evaluate(e => e.classList.contains('filled') && e.classList.contains('blank')), 'a blank stays marked as a blank once it is locked in');
    t.ok(blankPage.errs.length === 0, 'no page errors with the blank tile: ' + blankPage.errs.join(' | '));
    await blankPage.ctx.close();

    // ---- pinch to zoom: two fingers on the board resize its squares (the page itself never zooms), one finger still taps
    const pinchPage = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2, touch: true });
    await goPlay(pinchPage, 'Games');
    await pinchPage.click('.wg-card >> nth=0'); await pinchPage.waitForSelector('.gk .wc-cell', { timeout: 8000 }); await wait(500);
    const cdp = await pinchPage.context().newCDPSession(pinchPage);
    const finger = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
    const pinch = async (from, to) => {   // two fingers on a horizontal line through the board, `from` px apart moving to `to` px apart
      const cx = 215, cy = 270, steps = 8;
      await finger('touchStart', [[cx - from / 2, cy], [cx + from / 2, cy]]);
      for (let i = 1; i <= steps; i++) { const d = from + (to - from) * i / steps; await finger('touchMove', [[cx - d / 2, cy], [cx + d / 2, cy]]); await wait(16); }
      await finger('touchEnd', []); await wait(500);
    };
    const cellW = () => cell(pinchPage, 3, 3).evaluate(e => e.getBoundingClientRect().width);
    const w0 = await cellW();
    await pinch(80, 200);
    const w1 = await cellW();
    t.ok(w1 > w0 * 1.8 && w1 < w0 * 3.2, `spreading two fingers over the board zooms it in (square ${w0.toFixed(1)}px to ${w1.toFixed(1)}px)`);
    t.ok(await pinchPage.evaluate(() => (visualViewport ? visualViewport.scale : 1) === 1), 'the page itself did not zoom, only the board');
    t.ok(await pinchPage.$eval('.gk .tk-top', e => e.getBoundingClientRect().width <= 431), 'the header and keys keep their size while the board is zoomed');
    await pinch(300, 40);
    const w2 = await cellW();
    t.ok(w2 < w1 * 0.5 && w2 >= w0 * 0.49, `pinching in zooms back out, and stops at half size (${w2.toFixed(1)}px)`);
    await pinch(40, 700);
    const w3 = await cellW();
    t.ok(w3 <= w0 * 3.02 && w3 > w0 * 2.5, `zooming in stops at three times the size (${w3.toFixed(1)}px)`);
    await pinch(300, 80); await pinch(300, 200);   // back to roughly normal
    const tapAt = await cell(pinchPage, 3, 3).evaluate(e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
    await pinchPage.touchscreen.tap(tapAt[0], tapAt[1]); await wait(300);
    t.ok(await cell(pinchPage, 3, 3).evaluate(e => e.classList.contains('cursor')), 'a one-finger tap on a square still works after zooming');
    t.ok(pinchPage.errs.length === 0, 'no page errors while pinching: ' + pinchPage.errs.join(' | '));
    await pinchPage.ctx.close();

    // ---- Shuffle: mixes the rack on this device only, works when it is not your turn, keeps the same tiles, and the order survives a redraw
    await S.patchDb(d => { d.games.find(x => x.id === gb.id).players[users.sam.id].rack = ['A', 'B', 'C', 'D', 'E', 'F', 'G']; });
    const shufflePage = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goPlay(shufflePage, 'Games');
    await shufflePage.click('.wg-card >> nth=0'); await shufflePage.waitForSelector('.gk .wc-cell', { timeout: 8000 }); await wait(600);
    const order = () => shufflePage.$$eval('.wc-tile .bl', e => e.map(x => x.textContent).join(''));
    t.ok(await order() === 'ABCDEFG', "the rack starts in the order the server dealt it: " + await order());
    t.ok(await shufflePage.$eval('[data-act=playword]', e => e.disabled) && await shufflePage.$eval('.wc-tile', e => e.classList.contains('idle') && !e.disabled), "it is not Sam's turn (his tiles are shown as waiting, but can still be dragged)");
    t.ok(await shufflePage.$eval('[data-act=shuffle]', e => !e.disabled), 'Shuffle is still available when it is not your turn, so you can plan ahead');
    t.ok((await shufflePage.$$eval('.tk-row.main [data-act]', e => e.length)) === 5 && await shufflePage.$eval('[data-act=shuffle]', e => /Shuffle/.test(e.textContent)), 'the controls row has the Shuffle button');
    await shufflePage.click('[data-act=shuffle]'); await wait(300);
    const shuffled = await order();
    t.ok(shuffled !== 'ABCDEFG' && [...shuffled].sort().join('') === 'ABCDEFG', 'Shuffle puts the same seven tiles in a different order: ' + shuffled);
    t.ok(await shufflePage.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-act') === 'shuffle'), 'the Shuffle button keeps the keyboard focus, so it can be pressed again');
    await shufflePage.click('.wc-cell[data-wc-row="3"][data-wc-col="3"]'); await wait(300);   // any redraw of the rack
    t.ok(await order() === shuffled, 'the new order stays through a redraw');
    await shufflePage.click('[data-act=shuffle]'); await wait(300);
    t.ok(await order() !== shuffled, 'pressing Shuffle again gives yet another order');

    // dragging a tile along the rack, out of turn: press it, move it past its neighbours and let go
    const tileBox = i => shufflePage.locator('.wc-tile').nth(i).boundingBox();
    const drag = async (from, to, { toEdge } = {}) => {
      const a = await tileBox(from), b = await tileBox(to);
      await shufflePage.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await shufflePage.mouse.down();
      await shufflePage.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2, { steps: 4 });
      const tx = toEdge === 'end' ? b.x + b.width - 4 : toEdge === 'start' ? b.x + 4 : b.x + b.width / 2 + (to > from ? 8 : -8);
      await shufflePage.mouse.move(tx, b.y + b.height / 2, { steps: 10 });
      return async () => { await shufflePage.mouse.up(); await wait(300); };
    };
    let start = await order();
    let drop = await drag(0, 3);
    t.ok(await shufflePage.$eval('.wc-tile.dragging', e => /translate/.test(e.style.transform)) && await shufflePage.$$eval('.wc-tile.drop-before, .wc-tile.drop-after', e => e.length) === 1, 'while a tile is being dragged it follows the pointer and a bar shows where it will land');
    await drop();
    t.ok(await order() === start.slice(1, 4) + start[0] + start.slice(4), `dragging the first tile to just after the fourth moves it there and the others close up (${start} became ${await order()})`);
    t.ok((await shufflePage.$$('.wc-tile.dragging')).length === 0 && (await shufflePage.$$eval('.wc-cell.pending', e => e.length)) === 0, 'the drag leaves nothing held or placed, and it is still not Sam\'s turn');
    start = await order();
    drop = await drag(6, 0, { toEdge: 'start' }); await drop();
    t.ok(await order() === start[6] + start.slice(0, 6), `a tile can be dragged to the very front (${start} became ${await order()})`);
    start = await order();
    drop = await drag(0, 6, { toEdge: 'end' }); await drop();
    t.ok(await order() === start.slice(1) + start[0], `and to the very end (${start} became ${await order()})`);
    t.ok(await shufflePage.$eval('[data-act=shuffle]', e => !e.disabled), 'Shuffle is still there after dragging');
    start = await order();
    await shufflePage.locator('.wc-tile').nth(2).click(); await wait(250);
    t.ok(await order() === start && (await shufflePage.$$('.wc-tile.sel')).length === 0, 'a plain tap on a tile out of turn does nothing');
    await shufflePage.click('.wc-cell[data-wc-row="3"][data-wc-col="3"]'); await wait(300);   // any redraw of the rack
    t.ok(await order() === start, 'the dragged order stays through a redraw');
    const mine = (await call(S, '/api/game/state?id=' + gb.id, undefined, as('sam'))).j.players[users.sam.id].rack.join('');
    t.ok(mine === 'ABCDEFG', 'the server still has the rack in its own order: shuffling is only on this device');

    // it is Sam's turn: the first tile in the shuffled row is the one that lands on the square, and the rest keep their order
    await S.patchDb(d => { const game = d.games.find(x => x.id === gb.id); game.turn = game.turnOrder.indexOf(users.sam.id); });
    t.ok(await until(async () => !(await shufflePage.$eval('.wc-tile', e => e.classList.contains('idle'))), 15000), "the tiles switch on when it becomes Sam's turn");
    let before = await order();
    {   // dragging in turn reorders too, and does not count as a tap that picks the tile up
      const a = await tileBox(0), b = await tileBox(2);
      await shufflePage.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await shufflePage.mouse.down();
      await shufflePage.mouse.move(b.x + b.width / 2 + 8, b.y + b.height / 2, { steps: 10 }); await shufflePage.mouse.up(); await wait(400);
      t.ok(await order() === before.slice(1, 3) + before[0] + before.slice(3) && (await shufflePage.$$('.wc-tile.sel')).length === 0, `in turn, a drag reorders the rack and does not also hold the tile (${before} became ${await order()})`);
      before = await order();
    }
    await shufflePage.locator('.wc-tile').nth(2).click(); await wait(250);
    await cell(shufflePage, 3, 3).click(); await wait(300);
    t.ok(await cell(shufflePage, 3, 3).innerText() === before[2], `the third tile in the row (${before[2]}) is the one placed on the square`);
    t.ok(await order() === before.slice(0, 2) + before.slice(3), 'the other six tiles keep their places in the row');
    await shufflePage.click('[data-act=shuffle]'); await wait(300);
    t.ok([...await order()].sort().join('') === [...before].filter(l => l !== before[2]).sort().join('') && (await cell(shufflePage, 3, 3).innerText()) === before[2], 'shuffling with a tile already placed mixes only the six left in the rack, and leaves the placed tile where it is');
    // when tiles are swapped for new ones, the tiles that stay keep their arrangement and the new one goes on the end
    const arranged = await order(), gone = arranged[0];
    await S.patchDb(d => { const r = d.games.find(x => x.id === gb.id).players[users.sam.id].rack; r[r.indexOf(gone)] = 'Z'; });
    t.ok(await until(async () => /Z/.test(await order()), 15000) && await order() === arranged.slice(1) + 'Z', `a new tile drawn into the rack goes on the end and the others stay put (${arranged} became ${await order()})`);
    t.ok(shufflePage.errs.length === 0, 'no page errors while shuffling: ' + shufflePage.errs.join(' | '));
    await shufflePage.ctx.close();

    // ---- dragging with a finger on a touch screen, and staying put while the game refreshes underneath
    const dragPage = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2, touch: true });
    await goPlay(dragPage, 'Games');
    await dragPage.click('.wg-card >> nth=0'); await dragPage.waitForSelector('.wc-tile', { timeout: 8000 }); await wait(600);
    const dcdp = await dragPage.context().newCDPSession(dragPage);
    const dfinger = (type, x, y) => dcdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 0 }] });
    const dorder = () => dragPage.$$eval('.wc-tile .bl', e => e.map(x => x.textContent).join(''));
    const dfirst = await dorder();
    const ta = await dragPage.locator('.wc-tile').nth(0).boundingBox(), tb = await dragPage.locator('.wc-tile').nth(4).boundingBox();
    const y = ta.y + ta.height / 2;
    await dfinger('touchStart', ta.x + ta.width / 2, y);
    for (let i = 1; i <= 12; i++) { await dfinger('touchMove', ta.x + ta.width / 2 + (tb.x + tb.width / 2 + 8 - ta.x - ta.width / 2) * i / 12, y); await wait(20); }
    await wait(3200);   // a refresh of the game state arrives while the finger is still down: the tile must stay under it
    t.ok(await dragPage.$$eval('.wc-tile.dragging', e => e.length) === 1, 'a refresh of the game while a tile is being dragged does not drop it');
    await dfinger('touchEnd'); await wait(500);
    t.ok(await dorder() === dfirst.slice(1, 5) + dfirst[0] + dfirst.slice(5), `a finger can drag a tile along the rack too (${dfirst} became ${await dorder()})`);
    t.ok(dragPage.errs.length === 0, 'no page errors while dragging: ' + dragPage.errs.join(' | '));
    await dragPage.ctx.close();

    // ---- the League page has a Wordcross switch and does not crash on its very different scoring shape
    await dropGames(S, users.sam); await dropGames(S, users.priya);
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

  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { if (browser) await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
