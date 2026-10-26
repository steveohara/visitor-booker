'use strict';
// Annagram on the server: choosing a theme, the jumbled letters and hint, who can see the word, solving, points that fall with time, how a round ends,
// the league, and how it fits with joining and leaving.
const fs = require('fs');
const path = require('path');
const { suite, startApp, call, makeUsers, asUser, ROOT } = require('./helpers');

(async () => {
  const t = suite('Annagram API');
  const S = await startApp({ accounts: true });
  const WORDS = JSON.parse(fs.readFileSync(path.join(ROOT, 'words', 'annagram-words.json'), 'utf8'));
  const sorted = w => w.toLowerCase().split('').sort().join('');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker', dev: 'Dev Shah' });
    const as = k => asUser(users[k]), id = k => users[k].id;
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));
    const state = async (k, gid) => (await get(k, '/api/game/state?id=' + gid)).j;
    const mine = async k => (await get(k, '/api/game/mine')).j.games;
    const leaveAll = async k => { for (const g of await mine(k)) if (g.status !== 'ended') await post(k, '/api/game/leave', { id: g.id }); };
    const make = async (k, body) => { await leaveAll(k); return (await post(k, '/api/game/create', { type: 'anagram', ...body })).j; };
    // The word is kept on the server and not sent to a player before they solve it, so the test reads it from the saved data.
    const truthOf = async gid => { let found; await S.patchDb(d => { found = JSON.parse(JSON.stringify(d.games.find(x => x.id === gid))); }); return found; };

    // ---------- starting a game
    let r = await post('sam', '/api/game/create', { type: 'anagram', invited: [] });
    t.ok(r.status === 400 && /theme/i.test(r.j.error), 'a theme is needed: ' + r.j.error);
    r = await post('sam', '/api/game/create', { type: 'anagram', theme: 'cookery', invited: [] });
    t.ok(r.status === 400, 'and it has to be one of the six');
    let g = (await post('sam', '/api/game/create', { type: 'anagram', theme: 'sport', invited: [id('priya'), id('tom')] })).j;
    t.ok(g.type === 'anagram' && g.status === 'live' && g.theme === 'sport' && g.themeName === 'Sport', 'the host chooses the theme and the game is live at once');
    t.ok(Math.abs((g.deadline - g.createdAt) - 5 * 60_000) < 50, 'with no length chosen it runs for 5 minutes');
    t.ok(g.letters.length >= 8 && g.letters.length === g.length && g.letters.every(c => /^[A-Z]$/.test(c)), `the letters of a word of 8 or more are given: ${g.letters.join('')}`);
    t.ok(typeof g.hint === 'string' && g.hint.length > 5, 'with a hint: ' + g.hint);
    t.ok(g.word === undefined && !JSON.stringify(g).toLowerCase().includes('"word"'), 'but not the word');
    const entry = WORDS.sport.find(([w]) => sorted(w) === sorted(g.letters.join('')));
    t.ok(entry && entry[1] === g.hint && entry[0] !== g.letters.join('').toLowerCase(), 'the letters are those of a sport word, in a jumbled order, with that word\'s hint');
    t.ok(Math.abs(((await make('dev', { theme: 'music', invited: [], minutes: 12 })).deadline - Date.now()) - 12 * 60_000) < 3000, 'the host can choose how many minutes (12)');
    await leaveAll('dev');

    // every theme works, and the words are always 8 or more letters, jumbled, with their own hint
    const bad = [];
    for (const theme of Object.keys(WORDS)) for (let i = 0; i < 4; i++) {
      const x = await make('dev', { theme, invited: [] });
      const found = x.letters && WORDS[theme].find(([w]) => sorted(w) === sorted(x.letters.join('')));
      if (!found || x.letters.length < 8 || found[0] === x.letters.join('').toLowerCase() || found[1] !== x.hint) bad.push(theme);
    }
    t.ok(!bad.length, 'all six themes give a word of 8 or more letters, jumbled, with the right hint' + (bad.length ? ': ' + bad.join() : ''));
    await leaveAll('dev');
    const seen = new Set();
    for (let i = 0; i < 12; i++) seen.add((await make('dev', { theme: 'music', invited: [] })).letters.join(''));
    await leaveAll('dev');
    t.ok(seen.size >= 10, `the words differ from game to game (${seen.size} different in 12)`);

    // ---------- who can see what
    t.ok((await state('priya', g.id)).letters === undefined && (await state('priya', g.id)).hint === undefined, 'someone invited who has not joined cannot see the letters or the hint yet (their own clock has not started)');
    t.ok((await get('dev', '/api/game/state?id=' + g.id)).status === 404, 'a stranger cannot look at the game');
    const listed = (await get('dev', '/api/game/open')).j.games.find(x => x.id === g.id);
    t.ok(listed && listed.theme === 'Sport' && listed.type === 'anagram' && !/hint|letters|word"/.test(JSON.stringify(listed)), 'a stranger sees in the list that it is an Annagram about Sport, and nothing that helps solve it');
    await post('priya', '/api/game/join', { id: g.id });
    const seenByPriya = await state('priya', g.id);
    t.ok(seenByPriya.letters.join('') === g.letters.join('') && seenByPriya.hint === g.hint && seenByPriya.word === undefined, 'once joined, a player sees the same letters and hint, but still not the word');
    t.ok(!(await state('sam', g.id)).players[id('priya')].points && (await state('sam', g.id)).players[id('priya')].solved === false, 'and who has solved it, but not how');

    // ---------- the other routes refuse an Annagram
    t.ok((await post('sam', '/api/game/guess', { id: g.id, word: 'crane' })).status === 400, 'the word-game guess route refuses it');
    t.ok((await post('sam', '/api/game/word', { id: g.id, path: [0, 1, 2] })).status === 404, 'so does the Boggle route');
    t.ok((await post('sam', '/api/game/submit', { id: g.id, word: 'plan' })).status === 404, 'and the Letters route');

    // ---------- solving
    const truth = await truthOf(g.id);
    const answer = truth.word;
    const wrongTry = answer.split('').reverse().join('');
    t.ok((await post('sam', '/api/game/solve', { id: g.id, word: answer.slice(1) })).status === 400 && (await post('sam', '/api/game/solve', { id: g.id, word: '12345678' })).status === 400, 'an attempt has to be a full set of letters');
    r = await post('sam', '/api/game/solve', { id: g.id, word: wrongTry === answer ? answer.slice(1) + answer[0] : wrongTry });
    t.ok(r.ok && r.j.result.kind === 'wrong' && r.j.players[id('sam')].wrong === 1 && !r.j.players[id('sam')].solved && r.j.word === undefined, 'a wrong word is not accepted, scores nothing, and is counted');
    t.ok((await post('dev', '/api/game/solve', { id: g.id, word: answer })).status === 404, 'a stranger cannot try');
    await post('tom', '/api/game/join', { id: g.id });
    // Priya has been in the game a while (2 minutes of a 5 minute round); Sam has only just started
    await S.patchDb(d => { const x = d.games.find(y => y.id === g.id); x.players[users.priya.id].joinedAt = Date.now() - 120_000; x.players[users.sam.id].joinedAt = Date.now() - 5000; });
    const rs = await post('sam', '/api/game/solve', { id: g.id, word: answer.toUpperCase() });
    t.ok(rs.j.result.kind === 'solved' && rs.j.word === answer && rs.j.players[id('sam')].solved, 'the right word is accepted (capitals or not), and then the word is shown');
    const rp = await post('priya', '/api/game/solve', { id: g.id, word: answer });
    const pointsFor = secs => 50 + Math.round(150 * Math.max(0, 1 - (secs * 1000) / (g.deadline - g.createdAt)));
    t.ok(Math.abs(rs.j.result.points - pointsFor(rs.j.result.seconds)) <= 1 && rs.j.result.points >= 190, `solving quickly scores a lot: ${rs.j.result.seconds} s gives ${rs.j.result.points} points`);
    t.ok(Math.abs(rp.j.result.points - pointsFor(rp.j.result.seconds)) <= 1 && rp.j.result.points < rs.j.result.points && rp.j.result.points >= 130 && rp.j.result.points <= 150, `solving later scores less: ${rp.j.result.seconds} s gives ${rp.j.result.points} points`);
    t.ok((await post('sam', '/api/game/solve', { id: g.id, word: answer })).status === 400, 'a player who has solved it cannot do it again');
    t.ok((await state('tom', g.id)).word === undefined && (await state('priya', g.id)).word === answer, 'the word is shown to the people who have solved it, not to someone still trying');
    const mid = await state('tom', g.id);
    t.ok(mid.status === 'live' && mid.players[id('sam')].solved === true && mid.players[id('sam')].points === rs.j.result.points, 'the others can see who has solved it and what they scored, while the round goes on');

    // ---------- a person who has solved it is free to start another game; the round ends when everyone has finished or time is up
    t.ok((await post('sam', '/api/game/create', { type: 'anagram', theme: 'music', invited: [] })).ok, 'someone who has solved it can start another game while the others are still trying');
    await post('sam', '/api/game/leave', { id: (await mine('sam')).find(x => x.theme === 'music').id });
    await S.patchDb(d => { d.games.find(y => y.id === g.id).deadline = Date.now() - 1000; });
    const end = await state('sam', g.id);
    t.ok(end.status === 'ended' && end.word === answer, 'at the deadline the round ends and the word is shown to everyone');
    t.ok(end.players[id('sam')].won && !end.players[id('priya')].won && !end.players[id('tom')].won, 'the highest score wins');
    t.ok(end.players[id('tom')].solved === false && end.players[id('tom')].points === 0 && end.players[id('priya')].points === rp.j.result.points, 'someone who did not solve it scores nothing; the others keep their points');
    t.ok((await post('tom', '/api/game/solve', { id: g.id, word: answer })).status === 400, 'and nobody can solve it after the time is up');
    const lg = (await get('sam', '/api/game/league')).j.leagues.anagram;
    const row = n => lg.rows.find(x => x.name === n);
    t.ok(row('Sam Okafor').played === 1 && row('Sam Okafor').wins === 1 && row('Sam Okafor').points === rs.j.result.points && row('Sam Okafor').avg > 0, 'the Annagram league counts the round: Sam won it, with his points and the seconds he took: ' + JSON.stringify(row('Sam Okafor')));
    t.ok(row('Priya Nair').played === 1 && row('Priya Nair').wins === 0 && row('Priya Nair').points === rp.j.result.points, 'and Priya, who solved it more slowly, scored too');
    t.ok(row('Tom Becker').played === 1 && row('Tom Becker').points === 0 && row('Tom Becker').avg === null, 'while Tom played but solved nothing, so no time');
    t.ok(lg.scoring.minLength === 8 && lg.scoring.base === 50 && lg.scoring.speedMax === 150, 'the scoring rules are sent with the league');
    await state('sam', g.id);
    t.ok((await get('sam', '/api/game/league')).j.leagues.anagram.rows.find(x => x.name === 'Sam Okafor').played === 1, 'looking again does not count it twice');
    const others = (await get('sam', '/api/game/league')).j.leagues;
    t.ok(others.word.rows.length === 0 && others.boggle.rows.length === 0, 'the other leagues are untouched');

    // ---------- everyone solves it: the round ends at once
    const g2 = await make('sam', { theme: 'history', invited: [id('priya')] });
    await post('priya', '/api/game/join', { id: g2.id });
    const w2 = (await truthOf(g2.id)).word;
    await post('sam', '/api/game/solve', { id: g2.id, word: w2 });
    t.ok((await state('sam', g2.id)).status === 'live', 'with one person still to solve it the round carries on');
    await post('priya', '/api/game/solve', { id: g2.id, word: w2 });
    const done = await state('sam', g2.id);
    t.ok(done.status === 'ended' && done.word === w2 && done.players[id('sam')].won, 'when everyone has solved it the round is over, without waiting for the clock');

    // ---------- a tie is a shared win; nobody solving it is no winner
    const g3 = await make('sam', { theme: 'geography', invited: [id('priya')] });
    await post('priya', '/api/game/join', { id: g3.id });
    await S.patchDb(d => {
      const x = d.games.find(y => y.id === g3.id), at = Date.now();
      for (const k of ['sam', 'priya']) Object.assign(x.players[users[k].id], { solved: true, finishedAt: at, points: 120 });
    });
    const tie = await state('sam', g3.id);
    t.ok(tie.status === 'ended' && tie.players[id('sam')].won && tie.players[id('priya')].won, 'equal scores both win');
    const g4 = await make('sam', { theme: 'literature', invited: [] });
    await S.patchDb(d => { d.games.find(y => y.id === g4.id).deadline = Date.now() - 1000; });
    const none = await state('sam', g4.id);
    t.ok(none.status === 'ended' && !none.players[id('sam')].won && none.players[id('sam')].points === 0, 'a round where nobody solved it has no winner');

    // ---------- joining, asking and leaving work as for the other games
    const g5 = await make('sam', { theme: 'science', invited: [] });
    t.ok((await post('dev', '/api/game/create', { type: 'anagram', theme: 'music', invited: [] })).ok === true, 'someone else can start their own');
    await leaveAll('dev');
    t.ok((await get('dev', '/api/game/open')).j.games.find(x => x.id === g5.id).theme === 'Science & Technology', 'a stranger sees the theme of a game they could ask to join');
    await post('dev', '/api/game/request', { id: g5.id });
    t.ok((await state('sam', g5.id)).requests.length === 1, 'and can ask to join, and the people in the game see the request');
    r = await post('sam', '/api/game/admit', { id: g5.id, userId: id('dev') });
    t.ok(r.ok, 'they are let in');
    const late = await state('dev', g5.id);
    t.ok(late.letters.join('') === g5.letters.join('') && late.hint === g5.hint && late.deadline === g5.deadline, 'and see the same letters and hint, with the time that is left');
    t.ok((await post('dev', '/api/game/create', { type: 'anagram', theme: 'music', invited: [] })).status === 409, 'while they are in it they cannot start another');
    r = await post('dev', '/api/game/leave', { id: g5.id });
    t.ok(r.j.left === true && (await get('dev', '/api/game/state?id=' + g5.id)).status === 404, 'and leaving takes them out');

    // ---------- the same people, the same theme again
    const wsame = await state('sam', g5.id);
    t.ok(wsame.theme === 'science', 'the game remembers its theme, so the next one with the same people can use it');

    // ---------- too many wrong tries
    const g6 = await make('sam', { theme: 'music', invited: [] });
    const w6 = (await truthOf(g6.id)).word, wr = w6.slice(1) + w6[0];
    let last;
    for (let i = 0; i < 61; i++) last = await post('sam', '/api/game/solve', { id: g6.id, word: wr === w6 ? w6.slice(2) + w6.slice(0, 2) : wr });
    t.ok(last.status === 429, 'after 60 wrong tries a player is asked to stop and think');
    t.ok((await post('sam', '/api/game/solve', { id: g6.id, word: w6 })).status === 429, 'and even the right word is then refused, so a script cannot work through every ordering');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
