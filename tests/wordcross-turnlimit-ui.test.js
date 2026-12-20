'use strict';
// Wordcross's time limit for each turn, in a real browser (Chrome, and WebKit for the iPad): the New game sheet (a switch, on by default at 2 minutes,
// that shows eight big time buttons; only for Wordcross), a game made with a limit says so in its lobby, the board's chip counts the turn down (and
// not at all in a game with no limit), the last ten seconds are said in the message line, the Rules sheet explains it, and when a turn runs out the
// board moves on by itself: the chip says Waiting, the message says why, and a tile placed but not sent goes back in the rack. Times are rigged in
// the data (S.patchDb); the one run-out is waited for, a few seconds, because it is the thing being tested.
const { dropGames, suite, startApp, call, makeUsers, asUser, launch, openAs, until, wait, openNewGame, cancelSheet } = require('./helpers');

async function run(t, S, users, browser, kind) {
  const as = k => asUser(users[k]);
  const label = s => `${kind}: ${s}`;
  const free = async () => { for (const k of Object.keys(users)) await dropGames(S, users[k]); };
  const goPlay = async p => {
    await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('.wg-card, .wg-league, .kind-seg'); await wait(500);
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
  };
  const mine = async k => (await call(S, '/api/game/mine', undefined, as(k))).j.games;
  const cell = (p, r, c) => p.locator(`.wc-cell[data-wc-row="${r}"][data-wc-col="${c}"]`);
  const rackTile = (p, letter) => p.locator('.wc-tile').filter({ hasText: new RegExp('^' + letter, 'i') }).first();
  const chip = p => p.locator('.gk .tk-chip[role=timer]');

  // ---------- the New game sheet
  await free();
  let p = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1 });
  await goPlay(p);
  await openNewGame(p, 'Word game');
  const kindBtn = async name => { await cancelSheet(p); await openNewGame(p, name); };   // the sheet makes the game picked on the Play page, so another game means picking it there
  const sw = () => p.locator('.sheet label.switch', { hasText: 'Limit the time for each turn' });
  t.ok(!(await sw().isVisible()), label('the time-limit switch is not there for the game picked first (the word game)'));
  await kindBtn('Wordcross'); await wait(300);
  t.ok(await sw().isVisible() && await sw().locator('input').isChecked(), label('choosing Wordcross shows the switch, and it is on: a limit unless it is switched off'));
  const btns = p.locator('.sheet .wc-turn-seg button');
  t.ok(await btns.count() === 8 && await p.locator('.sheet .wc-turn').isVisible(), label('with eight times to choose from showing'));
  await sw().locator('input').uncheck(); await wait(250);
  t.ok(!(await p.locator('.sheet .wc-turn').isVisible()), label('switching it off hides the times'));
  await sw().locator('input').check(); await wait(250);
  t.ok(await p.locator('.sheet .wc-turn').isVisible(), label('and switching it on shows them again'));
  t.ok((await btns.evaluateAll(b => b.map(x => x.getAttribute('aria-label')))).join() === '30 seconds,1 minute,2 minutes,5 minutes,10 minutes,30 minutes,1 hour,1 day', label('they have full names for a screen reader'));
  t.ok((await btns.evaluateAll(b => b.map(x => x.textContent))).join() === '30 sec,1 min,2 min,5 min,10 min,30 min,1 hour,1 day', label('and short ones to read'));
  t.ok(await btns.evaluateAll(b => b.every(x => x.getBoundingClientRect().height >= 44 && x.getBoundingClientRect().width >= 44)), label('each is a big enough target (44 pixels)'));
  t.ok(await btns.evaluateAll(b => b.filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.textContent).join()) === '2 min', label('2 minutes is the one chosen to begin with'));
  t.ok(await p.$eval('.sheet', e => e.getBoundingClientRect().right <= innerWidth + 1) && await p.$$eval('.sheet .wc-turn-seg button', b => b.every(x => x.getBoundingClientRect().right <= innerWidth)), label('they all fit inside the screen on a phone'));
  await btns.nth(1).click(); await wait(200);
  t.ok(await btns.evaluateAll(b => b.filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.textContent).join()) === '1 min', label('choosing one marks it, and only it'));
  t.ok(await p.$$eval('.sheet input[type=number]', e => e.every(x => x.offsetParent === null)), label('there is still no typed round length or number for Wordcross'));
  await kindBtn('Letters'); await wait(250);
  t.ok(!(await sw().isVisible()) && !(await p.locator('.sheet .wc-turn').isVisible()), label('another game hides both again'));
  await kindBtn('Wordcross'); await wait(250);
  t.ok(await sw().locator('input').isChecked() && await p.locator('.sheet .wc-turn').isVisible() && await btns.evaluateAll(b => b.find(x => x.getAttribute('aria-pressed') === 'true').textContent) === '2 min', label('a new sheet for Wordcross starts again on the switch on and 2 minutes'));
  await btns.nth(1).click(); await wait(200);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet label.check')].find(x => /Priya/.test(x.textContent)); if (!b.querySelector('input').checked) b.querySelector('input').click(); });
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => (await mine('sam')).some(g => g.type === 'wordcross'), 8000, 100), label('Create game makes the game'));
  let g = (await mine('sam')).find(x => x.type === 'wordcross');
  t.ok(g.turnSeconds === 60 && g.status === 'lobby', label('with the limit that was chosen (60 seconds)'));
  t.ok(await until(async () => /Each turn is limited to 1 minute\. A turn that runs out counts as a pass and costs 5 points\./.test(await p.innerText('.wg-game').catch(() => '')), 6000, 100), label('and the lobby says so'));
  await p.ctx.close();
  await free();

  // a game made without touching the sheet's limit has the default, 2 minutes
  p = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1 });
  await goPlay(p);
  await openNewGame(p, 'Wordcross');
  await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet label.check')].find(x => /Priya/.test(x.textContent)); if (!b.querySelector('input').checked) b.querySelector('input').click(); });
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => (await mine('sam')).some(x => x.type === 'wordcross'), 8000, 100), label('a game made without touching the switch is made'));
  t.ok((await mine('sam')).find(x => x.type === 'wordcross').turnSeconds === 120, label('and has a limit of 2 minutes (120 seconds)'));
  t.ok(await until(async () => /Each turn is limited to 2 minutes\./.test(await p.innerText('.wg-game').catch(() => '')), 6000, 100), label('its lobby says so'));
  await p.ctx.close();
  await free();

  // a game with the switch turned off has no limit
  p = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1 });
  await goPlay(p);
  await openNewGame(p, 'Wordcross');
  await sw().locator('input').uncheck(); await wait(250);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet label.check')].find(x => /Priya/.test(x.textContent)); if (!b.querySelector('input').checked) b.querySelector('input').click(); });
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => (await mine('sam')).some(x => x.type === 'wordcross'), 8000, 100), label('a game made with the switch off is made'));
  t.ok((await mine('sam')).find(x => x.type === 'wordcross').turnSeconds === null, label('and has no limit'));
  t.ok(!/Each turn is limited/.test(await p.innerText('.wg-game')), label('its lobby says nothing about one'));
  await p.ctx.close();
  await free();

  // ---------- a board with a limit: the chip counts down; the Rules explain it
  let game = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id], turnSeconds: 120 }, as('sam'))).j;
  await call(S, '/api/game/join', { id: game.id }, as('priya'));
  await call(S, '/api/game/wordcross/start', { id: game.id }, as('sam'));
  const setUp = async ms => S.patchDb(d => {
    const x = d.games.find(y => y.id === game.id);
    x.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N']; x.players[users.priya.id].rack = ['S', 'N', 'N', 'N', 'N', 'N', 'N']; x.bag = Array(50).fill('E');
    x.turnDeadline = Date.now() + ms;
  });
  const open = async k => {
    const q = await openAs(browser, S, users[k], { viewport: { width: 430, height: 900 }, scale: 1 });
    await goPlay(q);
    const idx = (await mine(k)).findIndex(x => x.id === game.id);
    await q.click(`.wg-card >> nth=${idx}`); await q.waitForSelector('.gk .wc-cell', { timeout: 8000 }); await wait(500);
    return q;
  };
  await setUp(90000);
  p = await open('sam');
  const first = await chip(p).innerText();
  t.ok(/^1:[0-3]\d$/.test(first) && /^Your turn, 1:[0-3]\d left on this turn$/.test(await chip(p).getAttribute('aria-label')), label(`on a phone the chip shows just the time left (${JSON.stringify(first)}), and says whose turn it is to a screen reader: ${await chip(p).getAttribute('aria-label')}`));
  await wait(2200);
  const later = await chip(p).innerText();
  t.ok(/^1:\d\d$/.test(later) && later !== first, label(`it counts down as the seconds pass: ${later}`));
  t.ok(await chip(p).evaluate(e => !e.classList.contains('warn')), label('it is not marked as urgent with a minute and a half left'));
  t.ok(/Your turn: place a word/.test(await p.innerText('.gk-msg')), label('the message line says it is his turn, as ever'));
  await p.click('.gk .tk-top button[aria-label*="Wordcross rules"]'); await wait(300);
  const rules = await p.innerText('.sheet .wc-rules');
  t.ok(/time limit for each turn/.test(rules) && /counts as a pass/.test(rules), label('the Rules sheet explains the time limit'));
  await p.evaluate(() => [...document.querySelectorAll('.sheet button')].find(x => x.textContent === 'Close').click()); await wait(300);
  const pr = await open('priya');
  t.ok(/^1:\d\d$/.test(await chip(pr).innerText()) && /^Waiting, 1:\d\d left/.test(await chip(pr).getAttribute('aria-label')), label(`Priya, who is waiting, sees the time left on Sam's turn: ${await chip(pr).innerText()}`));
  await pr.ctx.close();
  await p.ctx.close();

  // on a wide screen (an iPad on its side, a laptop) there is room for the words as well
  const wide = await openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1 });
  await goPlay(wide);
  await wide.click(`.wg-card >> nth=${(await mine('sam')).findIndex(x => x.id === game.id)}`); await wide.waitForSelector('.gk .wc-cell', { timeout: 8000 }); await wait(500);
  t.ok(/^Your turn · \d:\d\d$/.test(await chip(wide).innerText()), label(`on a wide screen the chip says both: ${await chip(wide).innerText()}`));
  await wide.ctx.close();

  // ---------- the last ten seconds, and the run-out itself (Chrome only: it is a wait)
  if (kind === 'Chrome') {
    await setUp(9000);
    p = await open('sam');
    await rackTile(p, 'C').click(); await wait(250);
    await cell(p, 7, 6).click(); await wait(250);
    t.ok(await cell(p, 7, 6).evaluate(e => e.classList.contains('pending')), label('Sam has placed a tile but not sent it'));
    t.ok(await until(async () => /Time is nearly up/.test(await p.innerText('.gk-msg')), 8000, 100), label(`with ten seconds or less left the message line says so: ${await p.innerText('.gk-msg')}`));
    t.ok(await chip(p).evaluate(e => e.classList.contains('warn')), label('and the chip is marked as urgent'));
    t.ok(await until(async () => /^Waiting, /.test(await chip(p).getAttribute('aria-label')), 14000, 150), label(`when the time runs out the board moves on by itself, with nobody pressing anything, and now it is Priya's clock that is shown: ${await chip(p).getAttribute('aria-label')}`));
    t.ok(/Your time ran out, so that turn counted as a pass and cost you 5 points\./.test(await p.innerText('.gk-msg')) && /back in your rack/.test(await p.innerText('.gk-msg')), label(`the message says what happened: ${await p.innerText('.gk-msg')}`));
    t.ok((await p.$$eval('.wc-cell.pending', e => e.length)) === 0 && (await p.$$eval('.wc-tile', e => e.length)) === 7, label('the tile that was placed but not sent is back in the rack (seven tiles, none pending)'));
    const now = (await call(S, '/api/game/state?id=' + game.id, undefined, as('sam'))).j;
    t.ok(now.lastMove.kind === 'timeout' && now.turnId === users.priya.id, label('the server agrees: Sam\'s turn was a time-out and it is Priya\'s turn'));
    const said = await p.evaluate(() => window.__said.slice());
    t.ok(said.some(x => /Your time ran out\. Your turn was a pass and you lost 5 points\./.test(x)), label(`it was said out loud too: ${JSON.stringify(said)}`));
    await p.ctx.close();
  }
  await free();

  // ---------- the next round keeps the limit (Chrome only: it waits for the end-of-round pause)
  if (kind === 'Chrome') {
    game = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id], turnSeconds: 60 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: game.id }, as('priya'));
    await call(S, '/api/game/wordcross/start', { id: game.id }, as('sam'));
    await call(S, '/api/game/wordcross/pass', { id: game.id }, as('sam'));
    const over = (await call(S, '/api/game/wordcross/pass', { id: game.id }, as('priya'))).j;
    t.ok(over.status === 'ended' && over.turnSeconds === 60, label('a round with a limit that has ended (two passes)'));
    p = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1 });
    await goPlay(p);
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Past Games')).click()); await wait(400);   // the round has ended, so it is listed under Past Games
    await p.click(`.wg-card >> nth=${(await mine('sam')).filter(x => x.status === 'ended').findIndex(x => x.id === game.id)}`); await wait(600);
    await p.locator('.wg-game button.btn.primary', { hasText: /Next round, same players/ }).first().click();
    t.ok(await until(async () => (await mine('sam')).some(x => x.roundNo === 2 && x.type === 'wordcross'), 8000, 150), label('Next round makes round 2'));
    const next = (await mine('sam')).find(x => x.roundNo === 2 && x.type === 'wordcross');
    t.ok(next.turnSeconds === 60 && next.status === 'lobby', label('with the same time for each turn (60 seconds), waiting in a lobby'));
    await p.ctx.close();
    await free();
  }

  // ---------- a game with no limit: the chip only says whose turn it is
  game = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id] }, as('sam'))).j;
  await call(S, '/api/game/join', { id: game.id }, as('priya'));
  await call(S, '/api/game/wordcross/start', { id: game.id }, as('sam'));
  p = await open('sam');
  t.ok(await chip(p).innerText() === 'Your turn' && await chip(p).getAttribute('aria-label') === 'Your turn', label('with no limit the chip says only Your turn, with no clock, even on a phone'));
  t.ok(p.errs.length === 0, label('no page errors ' + p.errs.join(' | ')));
  await p.ctx.close();
  await free();
}

(async () => {
  const t = suite('Wordcross turn limit UI');
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, users, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, users, wk, 'WebKit'); }
    catch (e) { console.error(e); t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
