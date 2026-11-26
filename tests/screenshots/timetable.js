'use strict';
// Takes the Help screenshots for the weekly timetable: timetable-day, timetable-switch, timetable-week, timetable-week-weekdays, admin-timetable, admin-timetable-drag, admin-timetable-handle, admin-timetable-weekdays, admin-timetable-add, admin-timetable-edit
//   node tests/screenshots/timetable.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/timetable.js     writes somewhere else, to look at them first
//   SCHEME=dark                                            takes them in dark mode (look at them; the Help uses light)
// Everything is made up, in a throwaway copy of the app.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const scheme = process.env.SCHEME || 'light';

(async () => {
  const S = await startApp();
  const browser = await launch('chrome');
  try {
    const A = S.adminHeaders;
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, A);
    const add = item => call(S, '/api/admin/timetable', { item }, A);
    await add({ title: 'Occupational therapy', days: [1, 3], start: '09:30', end: '10:30', note: 'Kitchen skills room', color: 'green' });
    await add({ title: 'Physiotherapy', days: [1, 2, 3, 4, 5], start: '11:00', end: '12:00', note: 'Gym, ground floor', color: 'red', bold: true });
    await add({ title: 'Lunch and rest', days: [0, 1, 2, 3, 4, 5, 6], start: '12:30', end: '14:00', color: 'orange', italic: true });
    await add({ title: 'Speech therapy', days: [1, 3, 5], start: '15:30', end: '16:15', color: 'purple' });
    await add({ title: 'Group activity', days: [2, 4], start: '16:00', end: '17:00', note: 'Day room', color: 'teal', bold: true });

    // What a visitor sees: the weekday card with the most on it, under the slots where things start and end, and the rest at the foot.
    const v = await openAs(browser, S, null, { viewport: { width: 430, height: 1100 }, scale: 2, scheme });
    await v.waitForSelector('section.day .tt-slot'); await wait(1500);
    const idx = await v.$$eval('section.day', cards => {
      let best = 0, most = -1;
      cards.forEach((c, i) => { const n = c.querySelectorAll('.tt-day li, .tt-slot li').length; if (n > most && c.querySelector('button.slot.free')) { most = n; best = i; } });
      return best;
    });
    await v.locator('section.day').nth(idx).screenshot({ path: path.join(OUT, 'timetable-day.png') }); console.log('shot timetable-day');
    await v.locator('.view-row').screenshot({ path: path.join(OUT, 'timetable-switch.png') }); console.log('shot timetable-switch');
    // The whole week in a popup.
    await v.click('.tt-week'); await v.waitForSelector('.ttv-block'); await wait(900);
    await v.evaluate(() => document.activeElement && document.activeElement.blur());
    await v.locator('.sheet').last().screenshot({ path: path.join(OUT, 'timetable-week.png') }); console.log('shot timetable-week');
    // The same with the Weekends switch Off (it is kept on the device, so this context ends here).
    await v.click('.ttv-ctl .tt-toggle'); await wait(500);
    await v.evaluate(() => document.activeElement && document.activeElement.blur());
    await v.locator('.sheet').last().screenshot({ path: path.join(OUT, 'timetable-week-weekdays.png') }); console.log('shot timetable-week-weekdays');
    await v.ctx.close();

    // The admin's grid, on a tablet. The grid is only as tall as the window allows and scrolls inside the sheet, so for the picture it is let
    // grow to show the whole week (09:00 to 17:00 in 30 minute rows, kept on the device like a person would set it).
    const g = await openAs(browser, S, null, { path: '/admin', viewport: { width: 1180, height: 820 }, scale: 1.5, scheme });
    await g.fill('input[placeholder="Admin password"]', 'test-admin'); await g.keyboard.press('Enter'); await wait(1200);
    await g.evaluate(() => localStorage.setItem('vttg', '09:00|17:00|30'));
    await g.click('.actions .btn:has-text("Timetable")'); await g.waitForSelector('.sheet h3:has-text("Timetable")'); await wait(800);
    await g.evaluate(() => { document.activeElement && document.activeElement.blur(); document.querySelector('.ttg-wrap').style.maxHeight = 'none'; document.querySelector('.sheet').style.maxHeight = 'none'; document.querySelector('.ttg-wrap').scrollTop = 0; });
    await wait(300);
    await g.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable.png') }); console.log('shot admin-timetable');
    // Part way through a drag by the handle with Copy chosen: the ghost follows the pointer and the dashed box shows where it will land (Friday 09:30).
    await g.click('.ttg-mode button[data-mode="copy"]');
    const handle = await g.locator('.ttg-block', { hasText: 'Occupational therapy' }).first().locator('xpath=following-sibling::*[1]').boundingBox();
    const dest = await g.evaluate(() => { const r = document.querySelector('.ttg-col[data-day="5"]').getBoundingClientRect(); return { x: r.left + r.width / 2 + 40, y: r.top + 1 * 44 + 25 }; });   // a little below the row's top, as a hand would, so the ghost and the box can both be seen
    const hx = handle.x + handle.width / 2, hy = handle.y + handle.height / 2;
    await g.mouse.move(hx, hy); await g.mouse.down();   // the handle: the grip at the block's top right corner
    for (let i = 1; i <= 10; i++) await g.mouse.move(hx + (dest.x - hx) * i / 10, hy + (dest.y - hy) * i / 10);
    await wait(300);
    await g.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable-drag.png') }); console.log('shot admin-timetable-drag');
    await g.keyboard.press('Escape'); await g.mouse.up();
    // The handle that shows when a block is pointed at.
    await g.click('.ttg-mode button[data-mode="move"]');
    const hb = await g.locator('.ttg-block', { hasText: 'Physiotherapy' }).nth(2).boundingBox();
    await g.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await wait(400);
    const wrapBox = await g.locator('.ttg-wrap').boundingBox();
    await g.screenshot({ path: path.join(OUT, 'admin-timetable-handle.png'), clip: { x: Math.max(0, hb.x - 330), y: Math.max(0, hb.y - 90), width: 660, height: 260 } }); console.log('shot admin-timetable-handle');
    await g.ctx.close();

    const grow = pg => pg.evaluate(() => { for (const e of document.querySelectorAll('.sheet, .ttg-form')) { e.style.maxHeight = 'none'; e.style.overflow = 'visible'; } });   // the forms are longer than a phone window now, so let them show whole
    // The forms, on a phone: a tap on an empty cell (Thursday 09:00), and a tap on something that is there.
    const p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 2, scheme });
    await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
    await p.evaluate(() => localStorage.setItem('vttg', '09:00|17:00|30'));
    await p.click('.actions .btn:has-text("Timetable")'); await p.waitForSelector('.sheet h3:has-text("Timetable")'); await wait(800);
    // Saturday and Sunday hidden: five days fit across a phone.
    await p.click('.ttg-mode button[data-weekend="hide"]'); await wait(400);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable-weekdays.png') }); console.log('shot admin-timetable-weekdays');
    await p.click('.ttg-mode button[data-weekend="show"]'); await wait(300);
    await p.evaluate(() => document.querySelector('.ttg-cell[data-cell="4-540"]').click()); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")'); await wait(500);
    await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Art group');
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await grow(p); await wait(200);
    await p.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable-add.png') }); console.log('shot admin-timetable-add');
    await p.click('.sheet button:has-text("Back")'); await p.waitForSelector('.sheet h3:text-is("Timetable")'); await wait(300);
    await p.locator('.sheet .ttg-block', { hasText: 'Physiotherapy' }).first().evaluate(e => e.click()); await p.waitForSelector('.sheet h3:has-text("Change this")'); await wait(500);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await grow(p); await wait(200);
    await p.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable-edit.png') }); console.log('shot admin-timetable-edit');
    await p.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
  process.exit(process.exitCode || 0);
})();
