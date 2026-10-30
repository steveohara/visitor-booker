'use strict';
// Boggle in a real browser: starting a game from the sheet, playing on the board (touch, keyboard, scanning), the found list,
// what other players can and cannot see, the end of the round, and the ordinary game screen. Chrome first, then the core flow in WebKit.
const { dropGames, suite, startApp, call, makeUsers, asUser, launch, openAs, until, wait } = require('./helpers');

const GRID = ['P', 'L', 'A', 'N', 'S', 'R', 'E', 'T', 'O', 'D', 'I', 'C', 'X', 'Y', 'Z', 'Qu'];   // P L A N / S R E T / O D I C / X Y Z Qu

async function run(t, S, users, browser, label) {
  const as = k => asUser(users[k]);
  const tile = (p, i) => p.locator(`.gk .tk-key.bogtile[data-tile="${i}"]`);
  const press = async (p, ...idx) => { for (const i of idx) { await tile(p, i).click(); await wait(330); } };   // a repeat press of the same key inside 250 ms is ignored
  const found = p => p.$$eval('.bog-found li .w', e => e.map(x => x.textContent));
  const nowWord = p => p.$eval('.bog-now', e => e.querySelector('.bog-hint') ? '' : e.textContent.trim());
  const msg = p => p.$eval('.gk-msg', e => e.textContent.trim());
  const goPlay = async (p, segName) => {
    await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('.wg-card, .wg-league, .kind-seg'); await wait(500);
    await p.evaluate(n => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes(n)).click(), segName); await wait(400);
  };

  // ---------- starting from the New game sheet; the sheet offers the game picked on the League page
  const sam = await openAs(browser, S, users.sam);
  await goPlay(sam, 'League');
  await sam.evaluate(() => [...document.querySelectorAll('.kind-seg button')].find(x => x.textContent === 'Boggle').click()); await wait(300);
  t.ok(/How the Boggle league is scored/.test(await sam.innerText('.wg-score')), `${label}: the League page has a Boggle league`);
  await sam.evaluate(() => [...document.querySelectorAll('button')].find(x => /New game/.test(x.textContent)).click()); await wait(500);
  t.ok(await sam.$eval('.sheet .kind-seg button[aria-pressed=true]', e => e.textContent) === 'Boggle', `${label}: New game starts on the game chosen on the League page`);
  t.ok(await sam.$eval('.sheet input[type=number]', e => e.value === '1' && e.offsetParent !== null), `${label}: the length defaults to 1 minute and can be changed`);
  await sam.fill('.sheet input[type=number]', '7');
  await sam.evaluate(() => [...document.querySelectorAll('.sheet label.check')].find(x => /Priya/.test(x.textContent)).querySelector('input').click());
  await sam.click('.sheet button[type=submit]');
  t.ok(await sam.waitForSelector('.gk .tk-key.bogtile', { timeout: 8000 }).then(() => true).catch(() => false), `${label}: the board opens by itself with the tiles`);
  t.ok((await sam.$$('.gk .tk-key.bogtile')).length === 16 && /Boggle/.test(await sam.innerText('.gk .tk-title')), `${label}: sixteen tiles on a Boggle board`);
  const first = (await call(S, '/api/game/mine', undefined, as('sam'))).j.games.find(x => x.type === 'boggle');
  t.ok(Math.abs((first.deadline - first.createdAt) - 7 * 60_000) < 100, `${label}: the length chosen (7 minutes) is used`);
  await sam.ctx.close();

  // ---------- a game with a known grid (the first one made above is dropped: a person is in one game at a time)
  await dropGames(S, users.sam);
  const g = (await call(S, '/api/game/create', { type: 'boggle', invited: [users.priya.id], minutes: 5 }, as('sam'))).j;
  await S.patchDb(d => { d.games.find(x => x.id === g.id).grid = GRID; });
  const open = async (u, extra = {}) => {
    const p = await openAs(browser, S, users[u], { viewport: { width: 1180, height: 820 }, scale: 1, ...extra });
    await goPlay(p, 'Games');
    const idx = (await call(S, '/api/game/mine', undefined, as(u))).j.games.findIndex(x => x.id === g.id);
    await p.click(`.wg-card >> nth=${idx}`);
    return p;
  };
  const p = await open('sam');
  await p.waitForSelector('.gk .tk-key.bogtile');
  t.ok((await p.$$eval('.gk .tk-key.bogtile', e => e.map(x => x.textContent).join(' '))) === GRID.join(' '), `${label}: the tiles show the grid, with Qu as one tile`);

  // before anything is pressed every tile can be pressed; after one, only tiles touching it
  t.ok((await p.$$eval('.gk .tk-key.bogtile:not(:disabled)', e => e.length)) === 16, `${label}: at the start any tile can begin a word`);
  await press(p, 0);
  const enabled = await p.$$eval('.gk .tk-key.bogtile:not(:disabled)', e => e.map(x => +x.dataset.tile).join());
  t.ok(enabled === '0,1,4,5', `${label}: after P only the last tile and the ones touching it can be pressed (${enabled})`);
  await press(p, 1, 2);
  t.ok((await nowWord(p)) === 'PLA' && (await found(p)).length === 0, `${label}: three tiles that are not a word add nothing`);
  await press(p, 3);
  await until(async () => (await found(p)).includes('plan'));
  t.ok((await found(p)).join() === 'plan' && /PLAN added/.test(await msg(p)), `${label}: PLAN is recognised and added by itself: "${await msg(p)}"`);
  t.ok((await nowWord(p)) === '' && (await p.$$eval('.gk .tk-key.bogtile:not(:disabled)', e => e.length)) === 16, `${label}: a new word is added and the tiles clear at once, ready for the next word`);
  // a word that is already in the list: nothing is added and the tiles stay, so the player can carry on
  await press(p, 0, 1, 2, 3);
  await until(async () => /already in your list/.test(await msg(p)));
  t.ok(/PLAN is already in your list/.test(await msg(p)) && (await found(p)).length === 1, `${label}: PLAN again is not added twice and says so`);
  await wait(500);
  t.ok((await nowWord(p)) === 'PLAN', `${label}: and the tiles are not cleared, the player decides what to do next`);
  await press(p, 6);                                   // E -> plane
  await until(async () => (await found(p)).includes('plane'));
  t.ok((await found(p)).join() === 'plane,plan', `${label}: carrying on from PLAN to PLANE adds PLANE (newest first)`);
  await until(async () => (await nowWord(p)) === '');
  t.ok((await nowWord(p)) === '', `${label}: and PLANE, being new, clears the tiles`);
  t.ok(/2 words · 3 points/.test(await p.innerText('.bog-stats')), `${label}: the count and points are shown: ${await p.innerText('.bog-stats')}`);
  // take back, then Delete
  await press(p, 0, 1, 2);
  t.ok((await nowWord(p)) === 'PLA', `${label}: tiles pressed make up the word being spelled`);
  await press(p, 2);
  t.ok((await nowWord(p)) === 'PL', `${label}: pressing the last tile takes it back`);
  await p.click('.gk [data-act=delete]'); await wait(300);
  t.ok((await nowWord(p)) === 'P', `${label}: Delete takes back the last tile`);
  await p.click('.gk [data-act=clear]'); await wait(300);
  // carrying on through two words already found reaches the next new word
  await press(p, 0, 1, 2, 3);                          // PLAN (already found)
  await until(async () => /already in your list/.test(await msg(p)));
  await press(p, 6);                                   // PLANE (already found)
  await until(async () => /PLANE is already in your list/.test(await msg(p)));
  t.ok((await nowWord(p)) === 'PLANE', `${label}: a second word already found does not clear either`);
  await press(p, 7);                                   // T -> planet
  await until(async () => (await found(p)).includes('planet'));
  t.ok((await found(p))[0] === 'planet', `${label}: carrying on from words already found makes the next new word (PLANET)`);
  await until(async () => (await nowWord(p)) === '');
  t.ok((await nowWord(p)) === '', `${label}: and PLANET clears the tiles`);
  // Clear / Escape
  await press(p, 0, 1);
  await p.click('.gk [data-act=clear]'); await wait(300);
  t.ok((await nowWord(p)) === '' && (await p.$$eval('.gk .tk-key.bogtile:not(:disabled)', e => e.length)) === 16, `${label}: Clear empties the word and frees every tile`);
  await press(p, 0, 1);
  await p.keyboard.press('Escape'); await wait(300);
  t.ok((await nowWord(p)) === '', `${label}: the Escape key clears the whole word`);
  await press(p, 0, 1, 2);
  await p.keyboard.press('Backspace'); await wait(300);
  t.ok((await nowWord(p)) === 'PL', `${label}: Backspace takes back a tile`);
  await p.keyboard.press('Escape'); await wait(200);
  // Qu
  await press(p, 15, 10, 11);
  t.ok((await nowWord(p)) === 'QUIC', `${label}: the Qu tile spells two letters`);
  await p.keyboard.press('Escape'); await wait(200);
  // what is saved on the server is what is shown
  const mine = (await call(S, '/api/game/state?id=' + g.id, undefined, as('sam'))).j.players[users.sam.id];
  t.ok(mine.words.map(w => w.word).sort().join() === 'plan,plane,planet' && mine.score === 6, `${label}: the server has the same list and score`);
  // the menu has what a Boggle player needs, and not the word game's keyboard choices
  await p.click('.gk >> text=Menu'); await p.waitForSelector('.gk .tk-menu');
  const menuText = await p.innerText('.gk .tk-menu');
  t.ok(/Boggle board/.test(menuText) && /Face gestures and head pointer/.test(menuText) && !/Key order/.test(menuText) && !/Use the device keyboard/.test(menuText), `${label}: the menu has the camera switch and the way keys are chosen, not the letter-key choices`);
  t.ok(/Delete takes back the last tile and Escape clears the word/.test(menuText), `${label}: the menu says what the keys do here`);
  t.ok(/Tracking speed/.test(menuText) && (await p.$$('.gk .tk-menu .tk-gest')).length === 6, `${label}: the menu has the gesture quick controls, including the full per-gesture action list and the board's own overrides`);
  await p.click('.gk .tk-menu >> text=Back to the board'); await wait(300);

  // ---------- another player: own list, nobody else's while it is live
  const pr = await open('priya');
  await pr.waitForSelector('.wg-game, .gk');
  if (!(await pr.$('.gk'))) { await pr.click('button:has-text("Join and start finding words")'); await pr.waitForSelector('.gk .tk-key.bogtile'); }
  t.ok((await found(pr)).length === 0, `${label}: Priya starts with an empty list`);
  await press(pr, 0, 1, 2, 3);
  await until(async () => (await found(pr)).includes('plan'));
  t.ok((await found(pr)).join() === 'plan', `${label}: PLAN is new for Priya (each player has their own list)`);
  await pr.click('.gk .tk-btn:has-text("Close board")'); await wait(900); await pr.click('.gk .tk-btn.armed'); await wait(300);
  await pr.waitForSelector('.wg-game');
  const live = await pr.innerText('.wg-game');
  t.ok(/Sam Okafor/.test(live) && /3 words/.test(live) && !/planet/i.test(live), `${label}: on the game screen Priya sees Sam's word count but not his words`);
  t.ok(await pr.$('button:has-text("Open the board")') !== null, `${label}: and a button to open the board again`);
  await pr.ctx.close();

  // ---------- the round ends
  await S.patchDb(d => { const x = d.games.find(y => y.id === g.id); x.createdAt = Date.now() - 5 * 60_000 + 2500; x.deadline = Date.now() + 2500; });   // 5 minutes long, 2.5 seconds left
  await until(async () => /Time is up/.test(await msg(p)), 12000);
  t.ok(/Time is up\. You found 3 words for 6 points\. Sam Okafor won\./.test(await msg(p)), `${label}: the board says time is up, the result and the winner: "${await msg(p)}"`);
  t.ok((await p.$$eval('.gk .tk-key.bogtile', e => e.every(x => x.disabled))), `${label}: the tiles stop working`);
  t.ok(await p.$('.gk [data-act=newgame]') !== null, `${label}: one big New game key is offered`);
  await wait(1700);
  await p.click('.gk [data-act=newgame]');
  await until(async () => (await call(S, '/api/game/mine', undefined, as('sam'))).j.games.filter(x => x.type === 'boggle').length >= 3, 6000);
  const games = (await call(S, '/api/game/mine', undefined, as('sam'))).j.games.filter(x => x.type === 'boggle');
  const newest = games.sort((a, b) => b.createdAt - a.createdAt)[0];
  t.ok(newest.id !== g.id && Math.abs((newest.deadline - newest.createdAt) - 5 * 60_000) < 100 && newest.invited.some(i => i.id === users.priya.id), `${label}: New game starts another Boggle round with the same people and length`);
  t.ok(await until(async () => (await p.$$('.gk .tk-key.bogtile:not(:disabled)')).length === 16, 6000), `${label}: and the board carries straight on into it`);
  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();
}

