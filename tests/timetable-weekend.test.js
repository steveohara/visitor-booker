'use strict';
// Hiding and showing Saturday and Sunday on the admin's Timetable grid: it is only what this device shows (kept as vttgwe), it never
// changes the timetable, a thing on several days still shows on the days that are visible, and a thing only on the weekend is said to be hidden.
const { suite, startApp, call, launch, openAs, wait } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };
const VISITOR = { 'x-key': 'v'.repeat(20) };

async function run(t, S, browser, label) {
  const stored = async () => (await call(S, '/api/week', undefined, VISITOR)).j.config.timetable;
  for (const x of await stored()) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN);
  const add = item => call(S, '/api/admin/timetable', { item }, ADMIN);
  await add({ title: 'Physio', days: [1, 3, 6], start: '10:00', end: '11:00' });
  await add({ title: 'Church', days: [0], start: '10:00', end: '11:00' });
  await add({ title: 'Lunch', days: [0, 1, 2, 3, 4, 5, 6], start: '12:00', end: '13:00' });
  const before = JSON.stringify(await stored());

  const p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  await p.click('.actions .btn:has-text("Timetable")'); await p.waitForSelector('.sheet h3:text-is("Timetable")'); await wait(700);
  const heads = () => p.$$eval('.ttg-head', e => e.map(x => x.innerText).join());
  const pressed = m => p.locator(`.ttg-mode button[data-weekend="${m}"]`).getAttribute('aria-pressed');
  const toast = () => p.$eval('.toast', e => e.innerText).catch(() => '');
  const fits = () => p.$eval('.ttg-wrap', e => e.scrollWidth <= e.clientWidth + 1);

  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun' && await pressed('show') === 'true' && await pressed('hide') === 'false', `${label}: the weekend is shown to begin with, and the switch says Show in words`);
  t.ok(/Weekend:/.test(await p.locator('.ttg-mode').innerText()), `${label}: the switch is labelled`);
  t.ok(!(await fits()), `${label}: with seven days the grid scrolls sideways on a phone`);
  const cells7 = await p.locator('.ttg-cell').count();

  await p.click('.ttg-mode button[data-weekend="hide"]'); await wait(300);
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri' && await pressed('hide') === 'true' && await pressed('show') === 'false', `${label}: Hide leaves Monday to Friday, and the switch follows`);
  t.ok(await fits(), `${label}: and five days fit across a phone without scrolling sideways`);
  t.ok(await p.locator('.ttg-col').count() === 5 && await p.locator('.ttg-cell').count() < cells7, `${label}: there are five columns of cells`);
  t.ok(await p.locator('.ttg-block:has(b:text-is("Physio"))').count() === 2 && await p.locator('.ttg-block:has(b:text-is("Lunch"))').count() === 5, `${label}: a thing on several days still shows on the visible ones (Physio on Mon and Wed, Lunch on all five)`);
  t.ok(await p.locator('.ttg-block:has(b:text-is("Church"))').count() === 0, `${label}: and a thing only on the weekend is not drawn`);
  t.ok(/1 thing is only on Saturday or Sunday, so it is hidden/.test(await toast()) && /1 thing is only on Saturday or Sunday and not shown/.test(await p.locator('.ttg-mode').innerText()), `${label}: it says so, in a message and under the switch (${await toast()})`);
  t.ok(await p.evaluate(() => localStorage.getItem('vttgwe')) === 'hide' && await p.evaluate(() => localStorage.getItem('vttg')) === null, `${label}: the choice is kept on this device, apart from the grid's times`);
  t.ok(JSON.stringify(await stored()) === before, `${label}: and the timetable itself is untouched`);

  // it still works with five days: drag Physio's Wednesday block to Thursday by its handle
  const gb = await p.locator('.ttg-block:has(b:text-is("Physio"))').nth(1).locator('xpath=following-sibling::*[1]').boundingBox();
  const to = await p.evaluate(() => { const r = document.querySelector('.ttg-col[data-day="4"]').getBoundingClientRect(); return { x: r.left + r.width / 2 }; });
  await p.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2); await p.mouse.down(); await p.mouse.move(to.x, gb.y + 60, { steps: 8 });
  t.ok(/Thu/.test(await p.locator('.ttg-drop').innerText()), `${label}: dragging works across five columns (${await p.locator('.ttg-drop').innerText()})`);
  await p.keyboard.press('Escape'); await p.mouse.up(); await wait(300);

  // it is remembered
  await p.keyboard.press('Escape'); await wait(600);
  await p.reload(); await wait(1200);
  await p.click('.actions .btn:has-text("Timetable")'); await p.waitForSelector('.sheet h3:text-is("Timetable")'); await wait(700);
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri' && await pressed('hide') === 'true', `${label}: next time the Timetable opens the weekend is still hidden`);

  await p.click('.ttg-mode button[data-weekend="show"]'); await wait(300);
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun' && await p.locator('.ttg-block:has(b:text-is("Church"))').count() === 1 && await p.locator('.ttg-cell').count() === cells7, `${label}: Show brings Saturday and Sunday back, with Church on Sunday`);
  t.ok(await p.locator('.ttg-mode .ttg-modenote[hidden]').count() >= 1 && !/not shown/.test(await p.locator('.ttg-mode').innerText()), `${label}: and the hidden note goes`);
  t.ok(await p.evaluate(() => localStorage.getItem('vttgwe')) === 'show', `${label}: shown is kept too`);
  const txt = await p.$eval('.sheet', e => e.innerText);
  t.ok(!txt.includes('\u2014') && !/ -- /.test(txt), `${label}: no em dash`);
  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();
  for (const x of await stored()) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN);
}

(async () => {
  const t = suite('Timetable weekend');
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
