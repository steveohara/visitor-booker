'use strict';
// Annagram: the same "race to finish" setting as the word game (on by default from the New game sheet, see game-race.test.js
// for the sheet and the UI message) ends the round there and then for everyone the moment the first person solves it, instead
// of waiting for everyone to solve it or for time to run out. Server-side rules, API only.
const { suite, startApp, call, makeUsers, asUser } = require('./helpers');

(async () => {
  const t = suite('Annagram: race to finish');
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));
    const truthOf = async gid => { let found; await S.patchDb(d => { found = JSON.parse(JSON.stringify(d.games.find(x => x.id === gid))); }); return found; };
    const leaveAll = async k => { for (const x of (await get(k, '/api/game/mine')).j.games) if (x.status !== 'ended') await post(k, '/api/game/leave', { id: x.id }); };

    // ---------- the setting defaults to off for a raw API call that does not ask for it (the sheet is what ticks it by default)
    let g = (await post('sam', '/api/game/create', { type: 'anagram', theme: 'geography', invited: [users.priya.id], minutes: 30 })).j;
    t.ok(g.raceToFinish === false, 'the setting defaults to off when not asked for');
    await leaveAll('sam');

    // ---------- with it on, the first solve ends the round at once, even though Priya is still trying and the deadline is far off
    g = (await post('sam', '/api/game/create', { type: 'anagram', theme: 'geography', invited: [users.priya.id], minutes: 30, raceToFinish: true })).j;
    t.ok(g.raceToFinish === true, 'the setting is on when asked for');
    await post('priya', '/api/game/join', { id: g.id });
    const answer = (await truthOf(g.id)).word;
    const r = await post('sam', '/api/game/solve', { id: g.id, word: answer });
    t.ok(r.j.status === 'ended' && r.j.players[users.sam.id].won === true, 'solving it ends the round at once and marks the solver as the winner');
    t.ok((await post('priya', '/api/game/solve', { id: g.id, word: answer })).status === 400, 'and Priya can no longer try, even though she never got a turn');
    const priyaView = (await get('priya', '/api/game/state?id=' + g.id)).j;
    t.ok(priyaView.players[users.priya.id].won === false && priyaView.players[users.priya.id].solved === false, 'she is finalised as not having solved it');
    await leaveAll('sam'); await leaveAll('priya');

    // ---------- control: without the setting, Sam solving it first does not stop Priya from having her own turn
    const g2 = (await post('sam', '/api/game/create', { type: 'anagram', theme: 'history', invited: [users.priya.id], minutes: 30 })).j;
    await post('priya', '/api/game/join', { id: g2.id });
    const answer2 = (await truthOf(g2.id)).word;
    const r2 = await post('sam', '/api/game/solve', { id: g2.id, word: answer2 });
    t.ok(r2.j.status === 'live', 'without the setting the round stays live for Priya after Sam solves it');
    t.ok((await post('priya', '/api/game/solve', { id: g2.id, word: answer2 })).j.result.kind === 'solved', 'and she can still solve it herself');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
