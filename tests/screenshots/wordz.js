'use strict';
// Takes the Help screenshots for Wordz.
//   node tests/screenshots/wordz.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/wordz.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app: a ward called Rowan Ward, and Sam, Priya and Tom.
const fs = require('fs');
const path = require('path');
const { dropGames, ROOT, startApp, call, makeUsers, asUser, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const shot = async (page, name, opts = {}) => { await page.screenshot({ path: path.join(OUT, name + '.png'), ...opts }); console.log('shot', name); };

// Every word a grid can spell, with one path for each (a depth-first walk that stops as soon as no word starts with the tiles so far).
function solve(grid) {
  const words = fs.readFileSync(path.join(ROOT, 'words', 'uk-dictionary.txt'), 'utf8').split('\n').filter(Boolean);
  const all = new Set(words), prefixes = new Set();
  for (const w of words) for (let i = 1; i <= w.length; i++) prefixes.add(w.slice(0, i));
  const found = new Map(), touching = (a, b) => a !== b && Math.abs((a % 4) - (b % 4)) <= 1 && Math.abs((a >> 2) - (b >> 2)) <= 1;
  const walk = (trail, word) => {
    if (word.length >= 3 && all.has(word) && !found.has(word)) found.set(word, trail.slice());
    for (let n = 0; n < 16; n++) {
      if (trail.includes(n) || (trail.length && !touching(trail[trail.length - 1], n))) continue;
      const w = word + grid[n].toLowerCase();
      if (prefixes.has(w)) { trail.push(n); walk(trail, w); trail.pop(); }
    }
  };
  walk([], '');
  return found;
}

const goGames = async page => {
  await page.click('.tabs button[aria-label="Play"]'); await wait(900);
  await page.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
};
const openCard = (page, re) => page.evaluate(src => [...document.querySelectorAll('.wg-card')].find(c => new RegExp(src).test(c.innerText)).click(), re);

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]);
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...as('sam') });

    // A grid with plenty of words in it (tried out until one has enough), and a long word to be part-way through spelling.
    let best = null;
    for (let i = 0; i < 40; i++) {
      await dropGames(S, users.sam);
      const grid = (await call(S, '/api/game/create', { type: 'wordz', invited: [] }, as('sam'))).j.grid, f = solve(grid);
      const long = [...f.keys()].filter(w => w.length >= 6 && !w.includes('qu')).length;
      if (f.size >= 50 && long >= 2 && (!best || long > best.long)) best = { grid, f, long };
    }
    const { grid, f } = best;
    const byLen = [...f.keys()].sort((a, b) => b.length - a.length || a.localeCompare(b));
    const target = byLen.find(w => w.length >= 6 && !w.includes('qu'));
    const trail = f.get(target);
    console.log('grid', grid.join(' '), 'words', f.size, 'target', target);

    // the game people are playing: Sam hosts, Priya and Tom are in it
    await dropGames(S, users.sam);
    const g = (await call(S, '/api/game/create', { type: 'wordz', invited: [users.priya.id, users.tom.id], minutes: 5 }, as('sam'))).j;
    await S.patchDb(d => { d.games.find(x => x.id === g.id).grid = grid; });
    for (const k of ['priya', 'tom']) await call(S, '/api/game/join', { id: g.id }, as(k));
    const give = async (k, words) => { for (const w of words) await call(S, '/api/game/word', { id: g.id, path: f.get(w) }, as(k)); };
    const shorter = byLen.filter(w => w.length <= 5 && !target.startsWith(w));
    // The word being spelled in the pictures starts with words Sam already has: a new word clears the tiles, so only a word already
    // in the list lets the tiles stay while he carries on.
    const starts = []; for (let n = 3; n < target.length; n++) if (f.has(target.slice(0, n))) starts.push(target.slice(0, n));
    await give('sam', starts);
    await give('sam', shorter.slice(0, 14));
    await give('priya', shorter.slice(6, 17));
    await give('tom', shorter.slice(10, 15));

    // ---- a tablet on its side: the board part-way through a word
    const tablet = await openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1.5, init: () => { try { localStorage.setItem('vgamekeys', JSON.stringify({ mode: 'grid' })); } catch {} } });
    await goGames(tablet);
    await openCard(tablet, 'Your Wordz');
    await tablet.waitForSelector('.gk .tk-key.bogtile'); await wait(800);
    for (const i of trail.slice(0, trail.length - 2)) { await tablet.locator(`.gk .tk-key.bogtile[data-tile="${i}"]`).click(); await wait(350); }
    await wait(1200);
    await tablet.mouse.move(1180, 820); await wait(300);
    await shot(tablet, 'wordz-board');
    await tablet.click('.gk >> text=Menu'); await tablet.waitForSelector('.gk .tk-menu'); await wait(600);
    await shot(tablet, 'wordz-menu');
    await tablet.ctx.close();

    // ---- a phone held upright: the board, then the ordinary game screen
    const phone = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goGames(phone);
    await openCard(phone, 'Your Wordz');
    await phone.waitForSelector('.gk .tk-key.bogtile'); await wait(800);
    for (const i of trail.slice(0, 3)) { await phone.locator(`.gk .tk-key.bogtile[data-tile="${i}"]`).click(); await wait(350); }
    await wait(900);
    await shot(phone, 'wordz-board-phone');
    await phone.click('.gk .tk-btn:has-text("Close game")'); await wait(900); await phone.click('.gk .tk-btn.armed'); await wait(900);
    await shot(phone, 'wordz-game-screen');
    await phone.ctx.close();

    // ---- the New game sheet with Wordz chosen (it opens on the game picked on the League page)
    const sheet = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await sheet.click('.tabs button[aria-label="Play"]'); await wait(900);
    await sheet.evaluate(() => [...document.querySelectorAll('.kind-seg button')].find(x => x.textContent === 'Wordz').click()); await wait(300);
    await sheet.evaluate(() => [...document.querySelectorAll('button')].find(x => /New game/.test(x.textContent)).click()); await wait(700);
    await sheet.evaluate(() => { for (const b of [...document.querySelectorAll('.sheet label.check')]) if (/Priya|Tom/.test(b.textContent) && !b.querySelector('input').checked) b.querySelector('input').click(); });   // they are usually ticked already: they were in the last game
    await sheet.locator('.sheet').screenshot({ path: path.join(OUT, 'wordz-new-game.png') }); console.log('shot wordz-new-game');
    await sheet.ctx.close();

    // ---- the round ends: everyone's words
    await S.patchDb(d => { const x = d.games.find(y => y.id === g.id); x.createdAt = Date.now() - 5 * 60_000 + 500; x.deadline = Date.now() + 500; });
    await wait(1500);
    const res = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 1500 }, scale: 2 });
    await goGames(res);
    await res.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Past Games')).click()); await wait(400);   // a finished game is under Past Games
    await openCard(res, 'Finished'); await wait(900);
    await shot(res, 'wordz-results', { clip: { x: 0, y: 0, width: 430, height: 1100 } });
    // ---- the league
    await res.click('button:has-text("All games")'); await wait(800);
    await res.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('League')).click()); await wait(400);
    await res.evaluate(() => [...document.querySelectorAll('.kind-seg button')].find(x => x.textContent === 'Wordz').click()); await wait(400);
    await res.click('.wg-score summary'); await wait(400);
    await shot(res, 'wordz-league', { clip: { x: 0, y: 0, width: 430, height: 1100 } });
    await res.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
