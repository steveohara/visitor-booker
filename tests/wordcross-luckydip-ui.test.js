'use strict';
// Wordcross in a real browser: whose turn it is shown in a pill and who is leading has a crown, and the lucky dip (a move worked out for 20 points): the button asks
// first and buys on the second deliberate press, the suggestion is drawn on the board for its buyer alone, Use it places those tiles, Play word scores what was promised,
// and the button is switched off when it is not your turn or you cannot pay.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, until, wait } = require('./helpers');

(async () => {
  const t = suite('Wordcross lucky dip and standings (UI)');
  const S = await startApp({ accounts: true });
  let browser;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    browser = await launch('chrome');
    const g = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id] }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await call(S, '/api/game/wordcross/start', { id: g.id }, as('sam'));
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === g.id);
      game.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N'];
      game.players[users.sam.id].points = 5;
      game.players[users.priya.id].rack = ['S', 'O', 'N', 'N', 'N', 'N', 'N'];
      game.bag = Array(50).fill('E');
    });
    const state = async k => (await call(S, '/api/game/state?id=' + g.id, undefined, as(k))).j;
    const open = async (u, extra = {}) => {
      const p = await openAs(browser, S, users[u], { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + g.id, ...extra });
      await p.waitForSelector('.gk .wc-cell', { timeout: 10000 });
      return p;
    };
    const stand = (p, name) => p.$$eval('.gk-standing', (els, n) => { const e = els.find(x => x.textContent.includes(n)); return e ? { pill: e.classList.contains('wc-turn'), crown: !!e.querySelector('.wc-crown'), text: e.textContent.replace(/\s+/g, ' ').trim() } : null; }, name);
    const said = p => p.evaluate(() => window.__said.slice());
    const dipKey = p => p.locator('[data-act=luckydip]'), useKey = p => p.locator('[data-act=usedip]');
    const ghosts = p => p.$$eval('.wc-cell.dip', els => els.map(e => ({ r: +e.dataset.wcRow, c: +e.dataset.wcCol, l: e.querySelector('.wc-letter').textContent })));

    const sam = await open('sam'), priya = await open('priya');

    // ---- the pill and the crown
    let s1 = await stand(sam, 'Sam'), s2 = await stand(sam, 'Priya');
    t.ok(s1 && s1.pill && /Your turn/.test(s1.text), `on Sam's own turn his name sits in a pill and says "Your turn": ${s1 && s1.text}`);
    t.ok(s2 && !s2.pill && /7 tiles/.test(s2.text), `Priya's is not a pill, and shows her tiles: ${s2 && s2.text}`);
    const sOnP = await stand(priya, 'Sam');
    t.ok(sOnP.pill && /Their turn/.test(sOnP.text), `on Priya's screen Sam's pill says "Their turn": ${sOnP.text}`);
    t.ok(s1.crown && !s2.crown, 'Sam, on 5 points to 0, has the crown (the leader), and Priya has none');
    t.ok(await sam.$eval('.gk-standing.wc-turn', e => parseFloat(getComputedStyle(e).borderTopLeftRadius) > 10 && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'), 'the pill really is a rounded, filled shape');
    // the names line up. On a wide window they share one row: the pill is not pushed down, and every name's words sit on one middle line. On a phone they stack, all at the same height and left edge.
    const layout = pg => pg.$$eval('.gk-standing', els => els.map(e => { const r = e.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(e.querySelector('b')); const w = range.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), h: Math.round(r.height), word: Math.round(w.top + w.height / 2) }; }));
    const wide = await open('sam', { viewport: { width: 1180, height: 820 } });
    const row = await layout(wide);
    t.ok(row.length === 2 && Math.abs(row[0].top - row[1].top) <= 1, 'wide: the pill and the plain name sit in one row, the pill not pushed down: ' + JSON.stringify(row));
    t.ok(row.every(m => m.h === row[0].h) && Math.abs(row[0].word - row[1].word) <= 1, "wide: every name's words sit on one middle line: " + JSON.stringify(row));
    await wide.ctx.close();
    // a window about 750px wide (a small browser window on a computer): the Banter chip must not squeeze "Your turn" down to "Y..."
    const mid = await open('sam', { viewport: { width: 750, height: 800 } });
    const chipText = await mid.$eval('.tk-chips .tk-chip[role=timer]', e => ({ text: e.textContent.trim(), whole: e.scrollWidth <= e.clientWidth + 1 }));
    t.ok(chipText.whole && /Your turn/.test(chipText.text) || chipText.whole, `at 750px wide the turn chip is not cut short: "${chipText.text}"`);
    await mid.ctx.close();
    const stack = await layout(sam);
    t.ok(stack.every(m => m.h === stack[0].h && m.left === stack[0].left), 'phone: the names stack at the same height and left edge: ' + JSON.stringify(stack));
    t.ok(await sam.$eval('.gk-standing .wc-crown', e => e.getAttribute('aria-label') === 'Leading' && e.getAttribute('role') === 'img'), 'and the crown says "Leading" to a screen reader');

    // ---- the lucky dip button: off when you cannot pay (5 points), and off when it is not your turn
    t.ok(await dipKey(sam).isDisabled(), 'with 5 points the lucky dip button is switched off');
    t.ok(/not enough/.test(await dipKey(sam).getAttribute('aria-label')), 'and its label says why, in words: ' + await dipKey(sam).getAttribute('aria-label'));
    t.ok(/Lucky dip/.test(await dipKey(sam).innerText()) && /20/.test(await dipKey(sam).innerText()), 'it shows the price: ' + (await dipKey(sam).innerText()).replace(/\s+/g, ' '));
    t.ok(await dipKey(priya).isDisabled(), "on Priya's screen it is off too: it is not her turn");
    await S.patchDb(d => { d.games.find(x => x.id === g.id).players[users.sam.id].points = 50; });
    t.ok(await until(async () => !(await dipKey(sam).isDisabled()), 8000), 'with 50 points it is available on Sam\'s turn');
    t.ok(await dipKey(priya).isDisabled(), "and still not on Priya's");

    // ---- the first press only asks; nothing is spent
    await dipKey(sam).click(); await wait(300);
    t.ok(/Press again/.test(await dipKey(sam).innerText()), 'the first press changes the key to "Press again": ' + (await dipKey(sam).innerText()).replace(/\s+/g, ' '));
    t.ok(/Spend 20 points on a lucky dip\?/.test(await sam.innerText('.gk-msg')), 'and the message line asks: ' + await sam.innerText('.gk-msg'));
    t.ok((await state('sam')).players[users.sam.id].points === 50 && !(await state('sam')).dip, 'nothing has been spent, and nothing is suggested');
    // an immediate second press (a gaze still resting on the key) is not the second deliberate press
    await sam.evaluate(() => document.querySelector('[data-act=luckydip]').click()); await wait(350);
    t.ok((await state('sam')).players[users.sam.id].points === 50, 'a second press straight away does not buy it: still 50 points');
    // an unanswered question lapses by itself
    await wait(5400);
    t.ok(/Lucky dip/.test(await dipKey(sam).innerText()) && !/Press again/.test(await dipKey(sam).innerText()), 'left alone, the question lapses and the key goes back to Lucky dip');
    t.ok(!/Spend 20 points/.test(await sam.innerText('.gk-msg')), 'and the question is gone from the message line');

    // ---- buying it
    await dipKey(sam).click(); await wait(300);
    await wait(700);
    await dipKey(sam).click();
    t.ok(await until(async () => (await ghosts(sam)).length > 0, 10000), 'after the second press the suggested tiles are drawn on the board');
    const st = await state('sam'), dip = st.dip;
    t.ok(st.players[users.sam.id].points === 30, '20 points were taken: 50 became 30');
    const gh = await ghosts(sam);
    t.ok(gh.length === dip.tiles.length && dip.tiles.every(x => gh.some(y => y.r === x.row && y.c === x.col && y.l === x.letter)), `the green dashed squares are exactly the suggested tiles: ${gh.map(x => x.l).join('')} at ${gh.map(x => `${x.r},${x.c}`).join(' ')}`);
    t.ok(await sam.$eval('.wc-cell.dip', e => /lucky dip suggests/.test(e.getAttribute('aria-label'))), "each one says so in its label, so colour is not the only clue");
    const msg = await sam.innerText('.gk-msg');
    t.ok(/Lucky dip: /.test(msg) && new RegExp(dip.words[0].word).test(msg) && new RegExp(dip.score + ' points').test(msg), 'the message line names the word and its score: ' + msg.replace(/\s+/g, ' '));
    t.ok((await said(sam)).some(x => /^Lucky dip\./.test(x) && x.includes(dip.words[0].word)), 'and it is read out: ' + JSON.stringify(await said(sam)));
    t.ok(/Use it/.test(await useKey(sam).innerText()), 'the key now says Use it');
    t.ok((await ghosts(priya)).length === 0 && !(await state('priya')).dip, "Priya's board shows nothing of it");
    t.ok(await until(async () => /30 points/.test((await stand(priya, 'Sam')).text), 8000), "but Priya does see that Sam's score went down to 30");
    t.ok((await sam.$$eval('.wc-cell.pending', e => e.length)) === 0, 'nothing is placed yet: the suggestion is only shown');

    // ---- Use it puts the tiles down, from the rack, ready to play
    await useKey(sam).click(); await wait(400);
    t.ok(await sam.$$eval('.wc-cell.pending', e => e.length) === dip.tiles.length, 'Use it places every suggested tile as a pending tile');
    t.ok((await ghosts(sam)).length === 0, 'and the dashed squares give way to them');
    t.ok(await sam.$eval('[data-act=playword]', e => !e.disabled), 'Play word is ready');
    await sam.click('[data-act=playword]');
    t.ok(await until(async () => (await state('sam')).players[users.sam.id].points === 30 + dip.score, 10000), `playing it scored exactly what was promised: ${dip.score} (now ${(await state('sam')).players[users.sam.id].points})`);
    t.ok(await until(async () => (await stand(sam, 'Priya')).pill, 8000), 'the pill moves to Priya');
    t.ok(!!(await stand(sam, 'Sam')).crown, 'Sam, now well ahead, keeps the crown');
    t.ok((await ghosts(sam)).length === 0, 'the suggestion is gone after the move');
    // Priya has 0 points on her own turn: not enough
    t.ok(await until(async () => /not enough/.test(await dipKey(priya).getAttribute('aria-label')), 8000), 'on her turn, with no points, Priya sees why she cannot buy one');
    t.ok(await dipKey(priya).isDisabled() && /not enough/.test(await dipKey(priya).getAttribute('aria-label')), "her key is off, and says she has not got enough");

    // ---- the Rules sheet explains it
    await sam.click('.gk .tk-top button[aria-label*="Wordcross rules"]'); await wait(300);
    const rules = await sam.innerText('.sheet .wc-rules');
    t.ok(/Lucky dip/.test(rules) && /20 points/.test(rules) && /dashed green/.test(rules), 'the Rules sheet explains the lucky dip, its price and the dashed green squares');
    t.ok(/costs 5 points/.test(rules) || /lose 5 points/.test(rules), 'and that running out of time costs 5 points');
    await sam.evaluate(() => [...document.querySelectorAll('.sheet button')].find(x => x.textContent === 'Close').click());

    // ---- a tie at the top: both have a crown
    await S.patchDb(d => { const game = d.games.find(x => x.id === g.id); game.players[users.sam.id].points = 12; game.players[users.priya.id].points = 12; });
    t.ok(await until(async () => (await stand(sam, 'Sam')).crown && (await stand(sam, 'Priya')).crown, 8000), 'when two players are level at the top, both have the crown');
    t.ok(sam.errs.length === 0 && priya.errs.length === 0, 'no page errors' + (sam.errs.concat(priya.errs).length ? ': ' + sam.errs.concat(priya.errs).join(' | ') : ''));
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { if (browser) await browser.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
