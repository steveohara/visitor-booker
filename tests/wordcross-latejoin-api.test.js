'use strict';
// Coming into a Wordcross round that is already under way, either because the person was invited and joins late, or because they asked to join and
// someone in the game let them in. They must be dealt tiles from the bag and get their turn, after everyone already playing; and a full game or an
// empty bag turns them away rather than seating someone with nothing to play.
const { suite, startApp, call, makeUsers, asUser } = require('./helpers');

(async () => {
  const t = suite('Wordcross late join API');
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker', dev: 'Dev Shah', ivy: 'Ivy Zhang', max: 'Max Rowe' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));
    const state = async (k, id) => (await call(S, '/api/game/state?id=' + id, undefined, as(k))).j;
    const dbGame = async id => (await S.patchDb(d => { S.__g = JSON.parse(JSON.stringify(d.games.find(x => x.id === id))); }), S.__g);

    // ---- an invited person who joins after the round has started
    let g = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id, users.dev.id] })).j;
    await post('priya', '/api/game/join', { id: g.id });
    await post('sam', '/api/game/wordcross/start', { id: g.id });
    let r = await post('dev', '/api/game/join', { id: g.id });
    t.ok(r.ok, 'an invited person can still join once the round is under way');
    let s = await state('dev', g.id);
    t.ok(s.players[users.dev.id].tiles === 7 && s.players[users.dev.id].rack.length === 7, 'the late joiner is dealt 7 tiles, and sees them');
    t.ok(s.bagCount === 100 - 21, 'the tiles come out of the bag: ' + s.bagCount + ' left');
    t.ok(s.turnOrder.map(p => p.id).join() === [users.sam.id, users.priya.id, users.dev.id].join(), 'they take their turn after everyone who was already playing');
    t.ok(s.turnId === users.sam.id, "it is still the same person's turn as before they came in");
    t.ok((await state('sam', g.id)).players[users.dev.id].rack === undefined, "nobody else can see the late joiner's rack");
    r = await post('dev', '/api/game/join', { id: g.id });
    t.ok(r.ok && (await state('dev', g.id)).players[users.dev.id].tiles === 7 && (await state('dev', g.id)).bagCount === 100 - 21, 'joining twice does not deal a second rack');
    r = await post('dev', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.status === 400, 'it is not their turn yet');
    await post('sam', '/api/game/wordcross/pass', { id: g.id });
    await post('priya', '/api/game/wordcross/pass', { id: g.id });
    s = await state('dev', g.id);
    t.ok(s.turnId === users.dev.id && s.myTurn === true, 'the turn comes round to the late joiner');
    r = await post('dev', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.ok && (await state('sam', g.id)).status === 'ended', 'they can play (here, pass), and the late joiner counts in the round of passes that ends a stuck game (three passes, three players)');

    // ---- someone who asked to join, and was let in
    await S.patchDb(d => { d.games = d.games.filter(x => x.id !== g.id); });
    g = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id] })).j;
    await post('priya', '/api/game/join', { id: g.id });
    await post('sam', '/api/game/wordcross/start', { id: g.id });
    t.ok((await post('tom', '/api/game/request', { id: g.id })).ok, 'a person who was not invited can ask to join a live round');
    r = await post('priya', '/api/game/admit', { id: g.id, userId: users.tom.id });
    t.ok(r.ok, 'someone in the game lets them in');
    s = await state('tom', g.id);
    t.ok(s.players[users.tom.id].tiles === 7 && s.players[users.tom.id].rack.length === 7, 'the person let in is dealt 7 tiles');
    t.ok(s.turnOrder.map(p => p.id).join() === [users.sam.id, users.priya.id, users.tom.id].join(), 'and is added to the end of the turn order');
    t.ok(s.turnId === users.sam.id && s.myTurn === false, 'it is not their turn until the others have played');
    await post('sam', '/api/game/wordcross/pass', { id: g.id });
    await post('priya', '/api/game/wordcross/pass', { id: g.id });
    t.ok((await state('tom', g.id)).myTurn === true, 'their turn comes');
    t.ok(!(await dbGame(g.id)).requests.length, 'the request is gone');

    // ---- a game with a time limit: the late joiner is not put on the clock early
    await S.patchDb(d => { d.games = d.games.filter(x => x.id !== g.id); });
    g = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id, users.ivy.id], turnSeconds: 120 })).j;
    await post('priya', '/api/game/join', { id: g.id });
    await post('sam', '/api/game/wordcross/start', { id: g.id });
    const before = (await dbGame(g.id)).turnDeadline;
    await post('ivy', '/api/game/join', { id: g.id });
    t.ok((await dbGame(g.id)).turnDeadline === before && (await state('ivy', g.id)).turnId === users.sam.id, "someone joining does not restart the host's turn clock");

    // ---- a full game is still full, and an empty bag turns a newcomer away
    await post('max', '/api/game/request', { id: g.id });
    r = await post('sam', '/api/game/admit', { id: g.id, userId: users.max.id });
    t.ok(r.ok && (await state('max', g.id)).players[users.max.id].tiles === 7, 'a fourth player is let in');
    await S.patchDb(d => { d.games.find(x => x.id === g.id).bag = []; });
    await S.patchDb(d => { d.games = d.games.filter(x => x.id !== g.id); });
    g = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id, users.tom.id] })).j;
    await post('priya', '/api/game/join', { id: g.id });
    await post('sam', '/api/game/wordcross/start', { id: g.id });
    await S.patchDb(d => { d.games.find(x => x.id === g.id).bag = []; });
    r = await post('tom', '/api/game/join', { id: g.id });
    t.ok(r.status === 400 && /bag is empty/i.test(r.j.error) && !(await state('sam', g.id)).players[users.tom.id], 'with the bag empty, an invited person who joins late is turned away and not seated with nothing');
    await post('dev', '/api/game/request', { id: g.id });
    r = await post('sam', '/api/game/admit', { id: g.id, userId: users.dev.id });
    t.ok(r.status === 400 && /bag is empty/i.test(r.j.error) && !(await state('sam', g.id)).players[users.dev.id], 'and so is someone let in after asking');

    // ---- before the round starts nothing is dealt: the start does it for everyone
    await S.patchDb(d => { d.games = d.games.filter(x => x.id !== g.id); });
    g = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id] })).j;
    await post('priya', '/api/game/join', { id: g.id });
    t.ok((await state('priya', g.id)).players[users.priya.id].tiles === 0, 'in the lobby nobody has tiles yet');
    await post('sam', '/api/game/wordcross/start', { id: g.id });
    s = await state('priya', g.id);
    t.ok(s.players[users.priya.id].tiles === 7 && s.turnOrder.length === 2, 'starting deals everyone in');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
