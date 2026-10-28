'use strict';
// The Talk board always opens with its history closed, so the keys are as large as they can be. History opens it, and it stays open while
// the board is open. Closing the board, opening it again, reloading or opening its address starts closed again, on every screen size and for
// the owner and for helpers. Watch-only people have no keys, so for them the conversation is always shown.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('./helpers');

(async () => {
  const t = suite('Talk board history starts closed');
  const S = await startApp({ accounts: true });
  const chrome = await launch('chrome');
  const wk = await launch('webkit');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Shah', zoe: 'Zoe Hart' });
    const board = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    await call(S, '/api/talk/invite', { id: board.id, userId: users.priya.id, role: 'edit' }, asUser(users.sam));
    await call(S, '/api/talk/invite', { id: board.id, userId: users.zoe.id, role: 'view' }, asUser(users.sam));
    for (const ch of 'hello') await call(S, '/api/talk/act', { id: board.id, a: 'letter', ch }, asUser(users.sam));
    await call(S, '/api/talk/act', { id: board.id, a: 'speak' }, asUser(users.sam));   // one message, so the history has something in it

    const look = p => p.evaluate(() => {
      const root = document.querySelector('.tk'), hist = document.querySelector('.tk-hist'), btn = [...document.querySelectorAll('.tk-actions .tk-btn')].find(b => /History/.test(b.textContent));
      return { open: !!root && root.classList.contains('tk--hist'), shown: !!hist && !!hist.offsetParent, pressed: btn ? btn.getAttribute('aria-pressed') : null,
        btn: !!btn && !btn.hidden, keys: !!document.querySelector('.tk .tk-key.letter')?.offsetParent };
    });
    const pressHistory = p => p.evaluate(() => [...document.querySelectorAll('.tk-actions .tk-btn')].find(b => /History/.test(b.textContent)).click());
    const ready = async p => { await p.waitForSelector('.tk .tk-actions'); await until(() => p.evaluate(() => !!document.querySelector('.tk-hi')), 5000); await wait(1700); };   // past the board's quiet period

    const sizes = [['wide', { width: 1440, height: 900 }], ['tablet', { width: 1180, height: 820 }], ['phone', { width: 430, height: 900 }]];
    for (const [label, browser] of [['Chrome', chrome], ['WebKit', wk]]) {
      for (const [who, user] of [['owner', users.sam], ['helper', users.priya]]) {
        for (const [size, vp] of sizes) {
          const tag = `${label} ${size} ${who}`;
          // a device that used the old remembered setting must still start closed
          const p = await openAs(browser, S, user, { viewport: vp, scale: 1, path: '/talk/' + board.id, init: `try { localStorage.setItem('vtalkhist:${board.id}', 'on') } catch {}` });
          await ready(p);
          let s = await look(p);
          t.ok(!s.open && !s.shown && s.pressed === 'false' && s.btn && s.keys, `${tag}: opening the board from its address shows the keys with the history closed`);
          await pressHistory(p);
          t.ok(await until(async () => (await look(p)).shown, 3000), `${tag}: History opens it`);
          s = await look(p);
          t.ok(s.pressed === 'true', `${tag}: and the History button shows it is on`);
          if (size === 'phone') t.ok(!s.keys, `${tag}: on a phone the history takes the place of the keys`);
          else t.ok(s.keys, `${tag}: on a wider screen it sits beside the keys`);
          // leave the board and open it again from the list
          const closeBtn = () => p.evaluate(() => document.querySelector('.tk .tk-close').click());
          await closeBtn(); await wait(900); await closeBtn();   // Close takes two separate presses
          await p.waitForSelector('.wg-card');
          await p.evaluate(() => document.querySelector('.wg-card').click());
          await ready(p);
          s = await look(p);
          t.ok(!s.open && !s.shown && s.pressed === 'false', `${tag}: opened again from the list, it starts closed again`);
          await pressHistory(p); await until(async () => (await look(p)).shown, 3000);
          await p.reload(); await ready(p);
          s = await look(p);
          t.ok(!s.open && !s.shown, `${tag}: after a reload it starts closed again`);
          t.ok(p.errs.length === 0, `${tag}: no page errors ` + p.errs.join(' | '));
          await p.ctx.close();
        }
      }
      // watch-only: no keys, so the conversation is the screen
      for (const [size, vp] of sizes) {
        const p = await openAs(browser, S, users.zoe, { viewport: vp, scale: 1, path: '/talk/' + board.id });
        await ready(p);
        const s = await look(p);
        t.ok(s.shown && !s.btn, `${label} ${size} watch-only: the conversation is shown, with no History button to hide it`);
        await p.ctx.close();
      }
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await chrome.close(); await wk.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
