'use strict';
// Connections on the server: the lobby, starting the shared clock, guessing groups of four tiles, the shared mistake limit, who can see
// what and when, scoring the whole team the same way, and the league.
const fs = require('fs');
const path = require('path');
const { suite, startApp, call, makeUsers, asUser } = require('./helpers');

(async () => {
  const t = suite('Connections API');
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker', dev: 'Dev Shah' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));
    const readDb = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'db.json'), 'utf8'));
    // Games made only to look at belong to Dev, who is dropped from each before the next, because a person is in one game at a time.
    const drop = async k => { for (const x of (await get(k, '/api/game/mine')).j.games) if (x.status !== 'ended') await post(k, '/api/game/leave', { id: x.id }); };
    const side = async body => { await drop('dev'); return post('dev', '/api/game/create', { type: 'connections', invited: [], ...body }); };

    // ---- making a game: a lobby, nothing drawn yet
    let r = await post('sam', '/api/game/create', { type: 'connections', invited: [users.priya.id, users.tom.id] });
    let g = r.j;
    t.ok(r.ok && g.type === 'connections' && g.status === 'lobby', 'a Connections game starts as a lobby');
    t.ok(g.grid === undefined, 'the grid is not sent until the round starts');
    t.ok(g.maxMistakes === 4, 'the default mistake limit is 4');
    r = await side({ minutes: 15, maxMistakes: 2 });
    const custom = r.j;
    t.ok(custom.maxMistakes === 2, 'the host can choose the mistake limit (2)');
    r = await side({ maxMistakes: 99 });
    t.ok(r.j.maxMistakes === 20, 'the mistake limit is capped at 20');
    r = await side({ maxMistakes: 0 });
    t.ok(r.j.maxMistakes === 1, 'the mistake limit cannot go below 1');

    // ---- starting the round
    t.ok((await post('priya', '/api/game/connections/start', { id: g.id })).status === 403, 'only the host can start the round');
    await post('priya', '/api/game/join', { id: g.id });
    r = await post('sam', '/api/game/connections/start', { id: g.id });
    g = r.j;
    t.ok(g.status === 'live' && Array.isArray(g.grid) && g.grid.length === 16, 'starting the round draws a 16-word grid');
    t.ok(new Set(g.grid).size === 16, 'all 16 words are different');
    t.ok(g.labels === undefined && g.answer === undefined, 'the group labels and answer stay hidden while the round is live');
    t.ok(g.solved.length === 0 && g.mistakes === 0, 'nothing is solved yet and there are no mistakes');
    t.ok((await post('sam', '/api/game/connections/start', { id: g.id })).status === 400, 'the round cannot be started twice');

    // ---- working out the real groups from the hidden answer, via a patch, so the test can guess correctly on purpose
    const answer = (readDb()).games.find(x => x.id === g.id).answer;
    const tilesOf = group => answer.map((a, i) => [a, i]).filter(([a]) => a === group).map(([, i]) => i);

    // ---- guessing
    const guess = (k, tiles, id = g.id) => post(k, '/api/game/connections/guess', { id, tiles });
    t.ok((await guess('sam', [0, 1, 2])).status === 400, 'four tiles are required');
    t.ok((await guess('sam', [0, 0, 1, 2])).status === 400, 'four different tiles are required');
    t.ok((await guess('sam', [0, 1, 2, 99])).status === 400, 'tiles must be on the grid');
    t.ok((await guess('tom', [0, 1, 2, 3])).status === 403, 'an invited person must join before guessing');

    // a wrong guess: four tiles that are not all the same group
    const wrongTiles = [...tilesOf(0).slice(0, 3), tilesOf(1)[0]];
    r = await guess('priya', wrongTiles);
    t.ok(r.j.result.kind === 'wrong' && r.j.mistakes === 1, 'a wrong guess counts against the shared mistake limit');
    t.ok(r.j.lastGuess.byName === 'Priya Nair' && r.j.lastGuess.correct === false, 'the last guess is shown, with who made it');

    // a correct guess: one whole group
    r = await guess('sam', tilesOf(0));
    t.ok(r.j.result.kind === 'group' && typeof r.j.result.label === 'string', 'a correct guess is told the label straight away');
    t.ok(r.j.solved.length === 1 && r.j.solved[0].words.length === 4, 'the solved group is locked in for everyone, with its four words');
    t.ok(r.j.mistakes === 1, 'the mistake count is unchanged by a correct guess');
    t.ok((await get('tom', '/api/game/state?id=' + g.id)).status === 200, 'an invited person can still see the game before joining');
    r = await get('priya', '/api/game/state?id=' + g.id);
    t.ok(r.j.solved.length === 1, "a teammate sees the group someone else solved");

    // the same group again is just marked wrong a second time (it is already found, so this guess is not "already solved", it is "wrong")
    r = await guess('priya', tilesOf(0));
    t.ok(r.j.result.kind === 'wrong' && r.j.mistakes === 2, 'guessing an already-solved group again is treated as a wrong guess, not a free pass');

    // solve the rest
    r = await guess('sam', tilesOf(1));
    t.ok(r.j.result.kind === 'group', 'second group solved');
    r = await guess('priya', tilesOf(2));
    t.ok(r.j.result.kind === 'group', 'third group solved');
    r = await guess('sam', tilesOf(3));
    t.ok(r.j.status === 'ended' && r.j.won === true && r.j.solved.length === 4, 'solving all four groups ends the round as a win');
    t.ok(Array.isArray(r.j.labels) && Array.isArray(r.j.answer), 'the labels and full answer are revealed once the round ends');
    t.ok((await guess('sam', tilesOf(0))).status === 400, 'no more guesses once the round has ended');

    // ---- the shared mistake limit ends the round as a loss
    const g2 = (await post('sam', '/api/game/create', { type: 'connections', invited: [users.priya.id], maxMistakes: 2 })).j;
    await post('priya', '/api/game/join', { id: g2.id });
    await post('sam', '/api/game/connections/start', { id: g2.id });
    const answer2 = (readDb()).games.find(x => x.id === g2.id).answer;
    const tilesOf2 = group => answer2.map((a, i) => [a, i]).filter(([a]) => a === group).map(([, i]) => i);
    const wrong2 = [...tilesOf2(0).slice(0, 3), tilesOf2(1)[0]];
    await guess('sam', wrong2, g2.id);
    r = await guess('priya', wrong2, g2.id);
    t.ok(r.j.status === 'ended' && r.j.won === false && r.j.mistakes === 2, 'using up the shared mistake limit ends the round as a loss, for everyone');
    t.ok(Array.isArray(r.j.answer), 'the answer is still revealed when the team runs out of guesses');

    // ---- the clock running out also ends it, win or lose, and only counts groups actually found
    const g3 = (await post('sam', '/api/game/create', { type: 'connections', invited: [] })).j;
    await post('sam', '/api/game/connections/start', { id: g3.id });
    const answer3 = (readDb()).games.find(x => x.id === g3.id).answer;
    const tilesOf3 = group => answer3.map((a, i) => [a, i]).filter(([a]) => a === group).map(([, i]) => i);
    await guess('sam', tilesOf3(0), g3.id);
    await S.patchDb(d => { d.games.find(x => x.id === g3.id).deadline = Date.now() - 1000; });
    r = await get('sam', '/api/game/state?id=' + g3.id);
    t.ok(r.j.status === 'ended' && r.j.won === false && r.j.solved.length === 1, 'time running out ends the round, counting only the groups actually found');

    // ---- the league: the whole team gets the same win/loss and points
    let lg = (await get('sam', '/api/game/league')).j.leagues.connections;
    const row = n => lg.rows.find(x => x.name === n);
    t.ok(row('Sam Okafor').played >= 3 && row('Priya Nair').played >= 2, 'everyone who joined a round is in the league, whether they made the winning guess or not');
    t.ok(row('Sam Okafor').wins >= 1 && row('Priya Nair').wins >= 1, 'a team win scores a win for every player, not only whoever pressed the last correct guess');
    const samStats = row('Sam Okafor'), priyaStats = row('Priya Nair');
    t.ok(samStats.points > 0 && priyaStats.points > 0, 'the team win scored points for both players');
    const samWinRound = (await get('sam', '/api/game/state?id=' + g.id)).j;
    t.ok(samWinRound.players[users.sam.id].points === undefined, 'per-player points are not part of the live/ended game view (scoring is a team outcome, kept in the league)');
    t.ok(lg.scoring.type === 'connections' && lg.scoring.groups === 4, 'the scoring rules are sent with the league');

    // ---- lists and admin
    const mine = (await get('priya', '/api/game/mine')).j.games;
    t.ok(mine.some(x => x.id === g.id && x.type === 'connections'), 'the game appears in the list of games');
    const adm = { ...S.adminHeaders, cookie: users.sam.cookie };
    r = await call(S, '/api/admin/league/reset', {}, adm);
    t.ok(r.ok && (await get('sam', '/api/game/league')).j.leagues.connections.rows.length === 0, 'clearing the leagues clears Connections too');
    r = await call(S, '/api/admin/users/delete', { id: users.priya.id, confirm: 'DELETE' }, adm);
    const g4 = (await post('sam', '/api/game/create', { type: 'connections', invited: [] })).j;
    t.ok(r.ok, 'deleting an account that only ever joined Connections games works');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
