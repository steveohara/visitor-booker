'use strict';
// Starting, finding, asking to join, letting people in and leaving games, on the server: who can see what, who can do what, and that a person
// is in one game at a time.
const { suite, startApp, call, makeUsers, asUser } = require('./helpers');

(async () => {
  const t = suite('Joining games API');
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker', dev: 'Dev Shah', zed: 'Zed Young' });
    const as = k => asUser(users[k]), id = k => users[k].id;
    const post = (k, url, body) => call(S, url, body, as(k));
    const get = (k, url) => call(S, url, undefined, as(k));
    const state = async (k, gid) => (await get(k, '/api/game/state?id=' + gid));
    const open = async k => (await get(k, '/api/game/open')).j.games;
    const mine = async k => (await get(k, '/api/game/mine')).j.games;
    const players = async (k, gid) => Object.values((await state(k, gid)).j.players || {}).map(p => p.name).sort();
    const leaveAll = async k => { for (const g of await mine(k)) if (g.status !== 'ended') await post(k, '/api/game/leave', { id: g.id }); };
    let r;
    const asks = async (k, gid) => ((await state(k, gid)).j.requests || []).length;   // how many people are asking to join, as the person in the game sees it
    const endGame = gid => S.patchDb(d => { d.games.find(x => x.id === gid).deadline = Date.now() - 1000; });

    // ---------- finding games in progress
    t.ok([401, 403].includes((await call(S, '/api/game/open')).status), 'the list of games in progress needs a signed-in account');
    t.ok((await open('tom')).length === 0, 'with no games, there is nothing to join');
    const g = (await post('sam', '/api/game/create', { type: 'boggle', invited: [id('priya')] })).j;
    await S.patchDb(d => { d.games.find(x => x.id === g.id).grid = ['Q', 'u', 'X', 'Z', 'J', 'K', 'V', 'W', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']; });
    let list = await open('tom');
    t.ok(list.length === 1 && list[0].id === g.id && list[0].type === 'boggle' && list[0].hostName === 'Sam Okafor' && list[0].status === 'live', 'someone who was not invited sees the game in progress, its kind and who started it');
    t.ok(list[0].players.join() === 'Sam Okafor', 'and who is in it (only people who have joined, not those who are only invited)');
    t.ok(list[0].requested === false && list[0].deadline > Date.now(), 'and whether they have asked, and when it ends');
    t.ok(!/"grid"|"words"|"word"|"letters"|"numbers"|"target"|"guesses"/.test(JSON.stringify(list)), 'but nothing that gives the game away');
    t.ok((await open('sam')).length === 0 && (await open('priya')).length === 0, 'the host does not see their own game there, and neither does someone who was invited (it is in their games)');
    const lobby = (await post('dev', '/api/game/create', { type: 'letters', invited: [] })).j;
    list = await open('tom');
    t.ok(list.length === 2 && list.find(x => x.id === lobby.id).status === 'lobby' && list.find(x => x.id === lobby.id).deadline === null, 'a Letters lobby is listed too, as a lobby');
    await post('dev', '/api/game/leave', { id: lobby.id });

    // ---------- asking to join
    t.ok((await post('tom', '/api/game/request', { id: 'nope' })).status === 404, 'asking to join a game that does not exist is turned away');
    t.ok((await post('tom', '/api/game/request', { id: g.id })).ok, 'a stranger can ask to join');
    await post('tom', '/api/game/request', { id: g.id });
    t.ok((await open('tom'))[0].requested === true, 'the list then shows they have asked');
    let st = await state('sam', g.id);
    t.ok(st.j.requests.length === 1 && st.j.requests[0].id === id('tom') && st.j.requests[0].name === 'Tom Becker', 'people in the game see who is asking, once however many times they asked');
    t.ok((await mine('sam'))[0].requests.length === 1, 'and the games list shows it too');
    t.ok(!(await state('priya', g.id)).j.requests && !(await mine('priya'))[0].requests, 'someone who was only invited, and has not joined, is not shown who is asking');
    t.ok((await state('tom', g.id)).status === 404, 'asking does not let anyone look at the game');
    t.ok((await post('sam', '/api/game/request', { id: g.id })).status === 400 && (await post('priya', '/api/game/request', { id: g.id })).status === 400, 'people already in a game, or invited to it, cannot ask to join it');
    await post('tom', '/api/game/unrequest', { id: g.id });
    t.ok(await asks('sam', g.id) === 0 && (await open('tom'))[0].requested === false, 'a request can be taken back');
    await post('tom', '/api/game/request', { id: g.id });

    // ---------- letting someone in
    t.ok((await post('dev', '/api/game/admit', { id: g.id, userId: id('tom') })).status === 404, 'someone who is not in the game cannot let anyone in');
    t.ok((await post('priya', '/api/game/admit', { id: g.id, userId: id('tom') })).status === 404, 'nor can someone who is only invited and has not joined');
    t.ok((await post('tom', '/api/game/admit', { id: g.id, userId: id('tom') })).status === 404, 'nor can the person asking');
    t.ok((await post('sam', '/api/game/admit', { id: g.id, userId: id('dev') })).status === 404, 'only someone who asked can be let in');
    await post('priya', '/api/game/join', { id: g.id });
    r = await post('priya', '/api/game/admit', { id: g.id, userId: id('tom') });
    t.ok(r.ok && Object.keys(r.j.players).length === 3 && r.j.players[id('tom')], 'anyone in the game can let someone in (here the invited person who joined, not the host)');
    t.ok(!(r.j.requests || []).length, 'and the request is gone');
    t.ok((await players('tom', g.id)).join() === 'Priya Nair,Sam Okafor,Tom Becker', 'the person let in can now see the game and who is in it');
    t.ok((await mine('tom')).some(x => x.id === g.id) && (await open('tom')).length === 0, 'it is in their games, no longer in the list to ask about');
    t.ok((await post('tom', '/api/game/word', { id: g.id, path: [8, 9, 10] })).ok, 'and they can play');
    t.ok((await state('tom', g.id)).j.deadline === (await state('sam', g.id)).j.deadline, 'they get the time that is left, the clock is not restarted');

    // ---------- saying not now
    await post('zed', '/api/game/request', { id: g.id });
    r = await post('tom', '/api/game/decline', { id: g.id, userId: id('zed') });
    t.ok(r.ok && !(r.j.requests || []).length && (await state('zed', g.id)).status === 404, 'anyone in the game can say not now; the person is not let in');
    t.ok((await open('zed'))[0].requested === false && (await post('zed', '/api/game/request', { id: g.id })).ok, 'and they can ask again');
    t.ok((await post('dev', '/api/game/decline', { id: g.id, userId: id('zed') })).status === 404, 'only people in the game can say not now');
    await post('zed', '/api/game/unrequest', { id: g.id });

    // ---------- in one game at a time
    r = await post('sam', '/api/game/create', { type: 'boggle', invited: [] });
    t.ok(r.status === 409 && /already in a game/.test(r.j.error), 'someone playing cannot start another game: ' + r.j.error);
    const other = (await post('dev', '/api/game/create', { type: 'boggle', invited: [id('priya')] })).j;
    r = await post('priya', '/api/game/join', { id: other.id });
    t.ok(r.status === 409 && /already in a game/.test(r.j.error), 'or join another one they were invited to');
    await post('zed', '/api/game/request', { id: g.id });
    r = await post('dev', '/api/game/request', { id: g.id });
    t.ok(r.status === 409, 'or ask to join a different one');
    r = await post('sam', '/api/game/admit', { id: g.id, userId: id('zed') });
    await post('zed', '/api/game/leave', { id: g.id });
    await post('zed', '/api/game/request', { id: other.id });
    r = await post('dev', '/api/game/admit', { id: other.id, userId: id('zed') });
    t.ok(r.ok, 'a game can be left and another joined');
    await post('sam', '/api/game/request', { id: other.id }).then(x => x);
    await post('zed', '/api/game/leave', { id: other.id });
    await post('zed', '/api/game/request', { id: g.id });
    await post('tom', '/api/game/request', { id: other.id });
    r = await post('sam', '/api/game/admit', { id: g.id, userId: id('zed') });
    t.ok(r.ok, 'someone who is not in a game is let in');
    // a request made while free, then the person joins elsewhere before being let in: refused, and the request goes
    await post('zed', '/api/game/leave', { id: g.id });
    await post('zed', '/api/game/request', { id: g.id });
    await post('zed', '/api/game/leave', { id: other.id });
    const third = (await post('zed', '/api/game/create', { type: 'boggle', invited: [] })).j;
    r = await post('sam', '/api/game/admit', { id: g.id, userId: id('zed') });
    t.ok(r.status === 409 && /another game/.test(r.j.error) && await asks('sam', g.id) === 0, 'a person who started or joined another game while waiting is not let in, and the request is dropped');
    await post('zed', '/api/game/leave', { id: third.id });
    await post('tom', '/api/game/unrequest', { id: other.id });

    // ---------- leaving
    t.ok((await post('dev', '/api/game/leave', { id: g.id })).status === 404, 'leaving a game you have nothing to do with is turned away');
    r = await post('tom', '/api/game/leave', { id: g.id });
    t.ok(r.ok && r.j.left === true && (await state('tom', g.id)).status === 404 && !(await mine('tom')).some(x => x.id === g.id), 'leaving takes someone out of the game: they can no longer see it or play in it');
    t.ok((await players('sam', g.id)).join() === 'Priya Nair,Sam Okafor' && (await open('tom')).some(x => x.id === g.id), 'the others see them gone, and they can ask to join again');
    t.ok((await post('tom', '/api/game/word', { id: g.id, path: [8, 9, 10] })).status === 404, 'and cannot keep playing');
    t.ok((await post('tom', '/api/game/create', { type: 'boggle', invited: [] })).ok, 'and can now start a game of their own');
    await post('tom', '/api/game/leave', { id: (await mine('tom'))[0].id });

    // the host leaves: the person who has been in the longest takes over
    r = await post('sam', '/api/game/leave', { id: g.id });
    st = await state('priya', g.id);
    t.ok(r.j.left && st.j.hostId === id('priya') && st.j.hostName === 'Priya Nair' && !(await mine('sam')).some(x => x.id === g.id), 'when the host leaves, someone still in the game takes over');
    // the last person leaves: the game is gone
    await post('priya', '/api/game/leave', { id: g.id });
    t.ok((await state('priya', g.id)).status === 404 && !(await open('tom')).some(x => x.id === g.id), 'when the last person leaves, the game is removed');

    // invited but never joined: leaving turns the invitation down
    const inv = (await post('sam', '/api/game/create', { type: 'boggle', invited: [id('priya'), id('tom')] })).j;
    await post('priya', '/api/game/leave', { id: inv.id });
    t.ok(!(await mine('priya')).some(x => x.id === inv.id) && (await mine('tom')).some(x => x.id === inv.id), 'someone who was only invited can turn the invitation down; the others still have theirs');
    t.ok((await post('sam', '/api/game/word', { id: inv.id, path: [0, 1, 2] })).ok, 'the game carries on');

    // ---------- games that have ended, and people who have finished
    await endGame(inv.id);
    r = await post('sam', '/api/game/leave', { id: inv.id });
    t.ok(r.ok && r.j.left === false && (await mine('sam')).some(x => x.id === inv.id), 'a game that has ended is not left: it stays in their games with its results');
    t.ok(!(await open('tom')).some(x => x.id === inv.id), 'and an ended game is not offered to join');
    t.ok((await post('tom', '/api/game/request', { id: inv.id })).status === 404, 'or asked about');
    t.ok((await post('sam', '/api/game/create', { type: 'boggle', invited: [] })).ok, 'a finished game does not stop someone starting the next');
    await leaveAll('sam');

    // a word game: someone who has solved it is free to join another game while the others carry on
    const wg = (await post('sam', '/api/game/create', { invited: [id('priya')], minutes: 5 })).j;
    await S.patchDb(d => { d.games.find(x => x.id === wg.id).word = 'crane'; });
    await post('priya', '/api/game/join', { id: wg.id });
    await post('sam', '/api/game/guess', { id: wg.id, word: 'crane' });
    r = await post('sam', '/api/game/create', { type: 'boggle', invited: [] });
    t.ok(r.ok, 'someone who has finished their own round of a word game can start another game while the others play on');
    r = await post('sam', '/api/game/leave', { id: wg.id });
    t.ok(r.j.left === false && (await mine('sam')).some(x => x.id === wg.id), 'and leaving a game they have finished leaves their result in place');
    t.ok((await open('tom')).some(x => x.id === wg.id) && !JSON.stringify(await open('tom')).includes('crane'), 'the word game is listed for others, without its word');

    // ---------- Letters and Numbers: a lobby, then late people
    await leaveAll('sam'); await leaveAll('priya'); await leaveAll('dev');
    const lg = (await post('sam', '/api/game/create', { type: 'numbers', invited: [] })).j;
    await post('tom', '/api/game/request', { id: lg.id });
    r = await post('sam', '/api/game/admit', { id: lg.id, userId: id('tom') });
    t.ok(r.ok && Object.keys(r.j.players).length === 2, 'someone can be let into a lobby');
    r = await post('tom', '/api/game/start', { id: lg.id });
    t.ok(r.status === 403, 'but only the host starts the round');
    await post('sam', '/api/game/leave', { id: lg.id });
    st = await state('tom', lg.id);
    t.ok(st.j.hostId === id('tom') && (await post('tom', '/api/game/start', { id: lg.id })).ok, 'if the host leaves the lobby, the next person can start the round');
    await post('dev', '/api/game/request', { id: lg.id });
    r = await post('tom', '/api/game/admit', { id: lg.id, userId: id('dev') });
    t.ok(r.ok && r.j.players[id('dev')] && r.j.status === 'live', 'someone asking after the round has started can still be let in, and gets the time that is left');

    // ---------- the league only counts people who stayed
    await leaveAll('sam'); await leaveAll('tom'); await leaveAll('dev'); await leaveAll('priya'); await leaveAll('zed');
    const lb = (await post('sam', '/api/game/create', { type: 'boggle', invited: [id('priya'), id('tom')] })).j;
    await S.patchDb(d => { d.games.find(x => x.id === lb.id).grid = ['P', 'L', 'A', 'N', 'S', 'R', 'E', 'T', 'O', 'D', 'I', 'C', 'X', 'Y', 'Z', 'Qu']; });
    await post('priya', '/api/game/join', { id: lb.id }); await post('tom', '/api/game/join', { id: lb.id });
    await post('tom', '/api/game/word', { id: lb.id, path: [0, 1, 2, 3] });
    await post('tom', '/api/game/leave', { id: lb.id });
    await post('sam', '/api/game/word', { id: lb.id, path: [0, 1, 2, 3] });
    await endGame(lb.id);
    await state('sam', lb.id);   // looking at a finished game is what scores it
    const rows = (await get('sam', '/api/game/league')).j.leagues.boggle.rows.map(x => x.name).sort();
    t.ok(rows.join() === 'Priya Nair,Sam Okafor', 'a person who left before the end is not counted in the league: ' + rows.join());
    t.ok(Object.keys((await state('sam', lb.id)).j.players).length === 2, 'or shown in the results');

    // ---------- the list of people to invite: a few playing facts, and no contact details
    await leaveAll('sam'); await leaveAll('priya'); await leaveAll('tom'); await leaveAll('dev');
    const people = async k => (await get(k, '/api/game/players')).j.players;
    const row = async (k, who) => (await people(k)).find(x => x.id === id(who));
    let pr = await row('sam', 'priya');
    t.ok(Object.keys(pr).sort().join() === 'busy,id,name,played,together,wins', 'each person comes with their name and a few counts, nothing else: ' + Object.keys(pr).join());
    t.ok(!/@|email|phone|\d{9}/i.test(JSON.stringify(await people('sam'))), 'and no email address or phone number');
    t.ok(!(await people('sam')).some(x => x.id === id('sam')), 'the caller is not in their own list');
    await S.patchDb(d => {
      const u = d.users.find(x => x.id === id('dev'));
      u.gameStats = { played: 3, wins: 1, points: 200, guesses: 9 };
      u.leagueStats = { boggle: { played: 2, wins: 1, points: 10, sum: 8, n: 2 }, numbers: { played: 1, wins: 0, points: 0, sum: 5, n: 1 } };
    });
    pr = await row('sam', 'dev');
    t.ok(pr.played === 6 && pr.wins === 2, 'games played and won add up across the word game and the other leagues (the same totals the league tables show): ' + pr.played + ' played, ' + pr.wins + ' won');
    t.ok(pr.busy === false, 'someone who is not in a game is not marked as busy');
    const togetherBefore = (await row('sam', 'priya')).together;
    const tg = (await post('sam', '/api/game/create', { type: 'boggle', invited: [id('priya')] })).j;
    await post('priya', '/api/game/join', { id: tg.id });
    pr = await row('sam', 'priya');
    t.ok(pr.together === togetherBefore + 1 && pr.busy === true, 'a game played with the caller adds one to "together", and being in a game now shows as busy');

    t.ok((await row('priya', 'sam')).together === (await row('sam', 'priya')).together, 'the same games count for both people in them');
    await S.patchDb(d => { d.games.find(x => x.id === tg.id).deadline = Date.now() - 1000; });
    t.ok((await row('sam', 'priya')).busy === false && (await row('sam', 'priya')).together === togetherBefore + 1, 'when the game is over nobody is busy, and it still counts as played together');
    await S.patchDb(d => { d.users.find(x => x.id === id('tom')).blocked = true; });
    t.ok(!(await people('sam')).some(x => x.id === id('tom')), 'blocked accounts are not offered');

    // ---------- an account that is deleted takes its request away
    await leaveAll('sam');
    const dg = (await post('sam', '/api/game/create', { type: 'boggle', invited: [] })).j;
    await post('zed', '/api/game/request', { id: dg.id });
    t.ok((await state('sam', dg.id)).j.requests.length === 1, 'a request is waiting');
    await call(S, '/api/admin/users/delete', { id: id('zed'), confirm: 'DELETE' }, { ...S.adminHeaders, ...as('sam') });
    t.ok(await asks('sam', dg.id) === 0, 'deleting the account removes its request');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
