'use strict';
// Takes the Help screenshots for Letters and Numbers that games.js and numbers.js do not cover:
//   countdown-lobby, letters-live, letters-results, numbers-results
//   node tests/screenshots/countdown.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/countdown.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app: a ward called Rowan Ward, and Sam and Priya.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const shot = async (page, name, opts = {}) => { await page.screenshot({ path: path.join(OUT, name + '.png'), ...opts }); console.log('shot', name); };
const goGames = async page => {
  await page.click('.tabs button[aria-label="Play"]'); await wait(900);
  await page.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
};
const openCard = (page, re) => page.evaluate(src => [...document.querySelectorAll('.wg-card')].find(c => new RegExp(src).test(c.innerText)).click(), re);

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...as('sam') });

    // ---- a Letters lobby: Sam has made it, Priya has not joined yet
    const lob = (await call(S, '/api/game/create', { type: 'letters', invited: [users.priya.id] }, as('sam'))).j;
    const sam0 = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await goGames(sam0); await openCard(sam0, 'Your Letters'); await wait(600);
    await sam0.mouse.move(430, 900);
    await shot(sam0, 'countdown-lobby', { clip: { x: 0, y: 0, width: 430, height: 820 } });
    await sam0.ctx.close();

    // ---- a Letters round in progress, with a word part-typed
    await call(S, '/api/game/join', { id: lob.id }, as('priya'));
    await call(S, '/api/game/start', { id: lob.id }, as('sam'));
    await S.patchDb(d => { d.games.find(x => x.id === lob.id).letters = 'PLANETSRO'.split(''); });
    const sam1 = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await sam1.goto(S.base + '/play/game/' + lob.id);
    await sam1.waitForSelector('.tg-tile');
    const tapLetter = async ch => { await sam1.evaluate(c => [...document.querySelectorAll('.tg-tiles:not(.tg-word) .tg-tile:not(.used)')].find(x => x.textContent === c).click(), ch); await wait(150); };
    for (const ch of 'PLANETS') await tapLetter(ch);
    await wait(500);
    await sam1.mouse.move(430, 900);
    await shot(sam1, 'letters-live', { clip: { x: 0, y: 0, width: 430, height: 800 } });

    // ---- the Letters results: Sam submits the full word, Priya a shorter one, then the round ends
    await sam1.evaluate(() => [...document.querySelectorAll('.tg-actions button')].find(b => b.textContent === 'Submit word').click());
    await wait(400);
    await call(S, '/api/game/submit', { id: lob.id, word: 'parson' }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === lob.id).deadline = Date.now() - 1000; });
    await sam1.reload(); await sam1.waitForSelector('.tg-result'); await wait(500);
    await sam1.mouse.move(430, 900);
    await shot(sam1, 'letters-results', { clip: { x: 0, y: 0, width: 430, height: 1100 } });
    await sam1.ctx.close();

    // ---- the Numbers results: the target, each player's closest answer and their steps
    const ng = (await call(S, '/api/game/create', { type: 'numbers', invited: [users.priya.id] }, as('sam'))).j;
    await call(S, '/api/game/join', { id: ng.id }, as('priya'));
    await call(S, '/api/game/start', { id: ng.id }, as('sam'));
    await S.patchDb(d => { const x = d.games.find(y => y.id === ng.id); x.numbers = [100, 7, 3, 25, 4, 10]; x.target = 523; });
    await call(S, '/api/game/submit', { id: ng.id, steps: [{ a: 0, op: '*', b: 4 }, { a: 6, op: '+', b: 3 }] }, as('sam'));   // 100*4=400, 400+25=425
    await call(S, '/api/game/submit', { id: ng.id, steps: [{ a: 1, op: '+', b: 4 }] }, as('priya'));   // 7+4=11
    await S.patchDb(d => { d.games.find(x => x.id === ng.id).deadline = Date.now() - 1000; });
    const sam2 = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2 });
    await sam2.goto(S.base + '/play/game/' + ng.id);
    await sam2.waitForSelector('.tg-result'); await wait(500);
    await sam2.mouse.move(430, 900);
    await shot(sam2, 'numbers-results', { clip: { x: 0, y: 0, width: 430, height: 1100 } });
    await sam2.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
