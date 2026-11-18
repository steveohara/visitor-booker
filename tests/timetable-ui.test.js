'use strict';
// The weekly timetable in a real browser: what a visitor sees under each day, that it is only information (the slots still book), and the
// admin's Timetable sheet (add, change, remove, the checks, keyboard use). Chrome, and WebKit (the engine behind iPad Safari).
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
  t.ok(/Nothing added yet/.test(await text()) && /does not stop anyone booking/.test(await text()) && /Grandma Jane does/.test(await text()), `${label}: the sheet starts empty and says it never stops anyone booking`);
  t.ok(!(await text()).includes('\u2014'), `${label}: no em dash on the sheet`);

  // add
  await p.click('.sheet button:has-text("Add something")'); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  t.ok(await until(() => p.evaluate(() => document.activeElement && document.activeElement.placeholder === 'e.g. Physiotherapy'), 2000), `${label}: focus starts in the name box`);
  const chips = p.locator('.sheet .tt-chip');
  t.ok(await chips.count() === 7 && (await chips.allInnerTexts()).join() === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun', `${label}: seven day buttons, Monday first`);
  const cb = await chips.first().boundingBox();
  t.ok(cb.height >= 44 && cb.width >= 44, `${label}: each is big enough to hit (${cb.width} x ${cb.height})`);
  // checks come before anything is sent
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => /Choose at least one day|fill/i.test(await toastText(p)) || await p.evaluate(() => !document.querySelector('.sheet form').checkValidity()), 3000), `${label}: an empty form is not sent`);
  t.ok((await stored()).length === 0, `${label}: and nothing was saved`);
  await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Physiotherapy');
  await p.fill('.sheet input[type=time] >> nth=0', '10:00'); await p.fill('.sheet input[type=time] >> nth=1', '11:00');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => /at least one day/.test(await toastText(p)), 3000), `${label}: with no day chosen it says so: "${await toastText(p)}"`);
  t.ok((await stored()).length === 0, `${label}: and nothing was saved`);
  await chips.nth(0).locator('input').check(); await chips.nth(2).locator('input').check(); await chips.nth(4).locator('input').check();
  t.ok(await chips.nth(0).evaluate(e => /\u2713/.test(getComputedStyle(e.querySelector('span'), '::before').content)) && !await chips.nth(1).evaluate(e => /\u2713/.test(getComputedStyle(e.querySelector('span'), '::before').content)), `${label}: a chosen day shows a tick as well as its colour`);
  await p.fill('.sheet input[type=time] >> nth=1', '09:00');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => /after the start/.test(await toastText(p)), 3000), `${label}: an end before the start is refused: "${await toastText(p)}"`);
  t.ok((await stored()).length === 0, `${label}: and nothing was saved`);
  await p.fill('.sheet input[type=time] >> nth=1', '11:00');
  await p.fill('.sheet input[placeholder="e.g. Gym, ground floor"]', 'Gym, ground floor');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => (await stored()).length === 1, 4000), `${label}: a good one is saved`);
  const one = (await stored())[0];
  t.ok(one.title === 'Physiotherapy' && JSON.stringify(one.days) === '[1,3,5]' && one.start === '10:00' && one.end === '11:00' && one.note === 'Gym, ground floor', `${label}: with what was typed: ${JSON.stringify(one)}`);
  t.ok(await p.waitForSelector('.sheet h3:text-is("Timetable")', { timeout: 3000 }).then(() => true, () => false) && /Physiotherapy/.test(await text()) && /Mon, Wed, Fri · 10:00–11:00/.test(await text()), `${label}: back on the list, which shows it: ${(await text()).replace(/\s+/g, ' ').slice(0, 120)}`);
  t.ok(await sheetCount(p) === 1, `${label}: still one sheet`);
  await wait(500);
  t.ok(await p.locator('section.day .tt-day').count() === 3, `${label}: the schedule behind the sheet shows it on its three days`);

  // change
  await p.click('.sheet .tt-item'); await p.waitForSelector('.sheet h3:has-text("Change this")');
  t.ok(await p.$eval('.sheet input[placeholder="e.g. Physiotherapy"]', e => e.value) === 'Physiotherapy' && await chips.nth(2).locator('input').isChecked() && !await chips.nth(1).locator('input').isChecked(), `${label}: editing starts from what is saved`);
  await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Physio with Sam');
  await chips.nth(1).locator('input').check();
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => { const s = await stored(); return s.length === 1 && s[0].title === 'Physio with Sam' && s[0].days.join() === '1,2,3,5'; }, 4000), `${label}: a change replaces it, it does not add another`);
  await p.waitForSelector('.sheet h3:text-is("Timetable")');

  // Back changes nothing
  await p.click('.sheet .tt-item'); await p.waitForSelector('.sheet h3:has-text("Change this")');
  await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Thrown away');
  await p.click('.sheet button:has-text("Back")'); await p.waitForSelector('.sheet h3:text-is("Timetable")');
  t.ok((await stored())[0].title === 'Physio with Sam' && /Physio with Sam/.test(await text()), `${label}: Back leaves it as it was`);

  // add a second, to see the order
  await p.click('.sheet button:has-text("Add something")'); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  await p.fill('.sheet input[placeholder="e.g. Physiotherapy"]', 'Lunch');
  for (const n of [0, 1, 2, 3, 4, 5, 6]) await chips.nth(n).locator('input').check();
  await p.fill('.sheet input[type=time] >> nth=0', '12:00'); await p.fill('.sheet input[type=time] >> nth=1', '13:00');
  await p.keyboard.press('Enter');
  t.ok(await until(async () => (await stored()).length === 2, 4000), `${label}: Enter in the form saves it`);
  await p.waitForSelector('.sheet h3:text-is("Timetable")');
  t.ok(/Every day · 12:00–13:00/.test(await text()), `${label}: seven days are shown as Every day`);

  // remove, with a second press
  await p.locator('.sheet .tt-item', { hasText: 'Lunch' }).click(); await p.waitForSelector('.sheet h3:has-text("Change this")');
  await p.click('.sheet button:has-text("Remove…")'); await p.waitForSelector('.sheet h3:has-text("Remove this?")');
  t.ok((await stored()).length === 2, `${label}: asking to remove does not remove it yet`);
  t.ok(/Visitors will no longer see it/.test(await text()) && /Bookings are not affected/.test(await text()), `${label}: it says what will happen`);
  t.ok(await p.evaluate(() => document.activeElement && /Keep it/.test(document.activeElement.innerText)), `${label}: the safe choice has focus`);
  await p.click('.sheet button:has-text("Keep it")'); await p.waitForSelector('.sheet h3:has-text("Change this")');
  t.ok((await stored()).length === 2, `${label}: Keep it goes back and keeps it`);
  await p.click('.sheet button:has-text("Remove…")'); await p.waitForSelector('.sheet h3:has-text("Remove this?")');
  await p.click('.sheet button.danger:has-text("Remove")');
  t.ok(await until(async () => (await stored()).length === 1, 4000), `${label}: Remove removes it`);
  await p.waitForSelector('.sheet h3:text-is("Timetable")');
  t.ok(!/Lunch/.test(await text()), `${label}: and it leaves the list`);

  // a picture for the Help, while there is something to show
  await p.screenshot({ path: `/tmp/vb-tt-${label}-admin.png` });

  // keyboard only: open, tab to a day, press space
  await p.click('.sheet button:has-text("Add something")'); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  await p.focus('.sheet .tt-chip >> nth=5 >> input');
  await p.keyboard.press('Space');
  t.ok(await chips.nth(5).locator('input').isChecked(), `${label}: a day can be chosen from the keyboard`);
  t.ok(await p.evaluate(() => { const i = document.activeElement; return getComputedStyle(i.closest('.tt-chip')).outlineStyle !== 'none'; }), `${label}: and you can see which one has focus`);
  await p.keyboard.press('Escape'); await wait(600);
  t.ok(await sheetCount(p) === 0, `${label}: Escape closes the sheet`);
  t.ok((await stored()).length === 1, `${label}: and nothing half-typed was saved`);

  t.ok(p.errs.length === 0, `${label}: no page errors for the admin ${p.errs.join(' | ')}`);
  await p.ctx.close();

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
