'use strict';
// The explanation under the Timetable editor's title. On a phone it is folded away to leave room for the grid, and a ? beside the title shows and hides it
// (a real button, with aria-expanded, reachable by keyboard); it stays as it was when the person comes back from a form, and starts folded each time the window
// opens. A tablet (upright or on its side) and a computer always show it and have no ?. Chrome, and WebKit (the engine behind iPad Safari).
const { suite, startApp, call, launch, openAs, wait } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };
const TEXT = /Tap an empty slot to add something/;

async function open(browser, S, viewport, scheme = 'light') {
  const p = await openAs(browser, S, null, { path: '/admin', viewport, scale: 1, scheme, touch: viewport.width < 1000 });
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter');
  await p.waitForSelector('.actions button');
  await p.getByRole('button', { name: 'Timetable', exact: true }).click();
  await p.waitForSelector('.ttg-wrap'); await wait(500);
  return p;
}
const shown = p => p.locator('.ttg-intro').isVisible();

(async () => {
  const t = suite('Timetable editor help');
  const S = await startApp();
  const browsers = [];
  try {
    await call(S, '/api/admin/timetable', { item: { title: 'Physiotherapy', days: [1, 3], start: '10:00', end: '11:00' } }, ADMIN);
    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      // ---------- a phone
      const p = await open(b, S, { width: 430, height: 900 });
      const q = p.locator('.ttg-q');
      t.ok(!(await shown(p)) && TEXT.test(await p.locator('.ttg-intro').textContent()), `${kind} phone: the explanation is folded away (it is still in the page)`);
      t.ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains('ttg-add')), `${kind} phone: the window opens with the focus on Add something, not on the ?`);
      t.ok(await q.isVisible() && (await q.textContent()) === '?' && (await q.getAttribute('aria-expanded')) === 'false' && (await q.getAttribute('aria-label')) === 'How to use the timetable', `${kind} phone: a ? beside the title says what it is and that it is closed`);
      const qb = await q.boundingBox(), hb = await p.locator('.ttg-name h3').boundingBox();
      t.ok(qb.width >= 44 && qb.height >= 44 && qb.x > hb.x + hb.width - 1 && qb.x < hb.x + hb.width + 20, `${kind} phone: it is a big enough target, just after the title`);
      const gridTop = (await p.locator('.ttg-wrap').boundingBox()).y;
      await q.click(); await wait(200);
      t.ok(await shown(p) && (await q.getAttribute('aria-expanded')) === 'true' && (await q.getAttribute('aria-label')) === 'Hide how to use the timetable', `${kind} phone: pressing it shows the explanation, and the button says so`);
      t.ok((await p.locator('.ttg-wrap').boundingBox()).y > gridTop + 30, `${kind} phone: the grid moves down to make room for it`);
      if (kind === 'chrome') await p.screenshot({ path: '/tmp/vb-tt-help-open.png' });
      await q.click(); await wait(200);
      t.ok(!(await shown(p)) && (await q.getAttribute('aria-expanded')) === 'false' && Math.abs((await p.locator('.ttg-wrap').boundingBox()).y - gridTop) < 2, `${kind} phone: pressing it again folds it away and gives the room back`);
      await q.focus(); await p.keyboard.press('Enter'); await wait(200);
      t.ok(await shown(p), `${kind} phone: the keyboard can open it too`);
      await p.locator('.ttg-add').click(); await p.waitForSelector('.ttg-form');
      await p.locator('.ttg-form button:has-text("Back")').click(); await p.waitForSelector('.ttg-wrap'); await wait(200);
      t.ok(await shown(p) && (await p.locator('.ttg-q').getAttribute('aria-expanded')) === 'true', `${kind} phone: it stays open after going to a form and back`);
      await p.keyboard.press('Escape'); await wait(600);
      await p.getByRole('button', { name: 'Timetable', exact: true }).click(); await p.waitForSelector('.ttg-wrap'); await wait(300);
      t.ok(!(await shown(p)), `${kind} phone: it starts folded the next time the window opens`);
      t.ok(!p.errs.length, `${kind} phone: no errors: ${p.errs.join(' | ')}`);
      await p.ctx.close();
      // ---------- dark mode on a phone
      const d = await open(b, S, { width: 430, height: 900 }, 'dark');
      await d.locator('.ttg-q').click(); await wait(200);
      if (kind === 'chrome') await d.screenshot({ path: '/tmp/vb-tt-help-dark.png' });
      t.ok(await shown(d), `${kind} phone, dark mode: it works the same`);
      await d.ctx.close();
      // ---------- tablets and a computer: always shown, no ?
      for (const [what, viewport] of [['iPad upright', { width: 820, height: 1180 }], ['iPad on its side', { width: 1180, height: 820 }], ['computer', { width: 1440, height: 900 }]]) {
        const w = await open(b, S, viewport);
        t.ok(await shown(w) && !(await w.locator('.ttg-q').isVisible()), `${kind} ${what}: the explanation is shown and there is no ?`);
        await w.ctx.close();
      }
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
