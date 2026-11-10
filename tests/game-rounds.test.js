'use strict';
// A game is a series of rounds played by the same people, one after another: starting fresh begins round 1 of a new
// series; "Play again" (or the alphabet board's New game key, which calls the same thing) carries the series on to the
// next round, and the game remembers who won each round so far. Server-side rules, API only, across a representative
// mix of game types: the word game (an individually-scored type), Connections played as a team (a shared result) and
// Connections played against each other (a named winner).
const { suite, startApp, call, makeUsers, asUser, readTenantDb } = require('./helpers');

(async () => {
  const t = suite('Rounds and series');
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));
    const leaveAll = async k => { for (const x of (await get(k, '/api/game/mine')).j.games) if (x.status !== 'ended') await post(k, '/api/game/leave', { id: x.id }); };

    // ---------- starting fresh is always round 1 of its own series, whether or not a stray fromId is sent
    let g1 = (await post('sam', '/api/game/create', { invited: [users.priya.id] })).j;
    t.ok(g1.roundNo === 1, 'a brand-new game starts at round 1');
    await leaveAll('sam');
    const stray = (await post('sam', '/api/game/create', { invited: [], fromId: 'not-a-real-id' })).j;
    t.ok(stray.roundNo === 1, "a fromId that doesn't match anything just starts a fresh round 1, rather than erroring");
    await leaveAll('sam');

    // ---------- the word game: round 1, then "Play again" (fromId) carries the series to round 2
    g1 = (await post('sam', '/api/game/create', { invited: [users.priya.id], minutes: 30 })).j;
    await post('priya', '/api/game/join', { id: g1.id });
    await S.patchDb(d => { d.games.find(x => x.id === g1.id).word = 'crane'; });
    await post('sam', '/api/game/guess', { id: g1.id, word: 'crane' });
    await post('priya', '/api/game/guess', { id: g1.id, word: 'trace' });
    await S.patchDb(d => { d.games.find(x => x.id === g1.id).deadline = Date.now() - 1000; });
    const end1 = (await get('sam', '/api/game/state?id=' + g1.id)).j;
    t.ok(end1.status === 'ended' && end1.series.length === 1 && end1.series[0].roundNo === 1 && end1.series[0].mine === true, 'round 1 on its own: one round in the series so far, and it is the one being looked at');
    t.ok(end1.series[0].result.kind === 'players' && end1.series[0].result.winners[0].name === 'Sam Okafor' && end1.series[0].result.winners[0].points > 0, 'with Sam named as the winner and his points');

    const g2 = (await post('sam', '/api/game/create', { invited: [users.priya.id], minutes: 30, fromId: g1.id })).j;
    t.ok(g2.seriesId === g1.seriesId && g2.roundNo === 2, '"Play again" (fromId) keeps the same series and counts up to round 2');
    await post('priya', '/api/game/join', { id: g2.id });
    const end2 = (await get('priya', '/api/game/state?id=' + g2.id)).j;
    t.ok(end2.series.length === 2, "and now looking back shows both rounds, Priya's own device included");
    t.ok(end2.series[0].roundNo === 1 && end2.series[0].result.winners[0].name === 'Sam Okafor', 'round 1 still shows its own result, found again on demand (not cached stale)');
    t.ok(end2.series[1].roundNo === 2 && end2.series[1].mine === true && end2.series[1].status === 'live', 'round 2 is the one in progress, correctly marked as still playing');
    await S.patchDb(d => { d.games.find(x => x.id === g2.id).deadline = Date.now() - 1000; });
    const end2b = (await get('sam', '/api/game/state?id=' + g2.id)).j;
    t.ok(end2b.series[1].result.kind === 'none', 'and once round 2 also ends with nobody having solved it, that shows as no winner');
    await leaveAll('sam'); await leaveAll('priya');

    // ---------- Connections as a team: a shared result each round, not an individual one
    let c1 = (await post('sam', '/api/game/create', { type: 'connections', invited: [users.priya.id], maxMistakes: 20 })).j;
    await post('priya', '/api/game/join', { id: c1.id });
    c1 = (await post('sam', '/api/game/connections/start', { id: c1.id })).j;
    const answer1 = readTenantDb(S.DATA).games.find(x => x.id === c1.id).answer;
    const tilesOf = (ans, grp) => ans.map((a, i) => [a, i]).filter(([a]) => a === grp).map(([, i]) => i);
    for (const grp of [0, 1, 2, 3]) await post('sam', '/api/game/connections/guess', { id: c1.id, tiles: tilesOf(answer1, grp) });
    const cend1 = (await get('priya', '/api/game/state?id=' + c1.id)).j;
    t.ok(cend1.series.length === 1 && cend1.series[0].result.kind === 'team' && cend1.series[0].result.won === true && cend1.series[0].result.points > 0, 'a team round in the history shows one shared result, not a named player');

    let c2 = (await post('sam', '/api/game/create', { type: 'connections', invited: [users.priya.id], maxMistakes: 20, fromId: c1.id })).j;
    t.ok(c2.seriesId === c1.seriesId && c2.roundNo === 2, 'Connections "Play again" also carries the series on');
    await post('priya', '/api/game/join', { id: c2.id });
    c2 = (await post('sam', '/api/game/connections/start', { id: c2.id })).j;
    await S.patchDb(d => { d.games.find(x => x.id === c2.id).deadline = Date.now() - 1000; });
    const cend2 = (await get('sam', '/api/game/state?id=' + c2.id)).j;
    t.ok(cend2.series.length === 2 && cend2.series[0].result.won === true && cend2.series[1].result.won === false, 'the second round losing does not change the first round\u2019s own result in the history');
    await leaveAll('sam'); await leaveAll('priya');

    // ---------- Connections against each other: the history names the round's own winner, not a shared team result
    let v1 = (await post('sam', '/api/game/create', { type: 'connections', invited: [users.priya.id], competitive: true, maxMistakes: 20 })).j;
    await post('priya', '/api/game/join', { id: v1.id });
    v1 = (await post('sam', '/api/game/connections/start', { id: v1.id })).j;
    const vanswer = readTenantDb(S.DATA).games.find(x => x.id === v1.id).answer;
    for (const grp of [0, 1, 2, 3]) await post('priya', '/api/game/connections/guess', { id: v1.id, tiles: tilesOf(vanswer, grp) });
    const vend1 = (await get('sam', '/api/game/state?id=' + v1.id)).j;
    t.ok(vend1.series[0].result.kind === 'players' && vend1.series[0].result.winners[0].name === 'Priya Nair', 'a versus round in the history names whoever actually won it');

    // a team round and a versus round never mix into the same series/history, even with the same people
    const mixed = (await post('sam', '/api/game/create', { type: 'connections', invited: [users.priya.id], fromId: v1.id })).j;   // no competitive: true this time
    t.ok(mixed.roundNo === 1 && mixed.seriesId !== v1.seriesId, 'switching between the team game and the versus game starts a new series rather than carrying on the old one');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
