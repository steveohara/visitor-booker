'use strict';
// Wordcross web push: when someone plays a word, passes or swaps tiles, every OTHER player in the round gets a push saying
// what happened (the player whose turn it now is is told so), never the mover, and a newer push replaces an older one for
// the same game. A real encrypted push is sent to a stand-in push service and decrypted here to check what it says.
const webpush = require('web-push');
const { suite, startApp, pushStub, pushSubscriptionFor, decryptPush, call, makeUsers, asUser, until, wait } = require('./helpers');

const VAPID = webpush.generateVAPIDKeys();

(async () => {
  const t = suite('Wordcross push');
  const push = await pushStub();
  const S = await startApp({ accounts: true, env: {
    VAPID_PUBLIC_KEY: VAPID.publicKey, VAPID_PRIVATE_KEY: VAPID.privateKey, VAPID_SUBJECT: 'mailto:ops@example.org',
    NODE_EXTRA_CA_CERTS: push.certFile,
  } });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));
    const device = {};
    for (const k of ['sam', 'priya', 'tom']) {
      device[k] = pushSubscriptionFor(push, '/push/' + k + '-phone');
      await post(k, '/api/push/subscribe', { subscription: device[k].subscription });
    }
    const pathOf = k => new URL(device[k].subscription.endpoint).pathname;
    const since = n => push.seen.slice(n);
    const toUser = (n, k) => since(n).filter(x => x.url === pathOf(k));
    const settle = async () => { await wait(700); };   // pushes go out after the reply; wait for them all, so "nobody else got one" is a real check

    let g = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id, users.tom.id] })).j;
    await post('priya', '/api/game/join', { id: g.id });
    await post('tom', '/api/game/join', { id: g.id });
    await until(() => toUser(0, 'priya').length && toUser(0, 'tom').length);   // the invitations (push-only) go out first; let them all arrive before looking for anything else
    await settle();
    let mark = push.seen.length;
    await post('sam', '/api/game/wordcross/start', { id: g.id });
    await settle();
    t.ok(push.seen.length === mark, 'starting the round does not send a move notification');
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === g.id);
      game.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N'];
      game.players[users.priya.id].rack = ['S', 'N', 'N', 'N', 'N', 'N', 'N'];
      game.players[users.tom.id].rack = ['N', 'N', 'N', 'N', 'N', 'N', 'N'];
      game.bag = Array(50).fill('E');
    });

    // ---- a word: both other players are told, with the word and the points; the next player is told it is their turn
    mark = push.seen.length;
    let r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 6, letter: 'C' }, { row: 7, col: 7, letter: 'A' }, { row: 7, col: 8, letter: 'T' }] });
    t.ok(r.ok, 'Sam plays CAT');
    await until(() => toUser(mark, 'priya').length && toUser(mark, 'tom').length);
    await settle();
    const toPriya = decryptPush(device.priya, toUser(mark, 'priya')[0].body), toTom = decryptPush(device.tom, toUser(mark, 'tom')[0].body);
    t.ok(/Sam Okafor played CAT for 10 points\./.test(toPriya.body) && /Sam Okafor played CAT for 10 points\./.test(toTom.body), `both other players are told who played what for how many points: ${toPriya.body} / ${toTom.body}`);
    t.ok(toPriya.title === 'Your turn in Wordcross' && /It is your turn\.$/.test(toPriya.body), "Priya, whose turn it now is, is told so in the title and the message");
    t.ok(toTom.title === 'Wordcross' && !/your turn/i.test(toTom.body), "Tom, who has to wait, gets the plain notification");
    t.ok(toUser(mark, 'sam').length === 0, 'the player who moved gets nothing');
    t.ok(toPriya.url.endsWith('/play/game/' + g.id) && toPriya.tag === 'wordcross-' + g.id && toPriya.quiet === true, `it opens the game and replaces the previous notification for it: ${JSON.stringify(toPriya)}`);

    // ---- a pass and an exchange hand the turn on too, so the next player hears about those as well
    mark = push.seen.length;
    r = await post('priya', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.ok, 'Priya passes');
    await until(() => toUser(mark, 'tom').length && toUser(mark, 'sam').length);
    await settle();
    let p = decryptPush(device.tom, toUser(mark, 'tom')[0].body);
    t.ok(p.title === 'Your turn in Wordcross' && /Priya Nair passed\./.test(p.body), `a pass is announced, and Tom is told it is his turn: ${p.body}`);
    t.ok(toUser(mark, 'sam').length === 1 && toUser(mark, 'priya').length === 0, 'Sam is told too; Priya, who passed, is not');
    mark = push.seen.length;
    r = await post('tom', '/api/game/wordcross/exchange', { id: g.id, letters: ['N', 'N', 'N'] });
    t.ok(r.ok, 'Tom swaps 3 tiles');
    await until(() => toUser(mark, 'sam').length && toUser(mark, 'priya').length);
    await settle();
    p = decryptPush(device.sam, toUser(mark, 'sam')[0].body);
    t.ok(/Tom Becker swapped 3 tiles\./.test(p.body) && p.title === 'Your turn in Wordcross', `an exchange is announced the same way: ${p.body}`);

    // ---- a refused move sends nothing
    mark = push.seen.length;
    r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 0, col: 0, letter: 'Q' }] });
    t.ok(r.status === 400, 'a move that breaks a rule is refused');
    await settle();
    t.ok(push.seen.length === mark, 'and nothing is sent about it');

    // ---- the end of the round is said so, and someone with no device registered is simply skipped
    // Priya's pass and Tom's exchange already count as two in a row, so Sam passing as well ends the round.
    await post('sam', '/api/push/unsubscribe', { endpoint: device.sam.subscription.endpoint });
    mark = push.seen.length;
    r = await post('sam', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.ok && r.j.status === 'ended', 'a full round of passes and exchanges ends the round');
    await until(() => toUser(mark, 'priya').length && toUser(mark, 'tom').length);
    await settle();
    const last = decryptPush(device.priya, toUser(mark, 'priya')[0].body);
    t.ok(/Sam Okafor passed\. The round is over\.$/.test(last.body) && last.title === 'Wordcross', `the last move says the round is over, and nobody is told it is their turn: ${last.body}`);
    t.ok(toUser(mark, 'sam').length === 0, 'Sam has no device registered any more, so he gets nothing and nothing breaks');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { push.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
