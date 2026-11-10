'use strict';
// Word game: the "race to finish" setting on the New game sheet ends the round for everyone the moment the first
// person actually solves it (not just runs out of guesses), rather than waiting for everyone to finish or for time
// to run out. Server-side rules first (API only, deterministic), then the sheet's checkbox and the end-of-round message
// in a real browser.
const { suite, startApp, call, makeUsers, asUser, dropGames, launch, openAs, wait } = require('./helpers');

const t = suite('Word game: race to finish');

(async () => {
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);

    // ---------- with the setting on, the first real win ends the round there and then, even though priya is partway through and the deadline is far off
    let g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30, raceToFinish: true }, as('sam'))).j;
    t.ok(g.raceToFinish === true && g.status === 'live', 'the setting is on and the round starts live');
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });
    await call(S, '/api/game/guess', { id: g.id, word: 'horse' }, as('priya'));   // priya has guessed once but not finished
    const win = (await call(S, '/api/game/guess', { id: g.id, word: 'crane' }, as('sam'))).j;
    t.ok(win.status === 'ended' && win.players[users.sam.id].won === true, 'the round ends the instant the host solves it, before the deadline and before priya is done');
    const priyaView = (await call(S, '/api/game/state?id=' + g.id, undefined, as('priya'))).j;
    const pr = priyaView.players[users.priya.id];
    t.ok(priyaView.status === 'ended' && pr.won === false && pr.points === 0, 'priya is finalised as a loss, without having finished her own guesses');
    t.ok(pr.guesses.length === 1 && pr.guesses[0].word === 'horse', "her own partial guesses are kept and shown, not wiped");
    t.ok((await call(S, '/api/game/guess', { id: g.id, word: 'trace' }, as('priya'))).status === 400, 'and she can no longer guess once the round has ended under her');

    // ---------- control: without the setting, one person finishing does not end it for someone still playing
    await dropGames(S, users.sam); await dropGames(S, users.priya);
    g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, as('sam'))).j;
    t.ok(g.raceToFinish === false, 'the setting defaults to off when not asked for');
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });
    const win2 = (await call(S, '/api/game/guess', { id: g.id, word: 'crane' }, as('sam'))).j;
    t.ok(win2.status === 'live', 'the round stays live for priya until she finishes or time runs out');
    await dropGames(S, users.sam); await dropGames(S, users.priya);

    // ---------- the sheet's checkbox: shown for the word game only, carried through to the game it creates, and the end-of-round message
    const b = await launch('chrome'); browsers.push(b);
    const sam = await openAs(b, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1 });
    await sam.click('.tabs button[aria-label="Play"]'); await wait(600);
    await sam.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
    await sam.evaluate(() => [...document.querySelectorAll('button')].find(x => /^New .*game/.test(x.textContent.trim())).click());
    await sam.waitForSelector('.sheet .kind-seg');
    t.ok(await sam.locator('.sheet label.switch', { hasText: 'End the round as soon as someone finishes it' }).isVisible(), 'the New game sheet offers the setting when Word game is chosen (the default kind)');
    t.ok(await sam.locator('.sheet label.switch', { hasText: 'End the round as soon as someone finishes it' }).locator('input').isChecked(), 'and it is ticked by default');
    await sam.click('.sheet .kind-seg button:has-text("Boggle")'); await wait(200);
    t.ok(!(await sam.locator('.sheet label.switch', { hasText: 'End the round as soon as someone finishes it' }).isVisible()), 'and hides it for a game that is not the word game');
    await sam.click('.sheet .kind-seg button:has-text("Word game")'); await wait(200);
    await sam.locator('.sheet label.switch', { hasText: 'End the round as soon as someone finishes it' }).locator('input').check();
    await sam.evaluate(() => { for (const b of [...document.querySelectorAll('.sheet label.check')]) if (/Priya/.test(b.textContent) && !b.querySelector('input').checked) b.querySelector('input').click(); });
    await sam.click('.sheet button[type=submit]');
    await sam.waitForSelector('.wg-input, .gk', { timeout: 8000 });
    const fresh = (await call(S, '/api/game/mine', undefined, as('sam'))).j.games.find(x => x.status !== 'ended');
    t.ok(fresh.raceToFinish === true, 'the game created from the sheet has the setting on');
    await call(S, '/api/game/join', { id: fresh.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === fresh.id).word = 'crane'; });
    await call(S, '/api/game/guess', { id: fresh.id, word: 'crane' }, as('sam'));
    await sam.reload(); await sam.waitForSelector('.wg-game, .gk', { timeout: 8000 });
    if (await sam.$('.gk')) { await sam.click('.gk .tk-btn:has-text("Close game")'); await wait(900); await sam.click('.gk .tk-btn.armed'); await wait(600); }
    t.ok(/Sam Okafor solved it first, so the round ended there and then\./.test(await sam.innerText('.view, #app')), "the ended screen says who solved it first");
    await sam.ctx.close();
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
