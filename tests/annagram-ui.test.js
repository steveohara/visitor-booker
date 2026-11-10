'use strict';
// Annagram in a real browser: choosing a theme, the hint and the jumbled tiles, tapping letters into the answer, Delete and Clear, the keyboard,
// a wrong word, solving it, and what the other player and the results screen show.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until, dropGames } = require('./helpers');

async function run(t, S, users, browser, label) {
  const as = k => asUser(users[k]), id = k => users[k].id;
  const goGames = async p => {
    await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('.seg'); await wait(500);
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
  };
  const letters = p => p.$$eval('.ag-tile', e => e.map(b => b.getAttribute('aria-label')[0]));   // a used tile is labelled "X, already used", so the first character is always its letter
  const slots = p => p.$$eval('.ag-word .ag-slot', e => e.map(x => x.textContent).join(''));
  const usedCount = p => p.$$eval('.ag-tile:disabled', e => e.length);
  const msg = p => p.$eval('.ag-msg', e => e.textContent.trim());
  const tapLetter = async (p, ch) => { const i = await p.evaluate(c => { const tiles = [...document.querySelectorAll('.ag-tile')]; const t = tiles.find(b => !b.disabled && b.getAttribute('aria-label')[0] === c); return t ? +t.dataset.tile : -1; }, ch.toUpperCase()); await p.click(`.ag-tile[data-tile="${i}"]`); await wait(120); };
  const spell = async (p, word) => { for (const ch of word) await tapLetter(p, ch); };
  // The word is only on the server until it is solved, so the test reads it from the saved data.
  const truthOf = async gid => { let found; await S.patchDb(d => { found = JSON.parse(JSON.stringify(d.games.find(x => x.id === gid))); }); return found; };

  await dropGames(S, users.sam); await dropGames(S, users.priya);
  // ---------- starting from the New game sheet
  const sam = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1 });
  await goGames(sam);
  await sam.evaluate(() => [...document.querySelectorAll('button')].find(x => /^New .*game/.test(x.textContent.trim())).click());
  await sam.waitForSelector('.sheet .kind-seg');
  t.ok(await sam.$('.sheet .ag-themes:not([style*="none"])') === null, `${label}: the theme choice is not there for the word game`);
  await sam.click('.sheet .kind-seg button:has-text("Annagram")'); await wait(200);
  t.ok((await sam.$$eval('.sheet .ag-theme', e => e.map(x => x.textContent))).join() === 'Geography,History,Sport,Science & Technology,Literature,Music', `${label}: choosing Annagram offers the six themes`);
  t.ok(await sam.$eval('.sheet .ag-theme[aria-pressed=true]', e => e.textContent) === 'Geography' && await sam.$eval('.sheet input[type=number]', e => e.value) === '5', `${label}: Geography is chosen to start with, and the length is 5 minutes`);
  t.ok(await sam.$$eval('.sheet .ag-theme', e => e.every(b => b.getBoundingClientRect().height >= 44)), `${label}: the theme buttons are big enough to hit`);
  await sam.click('.sheet .ag-theme:has-text("Science")'); await wait(150);
  t.ok(await sam.$eval('.sheet .ag-theme[aria-pressed=true]', e => e.textContent) === 'Science & Technology', `${label}: another theme can be chosen`);
  t.ok(await sam.locator('.sheet label.switch', { hasText: 'End the round as soon as someone finishes it' }).locator('input').isChecked(), `${label}: Annagram's race-to-finish setting is on by default`);
  await sam.locator('.sheet label.switch', { hasText: 'End the round as soon as someone finishes it' }).locator('input').uncheck();   // this test wants everyone to get a turn, so it opts out
  await sam.evaluate(() => [...document.querySelectorAll('.sheet label.check')].find(x => /Priya/.test(x.textContent)).querySelector('input').click());
  await sam.click('.sheet button[type=submit]');
  await sam.waitForSelector('.ag-tile');
  const g = (await call(S, '/api/game/mine', undefined, as('sam'))).j.games.find(x => x.type === 'anagram');
  t.ok(g.theme === 'science' && g.invited.some(x => x.id === id('priya')), `${label}: the game is made with that theme and the invited player`);

  // ---------- the screen
  const L = await letters(sam), n = L.length;
  t.ok(n >= 8 && (await sam.$$('.ag-tile')).length === n && (await sam.$$('.ag-word .ag-slot')).length === n, `${label}: a tile for each letter (${n}) and a space for each under them`);
  t.ok(/Science & Technology/.test(await sam.innerText('.ag-chips')) && new RegExp(`${n} letters`).test(await sam.innerText('.ag-chips')), `${label}: it shows the theme and how many letters`);
  t.ok(/^Hint: .{8,}/.test(await sam.innerText('.ag-hint')), `${label}: and a hint: ${await sam.innerText('.ag-hint')}`);
  t.ok(await sam.$eval('.ag-actions [data-act=delete]', e => e.disabled) && await sam.$eval('.ag-actions [data-act=clear]', e => e.disabled), `${label}: Delete and Clear wait until a letter has been picked`);
  t.ok(await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: it fits the phone width`);

  // ---------- picking letters
  const truth = await truthOf(g.id), word = truth.word.toUpperCase();
  await tapLetter(sam, word[0]); await tapLetter(sam, word[1]);
  t.ok(!/\bnull\b/.test(await sam.innerText('#ag-root')), `${label}: redrawing after a tap shows no stray "null" text`);
  t.ok((await slots(sam)).startsWith(word.slice(0, 2)) && await usedCount(sam) === 2, `${label}: tapping a letter puts it in the answer under the tiles, and that tile is used up`);
  await sam.click('.ag-actions [data-act=delete]'); await wait(150);
  t.ok((await slots(sam)) === word[0] && await usedCount(sam) === 1, `${label}: Delete takes back the last letter, and its tile can be used again`);
  await tapLetter(sam, word[1]); await tapLetter(sam, word[2]);
  await sam.click('.ag-actions [data-act=clear]'); await wait(150);
  t.ok((await slots(sam)) === '' && await usedCount(sam) === 0, `${label}: Clear starts again`);
  // the keyboard
  await sam.keyboard.press(word[0]); await sam.keyboard.press(word[1]); await wait(150);
  t.ok((await slots(sam)) === word.slice(0, 2), `${label}: typing the letters works too`);
  await sam.keyboard.press('Backspace'); await wait(150);
  t.ok((await slots(sam)) === word[0], `${label}: Backspace takes one back`);
  await sam.keyboard.press('Escape'); await wait(150);
  t.ok((await slots(sam)) === '', `${label}: and Escape clears`);

  // ---------- a wrong word, then the right one
  const wrong = [...word].reverse().join('') === word ? word.slice(1) + word[0] : [...word].reverse().join('');
  await spell(sam, wrong);
  t.ok(await until(async () => /Not quite/.test(await msg(sam)), 5000), `${label}: a full word that is wrong says "Not quite" and what to do: ${await msg(sam)}`);
  t.ok((await slots(sam)) === wrong && await sam.$eval('.ag-actions [data-act=delete]', e => !e.disabled), `${label}: and leaves the letters there so a few can be deleted and tried again`);
  await sam.click('.ag-actions [data-act=clear]'); await wait(150);
  // focus stays with the keyboard user after a tap
  await sam.focus('.ag-tile:not(:disabled)'); await sam.keyboard.press('Enter'); await wait(250);
  t.ok(await sam.evaluate(() => !!document.activeElement && !!document.activeElement.closest('#ag-root')), `${label}: after a letter is picked with the keyboard, focus stays inside the game`);
  await sam.click('.ag-actions [data-act=clear]'); await wait(150);
  await spell(sam, word);
  t.ok(await until(async () => /You've got it!/.test(await msg(sam)), 6000), `${label}: the right word is accepted: ${await msg(sam)}`);
  t.ok(new RegExp(`^${word}$`).test(await slots(sam)) && /Solved in/.test(await sam.innerText('.wg-standings')), `${label}: the word is shown and the standings say it was solved`);
  const pts = (await call(S, '/api/game/state?id=' + g.id, undefined, as('sam'))).j.players[id('sam')].points;
  t.ok(pts >= 190 && pts <= 200 && new RegExp(`${pts} points`).test(await msg(sam)), `${label}: solving it within seconds scores a lot: ${pts} points`);
  t.ok(await sam.$('.ag-tile') === null && await sam.$('button:has-text("New game with the same players")') !== null, `${label}: the tiles go and a New game button appears`);

  // ---------- the other player
  const priya = await openAs(browser, S, users.priya, { viewport: { width: 430, height: 900 }, scale: 1 });
  await goGames(priya);
  await priya.evaluate(() => [...document.querySelectorAll('.wg-card')].find(c => /Annagram/.test(c.innerText)).click());
  await priya.waitForSelector('button:has-text("Join and start solving")');
  t.ok(await priya.$('.ag-tile') === null && await priya.$('.ag-hint') === null, `${label}: someone invited sees no letters or hint until they join`);
  await priya.click('button:has-text("Join and start solving")'); await priya.waitForSelector('.ag-tile');
  t.ok((await letters(priya)).join('') === L.join('') && /Solved in/.test(await priya.innerText('.wg-standings')), `${label}: once joined they get the same letters and hint, and can see that Sam has solved it`);
  t.ok(!(await priya.innerText('body')).includes(word) , `${label}: and the word is nowhere on their screen`);
  await spell(priya, word);
  t.ok(await until(async () => /The word was/.test(await priya.innerText('body')), 8000), `${label}: when everyone has solved it the round ends and shows the word`);
  const body = await priya.innerText('body');
  t.ok(new RegExp(`The word was ${word}`).test(body) && /Winner/.test(body) && /Science & Technology/.test(body), `${label}: with the winner marked and the theme`);

  // ---------- the next game: same people, same theme
  await priya.click('button:has-text("New game with the same players")');
  await priya.waitForSelector('.ag-tile');
  const next = (await call(S, '/api/game/mine', undefined, as('priya'))).j.games.filter(x => x.type === 'anagram' && x.status !== 'ended')[0];
  t.ok(next && next.theme === 'science' && next.invited.some(x => x.id === id('sam')), `${label}: New game starts another Annagram with the same theme and the same people`);
  t.ok(priya.errs.length === 0 && sam.errs.length === 0, `${label}: no page errors ${[...priya.errs, ...sam.errs].join(' | ')}`);
  await sam.ctx.close(); await priya.ctx.close();

  // ---------- the theme is remembered on this device
  const again = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1 });
  await dropGames(S, users.sam);
  await goGames(again);
  await again.evaluate(() => [...document.querySelectorAll('button')].find(x => /^New .*game/.test(x.textContent.trim())).click());
  await again.click('.sheet .kind-seg button:has-text("Annagram")'); await wait(200);
  t.ok(await again.$eval('.sheet .ag-theme[aria-pressed=true]', e => e.textContent) === 'Geography', `${label}: a new device starts on Geography`);
  await again.ctx.close();
}

(async () => {
  const t = suite('Annagram UI');
  const browsers = [];
  for (const [kind, label] of [['chrome', 'Chrome'], ['webkit', 'WebKit']]) {
    let S;
    try {
      S = await startApp({ accounts: true });
      const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
      const b = await launch(kind); browsers.push(b);
      await run(t, S, users, b, label);
    } catch (e) { console.error(e); t.ok(false, `${label}: unexpected error: ${e.message}${kind === 'webkit' ? ' (install WebKit with: npx playwright-core install webkit)' : ''}`); }
    finally { if (S) await S.close(); }
  }
  for (const b of browsers) await b.close().catch(() => {});
  process.exit(t.done() ? 1 : 0);
})();
