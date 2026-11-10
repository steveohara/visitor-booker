'use strict';
// Connections in a real browser: the New game sheet (mistake limit option), the lobby and starting the round, picking four tiles
// and connecting them, what a teammate sees update on their own screen, a wrong guess, and the end of the round.
const fs = require('fs');
const path = require('path');
const { dropGames, suite, startApp, call, makeUsers, asUser, launch, openAs, until, wait } = require('./helpers');

async function run(t, S, users, browser, label) {
  const as = k => asUser(users[k]);
  const goPlay = async (p, segName) => {
    await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('.wg-card, .wg-league, .kind-seg'); await wait(500);
    await p.evaluate(n => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes(n)).click(), segName); await wait(400);
  };

  // ---------- the New game sheet: Connections offers a mistake-limit field alongside the length
  await dropGames(S, users.sam);
  const sam0 = await openAs(browser, S, users.sam);
  await goPlay(sam0, 'Games');
  await sam0.evaluate(() => [...document.querySelectorAll('button')].find(x => /New game/.test(x.textContent)).click()); await wait(500);
  await sam0.evaluate(() => [...document.querySelectorAll('.sheet .kind-seg button')].find(x => x.textContent === 'Connections').click()); await wait(300);
  const mistakesField = () => sam0.$$eval('.sheet label', ls => { const l = ls.find(x => /Mistakes allowed|Mistakes the team/.test(x.textContent)); return l && l.querySelector('input').value; });
  t.ok((await mistakesField()) === '4', `${label}: Connections offers a mistake limit, defaulting to 4`);
  t.ok(await sam0.$eval('.sheet button[type=submit]', e => e.textContent) === 'Create game', `${label}: Connections opens a lobby, so the button says Create game`);
  await sam0.ctx.close();

  // ---------- someone who was not invited asks to join, and the host sees it and can let them in
  const open2 = async (u, game) => {
    const p = await openAs(browser, S, users[u], { viewport: { width: 430, height: 900 }, scale: 1 });
    await goPlay(p, 'Games');
    const idx = (await call(S, '/api/game/mine', undefined, as(u))).j.games.findIndex(x => x.id === game.id);
    await p.click(`.wg-card >> nth=${idx}`);
    await p.waitForSelector('.cg-grid, .wg-game');
    return p;
  };
  await dropGames(S, users.sam);
  await dropGames(S, users.tom);
  const openGame = (await call(S, '/api/game/create', { type: 'connections', invited: [] }, as('sam'))).j;
  await call(S, '/api/game/request', { id: openGame.id }, as('tom'));
  const host = await open2('sam', openGame);
  t.ok(await until(async () => (await host.$('.jn-request')) !== null, 5000), `${label}: the host sees a box for someone asking to join`);
  t.ok(/Tom Becker would like to join/.test(await host.innerText('.jn-request')), `${label}: it says who is asking`);
  await host.click('.jn-request button:has-text("Let them in")'); await wait(600);
  const afterAdmit = (await call(S, '/api/game/state?id=' + openGame.id, undefined, as('sam'))).j;
  t.ok(!!afterAdmit.players[users.tom.id], `${label}: letting them in adds them to the game`);
  t.ok(await until(async () => !(await host.$('.jn-request')), 4000), `${label}: the request box goes away once answered`);
  await host.ctx.close();

  // ---------- a known puzzle, two players
  await dropGames(S, users.sam);
  const g = (await call(S, '/api/game/create', { type: 'connections', invited: [users.priya.id], maxMistakes: 3 }, as('sam'))).j;
  await call(S, '/api/game/join', { id: g.id }, as('priya'));
  await call(S, '/api/game/connections/start', { id: g.id }, as('sam'));
  const dbFile = require('./helpers').tenantDbFile(S.DATA);
  const answer = JSON.parse(fs.readFileSync(dbFile, 'utf8')).games.find(x => x.id === g.id).answer;
  const tilesOf = group => answer.map((a, i) => [a, i]).filter(([a]) => a === group).map(([, i]) => i);

  const open = async (u) => {
    const p = await openAs(browser, S, users[u], { viewport: { width: 430, height: 900 }, scale: 1 });
    await goPlay(p, 'Games');
    const idx = (await call(S, '/api/game/mine', undefined, as(u))).j.games.findIndex(x => x.id === g.id);
    await p.click(`.wg-card >> nth=${idx}`);
    await p.waitForSelector('.cg-grid');
    return p;
  };
  // Tiles are picked by the word they show, not by their position on screen: a correct guess moves tiles to the next free
  // row, so position is not a stable way to find one after the grid has started to fill.
  const tile = (p, i) => p.locator(`.cg-tile[data-key="${i}"]`);
  const tapTiles = async (p, idxs) => { for (const i of idxs) { await tile(p, i).click(); await wait(150); } };
  const mistakesUsed = p => p.$$eval('.cg-dot.used', e => e.length);
  const solvedLabels = p => p.$$eval('.cg-found li', e => e.map(x => x.textContent));

  const sam = await open('sam');
  t.ok((await sam.$$('.cg-tile')).length === 16, `${label}: the board has 16 tiles`);
  t.ok((await mistakesUsed(sam)) === 0, `${label}: no mistakes used yet`);

  // a wrong guess first: three of group 0 and one of group 1
  const wrongPick = [...tilesOf(0).slice(0, 3), tilesOf(1)[0]];
  await tapTiles(sam, wrongPick);
  t.ok(await until(async () => (await mistakesUsed(sam)) === 1, 4000), `${label}: a wrong group of four counts as a mistake`);

  // now the real group
  await tapTiles(sam, tilesOf(0));
  t.ok(await until(async () => (await solvedLabels(sam)).length === 1, 4000), `${label}: a correct group of four is found: ${(await solvedLabels(sam)).join(', ')}`);
  t.ok((await sam.$$eval('.cg-tile.solved', e => e.length)) === 4, `${label}: the four tiles of the found group show as solved`);
  // the grid fills from the top down: the group just found now occupies the first row, in its original left-to-right order
  await until(async () => true, 700);   // let the reorder animation settle before reading positions
  const firstRowKeys = await sam.$$eval('.cg-tile', els => els.slice(0, 4).map(e => +e.dataset.key));
  t.ok(firstRowKeys.join() === tilesOf(0).join(), `${label}: the found group moves into the first row, in its grid order (${firstRowKeys} vs ${tilesOf(0)})`);
  const restKeys = await sam.$$eval('.cg-tile', els => els.slice(4).map(e => +e.dataset.key));
  const expectedRest = [...tilesOf(1), ...tilesOf(2), ...tilesOf(3)].sort((a, b) => a - b);
  t.ok(JSON.stringify(restKeys.slice().sort((a, b) => a - b)) === JSON.stringify(expectedRest), `${label}: the rest of the grid closes up, keeping everyone else's relative order`);

  // the teammate sees it too, on their own device, without having guessed it themselves
  const priya = await open('priya');
  t.ok(await until(async () => (await solvedLabels(priya)).length >= 1, 6000), `${label}: Priya's own board shows the group Sam found`);
  t.ok(await until(async () => (await mistakesUsed(priya)) === 1, 4000), `${label}: and the shared mistake count, on her own screen`);
  const priyaFirstRow = await priya.$$eval('.cg-tile', els => els.slice(0, 4).map(e => +e.dataset.key));
  t.ok(priyaFirstRow.join() === tilesOf(0).join(), `${label}: Priya's own board also shows the found group in the first row, not just coloured in its old place`);

  // Priya finds the second group
  await tapTiles(priya, tilesOf(1));
  t.ok(await until(async () => (await solvedLabels(priya)).length === 2, 4000), `${label}: Priya finds the second group from her own device`);
  t.ok(await until(async () => (await solvedLabels(sam)).length === 2, 6000), `${label}: and Sam sees it appear on his board too`);

  // finish it off: third and fourth groups, ending the round as a win
  await tapTiles(sam, tilesOf(2));
  await until(async () => (await solvedLabels(sam)).length === 3, 4000);
  await tapTiles(sam, tilesOf(3));
  t.ok(await until(async () => /Solved it/.test(await sam.innerText('.wg-game')), 6000), `${label}: solving all four groups shows the win message`);
  t.ok(/Next round, same players/.test(await sam.innerText('.wg-game')), `${label}: a Next round button is offered`);
  t.ok(sam.errs.length === 0 && priya.errs.length === 0, `${label}: no page errors (${sam.errs.concat(priya.errs).join(' | ')})`);
  await sam.ctx.close(); await priya.ctx.close();
}

(async () => {
  const t = suite('Connections UI');
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, users, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, users, wk, 'WebKit'); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
