'use strict';
// Connections, "play against each other", in a real browser: the New game sheet's checkbox, each player's own board and
// mistake dots, that an opponent's progress shows as a count only (not which groups), the round ending the instant someone
// wins, and the result screen naming the winner.
const fs = require('fs');
const { dropGames, suite, startApp, call, makeUsers, asUser, launch, openAs, until, wait, tenantDbFile } = require('./helpers');

async function run(t, S, users, browser, label) {
  const as = k => asUser(users[k]);
  const goPlay = async (p, segName) => {
    await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('.wg-card, .wg-league, .kind-seg'); await wait(500);
    await p.evaluate(n => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes(n)).click(), segName); await wait(400);
  };

  // ---------- the New game sheet: the checkbox is offered for Connections and carries through to the game created
  await dropGames(S, users.sam);
  const sheet = await openAs(browser, S, users.sam);
  await goPlay(sheet, 'Games');
  await sheet.evaluate(() => [...document.querySelectorAll('button')].find(x => /New game/.test(x.textContent)).click()); await wait(500);
  await sheet.evaluate(() => [...document.querySelectorAll('.sheet .kind-seg button')].find(x => x.textContent === 'Connections').click()); await wait(300);
  t.ok(await sheet.locator('.sheet label.switch', { hasText: 'Play against each other' }).isVisible(), `${label}: the sheet offers the setting for Connections`);
  t.ok(await sheet.locator('.sheet label.switch', { hasText: 'Play against each other' }).locator('input').isChecked(), `${label}: and it is ticked by default`);
  await sheet.click('.sheet .kind-seg button:has-text("Word game")'); await wait(200);
  t.ok(!(await sheet.locator('.sheet label.switch', { hasText: 'Play against each other' }).isVisible()), `${label}: and hides it for a different game`);
  await sheet.click('.sheet .kind-seg button:has-text("Connections")'); await wait(200);
  await sheet.locator('.sheet label.switch', { hasText: 'Play against each other' }).locator('input').check();
  await sheet.evaluate(() => [...document.querySelectorAll('.sheet label.check')].find(x => /Priya/.test(x.textContent)).querySelector('input').click());
  await sheet.click('.sheet button[type=submit]');
  await sheet.waitForSelector('.cg-grid, .wg-standings', { timeout: 8000 });
  const made = (await call(S, '/api/game/mine', undefined, as('sam'))).j.games.find(x => x.type === 'connections' && x.status !== 'ended');
  t.ok(made.competitive === true, `${label}: the game created from the sheet is competitive`);
  await sheet.ctx.close();
  await dropGames(S, users.sam); await dropGames(S, users.priya);

  // ---------- a known puzzle, two players racing each other
  const g = (await call(S, '/api/game/create', { type: 'connections', invited: [users.priya.id], competitive: true, maxMistakes: 3 }, as('sam'))).j;
  await call(S, '/api/game/join', { id: g.id }, as('priya'));
  await call(S, '/api/game/connections/start', { id: g.id }, as('sam'));
  const answer = JSON.parse(fs.readFileSync(tenantDbFile(S.DATA), 'utf8')).games.find(x => x.id === g.id).answer;
  const tilesOf = group => answer.map((a, i) => [a, i]).filter(([a]) => a === group).map(([, i]) => i);

  const open = async u => {
    const p = await openAs(browser, S, users[u], { viewport: { width: 430, height: 900 }, scale: 1 });
    await goPlay(p, 'Games');
    const idx = (await call(S, '/api/game/mine', undefined, as(u))).j.games.findIndex(x => x.id === g.id);
    await p.click(`.wg-card >> nth=${idx}`);
    await p.waitForSelector('.cg-grid');
    return p;
  };
  const tile = (p, i) => p.locator(`.cg-tile[data-key="${i}"]`);
  const tapTiles = async (p, idxs) => { for (const i of idxs) { await tile(p, i).click(); await wait(150); } };
  const solvedLabels = p => p.$$eval('.cg-found li', e => e.map(x => x.textContent));
  const standingFor = (p, name) => p.$eval('.wg-standings', (e, n) => { const row = [...e.querySelectorAll('.wg-standing-row')].find(r => r.textContent.includes(n)); return row ? row.lastElementChild.textContent : null; }, name);

  const sam = await open('sam'), priya = await open('priya');
  await tapTiles(sam, tilesOf(0));
  t.ok(await until(async () => (await solvedLabels(sam)).length === 1, 4000), `${label}: Sam finds a group on his own board`);
  t.ok(await until(async () => /1 of 4/.test(await standingFor(priya, 'Sam')), 6000), `${label}: Priya's standings show Sam has found one group, as a count`);
  t.ok((await solvedLabels(priya)).length === 0, `${label}: but Priya's own board is untouched -- she has not found anything herself`);
  t.ok(!/Kinds of road|Sea creatures/.test(await priya.innerText('.wg-standings')), `${label}: and the standings never say which group Sam found`);

  // Sam finishes the puzzle: the round ends there and then, before Priya has found anything
  await tapTiles(sam, tilesOf(1));
  await until(async () => (await solvedLabels(sam)).length === 2, 4000);
  await tapTiles(sam, tilesOf(2));
  await until(async () => (await solvedLabels(sam)).length === 3, 4000);
  await tapTiles(sam, tilesOf(3));
  t.ok(await until(async () => /Sam Okafor.*solved it first/.test(await sam.innerText('.wg-game')), 6000), `${label}: Sam's own screen says he solved it first`);
  t.ok(await until(async () => /Sam Okafor.*solved it first/.test(await priya.innerText('.wg-game')), 8000), `${label}: and the round ends under Priya too, with the same message, even though she found nothing`);
  t.ok(/Next round, same players/.test(await sam.innerText('.wg-game')), `${label}: a Next round button is offered`);
  t.ok(sam.errs.length === 0 && priya.errs.length === 0, `${label}: no page errors (${sam.errs.concat(priya.errs).join(' | ')})`);
  await sam.ctx.close(); await priya.ctx.close();
}

(async () => {
  const t = suite('Connections UI: play against each other');
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, users, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, users, wk, 'WebKit'); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
