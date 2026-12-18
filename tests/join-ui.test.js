'use strict';
// Starting, finding, asking to join, letting people in and leaving games, in a real browser: the invitation list (alphabetical, searchable, the
// last game's people ticked), the games you can ask to join, the "let them in" panel, and leaving by closing a game.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until, dropGames, openNewGame } = require('./helpers');

async function run(t, S, users, browser, label) {
  const as = k => asUser(users[k]), id = k => users[k].id;
  const post = (k, url, body) => call(S, url, body, as(k));
  const get = (k, url) => call(S, url, undefined, as(k));
  const mine = async k => (await get(k, '/api/game/mine')).j.games;
  const names = async (k, gid) => Object.values((await get(k, '/api/game/state?id=' + gid)).j.players).map(p => p.name).sort().join();
  const view = { width: 430, height: 900 };
  const goPlay = async (p, seg = 'Games') => {
    await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('.seg'); await wait(500);
    await p.evaluate(n => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes(n)).click(), seg); await wait(500);
  };
  const newGameSheet = async (p, game = 'Wordz') => { await openNewGame(p, game); await p.waitForSelector('.sheet .jn-search'); };   // the sheet makes the game picked on the Play page
  const listed = p => p.$$eval('.sheet .jn-list label.check', e => e.filter(x => !x.hidden).map(x => x.querySelector('.jn-name').textContent.trim()));
  const ticked = p => p.$$eval('.sheet .jn-list label.check input:checked', e => e.map(x => x.parentElement.querySelector('.jn-name').textContent.trim()));
  const facts = (p, name) => p.evaluate(n => { const row = [...document.querySelectorAll('.sheet .jn-list label.check')].find(x => x.querySelector('.jn-name').textContent.trim() === n); return { chips: [...row.querySelectorAll('.jn-stats [aria-hidden]')].map(x => x.textContent.trim()), words: row.querySelector('.jn-stats').title, height: Math.round(row.getBoundingClientRect().height) }; }, name);
  const card = (p, re) => p.evaluate(src => { const c = [...document.querySelectorAll('.wg-card')].find(x => new RegExp(src).test(x.innerText)); if (c) c.click(); return !!c; }, re);
  const closeBoard = async p => { await p.click('.gk .tk-btn:has-text("Close game")'); await wait(900); await p.click('.gk .tk-btn.armed'); await wait(700); };

  // ---------- the invitation list
  await dropGames(S, users.sam);
  const sam = await openAs(browser, S, users.sam, { viewport: view, scale: 1 });
  await goPlay(sam);
  await newGameSheet(sam);
  t.ok((await listed(sam)).join() === 'Adam Brown,bea Clarke,Charlie Day,Dev Shah,priya Nair,zoe lane', `${label}: the people to invite are in alphabetical order, capitals ignored: ${(await listed(sam)).join(', ')}`);
  t.ok((await ticked(sam)).length === 0 && /No one invited yet/.test(await sam.innerText('.sheet .jn-count')), `${label}: nobody is ticked when there is no earlier game`);
  const firstFacts = await facts(sam, 'Adam Brown');
  t.ok(firstFacts.chips.join() === 'New' && firstFacts.words === 'New to the games', `${label}: someone who has never played shows as New: ${firstFacts.chips.join(' ')}`);
  t.ok((await sam.$$eval('.sheet .jn-list label.check', e => e.map(x => Math.round(x.getBoundingClientRect().height)))).every(h => h >= 36 && h <= 46), `${label}: the rows are compact (about 40px each) but still easy to hit`);
  // ---------- the list scrolls, the buttons stay put (a short window forces the point: 6 names and the rest of the
  // form do not fit under 560px tall, so the list has to scroll inside the sheet instead of spilling over the Cancel/Start buttons or pushing
  // them below the screen)
  await sam.setViewportSize({ width: 430, height: 560 });
  await wait(300);
  const layout = () => sam.evaluate(() => {
    const list = document.querySelector('.sheet .jn-list').getBoundingClientRect();
    const listEl = document.querySelector('.sheet .jn-list');
    const actions = document.querySelector('.sheet .actions').getBoundingClientRect();
    return {
      listScrolls: listEl.scrollHeight > list.height + 1,
      actionsOnScreen: actions.bottom <= window.innerHeight + 1 && actions.top >= 0,
      overlapsList: list.bottom > actions.top + 0.5,
    };
  });
  let l = await layout();
  t.ok(l.listScrolls, `${label}: on a short window the invite list itself scrolls (it does not just get taller): ${JSON.stringify(l)}`);
  t.ok(l.actionsOnScreen, `${label}: Cancel and Start game stay on screen, not pushed below the fold: ${JSON.stringify(l)}`);
  t.ok(!l.overlapsList, `${label}: and the buttons never sit on top of the list: ${JSON.stringify(l)}`);
  await sam.setViewportSize(view);
  await wait(300);
  t.ok(!/@|example\.com|\d{5,}/.test(await sam.innerText('.sheet')), `${label}: no email address or phone number is shown`);
  await sam.click('.sheet .jn-list label.check:has-text("Dev Shah") .jn-name'); await wait(150);
  t.ok((await ticked(sam)).join() === 'Dev Shah', `${label}: tapping anywhere on a row (the name, not only the box) ticks it`);
  await sam.click('.sheet .jn-list label.check:has-text("Dev Shah") .jn-name'); await wait(150);
  t.ok(await sam.$eval('.sheet .jn-search', e => e.type === 'search' && e.getAttribute('aria-label') === 'Search people to invite' && e === e.closest('form').querySelector('input[type=search]')), `${label}: a search box sits at the top of the list`);
  await sam.fill('.sheet .jn-search', 'ZO');
  t.ok((await listed(sam)).join() === 'zoe lane', `${label}: searching ignores capitals and filters the list ("ZO" finds zoe lane)`);
  await sam.fill('.sheet .jn-search', 'a');
  t.ok((await listed(sam)).join() === 'Adam Brown,bea Clarke,Charlie Day,Dev Shah,priya Nair,zoe lane', `${label}: a search matches anywhere in a name`);
  await sam.fill('.sheet .jn-search', 'nobody');
  t.ok((await listed(sam)).length === 0 && await sam.$eval('.sheet .jn-list p:not([hidden])', e => /No one matches/.test(e.textContent)), `${label}: and says so when no one matches`);
  await sam.fill('.sheet .jn-search', 'adam');
  await sam.evaluate(() => document.querySelector('.sheet .jn-list label.check:not([hidden]) input').click());
  await sam.fill('.sheet .jn-search', '');
  t.ok((await ticked(sam)).join() === 'Adam Brown' && /1 person invited/.test(await sam.innerText('.sheet .jn-count')), `${label}: a tick stays when the search is cleared, and the count says "${await sam.innerText('.sheet .jn-count')}"`);
  await sam.fill('.sheet .jn-search', 'zoe'); await sam.press('.sheet .jn-search', 'Enter'); await wait(800);
  t.ok(await sam.$('.sheet .jn-search') !== null && (await mine('sam')).length === 0, `${label}: Enter in the search box does not start the game`);
  await sam.fill('.sheet .jn-search', 'charlie');
  await sam.evaluate(() => document.querySelector('.sheet .jn-list label.check:not([hidden]) input').click());
  await sam.fill('.sheet .jn-search', 'bea');
  await sam.evaluate(() => document.querySelector('.sheet .jn-list label.check:not([hidden]) input').click());
  await sam.fill('.sheet .jn-search', 'zoe');
  t.ok((await ticked(sam)).join() === 'Adam Brown,bea Clarke,Charlie Day', `${label}: people ticked while the list was filtered are still ticked`);
  await sam.fill('.sheet input[type=number]', '30');
  await sam.click('.sheet button[type=submit]');
  await sam.waitForSelector('.gk .tk-key.bogtile', { timeout: 8000 });
  const first = (await mine('sam'))[0];
  t.ok(first.invited.map(x => x.name).sort().join() === 'Adam Brown,Charlie Day,bea Clarke', `${label}: everyone ticked, including those hidden by the search, is invited`);

  // Adam and Charlie join; bea never does. Then the round ends.
  await post('adam', '/api/game/join', { id: first.id }); await post('charlie', '/api/game/join', { id: first.id });
  await S.patchDb(d => { d.games.find(x => x.id === first.id).deadline = Date.now() - 1000; });
  await sam.ctx.close();

  // ---------- the next game starts with the same people
  const again = await openAs(browser, S, users.sam, { viewport: view, scale: 1 });
  await post('dev', '/api/game/create', { type: 'letters', invited: [] });   // Dev is in a game now
  await S.patchDb(d => { const u = d.users.find(x => x.id === users.charlie.id); u.gameStats = { played: 12, wins: 5, points: 400, guesses: 40 }; });   // plus the one Wordz game he has just played with Sam makes 13
  await goPlay(again);
  await newGameSheet(again);
  const adam = await facts(again, 'Adam Brown'), charlie = await facts(again, 'Charlie Day'), devFacts = await facts(again, 'Dev Shah');
  t.ok(adam.chips.join() === '🤝 1' || adam.chips.join() === '🎮 1 🤝 1' || /🤝 1/.test(adam.chips.join(' ')), `${label}: a symbol shows how many games they have played with you: ${adam.chips.join(' ')}`);
  t.ok(charlie.chips.join(' ') === '🎮 13 🏆 5 🤝 1' && charlie.words === '13 games played, 5 wins, 1 game with you', `${label}: games played, games won and games with you, with the same facts in words: ${charlie.chips.join(' ')} / ${charlie.words}`);
  t.ok(devFacts.chips[0] === 'In a game' && /in a game now/.test(devFacts.words), `${label}: someone who is in a game right now is marked "In a game": ${devFacts.chips.join(' ')}`);
  t.ok(/13 games played, 5 wins, 1 game with you/.test(await again.$eval('.sheet .jn-list', e => e.textContent)), `${label}: the facts are also written out for screen readers`);
  await post('dev', '/api/game/leave', { id: (await mine('dev'))[0].id });
  t.ok((await ticked(again)).join() === 'Adam Brown,Charlie Day', `${label}: the next game starts with the people who were in the last one ticked (not bea, who never joined): ${(await ticked(again)).join(', ')}`);
  t.ok(/2 people invited/.test(await again.innerText('.sheet .jn-count')), `${label}: and the count agrees`);
  await again.evaluate(() => document.querySelector('.sheet .jn-list label.check input:checked').click());
  t.ok((await ticked(again)).join() === 'Charlie Day', `${label}: any of them can be unticked`);
  await again.click('.sheet button:has-text("Cancel")'); await wait(500);
  await again.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Past Games')).click()); await wait(500);   // the sheet was opened from the League part of the Play page; the game that has finished is under Past Games
  // the New game button on a finished game does the same
  await card(again, 'Your Wordz'); await again.waitForSelector('.gk, .wg-game'); await wait(800);
  if (await again.$('.gk')) { await closeBoard(again); }
  await again.waitForSelector('button:has-text("Next round, same players")');
  await again.click('button:has-text("Next round, same players")');
  await again.waitForSelector('.gk .tk-key.bogtile', { timeout: 8000 });
  const next = (await mine('sam')).sort((a, b) => b.createdAt - a.createdAt)[0];
  t.ok(next.id !== first.id && next.invited.map(x => x.name).sort().join() === 'Adam Brown,Charlie Day', `${label}: Next round, same players invites the people who were in the game: ${next.invited.map(x => x.name).join(', ')}`);
  await again.ctx.close();

  // ---------- finding a game and asking to join
  await dropGames(S, users.sam); await dropGames(S, users.adam); await dropGames(S, users.charlie);
  const g = (await post('sam', '/api/game/create', { type: 'wordz', invited: [id('adam')], minutes: 30 })).j;
  await post('adam', '/api/game/join', { id: g.id });
  const zoe = await openAs(browser, S, users.zoe, { viewport: view, scale: 1 });
  await goPlay(zoe);
  const open = () => zoe.$$eval('.jn-open', e => e.map(x => x.innerText));
  t.ok(await until(async () => (await open()).length === 1, 6000), `${label}: someone who was not invited sees the game in progress`);
  const text = (await open())[0];
  t.ok(/Sam Okafor's Wordz game/.test(text) && /2 people in it: Adam Brown, Sam Okafor/.test(text) && /left/.test(text) && /Ask to join/.test(text), `${label}: with who started it, who is in it (alphabetical), how long is left and a button to ask: ${text.replace(/\n+/g, ' / ')}`);
  await zoe.click('.jn-open button:has-text("Ask to join")');
  t.ok(await until(async () => /Asked\. Waiting for someone in the game to let you in/.test((await open())[0] || ''), 6000), `${label}: asking says it is waiting for someone to let them in`);
  t.ok(await zoe.$('.jn-open button:has-text("Cancel request")') !== null, `${label}: and the request can be cancelled`);
  await zoe.click('.jn-open button:has-text("Cancel request")');
  t.ok(await until(async () => /Ask to join/.test((await open())[0] || ''), 6000), `${label}: cancelling puts the button back`);
  await zoe.click('.jn-open button:has-text("Ask to join")'); await wait(600);

  // Sam is on the board: it says someone is asking, and the answer is on the game screen behind it
  const host = await openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1 });
  await goPlay(host); await card(host, 'Your Wordz'); await host.waitForSelector('.gk .tk-key.bogtile');
  t.ok(await until(async () => /1 asking to join/.test(await host.$eval('.gk .tk-who', e => e.innerText)), 8000), `${label}: someone playing on the board sees a note that one person is asking to join`);
  await closeBoard(host);
  await host.waitForSelector('.jn-requests');
  t.ok(/zoe lane would like to join/.test(await host.innerText('.jn-requests')) && await host.$('.jn-requests button:has-text("Let them in")') !== null && await host.$('.jn-requests button:has-text("Not now")') !== null, `${label}: on the game screen, it says who and offers Let them in and Not now`);

  // saying not now
  await host.click('.jn-requests button:has-text("Not now")');
  t.ok(await until(async () => (await host.$('.jn-requests')) === null, 6000), `${label}: Not now removes the request`);
  t.ok(await until(async () => /Ask to join/.test((await open())[0] || ''), 8000), `${label}: the person can ask again`);
  await zoe.click('.jn-open button:has-text("Ask to join")');
  await until(async () => await host.$('.jn-requests'), 8000);

  // letting them in
  await host.click('.jn-requests button:has-text("Let them in")');
  t.ok(await until(async () => (await names('sam', g.id)) === 'Adam Brown,Sam Okafor,zoe lane', 8000), `${label}: Let them in puts them in the game`);
  t.ok(await until(async () => (await zoe.$('.gk .tk-key.bogtile')) !== null, 10000), `${label}: and their own screen goes straight into the game when they are let in`);
  t.ok(await until(async () => /Sam Okafor let you in/.test(await zoe.innerText('body')), 3000), `${label}: with a message saying who let them in`);

  // ---------- in one game at a time
  await closeBoard(zoe);
  await zoe.waitForSelector('.wg-game');
  await zoe.click('.wg-game button:has-text("All games")');
  await zoe.waitForSelector('.sheet h3:has-text("Leave this game?")');
  t.ok(await zoe.$eval('.sheet', e => /Sam Okafor's game/.test(e.innerText) && /ask to join/.test(e.innerText)), `${label}: closing a game you are playing asks first, and says what leaving means`);
  await wait(300);
  t.ok(await zoe.evaluate(() => document.activeElement && /Stay in the game/.test(document.activeElement.textContent)), `${label}: with "Stay in the game" the button that is ready, so a stray press does not leave`);
  await zoe.click('.sheet button:has-text("Stay in the game")'); await wait(600);
  t.ok(await zoe.$('.wg-game') !== null && (await names('sam', g.id)).includes('zoe lane'), `${label}: staying keeps them in the game`);

  // the games list while in a game
  const other = (await post('dev', '/api/game/create', { type: 'wordz', invited: [] })).j;
  await zoe.click('.wg-game button:has-text("All games")'); await zoe.waitForSelector('.sheet h3:has-text("Leave this game?")');
  await zoe.click('.sheet button:has-text("Leave the game")');
  await zoe.waitForSelector('.jn-open'); await wait(700);
  t.ok(!(await names('sam', g.id)).includes('zoe lane'), `${label}: leaving takes them out of the game`);
  t.ok(await until(async () => (await open()).length === 2 && (await zoe.$$eval('.jn-open button:not([disabled])', e => e.length)) === 2, 8000), `${label}: both games can be asked about once they have left (the one they left, and a new one)`);
  await zoe.click('.jn-open:has-text("Dev Shah") button:has-text("Ask to join")'); await wait(500);
  await post('dev', '/api/game/admit', { id: other.id, userId: id('zoe') });
  await until(async () => await zoe.$('.gk .tk-key.bogtile'), 12000);
  // now in Dev's game: the list (after a reload) says no other game can be joined, and a new game cannot be started
  await zoe.goto(S.base + '/play/games'); await wait(1200);   // the Games list itself (a reload would reopen the game, which now has its own address)
  t.ok(await until(async () => /You are in a game, so you cannot join another one until you leave it/.test(await zoe.innerText('body')), 8000), `${label}: while in a game, the list says you cannot join another one`);
  t.ok(await zoe.$$eval('.jn-open button', e => e.length > 0 && e.every(b => b.disabled)), `${label}: and the Ask to join buttons are switched off`);
  await newGameSheet(zoe);
  await zoe.click('.sheet button[type=submit]'); await wait(800);
  t.ok(/already in a game/.test(await zoe.innerText('.sheet .auth-err')), `${label}: starting a new game says you are already in one: ${await zoe.innerText('.sheet .auth-err')}`);
  await zoe.ctx.close();

  // ---------- the host leaves, a Letters lobby, and a finished game that just closes
  await host.evaluate(() => { document.querySelector('.wg-game button.small, .wg-game .nav button').click(); });
  await host.waitForSelector('.sheet h3:has-text("Leave this game?")');
  t.ok(/someone else in it will take over/.test(await host.innerText('.sheet')), `${label}: the host is told someone else will take over`);
  await host.click('.sheet button:has-text("Leave the game")'); await wait(900);
  t.ok((await get('adam', '/api/game/state?id=' + g.id)).j.hostId === id('adam'), `${label}: and the person who had been in the longest does`);
  await host.ctx.close();

  await dropGames(S, users.dev); await dropGames(S, users.priya); await dropGames(S, users.adam);
  const lobby = (await post('charlie', '/api/game/create', { type: 'letters', invited: [] })).j;
  const bea = await openAs(browser, S, users.bea, { viewport: view, scale: 1 });
  await goPlay(bea);
  await bea.waitForSelector('.jn-open'); await bea.click('.jn-open button:has-text("Ask to join")');
  const cha = await openAs(browser, S, users.charlie, { viewport: view, scale: 1 });
  await goPlay(cha); await card(cha, 'Your Letters'); await cha.waitForSelector('.jn-requests', { timeout: 10000 });
  t.ok(/bea Clarke would like to join/.test(await cha.innerText('.jn-requests')) && /lobby|Lobby/.test(await bea.innerText('.jn-open')), `${label}: a Letters or Numbers lobby shows the request too`);
  await cha.click('.jn-requests button:has-text("Let them in")');
  t.ok(await until(async () => (await names('charlie', lobby.id)) === 'Charlie Day,bea Clarke', 8000), `${label}: and lets them into the lobby`);
  await cha.ctx.close(); await bea.ctx.close();

  // a finished game just closes
  await post('charlie', '/api/game/start', { id: lobby.id });
  await S.patchDb(d => { const x = d.games.find(y => y.id === lobby.id); x.deadline = Date.now() - 1000; });
  const fin = await openAs(browser, S, users.charlie, { viewport: view, scale: 1 });
  await goPlay(fin); await fin.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Past Games')).click()); await wait(400); await card(fin, 'Your Letters'); await fin.waitForSelector('.wg-game button:has-text("All games"), .nav button:has-text("All games")');
  await fin.click('button:has-text("All games")'); await wait(900);
  t.ok(await fin.$('.sheet') === null && await fin.$('.tabs') !== null, `${label}: a finished game closes straight away, without asking`);
  t.ok((await names('charlie', lobby.id)).includes('Charlie Day'), `${label}: and its results keep everyone who played`);
  t.ok(fin.errs.length === 0, `${label}: no page errors ${fin.errs.join(' | ')}`);
  await fin.ctx.close();
}

(async () => {
  const t = suite('Joining games UI');
  const browsers = [];
  // Each browser gets its own throwaway app, because the test starts from a site where nobody has played yet.
  for (const [kind, label] of [['chrome', 'Chrome'], ['webkit', 'WebKit']]) {
    let S;
    try {
      S = await startApp({ accounts: true });
      const users = await makeUsers(S, { sam: 'Sam Okafor', zoe: 'zoe lane', adam: 'Adam Brown', bea: 'bea Clarke', charlie: 'Charlie Day', priya: 'priya Nair', dev: 'Dev Shah' });
      const b = await launch(kind); browsers.push(b);
      await run(t, S, users, b, label);
    } catch (e) { console.error(e); t.ok(false, `${label}: unexpected error: ${e.message}${kind === 'webkit' ? ' (install WebKit with: npx playwright-core install webkit)' : ''}`); }
    finally { if (S) await S.close(); }
  }
  for (const b of browsers) await b.close().catch(() => {});
  process.exit(t.done() ? 1 : 0);
})();
