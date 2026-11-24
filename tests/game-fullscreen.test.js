'use strict';
// Letters, Numbers, Annagram and Connections take the whole screen while one is open: no sidebar, no tab bar, and the whole width of the
// window, on a wide window and on a phone. Leaving the game brings the sidebar (or the tabs) back.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until, dropGames } = require('./helpers');

const KINDS = [
  ['numbers', { type: 'numbers', invited: [] }, true, '.tg-num'],
  ['letters', { type: 'letters', invited: [] }, true, '.tg-tile'],
  ['anagram', { type: 'anagram', theme: 'science', minutes: 5, invited: [] }, false, '.ag-tile'],
  ['connections', { type: 'connections', invited: [] }, false, '.wg-game'],
];

async function run(t, S, users, browser, label) {
  const as = asUser(users.sam);
  for (const [kind, body, start, ready] of KINDS) {
    for (const [name, viewport] of [['wide', { width: 1280, height: 800 }], ['phone', { width: 430, height: 900 }]]) {
      await dropGames(S, users.sam);   // leaving a game ends it, so each window gets its own
      const g = (await call(S, '/api/game/create', body, as)).j;
      if (start) await call(S, '/api/game/start', { id: g.id }, as);
      const p = await openAs(browser, S, users.sam, { viewport, scale: 1, path: '/play/game/' + g.id });
      await p.waitForSelector(ready);
      const where = `${label}, ${kind}, ${name}`;
      t.ok(await p.$('.side') === null && await p.$('.tabs') === null && await p.$('.hero') === null, `${where}: no sidebar, tabs or header while the game is open`);
      t.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}: nothing runs off the side of the screen`);
      const box = await p.$eval('#app > .view', e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right }; });
      t.ok(box.left < 30 && viewport.width - box.right < 30, `${where}: the game fills the whole width of the window (${Math.round(box.left)} left, ${Math.round(viewport.width - box.right)} right)`);
      const bottom = await p.evaluate(() => Math.max(...[...document.querySelectorAll('#app .btn')].map(b => b.getBoundingClientRect().bottom)));
      t.ok(bottom <= viewport.height, `${where}: and its buttons are on screen without scrolling (lowest at ${Math.round(bottom)} of ${viewport.height})`);
      // Back to the games list: the sidebar (wide) or the tabs (phone) are there again
      await p.evaluate(() => [...document.querySelectorAll('button')].find(x => /All games/.test(x.textContent)).click());
      if (await p.$('.sheet')) await p.evaluate(() => [...document.querySelectorAll('.sheet button')].find(x => /leave|yes|sure|close/i.test(x.textContent))?.click());
      t.ok(await until(async () => await p.$('.tabs') !== null && await p.$('.side') !== null, 5000), `${where}: leaving the game brings the tabs back`);
      t.ok(p.errs.length === 0, `${where}: no page errors ${p.errs.join(' | ')}`);
      await p.ctx.close();
    }
  }
}

(async () => {
  const t = suite('Games fill the screen');
  const browsers = [];
  for (const [kind, label] of [['chrome', 'Chrome'], ['webkit', 'WebKit']]) {
    let S;
    try {
      S = await startApp({ accounts: true });
      const users = await makeUsers(S, { sam: 'Sam Okafor' });
      const b = await launch(kind); browsers.push(b);
      await run(t, S, users, b, label);
    } catch (e) { console.error(e); t.ok(false, `${label}: unexpected error: ${e.message}${kind === 'webkit' ? ' (install WebKit with: npx playwright-core install webkit)' : ''}`); }
    finally { if (S) await S.close(); }
  }
  for (const b of browsers) await b.close().catch(() => {});
  process.exit(t.done() ? 1 : 0);
})();
