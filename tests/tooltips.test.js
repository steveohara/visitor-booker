'use strict';
// The app's own tooltips: every title="..." is shown in the app's style (never the system's), after a pause for a mouse, at once for the keyboard,
// never for a finger, and it goes away when it should. Chrome and WebKit.
const { suite, startApp, call, launch, openAs, wait, until } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };
const VISITOR = { 'x-key': 'v'.repeat(20) };

async function run(t, S, browser, label) {
  for (const x of (await call(S, '/api/week', undefined, VISITOR)).j.config.timetable) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN);
  await call(S, '/api/admin/timetable', { item: { title: 'Physio', days: [1, 2, 3, 4, 5, 6, 0], start: '10:00', end: '11:00', note: 'Gym' } }, ADMIN);

  const p = await openAs(browser, S, null, { viewport: { width: 1180, height: 820 }, scale: 1 });
  await p.waitForSelector('.tt-toggle');
  const tip = () => p.evaluate(() => { const e = document.querySelector('.apptip'); if (!e) return null; const cs = getComputedStyle(e), r = e.getBoundingClientRect(); return { on: e.classList.contains('on'), text: e.innerText.replace(/\s+/g, ' ').trim(), head: e.querySelector('b') && e.querySelector('b').innerText, rest: e.querySelector('span') ? e.querySelector('span').innerText : '', pos: cs.position, z: Number(cs.zIndex), events: cs.pointerEvents, radius: cs.borderRadius, role: e.getAttribute('role'), left: r.left, right: r.right, top: r.top, bottom: r.bottom, side: e.dataset.side }; });
  const titleOf = sel => p.$eval(sel, e => e.getAttribute('title'));
  const holder = sel => p.$eval(sel, e => ({ title: e.getAttribute('title'), kept: e.dataset.tipText || null }));
  const original = await titleOf('.tt-toggle');
  t.ok(/timetable lines/.test(original), `${label}: the Timetable switch has a title (${original})`);

  // ---------- a mouse
  await p.hover('.tt-toggle');
  await wait(120);
  t.ok(!(await tip()) || !(await tip()).on, `${label}: it does not appear at once for a mouse`);
  await until(async () => (await tip() || {}).on, 3000);
  let v = await tip();
  t.ok(v && v.on && v.text === original && v.pos === 'fixed' && v.z >= 60 && v.events === 'none' && v.role === 'tooltip', `${label}: after a short pause the app's tooltip shows the words (${v && v.text})`);
  t.ok(v.left >= 0 && v.right <= 1180 && v.top >= 0 && v.bottom <= 820 && parseFloat(v.radius) >= 8, `${label}: it is inside the window and rounded`);
  const h1 = await holder('.tt-toggle');
  t.ok(h1.title === null && h1.kept === original, `${label}: while it is up the title is held aside, so the system cannot show its own as well`);
  await p.mouse.move(5, 400); await wait(200);
  v = await tip();
  const h2 = await holder('.tt-toggle');
  t.ok(v && !v.on && h2.title === original && h2.kept === null, `${label}: moving away hides it and puts the title back exactly`);

  // ---------- two sentences: the first is the heading
  await p.click('.tt-week'); await p.waitForSelector('.ttv-block'); await wait(700);
  await p.hover('.ttv-block');
  await until(async () => (await tip() || {}).on, 3000);
  v = await tip();
  t.ok(v.head === 'Physio' && /Every day, 10:00 to 11:00/.test(v.rest) && /Gym/.test(v.rest), `${label}: a longer one has its first sentence as the heading and the rest under it (${JSON.stringify([v.head, v.rest])})`);
  // a press hides it
  await p.mouse.down(); await wait(150);
  t.ok(!(await tip()).on, `${label}: pressing hides it`);
  await p.mouse.up();
  // not while a button is held (a drag passes over many things)
  const rest = await p.locator('.ttv-top h3').boundingBox();   // a bare spot inside the popup, so pressing there does nothing
  await p.mouse.move(rest.x + 20, rest.y + 10); await p.mouse.down(); await p.mouse.move(600, 300, { steps: 8 }); await p.hover('.ttv-x'); await wait(900);
  t.ok(!(await tip()).on, `${label}: nothing pops up while a button is held down and the pointer travels`);
  await p.mouse.up();
  await p.mouse.move(rest.x + 20, rest.y + 10); await wait(200);

  // ---------- the keyboard shows it at once, and Escape puts it away
  await p.click('.ttv-x'); await wait(600);
  await p.mouse.move(5, 5); await wait(200);
  await p.evaluate(() => { const i = document.createElement('input'); i.id = 'kb'; i.title = 'Type here. Then press Enter.'; i.style.cssText = 'position:fixed;left:300px;top:200px;z-index:5'; document.body.append(i); });
  await p.focus('#kb'); await wait(150);
  v = await tip();
  t.ok(v && v.on && v.head === 'Type here' && v.rest === 'Then press Enter.', `${label}: focusing something with the keyboard shows its tooltip straight away (${v && v.text})`);
  t.ok(v.side === 'below' && v.top > (await p.$eval('#kb', e => e.getBoundingClientRect().bottom)) - 1, `${label}: below it, with a pointer to it`);
  await p.keyboard.press('Escape'); await wait(200);
  t.ok(!(await tip()).on && await p.$eval('#kb', e => e.getAttribute('title')) === 'Type here. Then press Enter.', `${label}: Escape puts it away and the title is back`);
  await p.evaluate(() => document.querySelector('#kb').blur()); await p.evaluate(() => document.querySelector('#kb').remove()); await wait(300);
  t.ok(await p.$$eval('[data-tip-text]', e => e.length) <= 1, `${label}: nothing is left held aside once focus has gone`);

  // ---------- near the bottom it goes above
  await p.setViewportSize({ width: 1180, height: 420 }); await wait(300);
  await p.evaluate(() => { const b = document.createElement('button'); b.id = 'lowbtn'; b.title = 'Down here. And a second sentence.'; b.textContent = 'low'; b.style.cssText = 'position:fixed;left:200px;bottom:6px;z-index:5'; document.body.append(b); });
  await p.hover('#lowbtn');
  await until(async () => (await tip() || {}).on, 3000);
  v = await tip();
  t.ok(v.side === 'above' && v.bottom <= await p.$eval('#lowbtn', e => e.getBoundingClientRect().top), `${label}: with no room below it shows above (${v.side})`);
  await p.evaluate(() => document.querySelector('#lowbtn').remove()); await wait(700);
  v = await tip();
  t.ok(!v.on || !/Down here/.test(v.text), `${label}: and it goes if the thing is removed under a still pointer (${v.on ? v.text : 'none'})`);
  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();

  // ---------- a finger never shows one
  const f = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1, touch: true });
  await f.waitForSelector('.tt-toggle');
  await f.tap('.tt-week'); await f.waitForSelector('.ttv-block'); await wait(900);
  const shown = await f.evaluate(() => !!document.querySelector('.apptip.on'));
  t.ok(!shown && await f.$eval('.ttv-x', e => e.getAttribute('title')) === 'Close', `${label}: a tap shows no tooltip, and leaves the titles alone`);
  t.ok(f.errs.length === 0, `${label}: no page errors with touch ${f.errs.join(' | ')}`);
  await f.ctx.close();
  for (const x of (await call(S, '/api/week', undefined, VISITOR)).j.config.timetable) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN);
}

(async () => {
  const t = suite('Tooltips');
  const S = await startApp();
  const browsers = [];
  try {
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, wk, 'WebKit'); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
