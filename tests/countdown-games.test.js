'use strict';
// Letters and Numbers on the server: drawing letters/numbers, submitting a word or a calculation, who can see what while the
// round is live, how the round is scored and ends, and the longest word that could have been made from the letters drawn,
// shown once the round is over.
const { suite, startApp, call, makeUsers, asUser, dropGames } = require('./helpers');

(async () => {
  const t = suite('Countdown games (Letters and Numbers) API');
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]), id = k => users[k].id;
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));
    const state = async (k, gid) => (await get(k, '/api/game/state?id=' + gid)).j;
    const end = gid => S.patchDb(d => { d.games.find(x => x.id === gid).deadline = Date.now() - 1000; });
    const setLetters = (gid, letters) => S.patchDb(d => { d.games.find(x => x.id === gid).letters = letters.split(''); });

    // ---------- a Letters game starts as a lobby, letters are drawn only once it is started
    let g = (await post('sam', '/api/game/create', { type: 'letters', invited: [id('priya')] })).j;
    t.ok(g.type === 'letters' && g.status === 'lobby' && g.letters === undefined, 'a Letters game starts as a lobby, with nothing drawn yet');
    await post('priya', '/api/game/join', { id: g.id });
    t.ok((await post('priya', '/api/game/start', { id: g.id })).status === 403, 'only the host can start the round');
    let r = await post('sam', '/api/game/start', { id: g.id });
    t.ok(r.ok && r.j.status === 'live' && r.j.letters.length === 9, 'the host starts it, and nine letters are drawn');
    t.ok(r.j.letters.every(c => /^[A-Z]$/.test(c)), 'all nine are single capital letters');
    const vowels = c => 'AEIOU'.includes(c);
    t.ok(r.j.letters.filter(vowels).length >= 3, 'at least three are vowels, the classic Countdown rule');

    // ---------- submitting a word
    await setLetters(g.id, 'STATIONER');
    r = await post('sam', '/api/game/submit', { id: g.id, word: 'rat' });
    t.ok(r.ok && r.j.players[id('sam')].submitted, 'a short valid word is accepted');
    t.ok((await post('sam', '/api/game/submit', { id: g.id, word: 'zz' })).status === 400, 'too short is refused');
    t.ok((await post('sam', '/api/game/submit', { id: g.id, word: 'statione' + 'xyz' })).status === 400, "a word that can't be made from the letters is refused");
    t.ok((await post('sam', '/api/game/submit', { id: g.id, word: 'zzzzz' })).status === 400, 'a word not in the dictionary is refused');
    r = await post('sam', '/api/game/submit', { id: g.id, word: 'ratio' });
    t.ok(r.ok, 'a longer valid word replaces the shorter one as the best submission');
    t.ok((await post('priya', '/api/game/submit', { id: g.id, word: 'rat' })).ok, "each player's submission is their own");

    // ---------- the longest possible word is hidden until the round ends
    const mid = await state('sam', g.id);
    t.ok(mid.status === 'live' && !('longestPossible' in mid), "mid-round, the longest possible word is not sent: it would spoil the round for anyone who hasn't finished");
    t.ok(!('longestPossible' in (await state('priya', g.id))), 'the same is true for every player, not only the host');

    // ---------- the round ends: the longest word submitted wins, and the longest word possible is shown to everyone
    await end(g.id);
    const ended = await state('sam', g.id);
    t.ok(ended.status === 'ended', 'the round ends at the deadline');
    t.ok(ended.players[id('sam')].won && ended.players[id('sam')].points === 'ratio'.length, "the longest word submitted wins, scoring its length (sam's RATIO, 5 points)");
    t.ok(!ended.players[id('priya')].won, 'a shorter word does not win');
    t.ok(ended.longestPossible === 'stationer', `the longest word that could have been made from STATIONER is shown: ${ended.longestPossible}`);
    const left = ended.letters.map(c => c.toLowerCase());
    let formable = true;
    for (const c of ended.longestPossible) { const i = left.indexOf(c); if (i === -1) { formable = false; break; } left.splice(i, 1); }
    t.ok(formable, 'and it really can be spelled from the nine letters that were drawn, each used at most as often as it appears');
    t.ok((await state('priya', g.id)).longestPossible === 'stationer', 'every player sees the same answer, not only the winner');
    t.ok((await get('tom', '/api/game/state?id=' + g.id)).status === 404, 'a stranger still cannot see the game at all');

    // ---------- a round nobody finished still shows the longest possible word
    await dropGames(S, users.sam); await dropGames(S, users.priya);
    const g2 = (await post('sam', '/api/game/create', { type: 'letters', invited: [] })).j;
    await post('sam', '/api/game/start', { id: g2.id });
    await setLetters(g2.id, 'STATIONER');
    await end(g2.id);
    const none = await state('sam', g2.id);
    t.ok(none.status === 'ended' && !none.players[id('sam')].won && none.players[id('sam')].points === 0, 'nobody submitting a word means no winner');
    t.ok(none.longestPossible === 'stationer', 'but the longest possible word is still shown, so a player can see what they missed');

    // ---------- a lobby that nobody starts has no letters, so there is nothing to compute a longest word from
    await dropGames(S, users.sam);
    const g3 = (await post('sam', '/api/game/create', { type: 'letters', invited: [] })).j;
    await S.patchDb(d => { d.games.find(x => x.id === g3.id).createdAt = Date.now() - 31 * 60_000; });   // past the 30-minute lobby limit
    const expired = await state('sam', g3.id);
    t.ok(expired.status === 'ended' && !('longestPossible' in expired), 'a lobby nobody started simply expires, with no letters and so no longest word to show');

    // ---------- Numbers is unaffected: no letters, no longestPossible field
    await dropGames(S, users.sam);
    const n = (await post('sam', '/api/game/create', { type: 'numbers', invited: [] })).j;
    await post('sam', '/api/game/start', { id: n.id });
    await end(n.id);
    t.ok(!('longestPossible' in (await state('sam', n.id))), 'a Numbers round never gets a longestPossible field');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
