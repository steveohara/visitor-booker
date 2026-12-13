'use strict';
// Wordcross on the server: the lobby, dealing racks, placing words and scoring them against the board and the
// dictionary, passing, exchanging tiles, ending the round, who can see what, leaving mid-game, and the league.
const { suite, startApp, call, makeUsers, asUser } = require('./helpers');

(async () => {
  const t = suite('Wordcross API');
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker', dev: 'Dev Shah', ivy: 'Ivy Zhang' });
    const as = k => asUser(users[k]);
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));

    // ---- the lobby: made, joined, capped at 4 players, started by the host once there are at least 2
    let r = await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id, users.tom.id, users.dev.id, users.ivy.id] });
    t.ok(r.status === 400, 'Wordcross is for up to 4 players, so a host plus 4 invited (5 in all) is refused at the door');
    let g = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id, users.tom.id, users.dev.id] })).j;
    t.ok(g.type === 'wordcross' && g.status === 'lobby' && g.board === undefined, 'a Wordcross game starts as a lobby, with no board yet');
    t.ok((await post('priya', '/api/game/wordcross/start', { id: g.id })).status === 403, 'only the host can start it');
    t.ok((await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: [] })).status === 400, 'no placing before the round starts');
    await post('priya', '/api/game/join', { id: g.id });
    await post('tom', '/api/game/join', { id: g.id });

    r = await post('sam', '/api/game/wordcross/start', { id: g.id });
    g = r.j;
    t.ok(r.ok && g.status === 'live' && g.board.length === 225 && g.board.every(c => c === null), 'starting deals a 15 x 15 empty board');
    t.ok(g.players[users.sam.id].tiles === 7 && g.players[users.priya.id].tiles === 7 && g.players[users.tom.id].tiles === 7, 'each of the 3 who had joined gets 7 tiles');
    t.ok(g.bagCount === 100 - 21, 'the bag holds the rest of the 100 tiles');
    t.ok(g.turnOrder.map(p => p.id).join() === [users.sam.id, users.priya.id, users.tom.id].join() && g.turnId === users.sam.id, 'the host goes first, then whoever joined next, in the order they joined');
    await post('dev', '/api/game/join', { id: g.id });
    t.ok((await get('dev', '/api/game/state?id=' + g.id)).j.players[users.dev.id].tiles === 0, 'joining after the round has started does not hand out tiles there and then');

    // ---- fix the racks and the bag so the words and the draws are known. The bag is all E (worth 1), so every draw afterwards is predictable.
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === g.id);
      game.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N'];
      game.players[users.priya.id].rack = ['S', 'B', 'N', 'N', 'N', 'N', 'N'];
      game.players[users.tom.id].rack = ['N', 'N', 'N', 'N', 'N', 'N', 'N'];
      game.bag = Array(50).fill('E');
    });

    // ---- placing a word: must cross the centre square first time, and is scored from the letters and the board's squares
    r = await post('priya', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 6, letter: 'S' }] });
    t.ok(r.status === 400 && /not your turn/i.test(r.j.error), 'Priya cannot play out of turn');
    r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 0, col: 0, letter: 'C' }, { row: 0, col: 1, letter: 'A' }, { row: 0, col: 2, letter: 'T' }] });
    t.ok(r.status === 400 && /centre/i.test(r.j.error), 'the first word must cross the centre square');
    r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 6, letter: 'C' }, { row: 7, col: 8, letter: 'T' }] });
    t.ok(r.status === 400 && /gap/i.test(r.j.error), 'a gap in the line is refused');
    r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 6, letter: 'C' }, { row: 8, col: 7, letter: 'A' }] });
    t.ok(r.status === 400 && /single row or column/i.test(r.j.error), 'tiles off a single line are refused');
    r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 6, letter: 'Z' }, { row: 7, col: 7, letter: 'A' }, { row: 7, col: 8, letter: 'T' }] });
    t.ok(r.status === 400 && /do not have a tile/i.test(r.j.error), 'a letter not on the rack is refused');
    r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 6, letter: 'N' }, { row: 7, col: 7, letter: 'A' }, { row: 7, col: 8, letter: 'T' }] });
    t.ok(r.status === 400 && /not in our word list/i.test(r.j.error), 'NAT is not a word, so the move is refused even though N, A and T were all held');

    r = await post('sam', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 6, letter: 'C' }, { row: 7, col: 7, letter: 'A' }, { row: 7, col: 8, letter: 'T' }] });
    g = r.j;
    t.ok(r.ok && r.j.result.words.length === 1 && r.j.result.words[0].word === 'CAT', 'CAT is accepted, crossing the centre');
    t.ok(r.j.result.score === 10, 'C(3) + A(1) + T(1) = 5, doubled by the centre square, is 10');
    t.ok(g.players[users.sam.id].points === 10, "it is added to Sam's score");
    t.ok(g.players[users.sam.id].rack.length === 7 && g.players[users.priya.id].rack === undefined, 'Sam sees his own rack, but never Priya\'s');
    t.ok(g.turnId === users.priya.id, 'play passes to Priya');
    r = await get('sam', '/api/game/state?id=' + g.id);
    t.ok(r.j.players[users.sam.id].rack.filter(l => l === 'E').length === 3 && r.j.players[users.sam.id].rack.filter(l => l === 'N').length === 4, 'the 3 tiles played are replaced from the bag (fixed as E here), and Sam can see his own rack');
    t.ok(r.j.board[7 * 15 + 7].letter === 'A', 'the board remembers the centre tile');

    // ---- building off what is on the board: a new word must touch it, and every word the move makes is checked
    r = await post('priya', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 0, col: 0, letter: 'S' }, { row: 0, col: 1, letter: 'B' }] });
    t.ok(r.status === 400 && /connect/i.test(r.j.error), 'a word that does not touch anything already on the board is refused');
    r = await post('priya', '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 9, letter: 'S' }] });
    g = r.j;
    t.ok(r.ok && g.result.words.length === 1 && g.result.words[0].word === 'CATS' && g.result.score === 6, 'adding an S makes CATS (C+A+T+S = 6, no new bonus square this time)');
    t.ok(g.turnId === users.tom.id, "now it is Tom's turn");
    t.ok(g.lastPlace && g.lastPlace.by === users.priya.id && g.lastPlace.byName === 'Priya Nair' && JSON.stringify(g.lastPlace.tiles) === JSON.stringify([{ row: 7, col: 9 }]) && g.lastPlace.words.join() === 'CATS',
      "the tiles just laid (and not Sam's earlier ones) are marked as the latest word: only Priya's S");
    r = await get('sam', '/api/game/state?id=' + g.id);
    t.ok(r.j.lastPlace && r.j.lastPlace.by === users.priya.id && r.j.lastPlace.tiles.length === 1, 'everyone in the game sees the same marked tiles');

    // ---- passing: a full round of passes with nobody scoring ends the round, each rack costing its own value
    r = await post('tom', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.ok && r.j.status === 'live' && r.j.turnId === users.sam.id, 'Tom passing moves on to Sam');
    t.ok(r.j.lastMove.kind === 'pass' && r.j.lastPlace && r.j.lastPlace.by === users.priya.id && r.j.lastPlace.tiles.length === 1, 'a pass leaves the latest word marked where it was, since no new tiles were laid');
    r = await post('sam', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.j.turnId === users.priya.id, 'Sam passing moves on to Priya');
    r = await post('priya', '/api/game/wordcross/pass', { id: g.id });
    t.ok(r.ok && r.j.status === 'ended' && r.j.endReason === 'passed', 'a third pass in a row (one each) ends the stuck round');
    t.ok(r.j.players[users.sam.id].points === 10 - 7, "Sam's final score loses the value of the 4 N and 3 E tiles still in his rack (7 points)");
    t.ok(r.j.players[users.priya.id].points === 6 - 9, "Priya's final score loses hers too (B=3 plus 5 N plus 1 E = 9 points)");
    t.ok(r.j.players[users.tom.id].points === 0 - 7, "Tom never played, so his whole rack (7 N) is taken off");
    t.ok(r.j.players[users.sam.id].won && !r.j.players[users.priya.id].won && !r.j.players[users.tom.id].won, 'Sam has the highest score, so he wins the round');
    t.ok(r.j.lastPlace === null, 'once the round is over nothing is marked any more');

    // ---- a fresh game: exchanging tiles instead of playing
    let g5 = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id] })).j;
    await post('priya', '/api/game/join', { id: g5.id });
    g5 = (await post('sam', '/api/game/wordcross/start', { id: g5.id })).j;
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === g5.id);
      game.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N'];
      game.players[users.priya.id].rack = ['Z', 'Z', 'Z', 'Z', 'Z', 'Z', 'Z'];
      game.bag = Array(40).fill('E');
    });
    t.ok((await post('priya', '/api/game/wordcross/exchange', { id: g5.id, letters: ['Z'] })).status === 400, 'exchanging out of turn is refused');
    await post('sam', '/api/game/wordcross/place', { id: g5.id, tiles: [{ row: 7, col: 7, letter: 'C' }, { row: 7, col: 8, letter: 'A' }, { row: 7, col: 9, letter: 'T' }] });
    r = await post('priya', '/api/game/wordcross/exchange', { id: g5.id, letters: ['Z', 'Z', 'Z'] });
    t.ok(r.ok && r.j.players[users.priya.id].tiles === 7 && r.j.turnId === users.sam.id, 'exchanging 3 tiles still leaves a full rack of 7, and ends the turn without scoring');
    r = await get('priya', '/api/game/state?id=' + g5.id);
    t.ok(r.j.players[users.priya.id].rack.filter(l => l === 'Z').length === 4 && r.j.players[users.priya.id].rack.filter(l => l === 'E').length === 3, 'the 3 exchanged tiles are replaced from the bag, and go back into it');
    await post('sam', '/api/game/leave', { id: g5.id });   // free Sam up to start the next game below (a person is in one game at a time)

    // ---- using the whole rack on the first move, with the bag already empty: the 50-point bonus, and the round ends there and then
    let g4 = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id] })).j;
    await post('priya', '/api/game/join', { id: g4.id });
    g4 = (await post('sam', '/api/game/wordcross/start', { id: g4.id })).j;
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === g4.id);
      game.players[users.sam.id].rack = ['M', 'O', 'N', 'S', 'T', 'E', 'R'];
      game.players[users.priya.id].rack = ['N', 'N', 'N', 'N', 'N', 'N', 'N'];
      game.bag = [];
    });
    r = await post('sam', '/api/game/wordcross/place', { id: g4.id, tiles: [{ row: 7, col: 4, letter: 'M' }, { row: 7, col: 5, letter: 'O' }, { row: 7, col: 6, letter: 'N' }, { row: 7, col: 7, letter: 'S' }, { row: 7, col: 8, letter: 'T' }, { row: 7, col: 9, letter: 'E' }, { row: 7, col: 10, letter: 'R' }] });
    t.ok(r.ok && r.j.result.words[0].word === 'MONSTER' && r.j.result.bonus === 50 && r.j.result.score === 18 + 50, 'MONSTER (7 x 1-point letters, doubled by the centre square = 18) plus the 50-point bonus for playing every tile on the rack, 68 in all');
    t.ok(r.j.status === 'ended' && r.j.endReason === 'emptied', 'with the bag already empty, using the whole rack ends the round at once');
    t.ok(r.j.players[users.sam.id].points === 68 + 7, "Sam also gains the value of Priya's unplayed rack (7 x N) on top of his own 68");
    t.ok(r.j.players[users.priya.id].points === -7, "Priya's own unplayed rack is taken off her score");

    // ---- the league
    let lg = (await get('sam', '/api/game/league')).j.leagues.wordcross;
    const row = n => lg.rows.find(x => x.name === n);
    t.ok(row('Sam Okafor') && row('Sam Okafor').played === 2 && row('Sam Okafor').wins === 2 && row('Sam Okafor').points === 3 + 75, 'Sam is in the Wordcross league with both rounds played, won, and the points added up');
    t.ok(lg.scoring.size === 15 && lg.scoring.rackSize === 7 && lg.scoring.players.min === 2 && lg.scoring.players.max === 4, 'the rules (board size, rack size, player limits) are sent with the league');
    const others = (await get('sam', '/api/game/league')).j.leagues;
    t.ok(others.word.rows.length === 0 && others.wordz.rows.length === 0, 'the other leagues are untouched');

    // ---- leaving mid-game: tiles go back in the bag, and too few players left ends the round
    let g6 = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.priya.id, users.tom.id] })).j;
    await post('priya', '/api/game/join', { id: g6.id });
    await post('tom', '/api/game/join', { id: g6.id });
    g6 = (await post('sam', '/api/game/wordcross/start', { id: g6.id })).j;
    const bagBefore = g6.bagCount;
    await post('tom', '/api/game/leave', { id: g6.id });
    r = await get('sam', '/api/game/state?id=' + g6.id);
    t.ok(r.j.bagCount === bagBefore + 7 && r.j.status === 'live' && !r.j.invited.some(i => i.id === users.tom.id), "Tom leaving mid-game returns his 7 tiles to the bag; the round carries on with the 2 players left");
    await post('priya', '/api/game/leave', { id: g6.id });
    r = await get('sam', '/api/game/state?id=' + g6.id);
    t.ok(r.j.status === 'ended' && r.j.endReason === 'left', 'with only Sam left there is no one to play against, so the round ends');

    // ---- the blank tile (?): it stands for the letter the player names, scores nothing, and keeps scoring nothing in later words
    let g7 = (await post('sam', '/api/game/create', { type: 'wordcross', invited: [users.tom.id] })).j;
    await post('tom', '/api/game/join', { id: g7.id });
    g7 = (await post('sam', '/api/game/wordcross/start', { id: g7.id })).j;
    await S.patchDb(d => {
      const game = d.games.find(x => x.id === g7.id);
      game.players[users.sam.id].rack = ['C', '?', 'T', 'N', 'N', 'N', 'N'];
      game.players[users.tom.id].rack = ['S', 'N', 'N', 'N', 'N', 'N', 'N'];
      game.bag = Array(50).fill('E');
    });
    const cat = blankLetter => [{ row: 7, col: 6, letter: 'C' }, { row: 7, col: 7, letter: blankLetter, blank: true }, { row: 7, col: 8, letter: 'T' }];
    r = await post('sam', '/api/game/wordcross/place', { id: g7.id, tiles: [{ row: 7, col: 6, letter: 'C' }, { row: 7, col: 7, letter: 'Q' }, { row: 7, col: 8, letter: 'T' }] });
    t.ok(r.status === 400 && /do not have a tile for Q/i.test(r.j.error), 'a blank has to be declared as one: naming a letter you only hold as a blank is refused');
    r = await post('sam', '/api/game/wordcross/place', { id: g7.id, tiles: cat('') });
    t.ok(r.status === 400 && /choose a letter/i.test(r.j.error), 'a blank with no letter chosen is refused');
    r = await post('sam', '/api/game/wordcross/place', { id: g7.id, tiles: [{ row: 7, col: 7, letter: 'C', blank: true }, { row: 7, col: 8, letter: 'T', blank: true }] });
    t.ok(r.status === 400 && /spare blank/i.test(r.j.error), 'two blanks are refused when only one is held');
    r = await post('sam', '/api/game/wordcross/place', { id: g7.id, tiles: cat('A') });
    g7 = r.j;
    t.ok(r.ok && g7.result.words[0].word === 'CAT', 'CAT with the blank standing for A is accepted');
    t.ok(g7.result.score === 8, 'the blank scores nothing: C(3) + blank(0) + T(1) = 4, doubled by the centre square = 8, not the 10 a real A would give');
    t.ok(g7.board[7 * 15 + 7].letter === 'A' && g7.board[7 * 15 + 7].blank === true && g7.board[7 * 15 + 6].blank === false, 'the board remembers which tile is the blank');
    t.ok(!g7.players[users.sam.id].rack.includes('?'), 'the blank is used up from the rack');
    r = await post('tom', '/api/game/wordcross/place', { id: g7.id, tiles: [{ row: 7, col: 9, letter: 'S' }] });
    t.ok(r.ok && r.j.result.words[0].word === 'CATS' && r.j.result.score === 5, 'a blank already on the board still scores nothing in a later word: CATS is 3 + 0 + 1 + 1 = 5, not 6');
    // a blank on a double-letter square: worth 0 doubled is still 0
    await S.patchDb(d => { d.games.find(x => x.id === g7.id).players[users.sam.id].rack = ['?', 'N', 'N', 'N', 'N', 'N', 'N']; });
    r = await post('sam', '/api/game/wordcross/place', { id: g7.id, tiles: [{ row: 8, col: 8, letter: 'O', blank: true }] });
    t.ok(r.ok && r.j.result.words.length === 1 && r.j.result.words[0].word === 'TO' && r.j.result.score === 1, 'a blank on a double-letter square is still worth nothing: TO is 1 + 0 = 1, not the 3 a real O would make');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
