'use strict';
// When a game ends while you are looking at it, a big picture zooms out of the middle of the screen: a golden cup and "Congratulations, Winner!" for a winner (said aloud),
// and for everyone else a grey cup tipped over with the place they came (2nd, 3rd...), also said aloud. Checked for the word game (on the alphabet board) and for Wordcross
// with three players and a tie. It shows once, only for a game seen to end, never for an old game opened afterwards, never for a round nobody won, can be put away
// with Continue or Escape, and puts a gaze-guard on the New game key so it cannot start a game the moment it closes.
const { suite, startApp, call, makeUsers, asUser, dropGames, launch, openAs, until, wait, closeCup } = require('./helpers');

(async () => {
  const t = suite('The result of a game: the winner\'s cup and the place you came');
  const S = await startApp({ accounts: true });
  let browser;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]);
    browser = await launch('chrome');
    const free = async () => { for (const k of Object.keys(users)) await dropGames(S, users[k]); };
    const open = (u, id, extra = {}) => openAs(browser, S, users[u], { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + id, ...extra });
    const said = p => p.evaluate(() => window.__said.slice());
    const cup = p => p.$('.cup-scrim .cup-card');
    const title = p => p.innerText('.cup-scrim .cup-title').catch(() => '');

    // ================= the word game: Sam solves it, Priya does not
    let g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });
    await call(S, '/api/game/guess', { id: g.id, word: 'crane' }, as('sam'));
    await call(S, '/api/game/guess', { id: g.id, word: 'horse' }, as('priya'));
    const sam = await open('sam', g.id), priya = await open('priya', g.id);
    await sam.waitForSelector('.wg-game', { timeout: 10000 }); await priya.waitForSelector('.gk', { timeout: 10000 });   // Sam has solved it, so he is on the plain screen; Priya is still on the board
    t.ok(!(await cup(sam)) && !(await cup(priya)), 'while the round is on, no cup');
    await S.patchDb(d => { d.games.find(x => x.id === g.id).deadline = Date.now() - 1000; });   // time is up
    t.ok(await until(async () => !!(await cup(sam)), 12000), 'when the round ends, a cup appears for the winner');
    t.ok(await until(async () => !!(await cup(priya)), 12000), 'and for the other player');
    t.ok(await title(sam) === 'Congratulations, Winner!', 'the winner is congratulated: "' + await title(sam) + '"');
    t.ok(await sam.$('.cup-scrim .cup-win svg.cup-art') !== null && await sam.$('.cup-scrim .cup-lose') === null, 'with the golden cup');
    t.ok(/You won with \d+ points?\./.test(await sam.innerText('.cup-sub')), 'and what they won with: ' + await sam.innerText('.cup-sub'));
    t.ok(await title(priya) === 'You came 2nd', 'the other player is told the place they came: "' + await title(priya) + '"');
    t.ok(await priya.$('.cup-scrim .cup-lose svg.cup-art') !== null && await priya.$('.cup-scrim .cup-win') === null, 'with the other picture');
    t.ok(/Sam Okafor won with \d+ points?\. You scored 0 points\./.test(await priya.innerText('.cup-sub')), 'who won and what they scored: ' + await priya.innerText('.cup-sub'));
    t.ok(await priya.$eval('.cup-art', e => /grey cup tipped on its side, for coming 2nd/.test(e.getAttribute('aria-label'))) && await sam.$eval('.cup-art', e => /golden/.test(e.getAttribute('aria-label'))), 'each picture says what it shows, for a screen reader');
    t.ok((await said(sam)).includes('Congratulations, Winner!'), 'the voice says it to the winner: ' + JSON.stringify(await said(sam)));
    t.ok((await said(priya)).includes('You came 2nd.'), 'and tells the other player their place: ' + JSON.stringify(await said(priya)));
    t.ok(await sam.$eval('.cup-scrim .sheet', e => e.getAttribute('role') === 'dialog' && e.getAttribute('aria-labelledby') === 'cup-title'), 'it is a proper dialog, named by its title');
    t.ok(await sam.evaluate(() => document.activeElement && document.activeElement.classList.contains('cup-go')), 'with focus on Continue');
    // it is large and in the middle
    const box = await sam.$eval('.cup-art', e => { const r = e.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width }; });
    t.ok(Math.abs(box.cx - 215) < 20 && box.w > 150, `the picture is big and in the middle of the screen (${Math.round(box.w)} px wide, centred at ${Math.round(box.cx)})`);
    t.ok(await sam.$eval('.cup-art', e => getComputedStyle(e).animationName === 'cupZoom'), 'and it zooms out (the zoom animation is on it)');
    await wait(1800); await sam.screenshot({ path: '/tmp/vb-cup-win.png' }); await priya.screenshot({ path: '/tmp/vb-cup-lose.png' });
    // Continue puts it away; the board is there and usable again; it does not come back
    await sam.click('.cup-go'); await wait(700);
    t.ok(!(await cup(sam)), 'Continue puts the cup away');
    await wait(3500);
    t.ok(!(await cup(sam)) && !(await sam.$('.cup-scrim')), 'and it does not come back with the next refresh');
    await priya.keyboard.press('Escape'); await wait(700);
    t.ok(!(await cup(priya)), 'Escape puts it away too');
    t.ok(await priya.$('.gk [data-act=newgame]') !== null, "Priya's New game key is on the board underneath");
    // an old game opened afterwards shows no cup
    const late = await open('sam', g.id); await late.waitForSelector('.wg-game', { timeout: 10000 }); await wait(2500);
    t.ok(!(await late.$('.cup-scrim')), 'opening a game that ended earlier shows no cup');
    await late.ctx.close();
    await sam.ctx.close(); await priya.ctx.close();
    await free();

    // ================= a round nobody won: no cup at all
    g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });
    await call(S, '/api/game/guess', { id: g.id, word: 'horse' }, as('priya'));
    const quiet = await open('priya', g.id); await quiet.waitForSelector('.gk', { timeout: 10000 });
    await S.patchDb(d => { d.games.find(x => x.id === g.id).deadline = Date.now() - 1000; });
    await until(async () => /Nobody solved/.test(await quiet.innerText('.gk-result').catch(() => '')), 12000);
    await wait(2500);
    t.ok(!(await quiet.$('.cup-scrim')), 'a round that nobody won shows no cup');
    await quiet.ctx.close();
    await free();

    // ================= Wordcross: three players, places 1st to 3rd, and a tie for the win
    const wc = async (points, ended) => {
      await free();
      const game = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id, users.tom.id] }, as('sam'))).j;
      await call(S, '/api/game/join', { id: game.id }, as('priya')); await call(S, '/api/game/join', { id: game.id }, as('tom'));
      await call(S, '/api/game/wordcross/start', { id: game.id }, as('sam'));
      await S.patchDb(d => { const x = d.games.find(y => y.id === game.id); for (const k of Object.keys(points)) { x.players[users[k].id].points = points[k]; x.players[users[k].id].rack = []; } x.bag = Array(40).fill('E'); });
      return game;
    };
    g = await wc({ sam: 40, priya: 30, tom: 10 });
    const ps = { sam: await open('sam', g.id), priya: await open('priya', g.id), tom: await open('tom', g.id) };
    for (const p of Object.values(ps)) await p.waitForSelector('.gk .wc-cell', { timeout: 10000 });
    await S.patchDb(d => { const x = d.games.find(y => y.id === g.id); x.endedAt = Date.now(); x.endReason = 'passed'; x.turnDeadline = null; });
    for (const p of Object.values(ps)) await until(async () => !!(await cup(p)), 14000);
    t.ok(await title(ps.sam) === 'Congratulations, Winner!', 'Wordcross: the leader wins and is congratulated');
    t.ok(await title(ps.priya) === 'You came 2nd' && await title(ps.tom) === 'You came 3rd', `second and third place are told theirs: "${await title(ps.priya)}" and "${await title(ps.tom)}"`);
    t.ok(/Sam Okafor won with 40 points\. You scored 30 points\./.test(await ps.priya.innerText('.cup-sub')), 'with the winner and the scores: ' + await ps.priya.innerText('.cup-sub'));
    for (const p of Object.values(ps)) await p.ctx.close();

    g = await wc({ sam: 40, priya: 40, tom: 25 });
    const ties = { sam: await open('sam', g.id), priya: await open('priya', g.id), tom: await open('tom', g.id) };
    for (const p of Object.values(ties)) await p.waitForSelector('.gk .wc-cell', { timeout: 10000 });
    await S.patchDb(d => { const x = d.games.find(y => y.id === g.id); x.endedAt = Date.now(); x.endReason = 'passed'; x.turnDeadline = null; });
    for (const p of Object.values(ties)) await until(async () => !!(await cup(p)), 14000);
    t.ok(await title(ties.sam) === 'Congratulations, Winner!' && await title(ties.priya) === 'Congratulations, Winner!', 'a tie for the win: both are winners');
    t.ok(/shared the win with Priya Nair/.test(await ties.sam.innerText('.cup-sub')), 'and are told who they shared it with: ' + await ties.sam.innerText('.cup-sub'));
    t.ok(await title(ties.tom) === 'You came 3rd' && /Sam Okafor and Priya Nair won with 40 points/.test(await ties.tom.innerText('.cup-sub')), 'the one behind them comes 3rd, and both winners are named: "' + await title(ties.tom) + '" ' + await ties.tom.innerText('.cup-sub'));

    // ---- Continue closes it, and the New game key does not fire in the moments afterwards (a gaze still resting there)
    t.ok(await closeCup(ties.sam), 'Continue closes it');
    const before = (await call(S, '/api/game/mine', undefined, as('sam'))).j.games.length;
    await ties.sam.evaluate(() => document.querySelector('.gk [data-act=newgame]')?.click());
    await wait(500);
    t.ok((await call(S, '/api/game/mine', undefined, as('sam'))).j.games.length === before, 'a press on New game in the first moments after the cup closes does nothing');
    for (const p of Object.values(ties)) await p.ctx.close();

    // ================= the same on WebKit (an iPad's browser)
    await free();
    const wk = await launch('webkit');
    try {
      g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, as('sam'))).j;
      await call(S, '/api/game/join', { id: g.id }, as('priya'));
      await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });
      await call(S, '/api/game/guess', { id: g.id, word: 'horse' }, as('priya'));
      const pw = await openAs(wk, S, users.priya, { viewport: { width: 820, height: 1100 }, scale: 1, path: '/play/game/' + g.id });
      await pw.waitForSelector('.gk', { timeout: 15000 });
      await call(S, '/api/game/guess', { id: g.id, word: 'crane' }, as('sam'));
      await S.patchDb(d => { d.games.find(x => x.id === g.id).deadline = Date.now() - 1000; });
      t.ok(await until(async () => !!(await cup(pw)), 15000), 'WebKit: the cup appears');
      t.ok(await title(pw) === 'You came 2nd' && await pw.$('.cup-scrim .cup-art') !== null, 'WebKit: with the place and the picture: "' + await title(pw) + '"');
      t.ok((await said(pw)).includes('You came 2nd.'), 'WebKit: and it is said aloud');
      t.ok(await closeCup(pw), 'WebKit: Continue puts it away');
      await pw.ctx.close();
    } finally { await wk.close().catch(() => {}); }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { if (browser) await browser.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
