'use strict';
// Takes the Help screenshots for the weekly timetable: timetable-day, timetable-switch, admin-timetable, admin-timetable-add, admin-timetable-edit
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
    await add({ title: 'Occupational therapy', days: [1, 3], start: '09:30', end: '10:30', note: 'Kitchen skills room' });
    await add({ title: 'Physiotherapy', days: [1, 2, 3, 4, 5], start: '11:00', end: '12:00', note: 'Gym, ground floor' });
    await add({ title: 'Lunch and rest', days: [0, 1, 2, 3, 4, 5, 6], start: '12:30', end: '14:00' });
    await add({ title: 'Speech therapy', days: [1, 3, 5], start: '15:30', end: '16:15' });
    await add({ title: 'Group activity', days: [2, 4], start: '16:00', end: '17:00', note: 'Day room' });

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
    await g.ctx.close();

    // The forms, on a phone: a tap on an empty cell (Thursday 09:00), and a tap on something that is there.
    const p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 2, scheme });
    await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
    await p.evaluate(() => localStorage.setItem('vttg', '09:00|17:00|30'));
    await p.click('.actions .btn:has-text("Timetable")'); await p.waitForSelector('.sheet h3:has-text("Timetable")'); await wait(800);
    await p.evaluate(() => document.querySelector('.ttg-cell[data-cell="4-540"]').click()); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")'); await wait(500);
    await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Art group');
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable-add.png') }); console.log('shot admin-timetable-add');
    await p.click('.sheet button:has-text("Back")'); await p.waitForSelector('.sheet h3:text-is("Timetable")'); await wait(300);
    await p.locator('.sheet .ttg-block', { hasText: 'Physiotherapy' }).first().evaluate(e => e.click()); await p.waitForSelector('.sheet h3:has-text("Change this")'); await wait(500);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable-edit.png') }); console.log('shot admin-timetable-edit');
    await p.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
  process.exit(process.exitCode || 0);
})();