(async () => {
  const t = suite('Boggle UI');
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, users, chrome, 'Chrome');

    // ---------- scanning with a single switch: pick tile P by scan
    await dropGames(S, users.sam);
    const g = (await call(S, '/api/game/create', { type: 'boggle', invited: [], minutes: 5 }, asUser(users.sam))).j;
    await S.patchDb(d => { d.games.find(x => x.id === g.id).grid = GRID; });
    const sp = await openAs(chrome, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1, init: () => { try { localStorage.setItem('vgamekeys', JSON.stringify({ mode: 'scan', scanMs: 400 })); } catch {} } });
    await sp.click('.tabs button[aria-label="Play"]'); await wait(900);
    await sp.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
    const idx = (await call(S, '/api/game/mine', undefined, asUser(users.sam))).j.games.findIndex(x => x.id === g.id);
    await sp.click(`.wg-card >> nth=${idx}`); await sp.waitForSelector('.gk .tk-key.bogtile'); await wait(500);
    const lit = () => sp.evaluate(() => { const r = document.querySelector('.gk .scan-row'), i = document.querySelector('.gk .scan-item'); return { row: r && r.getAttribute('aria-label'), tile: i && i.dataset.tile }; });
    t.ok(await until(async () => (await lit()).row === 'Tiles, row 1', 6000), 'Scan: the tile rows are scanned, starting with row 1');
    // press the switch at the moment the scan is on the thing wanted (it moves on every 0.4 s, so check and press in one step)
    const pressWhen = (test) => until(() => sp.evaluate(src => { const r = document.querySelector('.gk .scan-row'), i = document.querySelector('.gk .scan-item'); if (!(new Function('r', 'i', 'return ' + src))(r, i)) return false; document.querySelector('.gk .tk-select').click(); return true; }, test), 8000, 60);
    t.ok(await pressWhen("r && r.getAttribute('aria-label') === 'Tiles, row 1' && !i"), 'Scan: the switch picks the row of tiles');
    await wait(450);
    t.ok(await pressWhen("i && i.dataset.tile === '0'"), 'Scan: then each tile in the row is highlighted in turn, starting with the first');
    await wait(400);
    t.ok(await until(async () => (await sp.$eval('.bog-now', e => e.querySelector('.bog-hint') ? '' : e.textContent.trim())) === 'P', 3000), 'Scan: a single switch can pick a tile');
    await sp.keyboard.press('Escape'); await wait(300);
    t.ok((await sp.$eval('.bog-now', e => e.querySelector('.bog-hint') ? '' : e.textContent.trim())) === '', 'Scan: Escape clears the word');
    await sp.ctx.close();

    // ---------- the length offered on the New game sheet: 1 minute for Boggle, 5 for the word game, and a length the host typed is kept
    const sh = await openAs(chrome, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1 });
    await sh.click('.tabs button[aria-label="Play"]'); await wait(900);
    await sh.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('League')).click()); await wait(500);
    const kind = label => sh.evaluate(l => [...document.querySelectorAll('.sheet .kind-seg button')].find(x => x.textContent === l).click(), label);
    const mins = () => sh.$eval('.sheet input[type=number]', e => e.value);
    await sh.evaluate(() => [...document.querySelectorAll('button')].find(x => /^New .*game/.test(x.textContent.trim())).click()); await wait(600);
    t.ok((await mins()) === '5', 'New game sheet: the word game starts at 5 minutes');
    await kind('Boggle');
    t.ok((await mins()) === '1', 'New game sheet: choosing Boggle offers 1 minute');
    await kind('Word game');
    t.ok((await mins()) === '5', 'New game sheet: and the word game goes back to 5');
    await sh.fill('.sheet input[type=number]', '7'); await kind('Boggle');
    t.ok((await mins()) === '7', 'New game sheet: a length the host typed is kept when the game is changed');
    await sh.ctx.close();

    // ---------- the ordinary game screen, and the end result there
    await S.patchDb(d => { const x = d.games.find(y => y.id === g.id); x.deadline = Date.now() - 1000; });
    const dk = await openAs(chrome, S, users.sam, { scheme: 'dark' });
    await dk.click('.tabs button[aria-label="Play"]'); await wait(900);
    await dk.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
    await dk.evaluate(() => [...document.querySelectorAll('.wg-card')].find(c => /Finished/.test(c.innerText)).click()); await wait(900);   // finished games are listed under the live ones
    const txt = await dk.innerText('.wg-game');
    t.ok(/finished/.test(txt) && /Everyone's words/i.test(txt) && /No words/.test(txt), 'The finished game screen shows the result and everyone\'s words (dark mode): ' + txt.replace(/\n+/g, ' / '));
    t.ok(dk.errs.length === 0, 'no page errors on the game screen ' + dk.errs.join('|'));
    await dk.ctx.close();

    // ---------- the same flow in WebKit (iPad Safari's engine)
    try {
      const wk = await launch('webkit'); browsers.push(wk);
      await dropGames(S, users.sam);
      const g2 = (await call(S, '/api/game/create', { type: 'boggle', invited: [users.priya.id], minutes: 5 }, asUser(users.sam))).j;
      await S.patchDb(d => { d.games.find(x => x.id === g2.id).grid = GRID; });
      const w = await openAs(wk, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1 });
      await w.click('.tabs button[aria-label="Play"]'); await wait(900);
      await w.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
      const i2 = (await call(S, '/api/game/mine', undefined, asUser(users.sam))).j.games.findIndex(x => x.id === g2.id);
      await w.click(`.wg-card >> nth=${i2}`); await w.waitForSelector('.gk .tk-key.bogtile');
      for (const i of [0, 1, 2, 3]) { await w.locator(`.gk .tk-key.bogtile[data-tile="${i}"]`).click(); await wait(330); }
      t.ok(await until(async () => (await w.$$eval('.bog-found li .w', e => e.map(x => x.textContent))).includes('plan'), 6000), 'WebKit: a word is recognised and added');
      t.ok(await until(async () => (await w.$eval('.bog-now', e => e.querySelector('.bog-hint') ? '' : e.textContent.trim())) === '', 3000), 'WebKit: the new word clears the tiles');
      for (const i of [0, 1]) { await w.locator(`.gk .tk-key.bogtile[data-tile="${i}"]`).click(); await wait(330); }
      await w.keyboard.press('Escape'); await wait(300);
      t.ok((await w.$eval('.bog-now', e => e.querySelector('.bog-hint') ? '' : e.textContent.trim())) === '', 'WebKit: Escape clears the word');
      t.ok(w.errs.length === 0, 'WebKit: no page errors ' + w.errs.join('|'));
      await w.ctx.close();
    } catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
