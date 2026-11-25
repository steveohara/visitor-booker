'use strict';
// Wordz on the server: the grid, recognising words from the tiles pressed, scoring, who can see what, the league.
const { suite, startApp, call, makeUsers, asUser } = require('./helpers');

(async () => {
  const t = suite('Wordz API');
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker', dev: 'Dev Shah' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));
    // Games made only to look at (the length, the grids) belong to Dev, who is dropped from each before the next, because a person is in one game at a time.
    const drop = async k => { for (const x of (await get(k, '/api/game/mine')).j.games) if (x.status !== 'ended') await post(k, '/api/game/leave', { id: x.id }); };
    const side = async body => { await drop('dev'); return post('dev', '/api/game/create', body); };

    // ---- making a game
    let r = await post('sam', '/api/game/create', { type: 'wordz', invited: [users.priya.id, users.tom.id] });
    let g = r.j;
    t.ok(r.ok && g.type === 'wordz' && g.status === 'live', 'a Wordz game is live as soon as it is made');
    t.ok(Array.isArray(g.grid) && g.grid.length === 16 && g.grid.every(c => /^([A-Z]|Qu)$/.test(c)), 'the grid is 16 tiles, each a letter or Qu: ' + g.grid.join(' '));
    t.ok(Math.abs((g.deadline - g.createdAt) - 1 * 60_000) < 50, 'with no length chosen it runs for 1 minute');
    r = await side({ type: 'wordz', invited: [], minutes: 12 });
    t.ok(Math.abs((r.j.deadline - r.j.createdAt) - 12 * 60_000) < 50, 'the host can choose the number of minutes (12)');
    const grids = new Set();
    for (let i = 0; i < 25; i++) grids.add((await side({ type: 'wordz', invited: [] })).j.grid.join(''));
    t.ok(grids.size > 20, 'grids differ from game to game');
    t.ok((await post('sam', '/api/game/guess', { id: g.id, word: 'crane' })).j.error, 'the word-game guess route refuses a Wordz game');

    // ---- the rules for making a grid, checked on many grids
    const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']), AWKWARD = new Set(['J', 'K', 'Qu', 'V', 'W', 'X', 'Z']);
    const near = (i, j) => i !== j && Math.abs((i % 4) - (j % 4)) <= 1 && Math.abs((i >> 2) - (j >> 2)) <= 1;
    const N = 400, problems = {}, note = (rule, grid) => { (problems[rule] ||= []).push(grid.join(' ')); };
    const vowelCounts = { 5: 0, 6: 0, 7: 0 }; let withS = 0;
    for (let n = 0; n < N; n++) {
      const grid = (await side({ type: 'wordz', invited: [] })).j.grid;
      const count = {}; for (const c of grid) count[c] = (count[c] || 0) + 1;
      const v = grid.filter(c => VOWELS.has(c)).length;
      if (v < 5 || v > 7) note('5 to 7 vowels (Y is not one)', grid); else vowelCounts[v]++;
      if (!count.E) note('at least one E', grid);
      if ((count.U || 0) > 2) note('no more than 2 U', grid);
      if (Math.max(...Object.values(count)) > 3) note('no letter more than 3 times', grid);
      const awk = grid.filter(c => AWKWARD.has(c));
      if (awk.length > 2 || new Set(awk).size < awk.length) note('at most 2 awkward tiles, none twice', grid);
      if (grid.includes('Q')) note('Q only as the one tile Qu', grid);
      if (grid.includes('S')) withS++;
      const soft = i => VOWELS.has(grid[i]) || grid[i] === 'Y', vowel = i => VOWELS.has(grid[i]);
      for (let i = 0; i < 16; i++) if (!soft(i) && ![...Array(16).keys()].some(j => near(i, j) && soft(j))) { note('every consonant touches a vowel or Y', grid); break; }
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        const blk = [r * 4 + c, r * 4 + c + 1, r * 4 + c + 4, r * 4 + c + 5];
        if (blk.every(i => !soft(i))) note('no 2 x 2 block of consonants', grid);
        if (blk.every(vowel)) note('no 2 x 2 block of vowels', grid);
      }
      for (let a = 0; a < 4; a++) {
        if ([0, 1, 2, 3].every(b => vowel(a * 4 + b))) note('no row of vowels', grid);
        if ([0, 1, 2, 3].every(b => vowel(b * 4 + a))) note('no column of vowels', grid);
      }
    }
    for (const rule of ['5 to 7 vowels (Y is not one)', 'at least one E', 'no more than 2 U', 'no letter more than 3 times', 'at most 2 awkward tiles, none twice', 'Q only as the one tile Qu', 'every consonant touches a vowel or Y', 'no 2 x 2 block of consonants', 'no 2 x 2 block of vowels', 'no row of vowels', 'no column of vowels'])
      t.ok(!problems[rule], `${N} grids: ${rule}` + (problems[rule] ? ` (broken by ${problems[rule].length}, e.g. ${problems[rule][0]})` : ''));
    t.ok(vowelCounts[5] > N * 0.3 && vowelCounts[6] > N * 0.3 && vowelCounts[7] > 0 && vowelCounts[7] < N * 0.2, `5 or 6 vowels most of the time, 7 now and then (5: ${vowelCounts[5]}, 6: ${vowelCounts[6]}, 7: ${vowelCounts[7]} of ${N})`);
    t.ok(withS > N * 0.8 && withS < N, `most grids have an S, but not all of them (${withS} of ${N})`);

    // ---- fix the grid so the words are known.   P L A N / S R E T / O D I C / X Y Z Qu
    const GRID = ['P', 'L', 'A', 'N', 'S', 'R', 'E', 'T', 'O', 'D', 'I', 'C', 'X', 'Y', 'Z', 'Qu'];
    await S.patchDb(d => { d.games.find(x => x.id === g.id).grid = GRID; });
    const word = (k, path, id = g.id) => post(k, '/api/game/word', { id, path });
    r = await word('sam', [0, 1, 2, 3]);
    t.ok(r.j.result.kind === 'new' && r.j.result.word === 'plan' && r.j.result.points === 1, 'PLAN is recognised and added (1 point)');
    t.ok(r.j.players[users.sam.id].words.map(w => w.word).join() === 'plan' && r.j.players[users.sam.id].score === 1, 'it is in my found list');
    r = await word('sam', [0, 1, 2, 3]);
    t.ok(r.j.result.kind === 'dup' && r.j.players[users.sam.id].words.length === 1, 'the same word again is not added twice');
    r = await word('sam', [0, 1, 2]);
    t.ok(r.j.result.kind === 'none' && r.j.result.word === 'pla', 'three tiles that are not a word: nothing happens');
    r = await word('sam', [0, 1]);
    t.ok(r.j.result.kind === 'none', 'two letters never count, even for a word such as "up"');
    for (const [path, w, pts] of [[[0, 1, 2, 3, 6], 'plane', 2], [[0, 1, 2, 3, 6, 7], 'planet', 3], [[0, 1, 2, 3, 7, 6, 5], 'planter', 5], [[0, 1, 2, 3, 7, 6, 5, 4], 'planters', 11]]) {
      r = await word('sam', path);
      t.ok(r.j.result.kind === 'new' && r.j.result.word === w && r.j.result.points === pts, `${w.toUpperCase()} is new and scores ${pts}`);
    }
    t.ok(r.j.players[users.sam.id].score === 1 + 2 + 3 + 5 + 11 && r.j.players[users.sam.id].words.length === 5, 'the score is the points of the words: 22');
    // paths that are not paths
    t.ok((await word('sam', [0, 2, 3])).status === 400, 'tiles that do not touch are refused');
    t.ok((await word('sam', [0, 1, 0])).status === 400, 'a tile cannot be used twice in a word');
    t.ok((await word('sam', [0, 16, 2])).status === 400 && (await word('sam', [-1])).status === 400, 'tiles that are not on the grid are refused');
    t.ok((await word('sam', [0, 1.5, 2])).status === 400 && (await word('sam', 'plan')).status === 400 && (await word('sam', [])).status === 400, 'a path must be a list of whole tile numbers');
    // diagonals touch
    r = await word('sam', [1, 2, 6]);       // L A E, all touching (A to E is a diagonal)
    t.ok(r.status === 200, 'a diagonal move is allowed');
    // Qu is one tile that counts as two letters: Qu I T would need Qu next to I. Qu(15) touches only Z(14), C(11), I? no (10 touches 11 14 15)
    r = await word('sam', [15, 10, 11]);    // Qu I C = "quic": not a word, but it must be read as q-u-i-c
    t.ok(r.j.result.kind === 'none' && r.j.result.word === 'quic', 'a Qu tile counts as the two letters q and u');

    // ---- who sees what while it is live
    await post('priya', '/api/game/join', { id: g.id });
    r = await get('priya', '/api/game/state?id=' + g.id);
    t.ok(r.j.players[users.sam.id].words === undefined && r.j.players[users.sam.id].score === undefined && r.j.players[users.sam.id].wordCount === 5, "Priya sees that Sam has 5 words but not which, or the score, while it is live");
    t.ok(r.j.grid.join() === GRID.join(), 'both see the same grid');
    r = await word('priya', [0, 1, 2, 3]);
    t.ok(r.j.result.kind === 'new', "Priya's own list is separate: PLAN is new for her");
    t.ok((await word('dev', [0, 1, 2, 3])).status === 404, 'someone who was not invited cannot play');
    t.ok((await get('dev', '/api/game/state?id=' + g.id)).status === 404, 'or look');
    t.ok((await word('tom', [0, 1, 2, 3])).status === 403, 'an invited person must join before finding words');
    t.ok((await post('sam', '/api/game/word', { id: 'nope', path: [0, 1, 2] })).status === 404, 'unknown game');
    const wordGame = (await side({ invited: [], minutes: 5 })).j;
    t.ok((await word('dev', [0, 1, 2], wordGame.id)).status === 404, 'the word route only works on a Wordz game');

    // ---- the end: highest score wins, every player scores what they found
    await post('tom', '/api/game/join', { id: g.id });
    await S.patchDb(d => { d.games.find(x => x.id === g.id).deadline = Date.now() - 1000; });
    r = await get('sam', '/api/game/state?id=' + g.id);
    const P = u => r.j.players[users[u].id];
    t.ok(r.j.status === 'ended' && P('sam').won && P('sam').points === 22 && !P('priya').won && P('priya').points === 1 && !P('tom').won && P('tom').points === 0, 'the top score wins; everyone scores their own words');
    t.ok(P('priya').words.map(w => w.word).join() === 'plan' && P('sam').words.length === 5, "everyone's words are shown at the end");
    t.ok((await word('priya', [0, 1, 2, 3, 6])).status === 400, 'no words after the clock is up');
    let lg = (await get('sam', '/api/game/league')).j.leagues.wordz;
    const row = n => lg.rows.find(x => x.name === n);
    t.ok(row('Sam Okafor').points === 22 && row('Sam Okafor').wins === 1 && row('Sam Okafor').avg === 5 && row('Priya Nair').points === 1 && row('Priya Nair').wins === 0 && row('Tom Becker').played === 1 && row('Tom Becker').points === 0, 'Wordz league: ' + JSON.stringify(lg.rows));
    t.ok(lg.scoring.points.length === 5 && lg.scoring.minLength === 3 && !lg.rows.some(x => x.name === 'Dev Shah'), 'the rules are sent with the league, and people who never joined are not in it');
    const others = (await get('sam', '/api/game/league')).j.leagues;
    t.ok(others.word.rows.length === 0 && others.letters.rows.length === 0 && others.numbers.rows.length === 0, 'the other leagues are untouched');
    r = await get('sam', '/api/game/state?id=' + g.id);
    lg = (await get('sam', '/api/game/league')).j.leagues.wordz; t.ok(row('Sam Okafor').played === 1, 'looking again does not score it a second time');

    // ---- a tie is a shared win; nobody finding anything is no winner
    const g2 = (await post('sam', '/api/game/create', { type: 'wordz', invited: [users.priya.id] })).j;
    await S.patchDb(d => { d.games.find(x => x.id === g2.id).grid = GRID; });
    await post('priya', '/api/game/join', { id: g2.id });
    await word('sam', [0, 1, 2, 3], g2.id); await word('priya', [0, 1, 2, 3], g2.id);
    await S.patchDb(d => { d.games.find(x => x.id === g2.id).deadline = Date.now() - 1000; });
    const g3 = (await post('sam', '/api/game/create', { type: 'wordz', invited: [] })).j;
    await S.patchDb(d => { d.games.find(x => x.id === g3.id).deadline = Date.now() - 1000; });
    r = await get('sam', '/api/game/state?id=' + g2.id);
    t.ok(r.j.players[users.sam.id].won && r.j.players[users.priya.id].won, 'equal scores both win');
    r = await get('sam', '/api/game/state?id=' + g3.id);
    t.ok(!r.j.players[users.sam.id].won && r.j.players[users.sam.id].points === 0, 'a round where nothing was found has no winner');
    lg = (await get('sam', '/api/game/league')).j.leagues.wordz;
    t.ok(row('Sam Okafor').played === 3 && row('Sam Okafor').wins === 2 && row('Sam Okafor').points === 23 && row('Sam Okafor').avg === 2, 'the league adds the rounds up: ' + JSON.stringify(row('Sam Okafor')));

    // ---- data saved under the game's old name is carried over when the server starts
    await S.patchDb(d => { d.games.find(x => x.id === g3.id).type = 'boggle'; d.users.find(u => u.id === users.dev.id).leagueStats = { boggle: { played: 2, wins: 1, points: 9, sum: 6, n: 2 } }; });
    t.ok((await get('sam', '/api/game/mine')).j.games.find(x => x.id === g3.id)?.type === 'wordz', 'a game saved under the old name is a Wordz game after a restart');
    lg = (await get('sam', '/api/game/league')).j.leagues.wordz;
    t.ok(lg.rows.find(x => x.name === 'Dev Shah')?.played === 2, 'league records saved under the old name show in the Wordz league');
    // ---- the lists and the admin
    const mine = (await get('tom', '/api/game/mine')).j.games;
    t.ok(mine.some(x => x.id === g.id && x.type === 'wordz'), 'the game appears in the list of games');
    const adm = { ...S.adminHeaders, cookie: users.sam.cookie };
    r = await call(S, '/api/admin/league/reset', {}, adm);
    t.ok(r.ok && (await get('sam', '/api/game/league')).j.leagues.wordz.rows.length === 0, 'clearing the leagues clears Wordz too');
    r = await call(S, '/api/admin/users', undefined, adm);
    t.ok(r.j.users.find(u => u.id === users.sam.id).gamesHosted >= 3, "the Users list counts Wordz games a person started");
    r = await call(S, '/api/admin/users/delete', { id: users.priya.id, confirm: 'DELETE' }, adm);
    const after = (await get('sam', '/api/game/state?id=' + g.id)).j;
    t.ok(r.ok && !after.players[users.priya.id] && !after.invited.some(i => i.id === users.priya.id), "deleting an account takes the person out of Wordz games they were only playing in");
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
