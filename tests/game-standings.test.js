'use strict';
// Word game, played by more than one person: it should read as a round, the same as Connections, showing how everyone
// else is doing while it is live (a count only, never their letters) and, the moment the round ends, who won and with
// how many points -- without having to close the alphabet board first to see the screen underneath. Server-side shape
// first (API only), then the alphabet board and the plain game screen in a real browser.
const { suite, startApp, call, makeUsers, asUser, dropGames, launch, openAs, wait, until } = require('./helpers');

const t = suite('Word game: standings and the winner line');

(async () => {
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);

    // ---------- API: a live guess count for everyone, never anyone else's letters, exactly as Connections shows a count of groups found
    let g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });
    await call(S, '/api/game/guess', { id: g.id, word: 'horse' }, as('priya'));
    let samView = (await call(S, '/api/game/state?id=' + g.id, undefined, as('sam'))).j;
    t.ok(samView.players[users.priya.id].guessCount === 1, "Sam sees Priya's guess count live");
    t.ok(samView.players[users.priya.id].guesses === undefined, "but not her letters -- those stay hidden until the round ends");
    t.ok(samView.players[users.priya.id].lettersRight === 1, "and how close she is: HORSE against CRANE has one letter in the right place (the E), so lettersRight is 1");
    t.ok(samView.players[users.sam.id].lettersRight === 0, "Sam has not guessed yet, so he has none");
    t.ok(!JSON.stringify(samView.players[users.priya.id]).includes('"result"'), "only the count is sent: nothing about which squares were right or wrong");

    // ---------- API: without "race to finish", the round only ends once everyone has finished or time is up, and both can win it
    await call(S, '/api/game/guess', { id: g.id, word: 'crane' }, as('sam'));
    t.ok((await call(S, '/api/game/state?id=' + g.id, undefined, as('sam'))).j.status === 'live', "Sam solving it does not end the round early -- Priya is still playing");
    await call(S, '/api/game/guess', { id: g.id, word: 'trace' }, as('priya'));
    samView = (await call(S, '/api/game/state?id=' + g.id, undefined, as('sam'))).j;
    t.ok(samView.players[users.priya.id].lettersRight === 3, "TRACE finds the R and the A as well: 3 places found (the E is not counted twice)");
    await call(S, '/api/game/guess', { id: g.id, word: 'crane' }, as('priya'));
    const ended = (await call(S, '/api/game/state?id=' + g.id, undefined, as('sam'))).j;
    t.ok(ended.status === 'ended' && ended.players[users.sam.id].won === true && ended.players[users.priya.id].won === true, 'both solved it, so the round ends with two winners');
    t.ok(ended.players[users.priya.id].lettersRight === 5 && ended.players[users.sam.id].lettersRight === 5, 'and a solved word is all five');
    await dropGames(S, users.sam); await dropGames(S, users.priya);

    // ---------- browser: live standings and the winner line, shown inside the alphabet board itself (the default way to play)
    const b = await launch('chrome'); browsers.push(b);
    g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });

    const sam = await openAs(b, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + g.id });
    const priya = await openAs(b, S, users.priya, { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + g.id });
    await sam.waitForSelector('.gk', { timeout: 8000 });
    await priya.waitForSelector('.gk', { timeout: 8000 });
    t.ok(/Round 1/.test(await sam.innerText('.gk .tk-title')), 'the board itself says which round this is, the same as the header on the full game screen');
    t.ok(await sam.$('.gk-result[hidden]') !== null || !(await sam.isVisible('.gk-result')), 'no winner line yet: the round has only just started');

    await call(S, '/api/game/guess', { id: g.id, word: 'horse' }, as('priya'));
    t.ok(await until(async () => /Priya Nair\s*1\/6 guesses · 1 of 5 letters right/.test((await sam.innerText('.gk-standings')).replace(/\s+/g, ' ')), 6000), "Sam's board shows Priya's live progress: her guesses and how many letters are right");
    t.ok(await sam.$$eval('.gk-standing', els => { const p = els.find(e => /Priya/.test(e.textContent)); return p ? p.querySelectorAll('.wg-pips i.on').length : -1; }) === 1, "with one of five little lights lit beside her name");
    t.ok(await sam.$eval('.gk-standing .wg-pips', e => e.getAttribute('aria-hidden') === 'true'), 'the lights are only a picture: the words say the same');
    t.ok(!/horse/i.test(await sam.innerText('.gk-standings')), "…never her actual guess");

    await call(S, '/api/game/guess', { id: g.id, word: 'crane' }, as('sam'));
    await until(async () => /1\/6/.test(await priya.innerText('.gk-standings')), 6000);
    await call(S, '/api/game/guess', { id: g.id, word: 'trace' }, as('priya'));
    await call(S, '/api/game/guess', { id: g.id, word: 'crane' }, as('priya'));

    // the round has now ended for both of them: the winner line appears inside the board at once, with no "Close game" needed
    const resultText = () => sam.innerText('.gk-result');
    t.ok(await until(async () => /won the round/.test(await resultText()), 8000), `the board shows who won without closing it: "${await resultText()}"`);
    t.ok(/Sam Okafor \(you\) and Priya Nair|Priya Nair and Sam Okafor \(you\)/.test(await resultText()), `both solved it, so both are named: "${await resultText()}"`);
    t.ok(/points each/.test(await resultText()), `and it says the points were each, not shared: "${await resultText()}"`);
    t.ok(await until(async () => /Solved.*6.*pts/.test((await sam.innerText('.gk-standings')).replace(/\s+/g, ' ')), 6000), 'the standings inside the board now show the full result too, points included');
    t.ok(sam.errs.length === 0 && priya.errs.length === 0, 'no page errors' + (sam.errs.concat(priya.errs).length ? ': ' + sam.errs.concat(priya.errs).join(' | ') : ''));

    // ---------- browser: the plain game screen (device keyboard chosen instead) shows the same winner line, for a round nobody won
    await dropGames(S, users.sam); await dropGames(S, users.priya);
    let g2 = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g2.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g2.id).word = 'crane'; });
    await call(S, '/api/game/guess', { id: g2.id, word: 'horse' }, as('priya'));   // neither solves it
    await S.patchDb(d => { d.games.find(x => x.id === g2.id).deadline = Date.now() - 1000; });

    const sam2 = await openAs(b, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + g2.id, init: () => localStorage.setItem('vgameboard', 'off') });
    await sam2.waitForSelector('.wg-game', { timeout: 8000 });
    t.ok(/Nobody solved the word this round\./.test(await sam2.innerText('.wg-game')), 'on the plain screen too, a round with no winner says so plainly, not just a list of who missed it');

    // ---------- browser: the plain game screen shows the same live progress (guesses, and how many letters are right) for the others
    await dropGames(S, users.sam); await dropGames(S, users.priya);
    const g3 = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g3.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g3.id).word = 'crane'; });
    await call(S, '/api/game/guess', { id: g3.id, word: 'trace' }, as('priya'));
    const sam3 = await openAs(b, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + g3.id, init: () => localStorage.setItem('vgameboard', 'off') });
    await sam3.waitForSelector('.wg-standings', { timeout: 8000 });
    const plain = (await sam3.innerText('.wg-standings')).replace(/\s+/g, ' ');
    t.ok(/Priya Nair 1\/6 guesses · 3 of 5 letters right/.test(plain), 'on the plain screen too: ' + plain);
    t.ok(!/trace/i.test(plain), '…and still never her guess');
    t.ok(await sam3.$$eval('.wg-standing-row .wg-pips i.on', e => e.length) === 3, 'three lights lit for her');
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
