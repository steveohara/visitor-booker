'use strict';
// Connections, "play against each other": each player gets their own board on the same puzzle; the first to find all four
// groups within their own mistake limit wins, which ends the round there and then for everyone; nobody winning before time
// runs out means nobody wins. Server-side rules, API only.
const { suite, startApp, call, makeUsers, asUser, readTenantDb } = require('./helpers');

(async () => {
  const t = suite('Connections API: play against each other');
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));
    const readDb = () => readTenantDb(S.DATA);
    const guess = (k, id, tiles) => post(k, '/api/game/connections/guess', { id, tiles });

    // ---------- making a competitive game
    let r = await post('sam', '/api/game/create', { type: 'connections', invited: [users.priya.id, users.tom.id], competitive: true, maxMistakes: 2 });
    let g = r.j;
    t.ok(g.competitive === true && g.status === 'lobby', 'the game is marked competitive and starts as a lobby, same as a team game');
    await post('priya', '/api/game/join', { id: g.id });
    await post('tom', '/api/game/join', { id: g.id });
    r = await post('sam', '/api/game/connections/start', { id: g.id });
    g = r.j;
    t.ok(g.status === 'live' && Array.isArray(g.grid) && g.grid.length === 16, 'starting the round draws the same kind of 16-word grid');
    t.ok(g.players[users.sam.id].groupsFound === 0 && g.players[users.sam.id].mistakes === 0, 'everyone starts with nothing found and no mistakes, on their own record');

    const answer = readDb().games.find(x => x.id === g.id).answer;
    const tilesOf = group => answer.map((a, i) => [a, i]).filter(([a]) => a === group).map(([, i]) => i);

    // ---------- each player's guesses are their own: Sam finding a group does not show up on Priya's board
    r = await guess('sam', g.id, tilesOf(0));
    t.ok(r.j.result.kind === 'group' && r.j.players[users.sam.id].groupsFound === 1, "Sam's own guess finds a group on his own board");
    t.ok(r.j.players[users.priya.id].groupsFound === 0, "and Priya's count is untouched by Sam's guess");
    r = await get('priya', '/api/game/state?id=' + g.id);
    t.ok(r.j.players[users.sam.id].groupsFound === 1 && r.j.players[users.sam.id].solved === undefined, "Priya can see that Sam has found a group (the count), but not which one -- it is still live");
    t.ok(r.j.players[users.priya.id].solved.length === 0, 'and she can always see her own (empty) progress in full');

    // a wrong guess costs Priya one of her own two mistakes, and does not touch Sam's or the (unused, team-only) shared fields
    r = await guess('priya', g.id, [...tilesOf(1).slice(0, 3), tilesOf(2)[0]]);
    t.ok(r.j.result.kind === 'wrong' && r.j.players[users.priya.id].mistakes === 1, "Priya's wrong guess counts against her own mistake limit");
    t.ok(r.j.players[users.sam.id].mistakes === 0, "and leaves Sam's alone");

    // Priya uses up her two mistakes and is out, but the round carries on for Sam and Tom
    r = await guess('priya', g.id, [...tilesOf(1).slice(0, 3), tilesOf(3)[0]]);
    t.ok(r.j.players[users.priya.id].mistakes === 2 && r.j.players[users.priya.id].finishedAt !== null, 'using up her own mistake limit finishes the round for Priya alone');
    t.ok(r.j.status === 'live', 'but the round is still live for everyone else');
    t.ok((await guess('priya', g.id, tilesOf(1))).status === 400, 'and Priya herself can no longer guess');
    t.ok((await guess('tom', g.id, tilesOf(0))).status === 200, 'while Tom can still play on');

    // ---------- Sam finishes first: the round ends there and then, even though Tom has not finished and the deadline is far off
    await guess('sam', g.id, tilesOf(1));
    r = await guess('sam', g.id, tilesOf(2));
    t.ok(r.j.status !== 'ended', 'three groups is not a win yet');
    r = await guess('sam', g.id, tilesOf(3));
    t.ok(r.j.status === 'ended' && r.j.winnerId === users.sam.id && r.j.winnerName === 'Sam Okafor', 'the fourth group ends the round at once, naming the winner');
    t.ok(r.j.players[users.sam.id].won === true && r.j.players[users.sam.id].points > 0, "Sam is marked as having won, with points");
    t.ok(r.j.players[users.tom.id].won === false, 'and Tom, who was still playing, is finalised as not having won');
    t.ok(Array.isArray(r.j.answer) && Array.isArray(r.j.labels), 'the full answer is revealed to everyone once it has ended');
    const tomView = (await get('tom', '/api/game/state?id=' + g.id)).j;
    t.ok(tomView.players[users.tom.id].solved.length === tomView.players[users.tom.id].groupsFound, "Tom's own groups are shown to him in full now that the round is over");
    t.ok((await guess('sam', g.id, tilesOf(0))).status === 400, 'no more guesses once the round has ended');

    // ---------- control: nobody solving it before the deadline means nobody wins
    const g2 = (await post('sam', '/api/game/create', { type: 'connections', invited: [users.priya.id], competitive: true })).j;
    await post('priya', '/api/game/join', { id: g2.id });
    await post('sam', '/api/game/connections/start', { id: g2.id });
    const answer2 = readDb().games.find(x => x.id === g2.id).answer;
    const tilesOf2 = group => answer2.map((a, i) => [a, i]).filter(([a]) => a === group).map(([, i]) => i);
    await guess('sam', g2.id, tilesOf2(0));
    await S.patchDb(d => { d.games.find(x => x.id === g2.id).deadline = Date.now() - 1000; });
    r = await get('sam', '/api/game/state?id=' + g2.id);
    t.ok(r.j.status === 'ended' && r.j.winnerId === null, 'time running out with nobody on all four groups ends the round with no winner');
    t.ok(r.j.players[users.sam.id].won === false && r.j.players[users.sam.id].groupsFound === 1, "Sam's one group is kept, but he is not a winner");

    // ---------- the two modes do not mix up each other's scoring: the connections league still has rows for both
    const lg = (await get('sam', '/api/game/league')).j.leagues.connections;
    t.ok(lg.rows.some(x => x.name === 'Sam Okafor') && lg.rows.some(x => x.name === 'Tom Becker'), 'competitive games feed the same Connections league as team games');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
