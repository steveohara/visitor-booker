'use strict';
// Wordcross's optional time limit for each turn, on the server: setting it when the game is made (off by default, kept between 10 seconds and a day),
// the clock starting with the round and again with every turn, a turn that runs out counting as a pass that costs 5 points (so a whole round of passes and
// time-outs ends a stuck round), a move that arrives too late being refused with a reason, the moment's grace for a move already on its way, several turns
// running out between two looks, a leaver's turn passing to the next player with a fresh clock, a game with no limit never timing out, and the clock
// working with nobody looking: the server's own timer passes the turn, saves it and tells the next player by push. Times are rigged in the data
// (S.patchDb), never waited out, except the one short wait for the timer itself.
const webpush = require('web-push');
const { suite, startApp, pushStub, pushSubscriptionFor, decryptPush, call, makeUsers, asUser, dropGames, readTenantDb, until, wait } = require('./helpers');

const VAPID = webpush.generateVAPIDKeys();

(async () => {
  const t = suite('Wordcross turn limit API');
  const push = await pushStub();
  const S = await startApp({ accounts: true, env: {
    VAPID_PUBLIC_KEY: VAPID.publicKey, VAPID_PRIVATE_KEY: VAPID.privateKey, VAPID_SUBJECT: 'mailto:ops@example.org',
    NODE_EXTRA_CA_CERTS: push.certFile,
  } });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));
    const state = async (k, g) => (await get(k, '/api/game/state?id=' + g.id)).j;
    const free = async () => { for (const k of Object.keys(users)) await dropGames(S, users[k]); };   // a person is in one game at a time
    const mk = async (host, others, extra = {}) => {
      let g = (await post(host, '/api/game/create', { type: 'wordcross', invited: others.map(k => users[k].id), ...extra })).j;
      for (const k of others) await post(k, '/api/game/join', { id: g.id });
      return (await post(host, '/api/game/wordcross/start', { id: g.id })).j;
    };
    const rig = (g, fn) => S.patchDb(d => fn(d.games.find(x => x.id === g.id)));
    const racks = (game, ks = ['sam', 'priya', 'tom']) => {
      const have = { sam: ['C', 'A', 'T', 'N', 'N', 'N', 'N'], priya: ['S', 'N', 'N', 'N', 'N', 'N', 'N'], tom: ['N', 'N', 'N', 'N', 'N', 'N', 'N'] };
      for (const k of ks) if (game.players[users[k].id]) game.players[users[k].id].rack = have[k];
      game.bag = Array(50).fill('E');
    };
    const CAT = [{ row: 7, col: 6, letter: 'C' }, { row: 7, col: 7, letter: 'A' }, { row: 7, col: 8, letter: 'T' }];

    // ---- setting it when the game is made: off unless chosen, and only a sensible number
    const lobby = async extra => { const r = await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id], ...extra }); if (r.ok) await free(); return r; };
    let r = await lobby({});
    t.ok(r.ok && r.j.turnSeconds === null && r.j.turnDeadline === undefined, 'a game made with no limit has none: turnSeconds is null');
    r = await lobby({ turnSeconds: 120 });
    t.ok(r.ok && r.j.turnSeconds === 120 && r.j.status === 'lobby' && r.j.turnDeadline === undefined, 'a limit of 120 seconds is kept, and no clock runs in the lobby');
    for (const off of [0, '', null, false, '0']) t.ok((await lobby({ turnSeconds: off })).j.turnSeconds === null, `${JSON.stringify(off)} means no limit`);
    t.ok((await lobby({ turnSeconds: '300' })).j.turnSeconds === 300, 'a number sent as text is accepted');
    t.ok((await lobby({ turnSeconds: 5 })).j.turnSeconds === 10, 'too short is made the shortest allowed (10 seconds)');
    t.ok((await lobby({ turnSeconds: 99999999 })).j.turnSeconds === 86400, 'too long is made the longest allowed (a day)');
    r = await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id], turnSeconds: 'soon' });
    t.ok(r.status === 400 && /how long each turn may take/i.test(r.j.error), `something that is not a number is refused, with a reason: ${r.j.error}`);
    r = await post('sam', '/api/game/create', { type: 'wordz', turnSeconds: 60 });
    t.ok(r.ok && r.j.turnSeconds === undefined, 'other games ignore it');
    await free();

    // ---- the clock starts with the round, and starts again with every turn
    let g = await mk('sam', ['priya', 'tom'], { turnSeconds: 120 });
    t.ok(g.status === 'live' && g.turnSeconds === 120 && g.turnDeadline === g.startedAt + 120000, "starting the round starts the first player's clock: the deadline is 120 seconds after the start");
    await rig(g, game => racks(game));
    r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: CAT });
    t.ok(r.ok && r.j.turnId === users.priya.id && r.j.turnDeadline > g.turnDeadline && r.j.turnDeadline <= Date.now() + 120000, "playing a word starts the next player's clock afresh");
    r = await post('priya', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.ok && r.j.turnId === users.tom.id && r.j.turnDeadline > g.turnDeadline, 'a pass does too');
    t.ok((await state('sam', g)).turnDeadline === r.j.turnDeadline && (await state('priya', g)).turnSeconds === 120, 'everyone sees the same deadline and limit');

    // ---- a turn that runs out is a pass: Tom's clock ran out 5 seconds ago
    let gone;
    await rig(g, game => { gone = Date.now() - 5000; game.turnDeadline = gone; });
    r = await get('sam', '/api/game/state?id=' + g.id);
    t.ok(r.j.status === 'live' && r.j.turnId === users.sam.id, "Tom's turn has been passed on to Sam");
    t.ok(r.j.lastMove.kind === 'timeout' && r.j.lastMove.by === users.tom.id && r.j.lastMove.byName === 'Tom Becker', `the last move says it was a time-out, and whose: ${JSON.stringify(r.j.lastMove)}`);
    t.ok(r.j.turnDeadline === gone + 120000, "Sam's clock started when Tom's ran out, not when someone looked");
    t.ok(r.j.players[users.tom.id].points === -5 && r.j.players[users.tom.id].tiles === 7 && r.j.lastMove.penalty === 5, 'Tom loses 5 points for running out of time, and keeps his tiles');
    t.ok(r.j.players[users.sam.id].points === 10 && r.j.players[users.priya.id].points === 0, "and nobody else's score changes");
    r = await post('tom', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 6, col: 7, letter: 'N' }] });
    t.ok(r.status === 400 && /time ran out/i.test(r.j.error), `a move from the player who ran out is refused, and says why: ${r.j.error}`);
    r = await post('tom', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.status === 400 && /time ran out/i.test(r.j.error), 'so is a late pass');
    t.ok((await post('priya', '/api/game/wordcross/pass', { id: g.id })).j.error === 'It is not your turn.', 'anyone else out of turn is told the ordinary thing');
    t.ok(readTenantDb(S.DATA).games.find(x => x.id === g.id).passes === 2, "Priya's pass and Tom's time-out count as two passes in a row");
    r = await post('sam', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.ok && r.j.status === 'ended' && r.j.endReason === 'passed', 'a pass, a time-out and a pass in a row, one for each of the three players, end the stuck round: a time-out really is a pass');
    t.ok(r.j.turnDeadline === undefined, 'and once the round is over there is no clock');
    await free();

    // ---- the moment's grace: a move whose clock reached zero a moment ago, and was already on its way, still counts
    g = await mk('sam', ['priya'], { turnSeconds: 60 });
    await rig(g, game => { racks(game, ['sam', 'priya']); game.turnDeadline = Date.now() + 100; });
    r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: CAT });
    t.ok(r.ok && r.j.lastMove.kind === 'place' && r.j.players[users.sam.id].points === 10, "Sam's word, played just after his clock reached zero, still counts (a short grace for a move on its way)");
    await free();

    // ---- several turns running out between two looks: each clock started when the one before ran out
    g = await mk('sam', ['priya', 'tom'], { turnSeconds: 120 });
    await rig(g, game => { racks(game); gone = Date.now() - 150000; game.turnDeadline = gone; });
    r = await get('tom', '/api/game/state?id=' + g.id);
    t.ok(r.j.status === 'live' && r.j.turnId === users.tom.id && r.j.lastMove.kind === 'timeout' && r.j.lastMove.by === users.priya.id, "Sam's and then Priya's turns both ran out, so it is Tom's turn, and the last move was Priya's time-out");
    t.ok(r.j.turnDeadline === gone + 240000, "Tom's clock started when Priya's ran out");
    await free();

    // ---- everyone running out ends the round, scored, and nobody is left stuck in it
    g = await mk('sam', ['priya'], { turnSeconds: 60 });
    await rig(g, game => { racks(game, ['sam', 'priya']); gone = Date.now() - 200000; game.turnDeadline = gone; });
    r = await get('sam', '/api/game/state?id=' + g.id);
    t.ok(r.j.status === 'ended' && r.j.endReason === 'passed' && r.j.turnDeadline === undefined, 'two turns in a row running out, with two players, ends the round as a stuck one');
    t.ok(readTenantDb(S.DATA).games.find(x => x.id === g.id).endedAt === gone + 60000, 'it ended at the moment the last clock ran out');
    t.ok(r.j.players[users.sam.id].points === -14 && r.j.players[users.priya.id].points === -12, "each player loses 5 for running out of time, and then the value of their rack, as in any stuck round");
    const lg = (await get('sam', '/api/game/league')).j.leagues.wordcross;
    t.ok(lg.rows.some(x => x.name === 'Sam Okafor' && x.played >= 1) && lg.rows.some(x => x.name === 'Priya Nair' && x.played >= 1), 'and the round is in the league');
    t.ok((await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id] })).ok, 'a finished round does not keep anyone from starting another game');
    await free();

    // ---- a game with no limit never times out, however old its turn is
    g = await mk('sam', ['priya']);
    t.ok(g.turnSeconds === null && g.turnDeadline === undefined, 'a game with no limit has no deadline');
    await rig(g, game => { game.turnDeadline = Date.now() - 999999; game.startedAt -= 999999; });
    r = await get('sam', '/api/game/state?id=' + g.id);
    t.ok(r.j.status === 'live' && r.j.turnId === users.sam.id && r.j.lastMove === null, 'nobody is passed on: it is still Sam\'s turn');
    await free();

    // ---- leaving on your turn: the next player gets a full clock
    g = await mk('sam', ['priya', 'tom'], { turnSeconds: 120 });
    await rig(g, game => { game.turnDeadline = Date.now() + 20000; });
    await post('sam', '/api/game/leave', { id: g.id });
    r = await get('priya', '/api/game/state?id=' + g.id);
    t.ok(r.j.status === 'live' && r.j.turnId === users.priya.id && r.j.turnDeadline > Date.now() + 100000, "when Sam leaves on his turn, Priya's clock starts in full, not with the little that was left on his");
    await post('tom', '/api/game/leave', { id: g.id });
    r = await get('priya', '/api/game/state?id=' + g.id);
    t.ok(r.j.status === 'ended' && r.j.endReason === 'left' && r.j.turnDeadline === undefined, 'and with too few players left the round ends, with no clock');
    await free();

    // ---- the clock with nobody looking: the server's own timer passes the turn, saves it and tells the next player. No request is made for the game
    // until after it has happened, so this is the timer and not a look at the game doing it.
    const device = {};
    for (const k of ['sam', 'priya']) { device[k] = pushSubscriptionFor(push, '/push/' + k + '-phone'); await post(k, '/api/push/subscribe', { subscription: device[k].subscription }); }
    const pathOf = k => new URL(device[k].subscription.endpoint).pathname;
    g = await mk('sam', ['priya'], { turnSeconds: 60 });
    await until(() => push.seen.some(x => x.url === pathOf('priya')));   // the invitation (push only) goes out first
    await wait(500);
    await rig(g, game => { racks(game, ['sam', 'priya']); game.turnDeadline = Date.now() + 1500; });
    const mark = push.seen.length;
    const saved = () => readTenantDb(S.DATA).games.find(x => x.id === g.id);
    t.ok(saved().lastMove == null, 'nothing has happened yet');
    const ok = await until(() => saved().lastMove && saved().lastMove.kind === 'timeout', 12000, 200);
    t.ok(ok && saved().lastMove.by === users.sam.id && saved().turn === 1, "with nobody asking, Sam's turn was passed on by the server's own timer and saved");
    await until(() => push.seen.slice(mark).some(x => x.url === pathOf('priya')) && push.seen.slice(mark).some(x => x.url === pathOf('sam')), 8000, 100);
    const toPriya = push.seen.slice(mark).filter(x => x.url === pathOf('priya')), toSam = push.seen.slice(mark).filter(x => x.url === pathOf('sam'));
    const pp = toPriya.length && decryptPush(device.priya, toPriya[0].body), ps = toSam.length && decryptPush(device.sam, toSam[0].body);
    t.ok(pp && pp.title === 'Your turn in Wordcross' && /Sam Okafor ran out of time, lost 5 points and passed\. It is your turn\.$/.test(pp.body), `Priya is told it is her turn, and why: ${pp && pp.body}`);
    t.ok(ps && ps.title === 'Wordcross' && /Sam Okafor ran out of time, lost 5 points and passed\.$/.test(ps.body), `Sam is told too, with no "your turn": ${ps && ps.body}`);
    t.ok(toPriya.length === 1 && toSam.length === 1, 'one notification each');
    r = await get('priya', '/api/game/state?id=' + g.id);
    t.ok(r.j.turnId === users.priya.id && r.j.myTurn === true && r.j.turnDeadline > Date.now() + 40000, "and Priya's own clock is running when she looks");

    // ---- a restart keeps the clocks: the deadline is saved, and a turn that ran out while the server was off is passed on when it starts again
    await rig(g, game => { game.turnDeadline = Date.now() - 10000; });
    r = await get('priya', '/api/game/state?id=' + g.id);
    t.ok(r.j.status === 'ended' && r.j.lastMove.kind === 'timeout' && r.j.lastMove.by === users.priya.id, "a turn that ran out while the server was off is passed on as soon as it starts again (here, with Sam's time-out before it, that ends the two-player round)");
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { push.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
