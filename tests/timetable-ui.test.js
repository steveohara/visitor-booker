'use strict';
// The weekly timetable in a real browser: what a visitor sees under each day, that it is only information (the slots still book), and the
// admin's Timetable grid (its settings, adding from a cell, change, remove, the checks, keyboard use). Chrome, and WebKit (the engine behind iPad Safari).
const { suite, startApp, call, launch, openAs, wait, until } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };
const VISITOR = { 'x-key': 'v'.repeat(20) };

async function run(t, S, browser, label) {
  const sheetCount = p => p.$$eval('.sheet', e => e.length);
  const weekdayOf = date => new Date(date + 'T00:00:00Z').getUTCDay();
  const week = async () => (await call(S, '/api/week?days=7', undefined, VISITOR)).j;
  const stored = async () => (await call(S, '/api/week', undefined, VISITOR)).j.config.timetable;
  const clear = async () => { for (const x of await stored()) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN); };
  const toastText = p => p.$eval('.toast', e => e.innerText).catch(() => '');

  await clear();
  await call(S, '/api/admin/config', { config: { personName: 'Grandma Jane' } }, ADMIN);
  await call(S, '/api/admin/timetable', { item: { title: 'Rest', days: [0, 1, 2, 3, 4, 5, 6], start: '13:00', end: '14:00' } }, ADMIN);
  await call(S, '/api/admin/timetable', { item: { title: 'Physiotherapy', days: [1, 3, 5], start: '10:00', end: '11:00', note: 'Gym, ground floor' } }, ADMIN);
  await call(S, '/api/admin/timetable', { item: { title: 'Speech therapy', days: [2], start: '09:30', end: '10:15' } }, ADMIN);
  const w = await week();

  // ---------- a visitor
  const v = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1 });
  await v.waitForSelector('section.day');
  const cards = await v.$$('section.day');
  t.ok(cards.length === 7, `${label}: the week has seven days`);
  let allRight = true, sortedRight = true, afterSlots = true, notButtons = true;
  for (let i = 0; i < 7; i++) {
    const wd = weekdayOf(w.days[i].date);
    const want = (wd === 1 || wd === 3 || wd === 5 ? 1 : 0) + (wd === 2 ? 1 : 0) + 1;
    const rows = await cards[i].$$('.tt-day li');
    if (rows.length !== want) allRight = false;
    const times = await cards[i].$$eval('.tt-day time', els => els.map(e => e.innerText));
    if (times.join() !== [...times].sort().join()) sortedRight = false;
    if (!await cards[i].$eval('.tt-day', e => e === e.parentElement.lastElementChild)) afterSlots = false;
    if (await cards[i].$('.tt-day button, .tt-day a, .tt-day [role=button]')) notButtons = false;
  }
  t.ok(allRight, `${label}: each day shows exactly the things for its weekday`);
  t.ok(sortedRight, `${label}: in time order`);
  t.ok(afterSlots, `${label}: at the foot of the day, after the visiting slots`);
  t.ok(notButtons, `${label}: and none of it is a button or a link, because it is only information`);
  const monIdx = w.days.findIndex(d => weekdayOf(d.date) === 1);
  const mon = cards[monIdx];
  t.ok((await mon.$eval('.tt-head', e => e.innerText)).includes("Grandma Jane's timetable") && /for information only/.test(await mon.$eval('.tt-head', e => e.innerText)), `${label}: it is headed with the person's name and says it is for information only`);
  const monRows = await mon.$$eval('.tt-day li', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  t.ok(monRows.length === 2 && /^10:00–11:00 Physiotherapy Gym, ground floor$/.test(monRows[0]) && /^13:00–14:00 Rest$/.test(monRows[1]), `${label}: with the time, the name and the detail: ${JSON.stringify(monRows)}`);
  t.ok(await mon.$eval('.tt-day', e => e.getAttribute('class') === 'tt-day') && await mon.$eval('.tt-day ul', e => e.tagName === 'UL'), `${label}: a list, for a screen reader`);
  const slotsBefore = await v.$$eval('section.day button.slot', els => els.length);
  t.ok(slotsBefore > 0, `${label}: the visiting slots are still there (${slotsBefore})`);

  // not part of booking: a slot in the middle of an activity can still be opened to book
  await call(S, '/api/admin/timetable', { item: { title: 'Busy every day', days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' } }, ADMIN);
  await v.reload(); await v.waitForSelector('section.day .tt-day');
  t.ok((await v.$$eval('section.day button.slot', els => els.length)) === slotsBefore, `${label}: an activity that covers every day does not remove a single slot`);
  const free = v.locator('section.day button.slot.free').first();
  await free.click();
  t.ok(await v.waitForSelector('.sheet input[name=name]', { timeout: 4000 }).then(() => true, () => false), `${label}: and a free slot still opens the booking form`);
  await v.keyboard.press('Escape'); await wait(500);
  for (const x of (await stored()).filter(x => x.title === 'Busy every day')) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN);

  // without a name
  await call(S, '/api/admin/config', { config: { personName: '' } }, ADMIN);
  await v.reload(); await v.waitForSelector('section.day .tt-day');
  t.ok((await v.$eval('.tt-head', e => e.innerText)).startsWith('Timetable'), `${label}: with no name set it is just headed Timetable`);
  await call(S, '/api/admin/config', { config: { personName: 'Grandma Jane' } }, ADMIN);

  // a day that is closed still shows it
  const closedDate = w.days[monIdx].date;
  await call(S, '/api/admin/block', { date: closedDate, reason: 'Resting after a procedure' }, ADMIN);
  await v.reload(); await v.waitForSelector('section.day .tt-day');
  const closedCard = (await v.$$('section.day'))[monIdx];
  t.ok(/Closed/.test(await closedCard.$eval('h2', e => e.innerText)) && /Resting after a procedure/.test(await closedCard.innerText()) && await closedCard.$('.tt-day') !== null, `${label}: a closed day still shows what is on that day`);
  const blk = (await call(S, '/api/week?days=7', undefined, ADMIN)).j.days[monIdx].dayBlock;
  await call(S, '/api/admin/unblock', { id: blk.id }, ADMIN);

  // a day with no visiting
  await call(S, '/api/admin/config', { config: { hours: { 0: [], 1: [], 2: [['15:00', '19:00']], 3: [['15:00', '19:00']], 4: [['15:00', '19:00']], 5: [['15:00', '19:00']], 6: [] } } }, ADMIN);
  await v.reload(); await v.waitForSelector('section.day .tt-day');
  const noVisit = (await v.$$('section.day'))[monIdx];
  t.ok(/No visiting on this day/.test(await noVisit.innerText()) && await noVisit.$('.tt-day') !== null, `${label}: and so does a day with no visiting hours`);
  await call(S, '/api/admin/config', { config: { hours: { 0: [['11:00', '13:00'], ['15:00', '19:00']], 1: [['15:00', '19:00']], 2: [['15:00', '19:00']], 3: [['15:00', '19:00']], 4: [['15:00', '19:00']], 5: [['15:00', '19:00']], 6: [['11:00', '13:00'], ['15:00', '19:00']] } } }, ADMIN);

  // under the slot where each thing starts and the slot where it ends (and, for what lands in no slot, still at the foot)
  const mine = [];
  for (const item of [
    { title: 'Therapy', days: [0, 1, 2, 3, 4, 5, 6], start: '14:30', end: '15:30', note: 'Main gym' },   // starts in a gap, ends in the 15:00 slot
    { title: 'Group', days: [0, 1, 2, 3, 4, 5, 6], start: '16:15', end: '16:45' },                      // starts and ends in the 16:00 slot
    { title: 'Outing', days: [0, 1, 2, 3, 4, 5, 6], start: '17:00', end: '19:00' },                     // starts in the 17:00 slot, ends in the 18:00 slot
  ]) mine.push((await call(S, '/api/admin/timetable', { item }, ADMIN)).j.config.timetable.find(x => x.title === item.title).id);
  const layout = async page => {
    const card = (await page.$$('section.day'))[monIdx];
    return card.$$eval(':scope > *', els => els.map(e => e.tagName === 'BUTTON' ? 'slot ' + e.querySelector('time').innerText
      : e.classList.contains('tt-slot') ? 'tt ' + [...e.querySelectorAll('li')].map(li => li.innerText.replace(/\s+/g, ' ').trim().toLowerCase()).join(' | ')
      : e.classList.contains('tt-day') ? 'foot ' + e.querySelector('.tt-head').innerText.replace(/\s+/g, ' ').trim().toLowerCase() : '').filter(Boolean));
  };
  const wantLayout = [
    'slot 15:00–16:00', 'tt ends 15:30 therapy main gym',
    'slot 16:00–17:00', 'tt 16:15–16:45 group',
    'slot 17:00–18:00', 'tt starts 17:00 outing',
    'slot 18:00–19:00', 'tt ends 19:00 outing',
    'foot also on the timetable for information only'];
  await v.reload(); await v.waitForSelector('section.day button.slot');
  const gotLayout = await layout(v);
  t.ok(JSON.stringify(gotLayout) === JSON.stringify(wantLayout), `${label}: each thing sits under the slot where it starts and where it ends, with its time: ${JSON.stringify(gotLayout)}`);
  t.ok(!(await v.$('.tt-slot button, .tt-slot a, .tt-slot [role=button]')), `${label}: none of it is a button or a link`);
  const monFoot = await v.$$eval('section.day', (cards, i) => [...cards[i].querySelectorAll('.tt-day li')].map(e => e.innerText.replace(/\s+/g, ' ').trim()), monIdx);
  t.ok(monFoot.length === 2 && /^10:00–11:00 Physiotherapy/.test(monFoot[0]) && /^13:00–14:00 Rest$/.test(monFoot[1]), `${label}: what lands in no slot stays at the foot, once: ${JSON.stringify(monFoot)}`);
  t.ok((await v.$$eval('section.day button.slot', els => els.length)) === slotsBefore, `${label}: the slots themselves are unchanged`);
  await v.locator('section.day .tt-slot li').first().click({ force: true }); await wait(400);
  t.ok(await sheetCount(v) === 0, `${label}: tapping a timetable line opens nothing`);
  // the Timetable switch: on by default, hides the lines, and is remembered on this device
  const tog = v.locator('.view-row .tt-toggle');
  t.ok(await tog.count() === 1 && await tog.getAttribute('aria-pressed') === 'true' && /Timetable\s*On/i.test(await tog.innerText()), `${label}: there is a Timetable switch, on by default, and it says On in words`);
  const tbox = await tog.boundingBox();
  t.ok(tbox.height >= 44, `${label}: it is big enough to hit (${tbox.width} x ${tbox.height})`);
  await tog.click(); await wait(300);
  t.ok(await v.locator('section.day .tt-slot, section.day .tt-day').count() === 0 && await tog.getAttribute('aria-pressed') === 'false' && /Timetable\s*Off/i.test(await tog.innerText()), `${label}: switching it off hides every timetable line and says Off`);
  t.ok((await v.$$eval('section.day button.slot', els => els.length)) === slotsBefore, `${label}: the slots are all still there`);
  await v.reload(); await v.waitForSelector('section.day button.slot');
  t.ok(await v.locator('section.day .tt-slot, section.day .tt-day').count() === 0 && /Off/.test(await v.locator('.view-row .tt-toggle').innerText()), `${label}: and it stays off after a reload`);
  await v.click('button:has-text("Overview")'); await v.waitForSelector('.cal-day:not(.blank)');
  await v.locator('.cal-day:not(.blank)').nth(monIdx).click(); await wait(400);
  t.ok(await v.locator('.h-section ~ section.day .tt-slot, .h-section ~ section.day .tt-day').count() === 0 && await v.locator('.view-row .tt-toggle').count() === 1, `${label}: the Overview respects it too, and still has the switch`);
  await v.click('button:has-text("List")'); await v.waitForSelector('section.day button.slot');
  await v.locator('.view-row .tt-toggle').click(); await wait(300);
  t.ok(JSON.stringify(await layout(v)) === JSON.stringify(wantLayout), `${label}: switching it on again brings every line back`);
  t.ok(await v.evaluate(() => localStorage.getItem('vtt')) === 'on', `${label}: and the choice is what is stored`);

  // in dark mode the lines are still readable
  const dk = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1, scheme: 'dark' });
  await dk.waitForSelector('.tt-slot');
  t.ok(await dk.$eval('.tt-slot li', e => getComputedStyle(e).color !== getComputedStyle(e.parentElement).backgroundColor), `${label}: readable in dark mode`);
  await dk.screenshot({ path: `/tmp/vb-tt-${label}-slots-dark.png` });
  await dk.ctx.close();
  await v.screenshot({ path: `/tmp/vb-tt-${label}-slots.png` });
  // the same in the admin's slot list
  const ad = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
  await ad.fill('input[placeholder="Admin password"]', 'test-admin'); await ad.keyboard.press('Enter');
  await ad.waitForSelector('section.day button.slot');
  const adminLayout = await layout(ad);
  t.ok(JSON.stringify(adminLayout) === JSON.stringify(wantLayout), `${label}: the admin's slot list shows them in the same places: ${JSON.stringify(adminLayout)}`);
  t.ok(await ad.locator('section.day button.slot').first().isVisible(), `${label}: and the admin's slots are still buttons`);
  const at = ad.locator('.tt-bar .tt-toggle');
  t.ok(await at.count() === 1, `${label}: the admin's list has the same Timetable switch`);
  await at.click(); await wait(300);
  t.ok(await ad.locator('section.day .tt-slot, section.day .tt-day').count() === 0 && /Off/.test(await at.innerText()), `${label}: it hides them in the admin's list`);
  await ad.reload(); await ad.waitForSelector('section.day button.slot');
  t.ok(await ad.locator('section.day .tt-slot, section.day .tt-day').count() === 0 && /Off/.test(await ad.locator('.tt-bar .tt-toggle').innerText()), `${label}: and it stays off after a reload`);
  await ad.locator('.tt-bar .tt-toggle').click(); await wait(300);
  t.ok(await ad.locator('section.day .tt-slot').count() > 0, `${label}: and on again`);
  await ad.ctx.close();
  // the Overview's day detail is the same list
  await v.click('button:has-text("Overview")'); await v.waitForSelector('.cal-day:not(.blank)');
  await v.locator('.cal-day:not(.blank)').nth(monIdx).click(); await wait(500);
  t.ok(await v.locator('.h-section ~ section.day .tt-slot').count() === 4, `${label}: in the Overview, a tapped day shows them under its slots too`);
  await v.click('button:has-text("List")'); await v.waitForSelector('section.day');
  for (const id of mine) await call(S, '/api/admin/timetable/remove', { id }, ADMIN);

  // the Overview shows it for the day tapped
  await v.reload(); await v.waitForSelector('section.day');
  await v.click('button:has-text("Overview")'); await v.waitForSelector('.cal-day:not(.blank)');
  const cell = v.locator('.cal-day:not(.blank)').nth(monIdx);
  await cell.click(); await wait(500);
  t.ok(await v.locator('.h-section ~ section.day .tt-day').count() === 1, `${label}: in the Overview, tapping a day shows its timetable under its slots`);
  t.ok(/Physiotherapy/.test(await v.locator('.h-section ~ section.day .tt-day').innerText()), `${label}: and it is the right day's`);
  await v.click('button:has-text("List")'); await v.waitForSelector('section.day');

  // looks
  await v.screenshot({ path: `/tmp/vb-tt-${label}-phone.png`, fullPage: false });
  t.ok(v.errs.length === 0, `${label}: no page errors for the visitor ${v.errs.join(' | ')}`);
  await v.ctx.close();

  // dark, and wide
  const d = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1, scheme: 'dark' });
  await d.waitForSelector('section.day .tt-day');
  const ink = await d.$eval('.tt-day', e => getComputedStyle(e).color), bg = await d.$eval('.tt-day', e => getComputedStyle(e).backgroundColor);
  t.ok(ink !== bg, `${label}: readable in dark mode (${ink} on ${bg})`);
  await d.screenshot({ path: `/tmp/vb-tt-${label}-dark.png` });
  await d.ctx.close();
  const wide = await openAs(browser, S, null, { viewport: { width: 1180, height: 820 }, scale: 1 });
  await wide.waitForSelector('section.day .tt-day');
  t.ok(await wide.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: no sideways scrolling on a wide screen`);
  await wide.screenshot({ path: `/tmp/vb-tt-${label}-wide.png` });
  await wide.ctx.close();

  // ---------- the admin
  await clear();
  const p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  t.ok(await p.locator('.tt-toggle').count() === 0, `${label}: with nothing on the timetable there is no switch to show`);
  t.ok(await p.locator('.actions .btn:has-text("Timetable")').count() === 1, `${label}: the Schedule tab has a Timetable button`);
  const row = await p.$$eval('.admin-fill > .actions .btn', els => els.map(e => Math.round(e.getBoundingClientRect().height)));
  t.ok(row.length >= 3 && Math.max(...row) <= 90, `${label}: the buttons beside it still fit (heights ${row.join(', ')})`);
  await p.click('.actions .btn:has-text("Timetable")'); await p.waitForSelector('.sheet h3:text-is("Timetable")');
  const text = () => p.$eval('.sheet', e => e.innerText);
  const bar = () => p.$$eval('.ttg-bar input, .ttg-bar select', e => e.map(x => x.value).join());
  const times = () => p.$$eval('.ttg-time', e => e.map(x => x.innerText));
  const blocks = id => p.$$eval(`.ttg-block[data-id="${id}"]`, e => e.length);
  const gridBack = () => p.waitForSelector('.sheet h3:text-is("Timetable")');
  const intro = await p.$eval('.ttg-intro', e => e.textContent);   // on a phone it is folded behind the ? (tests/timetable-help.test.js), so read it whether shown or not
  t.ok(/Nothing added yet/.test(await text()) && /does not stop anyone booking/.test(intro) && /Grandma Jane does/.test(intro), `${label}: the sheet starts empty and says it never stops anyone booking`);
  t.ok(!(await text()).includes('\u2014'), `${label}: no em dash on the sheet`);

  // ---------- the grid and its settings
  t.ok((await p.$$eval('.sheet .ttg-head', e => e.map(x => x.innerText))).join() === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun', `${label}: seven day columns, Monday first`);
  await wait(400);
  t.ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains('ttg-add')), `${label}: when it opens, focus is on the Add something button and not in a time box (which would open a time picker on an iPad)`);
  t.ok(await bar() === '08:00,18:00,15', `${label}: the grid starts at 08:00, ends at 18:00 with 15 minute slots: ${await bar()}`);
  t.ok((await p.$$eval('.ttg-bar select option', e => e.map(x => x.value))).join() === '10,15,30,60', `${label}: the slot length can be 10, 15, 30 or 60 minutes`);
  let rowTimes = await times();
  t.ok(rowTimes.length === 40 && rowTimes[0] === '08:00' && rowTimes[39] === '17:45', `${label}: a row for each 15 minutes from the start to the end (${rowTimes.length}, ${rowTimes[0]} to ${rowTimes[rowTimes.length - 1]})`);
  t.ok(await p.locator('.ttg-cell').count() === 280, `${label}: and a cell for each of them on each of the seven days`);
  await wait(500);   // the sheet slides in, and is a little smaller until it has
  const cellBox = await p.locator('.ttg-cell').first().boundingBox();
  t.ok(cellBox.height >= 44 && cellBox.width >= 44, `${label}: a cell is big enough to hit (${cellBox.width} x ${cellBox.height})`);
  await p.selectOption('.ttg-bar select', '30');
  t.ok((await times()).length === 20, `${label}: 30 minute slots give 20 rows`);
  await p.selectOption('.ttg-bar select', '10');
  t.ok((await times()).length === 60 && (await times())[1] === '08:10', `${label}: 10 minute slots give 60 rows`);
  await p.selectOption('.ttg-bar select', '60');
  t.ok((await times()).join() === '08:00,09:00,10:00,11:00,12:00,13:00,14:00,15:00,16:00,17:00', `${label}: 60 minute slots give an hour each`);
  await p.selectOption('.ttg-bar select', '15');
  await p.fill('.ttg-bar input >> nth=0', '09:00'); await p.fill('.ttg-bar input >> nth=1', '12:00');
  rowTimes = await times();
  t.ok(rowTimes.length === 12 && rowTimes[0] === '09:00' && rowTimes[11] === '11:45', `${label}: the first and last times set the rows (${rowTimes[0]} to ${rowTimes[rowTimes.length - 1]})`);
  t.ok(await p.evaluate(() => localStorage.getItem('vttg')) === '09:00|12:00|15', `${label}: the settings are kept on this device`);
  await p.fill('.ttg-bar input >> nth=1', '08:00');
  t.ok(await until(async () => /after the start/.test(await toastText(p)), 3000) && await bar() === '09:00,12:00,15', `${label}: an end before the start is refused and the grid is left as it was: ${await bar()}`);
  t.ok((await stored()).length === 0, `${label}: nothing was saved by changing the grid`);

  // ---------- a tap on an empty cell adds something at that time
  await p.click('.sheet .ttg-cell[data-cell="3-600"]'); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  const chips = p.locator('.sheet .tt-days .tt-chip');
  t.ok(await p.$eval('.sheet input[type=time] >> nth=0', e => e.value) === '10:00' && await p.$eval('.sheet input[type=time] >> nth=1', e => e.value) === '10:15', `${label}: the cell's time is the start and one slot later is the end`);
  const ticked = await Promise.all([0, 1, 2, 3, 4, 5, 6].map(n => chips.nth(n).locator('input').isChecked()));
  t.ok(ticked.join() === 'false,false,true,false,false,false,false', `${label}: the cell's day, Wednesday, is already ticked: ${ticked}`);
  t.ok(await until(() => p.evaluate(() => document.activeElement && document.activeElement.placeholder === 'e.g. Physiotherapy'), 2000), `${label}: focus starts in the name box`);
  t.ok(await chips.count() === 7 && (await chips.allInnerTexts()).join() === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun', `${label}: seven day buttons, Monday first`);
  const cb = await chips.first().boundingBox();
  t.ok(cb.height >= 44 && cb.width >= 44, `${label}: each is big enough to hit (${cb.width} x ${cb.height})`);
  await p.click('.sheet button:has-text("Back")'); await gridBack();
  t.ok((await stored()).length === 0 && await p.locator('.ttg-cell[data-cell="3-600"]').count() === 1, `${label}: Back from a new one saves nothing`);
  t.ok(await p.evaluate(() => document.activeElement && document.activeElement.dataset.cell === '3-600'), `${label}: and focus returns to the cell`);
  await p.click('.sheet .ttg-cell[data-cell="3-600"]'); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Physiotherapy');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => (await stored()).length === 1, 4000), `${label}: saving from a cell saves it`);
  const first = (await stored())[0];
  t.ok(first.title === 'Physiotherapy' && JSON.stringify(first.days) === '[3]' && first.start === '10:00' && first.end === '10:15', `${label}: on that day and time: ${JSON.stringify(first)}`);
  await gridBack();
  t.ok(await sheetCount(p) === 1, `${label}: still one sheet`);
  t.ok(await blocks(first.id) === 1 && await p.locator('.ttg-cell[data-cell="3-600"]').count() === 0, `${label}: it shows in the grid, and the cell under it is no longer a button`);
  const wedHead = await p.locator('.ttg-head').nth(2).boundingBox(), blkBox = await p.locator(`.ttg-block[data-id="${first.id}"]`).boundingBox();
  t.ok(blkBox.x >= wedHead.x - 1 && blkBox.x + blkBox.width <= wedHead.x + wedHead.width + 1, `${label}: in the Wednesday column`);
  t.ok(await p.evaluate(id => document.activeElement && document.activeElement.dataset.id === id, first.id), `${label}: and focus is on it`);
  t.ok(!/\bnull\b|undefined/.test(await text()) && !/Nothing added yet/.test(await text()), `${label}: no stray text, and the empty note has gone`);
  await wait(500);
  t.ok(await p.locator('section.day .tt-day').count() === 1, `${label}: the schedule behind the sheet shows it on its one day`);

  // ---------- a tap on something changes or removes it
  await p.click(`.sheet .ttg-block[data-id="${first.id}"]`); await p.waitForSelector('.sheet h3:has-text("Change this")');
  t.ok(await p.$eval('.sheet input[placeholder="e.g. Physiotherapy"]', e => e.value) === 'Physiotherapy' && await chips.nth(2).locator('input').isChecked() && !await chips.nth(1).locator('input').isChecked(), `${label}: editing starts from what is saved`);
  await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Physio with Sam');
  await p.fill('.sheet input[type=time] >> nth=1', '11:00');
  for (const n of [0, 1, 4]) await chips.nth(n).locator('input').check();
  t.ok(await chips.nth(0).evaluate(e => /\u2713/.test(getComputedStyle(e.querySelector('span'), '::before').content)) && !await chips.nth(3).evaluate(e => /\u2713/.test(getComputedStyle(e.querySelector('span'), '::before').content)), `${label}: a chosen day shows a tick as well as its colour`);
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => { const s = await stored(); return s.length === 1 && s[0].title === 'Physio with Sam' && s[0].days.join() === '1,2,3,5' && s[0].end === '11:00'; }, 4000), `${label}: a change replaces it, it does not add another`);
  await gridBack();
  t.ok(await blocks(first.id) === 4, `${label}: it now shows on four days`);
  const tall = await p.locator(`.ttg-block[data-id="${first.id}"]`).first().boundingBox();
  t.ok(Math.abs(tall.height - (4 * 44 - 2)) <= 1, `${label}: an hour is four 15 minute rows tall (${tall.height})`);

  // Back changes nothing
  await p.click(`.sheet .ttg-block[data-id="${first.id}"] >> nth=0`); await p.waitForSelector('.sheet h3:has-text("Change this")');
  await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Thrown away');
  await p.click('.sheet button:has-text("Back")'); await gridBack();
  t.ok((await stored())[0].title === 'Physio with Sam' && /Physio with Sam/.test(await text()), `${label}: Back leaves it as it was`);

  // Add something (no time chosen): the checks come before anything is sent
  await p.click('.sheet .ttg-add'); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  t.ok(await p.$eval('.sheet input[type=time] >> nth=0', e => e.value) === '' && !(await Promise.all([0, 1, 2, 3, 4, 5, 6].map(n => chips.nth(n).locator('input').isChecked()))).includes(true), `${label}: Add something starts with no time and no day`);
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => /Choose at least one day|fill/i.test(await toastText(p)) || await p.evaluate(() => !document.querySelector('.sheet form').checkValidity()), 3000), `${label}: an empty form is not sent`);
  await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Lunch');
  await p.fill('.sheet input[type=time] >> nth=0', '12:00'); await p.fill('.sheet input[type=time] >> nth=1', '13:00');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => /at least one day/.test(await toastText(p)), 3000), `${label}: with no day chosen it says so: "${await toastText(p)}"`);
  for (const n of [0, 1, 2, 3, 4, 5, 6]) await chips.nth(n).locator('input').check();
  await p.fill('.sheet input[type=time] >> nth=1', '11:00');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => /after the start/.test(await toastText(p)), 3000), `${label}: an end before the start is refused: "${await toastText(p)}"`);
  t.ok((await stored()).length === 1, `${label}: and nothing was saved`);
  await p.fill('.sheet input[type=time] >> nth=1', '13:00');
  await p.keyboard.press('Enter');
  t.ok(await until(async () => (await stored()).length === 2, 4000), `${label}: Enter in the form saves it`);
  await gridBack();
  const lunch = (await stored()).find(x => x.title === 'Lunch');
  t.ok(await bar() === '09:00,13:00,15' && (await times()).pop() === '12:45', `${label}: a thing past the end widens the grid so it stays in view: ${await bar()}`);
  t.ok(await blocks(lunch.id) === 7, `${label}: and shows on all seven days`);

  // two things at the same time sit side by side
  await p.click('.sheet .ttg-add'); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Quiet time');
  await chips.nth(2).locator('input').check();
  await p.fill('.sheet input[type=time] >> nth=0', '12:30'); await p.fill('.sheet input[type=time] >> nth=1', '13:00');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => (await stored()).length === 3, 4000), `${label}: an overlapping one can be added`);
  await gridBack();
  const quiet = (await stored()).find(x => x.title === 'Quiet time');
  const wed = await p.locator('.ttg-head').nth(2).boundingBox();
  const a = await p.locator(`.ttg-block[data-id="${lunch.id}"]`).nth(2).boundingBox(), b = await p.locator(`.ttg-block[data-id="${quiet.id}"]`).boundingBox();
  t.ok(a.width < wed.width * 0.7 && b.width < wed.width * 0.7 && Math.abs(a.x - b.x) > 10 && a.x >= wed.x - 1 && b.x + b.width <= wed.x + wed.width + 1, `${label}: they share the column (${Math.round(a.width)} and ${Math.round(b.width)} of ${Math.round(wed.width)})`);
  t.ok(await p.locator(`.ttg-block[data-id="${lunch.id}"]`).first().evaluate(e => e.getBoundingClientRect().width) > wed.width * 0.9, `${label}: a day with nothing overlapping uses the whole column`);

  // remove, with a second press
  await p.locator('.sheet .ttg-block', { hasText: 'Quiet time' }).click(); await p.waitForSelector('.sheet h3:has-text("Change this")');
  await p.click('.sheet button:has-text("Remove…")'); await p.waitForSelector('.sheet h3:has-text("Remove this?")');
  t.ok((await stored()).length === 3, `${label}: asking to remove does not remove it yet`);
  t.ok(/Visitors will no longer see it/.test(await text()) && /Bookings are not affected/.test(await text()), `${label}: it says what will happen`);
  t.ok(await p.evaluate(() => document.activeElement && /Keep it/.test(document.activeElement.innerText)), `${label}: the safe choice has focus`);
  await p.click('.sheet button:has-text("Keep it")'); await p.waitForSelector('.sheet h3:has-text("Change this")');
  t.ok((await stored()).length === 3, `${label}: Keep it goes back and keeps it`);
  await p.click('.sheet button:has-text("Remove…")'); await p.waitForSelector('.sheet h3:has-text("Remove this?")');
  await p.click('.sheet button.danger:has-text("Remove")');
  t.ok(await until(async () => (await stored()).length === 2, 4000), `${label}: Remove removes it`);
  await gridBack();
  t.ok(await blocks(quiet.id) === 0, `${label}: and it leaves the grid`);
  // and Lunch, so what is left is the one the visitor check below expects
  await p.locator('.sheet .ttg-block', { hasText: 'Lunch' }).first().click(); await p.waitForSelector('.sheet h3:has-text("Change this")');
  await p.click('.sheet button:has-text("Remove…")'); await p.waitForSelector('.sheet h3:has-text("Remove this?")');
  await p.click('.sheet button.danger:has-text("Remove")');
  t.ok(await until(async () => (await stored()).length === 1, 4000), `${label}: so does Lunch, on all its days at once`);
  await gridBack();

  // the headings stay in view as the grid scrolls, and where it was scrolled to is kept while a form is open
  const wrap = p.locator('.ttg-wrap');
  await wrap.evaluate(e => { e.scrollTop = 120; });
  const wb = await wrap.boundingBox(), hb = await p.locator('.ttg-head').first().boundingBox();
  t.ok(hb.y >= wb.y - 1 && hb.y <= wb.y + 3, `${label}: the day names stay at the top as it scrolls`);
  const pinned = await p.evaluate(() => {
    const sh = document.querySelector('.sheet'), w = document.querySelector('.ttg-wrap'), s = sh.getBoundingClientRect(), a = document.querySelector('.ttg-add').getBoundingClientRect(), c = document.querySelector('.ttg-close').getBoundingClientRect();
    return { sheetScrolls: sh.scrollHeight > sh.clientHeight + 1, gridScrolls: w.scrollHeight > w.clientHeight + 1, inTopRight: a.top >= s.top && a.top < s.top + 60 && c.top < s.top + 60 && c.right > s.right - 60 && c.left > a.left && a.right <= c.left + 1, size: Math.min(a.width, a.height, c.width, c.height), y: Math.round(a.top) };
  });
  t.ok(pinned.gridScrolls && !pinned.sheetScrolls && pinned.inTopRight && pinned.size >= 44, `${label}: only the grid scrolls, and Add something and Close are round icon buttons at the top right, with Close right most (${JSON.stringify(pinned)})`);
  t.ok(await p.locator('.sheet .ttg-add').getAttribute('aria-label') === 'Add something' && await p.locator('.sheet .ttg-close').getAttribute('aria-label') === 'Close' && await p.locator('.ttg-main > .actions').count() === 0, `${label}: each has a name for a screen reader, and there are no buttons at the foot any more`);
  await wrap.evaluate(e => { e.scrollTop = 0; });
  const yNow = await p.evaluate(() => Math.round(document.querySelector('.ttg-add').getBoundingClientRect().top));
  t.ok(Math.abs(yNow - pinned.y) <= 1, `${label}: and they do not move as the grid scrolls (${pinned.y} then ${yNow})`);
  await wrap.evaluate(e => { e.scrollTop = 120; });
  await p.evaluate(() => document.querySelector('.ttg-cell[data-cell="1-660"]').click()); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  await p.click('.sheet button:has-text("Back")'); await gridBack();
  t.ok(Math.abs(await wrap.evaluate(e => e.scrollTop) - 120) <= 2, `${label}: coming back from a form does not jump the grid`);

  // keyboard only: a cell is a button, Enter adds at its time
  await p.focus('.sheet .ttg-cell[data-cell="1-540"]');
  await p.keyboard.press('Enter'); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  t.ok(await p.$eval('.sheet input[type=time] >> nth=0', e => e.value) === '09:00' && await chips.nth(0).locator('input').isChecked(), `${label}: Enter on a cell adds at that day and time`);
  await p.focus('.sheet .tt-chip >> nth=5 >> input');
  await p.keyboard.press('Space');
  t.ok(await chips.nth(5).locator('input').isChecked(), `${label}: a day can be chosen from the keyboard`);
  t.ok(await p.evaluate(() => { const i = document.activeElement; return getComputedStyle(i.closest('.tt-chip')).outlineStyle !== 'none'; }), `${label}: and you can see which one has focus`);
  await p.keyboard.press('Escape'); await wait(600);
  t.ok(await sheetCount(p) === 0, `${label}: Escape closes the sheet`);
  t.ok((await stored()).length === 1, `${label}: and nothing half-typed was saved`);

  // the grid settings come back next time
  await p.click('.actions .btn:has-text("Timetable")'); await p.waitForSelector('.sheet h3:text-is("Timetable")');
  t.ok(await bar() === '09:00,12:00,15', `${label}: the grid settings are remembered (the wider end for Lunch was only for as long as it was there): ${await bar()}`);
  t.ok(!(await text()).includes('\u2014') && !/ -- /.test(await text()), `${label}: no em dash on the grid either`);
  await p.keyboard.press('Escape'); await wait(600);

  t.ok(p.errs.length === 0, `${label}: no page errors for the admin ${p.errs.join(' | ')}`);
  await p.ctx.close();

  // wide screen: the sheet is wide enough that the grid needs no sideways scroll
  const aw = await openAs(browser, S, null, { path: '/admin', viewport: { width: 1180, height: 820 }, scale: 1 });
  await aw.fill('input[placeholder="Admin password"]', 'test-admin'); await aw.keyboard.press('Enter'); await wait(1200);
  await aw.click('.actions .btn:has-text("Timetable")'); await aw.waitForSelector('.sheet h3:text-is("Timetable")'); await wait(400);
  const sw = await aw.$eval('.sheet', e => e.getBoundingClientRect().width), fits = await aw.$eval('.ttg-wrap', e => e.scrollWidth <= e.clientWidth + 1);
  t.ok(sw > 900 && fits, `${label}: on a wide screen the sheet is wide (${Math.round(sw)}px) and the grid fits across`);
  await aw.ctx.close();

  // the visitor sees what the admin made
  const v2 = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1 });
  await v2.waitForSelector('section.day');
  t.ok((await v2.$$eval('section.day .tt-day', e => e.length)) === 4 && /Physio with Sam/.test(await v2.$eval('.tt-day', e => e.innerText)), `${label}: a visitor now sees it on its four days`);
  await v2.ctx.close();
  await clear();
}

(async () => {
  const t = suite('Timetable UI');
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
