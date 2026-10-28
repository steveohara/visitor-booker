'use strict';
// The Talk board's row of suggested words stays the same size when there are no suggestions, so the keys below never move while someone is
// aiming at them (with their eyes, a pointer or a switch). The placeholder is not a button: nothing can be pressed there, and scanning skips it.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('./helpers');

(async () => {
  const t = suite('Talk board suggestions row');
  const S = await startApp({ accounts: true });
  const chrome = await launch('chrome');
  const wk = await launch('webkit');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const board = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    for (const [label, browser] of [['Chrome', chrome], ['WebKit', wk]]) {
      for (const [size, vp] of [['tablet', { width: 1180, height: 820 }], ['phone', { width: 430, height: 900 }]]) {
        const p = await openAs(browser, S, users.sam, { viewport: vp, scale: 1, path: '/talk/' + board.id });
        await p.waitForSelector('.tk .tk-key.letter');
        await p.evaluate(() => [...document.querySelectorAll('.tk .tk-key[data-act="clearAll"]')].forEach(b => !b.disabled && b.click())); await wait(500);
        const look = () => p.evaluate(() => {
          const r = el => { const b = el.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height)]; };
          const row = document.querySelector('.tk-sugg'), a = document.querySelector('.tk .tk-key[data-ch="a"]');
          return { row: r(row), a: r(a), words: [...row.querySelectorAll('button.tk-key')].length, none: !!row.querySelector('.tk-sugg-none'), hidden: row.hidden };
        });
        const tap = ch => p.evaluate(ch => document.querySelector(`.tk .tk-key[data-ch="${ch}"]`).click(), ch);
        const start = await look();
        t.ok(start.words > 0 && !start.none, `${label} ${size}: at the start the row has suggested words (${start.words})`);
        for (const ch of 'xqz') { await tap(ch); await wait(320); }   // no English word starts like this
        t.ok(await until(async () => (await look()).none, 3000), `${label} ${size}: with nothing to suggest, the row shows a "No suggestions" placeholder`);
        const empty = await look();
        t.ok(!empty.hidden && empty.words === 0, `${label} ${size}: the row stays, with no button in it`);
        t.ok(empty.row[1] === start.row[1] && empty.a[0] === start.a[0], `${label} ${size}: the row keeps its height and the keys do not move (row ${start.row[1]}px then ${empty.row[1]}px, the A key's top ${start.a[0]}px then ${empty.a[0]}px)`);
        for (let i = 0; i < 3; i++) { await p.evaluate(() => document.querySelector('.tk .tk-key[data-act="back"]').click()); await wait(320); }
        t.ok(await until(async () => (await look()).words > 0, 3000), `${label} ${size}: when there are suggestions again they come back`);
        const again = await look();
        t.ok(again.a[0] === start.a[0], `${label} ${size}: and the keys are still where they were`);
        t.ok(p.errs.length === 0, `${label} ${size}: no page errors ` + p.errs.join(' | '));
        await p.ctx.close();
      }
    }
    // scanning skips the row while it is empty
    await call(S, '/api/talk/settings', { id: board.id, settings: { mode: 'scan', scanMs: 400 } }, asUser(users.sam));
    const q = await openAs(chrome, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1, path: '/talk/' + board.id });
    await q.waitForSelector('.tk .tk-key.letter');
    await call(S, '/api/talk/act', { id: board.id, a: 'clearAll' }, asUser(users.sam));
    for (const ch of 'xqz') await call(S, '/api/talk/act', { id: board.id, a: 'letter', ch }, asUser(users.sam));
    await until(() => q.evaluate(() => !!document.querySelector('.tk-sugg-none')), 4000);
    const lit = new Set();
    for (let i = 0; i < 30; i++) { lit.add(await q.evaluate(() => (document.querySelector('.scan-row') || {}).getAttribute?.('aria-label') || '')); await wait(150); }
    t.ok(!lit.has('Suggested words') && lit.size > 2, 'a board that scans by itself skips the empty suggestions row: ' + [...lit].filter(Boolean).join(', '));
    await q.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await chrome.close(); await wk.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
