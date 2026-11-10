'use strict';
// Rounds and series in a real browser: the header says which round you're on, "Next round, same players" carries on
// the same series (not a brand new one), and once there has been more than one round, "This game so far" lists them
// with who won each one.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, dropGames, wait, until } = require('./helpers');

(async () => {
  const t = suite('Rounds and series UI');
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));

    const b = await launch('chrome'); browsers.push(b);
    const g = (await post('sam', '/api/game/create', { invited: [users.priya.id], minutes: 30 })).j;
    await post('priya', '/api/game/join', { id: g.id });
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });

    const sam = await openAs(b, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + g.id });
    await sam.waitForSelector('.wg-game');
    t.ok(/Round 1/.test(await sam.innerText('.wg-head')), 'the header says Round 1 while playing the first round');

    await post('sam', '/api/game/guess', { id: g.id, word: 'crane' });
    await S.patchDb(d => { d.games.find(x => x.id === g.id).deadline = Date.now() - 1000; });
    await sam.reload(); await sam.waitForSelector('.wg-game');
    t.ok(/Round 1/.test(await sam.innerText('.wg-head')) && /finished/.test(await sam.innerText('.wg-head')), 'and still says Round 1 once that round has ended');
    t.ok(!(await sam.$('.wg-history')), 'with only one round played so far, there is nothing to look back on yet');

    await sam.click('text=Next round, same players');
    await sam.waitForSelector('.wg-input, .gk', { timeout: 8000 });
    if (await sam.$('.gk')) { await sam.click('.gk .tk-btn:has-text("Close game")'); await wait(900); await sam.click('.gk .tk-btn.armed'); await wait(600); }
    await sam.waitForSelector('.wg-game');
    t.ok(/Round 2/.test(await sam.innerText('.wg-head')), 'Next round, same players moves on to Round 2 of the same game, not a fresh Round 1');

    const fresh = (await call(S, '/api/game/mine', undefined, as('sam'))).j;
    const g2 = fresh.games.find(x => x.status !== 'ended');
    t.ok(g2 && g2.seriesId === g.seriesId, 'and the server agrees: round 2 is the same series as round 1, not a new one');

    await post('priya', '/api/game/join', { id: g2.id });
    await S.patchDb(d => { d.games.find(x => x.id === g2.id).deadline = Date.now() - 1000; });
    await sam.reload(); await sam.waitForSelector('.wg-game');
    t.ok(await until(async () => !!(await sam.$('.wg-history')), 6000), 'now that two rounds have been played, "This game so far" appears');
    const history = await sam.innerText('.wg-history');
    t.ok(/This game so far/.test(history) && /Round 1/.test(history) && /Sam Okafor/.test(history) && /Round 2/.test(history), `and it lists both rounds with who won: ${history.replace(/\n+/g, ' / ')}`);
    t.ok(sam.errs.length === 0, 'no page errors' + (sam.errs.length ? ': ' + sam.errs.join(' | ') : ''));
    await sam.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
