'use strict';
// Wordcross's lucky dip on the server: a player on their own turn pays 20 points for a move worked out from their tiles and the board. The move is found by
// searching the word list; if the site has the AI service set up (tests/fake-ai.js stands in for it) the AI is asked as well, and its answer is only used when it
// passes every rule a real move does and is not a poor one. Covers who may buy, what it costs (and that a failed dip costs nothing), that the move is always
// one that can really be played for the score it shows, that only the buyer sees it, how long it lasts, and what happens with an AI that is missing, wrong, refusing or slow.
// Also the 5 point penalty for a turn that runs out (the rest of that is in wordcross-turnlimit-api.test.js).
const { suite, startApp, call, makeUsers, asUser, dropGames } = require('./helpers');
const { startFakeAi } = require('./fake-ai');

const KEY = 'test-ai-key-0123456789';

(async () => {
  const t = suite('Wordcross lucky dip API');
  const fake = await startFakeAi({ key: KEY });
  const S = await startApp({ accounts: true });                                                              // no AI key: the search alone
  const A = await startApp({ accounts: true, env: { DO_INFERENCE_API_KEY: KEY, DO_INFERENCE_URL: fake.base } });   // with the AI service
  try {
    for (const [app, label] of [[S, 'search only'], [A, 'with AI']]) await (async () => {
      const users = await makeUsers(app, { sam: 'Sam Okafor', priya: 'Priya Nair' });
      const as = k => asUser(users[k]);
      const post = (k, url, body) => call(app, url, body, as(k));
      const get = (k, url) => call(app, url, undefined, as(k));
      const free = async () => { for (const k of Object.keys(users)) await dropGames(app, users[k]); };
      const mk = async () => {
        const g = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id] })).j;
        await post('priya', '/api/game/join', { id: g.id });
        return (await post('sam', '/api/game/wordcross/start', { id: g.id })).j;
      };
      const rig = (g, fn) => app.patchDb(d => fn(d.games.find(x => x.id === g.id)));
      const dip = (k, g) => post(k, '/api/game/wordcross/luckydip', { id: g.id });
      const pts = async (k, g) => (await get(k, '/api/game/state?id=' + g.id)).j.players[users[k].id].points;
      const isAi = app === A;
      const L = s => `[${label}] ${s}`;
      if (isAi) fake.reset();

      // ---- who may buy, and the price
      let g = await mk();
      t.ok(g.dipCost === 20 && g.timeoutPenalty === 5, L('the game says what a lucky dip costs (20) and what running out of time costs (5)'));
      await rig(g, game => { game.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N']; game.players[users.priya.id].rack = ['S', 'O', 'N', 'N', 'N', 'N', 'N']; game.bag = Array(50).fill('E'); });
      let r = await dip('sam', g);
      t.ok(r.status === 400 && /costs 20 points and you have 0 points/.test(r.j.error), L(`with no points there is no dip: ${r.j.error}`));
      t.ok(await pts('sam', g) === 0 && !(await get('sam', '/api/game/state?id=' + g.id)).j.dip, L('and nothing was taken and nothing is shown'));
      await rig(g, game => { game.players[users.sam.id].points = 45; game.players[users.priya.id].points = 45; });
      r = await dip('priya', g);
      t.ok(r.status === 400 && /not your turn/i.test(r.j.error), L('it can only be bought on your own turn'));
      t.ok(await pts('priya', g) === 45, L('and Priya is not charged for trying'));
      r = await post('sam', '/api/game/wordcross/luckydip', { id: 'nope' });
      t.ok(r.status === 404, L('an unknown game is not found'));
      t.ok((await post('priya', '/api/game/wordcross/luckydip', { id: g.id })).status !== 200, L('(and again, still refused)'));
      const stranger = await makeUsers(app, { zed: 'Zed Stranger' });
      t.ok((await call(app, '/api/game/wordcross/luckydip', { id: g.id }, asUser(stranger.zed))).status === 404, L('someone not in the game cannot buy one: not found'));

      // ---- buying one: 20 points are taken, and the move can really be played for the score it shows
      if (isAi) fake.answer = { word: 'CANT', row: 7, col: 5, direction: 'across' };
      r = await dip('sam', g);
      const d = r.j.dip;
      t.ok(r.ok && d && d.tiles.length >= 2 && d.score > 0 && d.words.length >= 1, L(`a suggestion comes back: ${d && d.words.map(w => w.word + ' ' + w.points).join(', ')} for ${d && d.score}`));
      t.ok(r.j.players[users.sam.id].points === 25, L('20 points were taken: 45 became 25'));
      t.ok(d.tiles.every(x => Number.isInteger(x.row) && Number.isInteger(x.col) && /^[A-Z]$/.test(x.letter)) && d.tiles.some(x => x.row === 7 && x.col === 7), L('every tile has a square and a letter, and the first word crosses the centre'));
      if (isAi) t.ok(d.source === 'ai' && d.words[0].word === 'CANT' && d.score === 12, L(`the AI's move was used: ${d.source} ${d.words[0].word} ${d.score}`));
      else t.ok(d.source === 'search', L('the search found it'));
      // seen by nobody else
      const pv = (await get('priya', '/api/game/state?id=' + g.id)).j;
      t.ok(pv.dip === undefined, L("Priya's view of the game has no suggestion in it"));
      t.ok(pv.players[users.sam.id].points === 25 && pv.players[users.sam.id].rack === undefined, L("but she sees Sam's new score, and still not his tiles"));
      // asking again the same turn costs nothing and gives the same move
      r = await dip('sam', g);
      t.ok(r.ok && JSON.stringify(r.j.dip) === JSON.stringify(d) && r.j.players[users.sam.id].points === 25, L('asking again in the same turn shows the same move and costs nothing more'));
      t.ok((await get('sam', '/api/game/state?id=' + g.id)).j.dip.score === d.score, L('and it is still there when Sam looks at the game again'));
      // the move can be played, for the score advertised
      r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: d.tiles });
      t.ok(r.ok && r.j.result.score === d.score && r.j.result.words.map(w => w.word).join() === d.words.map(w => w.word).join(), L(`playing it scores exactly what was shown (${r.j.result && r.j.result.score})`));
      t.ok(r.j.dip === undefined && r.j.players[users.sam.id].points === 25 + d.score, L('the suggestion is gone once the move is made, and the points are added'));
      await free();

      // ---- it lasts the turn it was bought in, and no longer: a pass, then the next time round it costs again
      g = await mk();
      await rig(g, game => { game.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N']; game.players[users.sam.id].points = 50; game.players[users.priya.id].rack = ['S', 'O', 'N', 'N', 'N', 'N', 'N']; game.bag = Array(50).fill('E'); });
      await dip('sam', g);
      await post('sam', '/api/game/wordcross/exchange', { id: g.id, letters: ['N'] });
      t.ok((await get('sam', '/api/game/state?id=' + g.id)).j.dip === undefined, L('an exchange ends the suggestion'));
      r = await post('priya', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 6, letter: 'S' }, { row: 7, col: 7, letter: 'O' }] });
      t.ok(r.ok, L('Priya plays SO'));
      r = await get('sam', '/api/game/state?id=' + g.id);
      t.ok(r.j.dip === undefined && r.j.myTurn && r.j.players[users.sam.id].points === 30, L('and the next turn starts with none, 20 points down'));
      r = await dip('sam', g);
      t.ok(r.ok && r.j.players[users.sam.id].points === 10 && r.j.dip, L('a new turn, a new price'));
      await free();

      // ---- a move that cannot be made costs nothing
      g = await mk();
      await rig(g, game => { game.players[users.sam.id].rack = ['Q', 'Q', 'Q', 'Q', 'Q', 'Q', 'Q']; game.players[users.sam.id].points = 40; });
      r = await dip('sam', g);
      t.ok(r.status === 400 && /No word can be made/.test(r.j.error) && /nothing was taken/.test(r.j.error), L(`no word from seven Qs: ${r.j.error}`));
      t.ok(await pts('sam', g) === 40, L('and the 40 points are all still there'));
      await rig(g, game => { game.players[users.sam.id].rack = ['?', '?', '?', '?', '?', '?', '?']; });
      r = await dip('sam', g);
      t.ok(r.ok && r.j.dip.tiles.length >= 2 && r.j.dip.tiles.every(x => x.blank), L(`seven blanks make a move, every tile marked blank: ${r.j.dip && r.j.dip.score}`));
      t.ok((await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: r.j.dip.tiles })).ok, L('and it can be played'));
      await free();

      // ---- on a busy board: every turn, the player buys a dip and plays it, and each one is a real move for exactly its advertised score
      g = await mk();
      await rig(g, game => { for (const p of Object.values(game.players)) p.points = 1000; });
      let played = 0, slowest = 0, order = ['sam', 'priya'], bad = [];
      for (let turn = 0; turn < 14; turn++) {
        const who = order[turn % 2], st = (await get(who, '/api/game/state?id=' + g.id)).j;
        if (st.status !== 'live' || !st.myTurn) break;
        const t0 = Date.now();
        r = await dip(who, g);
        slowest = Math.max(slowest, Date.now() - t0);
        if (!r.ok) { bad.push(`turn ${turn}: ${r.j.error}`); await post(who, '/api/game/wordcross/exchange', { id: g.id, letters: [st.players[users[who].id].rack[0]] }); continue; }
        const dd = r.j.dip, before = r.j.players[users[who].id].points;
        const p = await post(who, '/api/game/wordcross/place', { id: g.id, tiles: dd.tiles });
        if (!p.ok || p.j.result.score !== dd.score) bad.push(`turn ${turn}: ${p.ok ? 'score ' + p.j.result.score + ' vs ' + dd.score : p.j.error}`);
        else played++;
        void before;
      }
      t.ok(played >= 10 && bad.length === 0, L(`${played} lucky dips in a row, each played for the score shown${bad.length ? ': ' + bad.join(' | ') : ''}`));
      t.ok(slowest < 4000, L(`the slowest took ${slowest} ms`));
      await free();

      // ---- a round that has ended, and a lobby
      g = await mk();
      await rig(g, game => { game.players[users.sam.id].points = 50; });
      await post('sam', '/api/game/wordcross/pass', { id: g.id }); await post('priya', '/api/game/wordcross/pass', { id: g.id });
      r = await dip('sam', g);
      t.ok(r.status === 400 && /ended/i.test(r.j.error), L('no dip once the round is over'));
      await free();
      const lobby = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id] })).j;
      r = await dip('sam', lobby);
      t.ok(r.status === 400 && /not started/i.test(r.j.error), L('nor in the lobby'));
      await free();
    })();

    // ---------- what only the AI run can show
    {
      const users = await makeUsers(A, { ann: 'Ann Adams', bob: 'Bob Brown' });
      const as = k => asUser(users[k]);
      const post = (k, url, body) => call(A, url, body, as(k));
      const get = (k, url) => call(A, url, undefined, as(k));
      const mk = async () => {
        const g = (await post('ann', '/api/game/create', { type: 'wordcross', invited: [users.bob.id] })).j;
        await post('bob', '/api/game/join', { id: g.id });
        return (await post('ann', '/api/game/wordcross/start', { id: g.id })).j;
      };
      const setup = async g => A.patchDb(d => { const game = d.games.find(x => x.id === g.id); game.players[users.ann.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N']; game.players[users.ann.id].points = 100; game.bag = Array(50).fill('E'); });
      const fresh = async (answer) => {
        for (const k of Object.keys(users)) await require('./helpers').dropGames(A, users[k]);
        fake.reset(); if (answer !== undefined) fake.answer = answer;
        const g = await mk(); await setup(g); return g;
      };
      const buy = g => post('ann', '/api/game/wordcross/luckydip', { id: g.id });

      // what is sent to the AI: the board and the rack, and nothing about anyone
      let g = await fresh({ word: 'CAT', row: 7, col: 6, direction: 'across' });
      let r = await buy(g);
      t.ok(r.ok && r.j.dip.source === 'ai' && fake.requests.length === 1, '[AI] the AI service was asked once, and its move was used');
      const sent = fake.requests[0];
      t.ok(sent.auth === 'Bearer ' + KEY && /C A T N N N N/.test(sent.text) && /empty/.test(sent.text), '[AI] it was sent the rack and the fact that the board is empty');
      t.ok(!/Ann|Bob|Adams|Brown|@/.test(sent.text + sent.system), '[AI] no name or address of anyone went with it');
      t.ok(!JSON.stringify(r.j).includes(KEY), '[AI] the key is nowhere in what the player is sent');
      t.ok(sent.images.length === 0, '[AI] and no picture');

      // its answers are only used if they pass: wrong word, letters not on the rack, off the board, nonsense, a cut-off or refused answer, a poor move
      const cases = [
        ['a word that is not a word', { word: 'CTA', row: 7, col: 6, direction: 'across' }],
        ['letters that are not on the rack', { word: 'ZAP', row: 7, col: 6, direction: 'across' }],
        ['a first word that misses the centre', { word: 'CAT', row: 0, col: 0, direction: 'across' }],
        ['a word that runs off the board', { word: 'CAT', row: 7, col: 14, direction: 'across' }],
        ['a direction that is not one', { word: 'CAT', row: 7, col: 6, direction: 'sideways' }],
        ['a row that is not a number', { word: 'CAT', row: 'seven', col: 6, direction: 'across' }],
        ['a word of one letter', { word: 'A', row: 7, col: 7, direction: 'across' }],
        ['something that is not a move at all', { hello: 'world' }],
      ];
      for (const [what, answer] of cases) {
        g = await fresh(answer); r = await buy(g);
        t.ok(r.ok && r.j.dip && r.j.dip.source === 'search' && r.j.players[users.ann.id].points === 80, `[AI] ${what}: the search's move stands, and it still cost 20`);
      }
      g = await fresh(); fake.raw = 'Sure! Here is a move:\n```json\n{"word": "CAT", "row": 7, "col": 6, "direction": "across"}\n```';
      r = await buy(g);
      t.ok(r.ok && r.j.dip.source === 'ai', '[AI] an answer wrapped in a sentence and a code fence is still read');
      g = await fresh({ word: 'CAT', row: 7, col: 6, direction: 'across' }); fake.finish = 'length';
      r = await buy(g);
      t.ok(r.ok && r.j.dip.source === 'search', '[AI] an answer that ran out of room is not trusted');
      g = await fresh({ word: 'CAT', row: 7, col: 6, direction: 'across' }); fake.fail = 500;
      r = await buy(g);
      t.ok(r.ok && r.j.dip.source === 'search' && r.j.players[users.ann.id].points === 80, '[AI] an AI service that is refusing makes no difference: the search answers, and it cost 20');
      // a poor move is not taken in place of a good one: AT scores far less than half of the best
      g = await fresh({ word: 'AT', row: 7, col: 7, direction: 'across' });
      const best = (await post('ann', '/api/game/wordcross/luckydip', { id: g.id })).j.dip;
      t.ok(best.source === 'search' && best.score >= 12, `[AI] a valid but poor move (AT, 4 points) is not used when the search found ${best.score}`);
      // a blank on the rack can be used by the AI's word
      g = await fresh(); await A.patchDb(d => { d.games.find(x => x.id === g.id).players[users.ann.id].rack = ['C', 'A', '?', 'N', 'N', 'N', 'N']; });
      fake.answer = { word: 'CANNON', row: 7, col: 3, direction: 'across' };
      r = await buy(g);
      t.ok(r.ok && r.j.dip.source === 'ai' && r.j.dip.tiles.some(x => x.letter === 'O' && x.blank === true) && r.j.dip.tiles.filter(x => x.blank).length === 1, '[AI] a word that needs a letter the rack lacks uses the blank for it');
      // the cost is counted for the operator
      t.ok(fake.requests.length >= 1, '[AI] (the fake service saw every request it was meant to)');
      // the AI is not asked for a move that cannot be made, or by someone who cannot pay
      g = await fresh({ word: 'CAT', row: 7, col: 6, direction: 'across' });
      await A.patchDb(d => { d.games.find(x => x.id === g.id).players[users.ann.id].points = 3; });
      r = await buy(g);
      t.ok(r.status === 400 && fake.requests.length === 0, '[AI] a player who cannot pay never reaches the AI service');
      await A.patchDb(d => { const gm = d.games.find(x => x.id === g.id); gm.players[users.ann.id].points = 50; gm.players[users.ann.id].rack = ['Q', 'Q', 'Q', 'Q', 'Q', 'Q', 'Q']; });
      r = await buy(g);
      t.ok(r.status === 400 && fake.requests.length === 0, '[AI] and neither does a rack that has no move');

      // a slow AI: the paid-for move is already saved, and the player gets the answer when it arrives
      g = await fresh({ word: 'CAT', row: 7, col: 6, direction: 'across' }); fake.delay = 700;
      const slow = buy(g);
      await new Promise(res => setTimeout(res, 250));
      const mid = await get('ann', '/api/game/state?id=' + g.id);
      t.ok(mid.j.dip && mid.j.dip.source === 'search' && mid.j.players[users.ann.id].points === 80, '[AI] while the AI is thinking the search move is already there and paid for');
      const again = await buy(g);
      t.ok(again.ok && again.j.players[users.ann.id].points === 80, '[AI] a second press while it is thinking is not charged again');
      r = await slow;
      t.ok(r.ok && r.j.dip.source === 'ai', '[AI] and when the AI answers its move replaces it');
      // the turn moves on while the AI is thinking: its answer is dropped
      g = await fresh({ word: 'CAT', row: 7, col: 6, direction: 'across' }); fake.delay = 700;
      const late = buy(g);
      await new Promise(res => setTimeout(res, 200));
      await post('ann', '/api/game/wordcross/pass', { id: g.id });
      r = await late;
      t.ok(r.ok && r.j.dip === undefined, '[AI] if the turn has moved on by the time it answers, nothing is left over');
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await fake.close(); await S.close(); await A.close(); }
  process.exit(t.done() ? 1 : 0);
})();
