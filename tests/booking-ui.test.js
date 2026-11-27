'use strict';
// The Book a visit tab in a real browser: going back to an earlier week with "Earlier", that a past slot cannot be
// booked, and that a picture can still be added to a visit that has already happened, straight from the week view.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { suite, startApp, wait, until, launch, openAs } = require('./helpers');

// A 1x1 PNG, small enough for resizeImage to handle without a real image library in the test.
const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUAAScy0lUAAAAASUVORK5CYII=', 'base64');

async function run(t, S, browser, label) {
  const visitorKey = 'c'.repeat(20);
  // A booking last week, under this browser's own device key, as if it had been booked and visited already.
  const now = new Date();
  const d = new Date(now); d.setDate(d.getDate() - 7);
  const pastDate = d.toISOString().slice(0, 10);
  await S.patchDb(data => {
    data.bookings.push({ id: 'pastvisit-ui', key: visitorKey, name: 'Jo', partySize: 1, date: pastDate, start: '10:00', createdAt: new Date().toISOString(), photos: [] });
  });

  const page = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1 });
  // set this browser's device key to match the past booking above, then reload so the app picks it up
  await page.evaluate(k => localStorage.setItem('vkey', k), visitorKey);
  await page.reload();
  await wait(900);

  const earlier = () => page.$('button:has-text("Earlier")');
  const weekRange = () => page.$eval('.nav b', e => e.textContent);

  t.ok(await earlier(), `${label}: the Earlier button is shown on the Book tab`);
  t.ok(!(await page.$eval('button:has-text("Earlier")', e => e.disabled)), `${label}: and it is not greyed out, even though this is the first week shown`);
  const thisWeek = await weekRange();
  await page.click('button:has-text("Earlier")'); await wait(500);
  const lastWeek = await weekRange();
  t.ok(lastWeek !== thisWeek, `${label}: tapping it moves to an earlier week (${thisWeek} -> ${lastWeek})`);

  // the past slot for our own visit shows as "mine" and past, but not bookable, and can still be tapped to add a picture
  await until(() => page.$('.slot.past.mine-slot'), 4000);
  const pastSlot = await page.$('.slot.past.mine-slot');
  t.ok(pastSlot, `${label}: the slot for the past visit is shown, marked as both past and mine`);
  t.ok(!(await pastSlot.evaluate(e => e.disabled)), `${label}: and it can still be opened (to see/add pictures), unlike a slot nobody owns`);
  await pastSlot.$eval('time', e => e.click()); await wait(400);
  t.ok(await page.$('h3:has-text("Past visit")'), `${label}: opening it shows the "Past visit" sheet, not a booking form`);
  t.ok(!(await page.$('button:has-text("Cancel this visit")')), `${label}: with no option to cancel a visit that has already happened`);

  const file = path.join(os.tmpdir(), `vb-test-pic-${Date.now()}.png`);
  fs.writeFileSync(file, PNG_1x1);
  try {
    await page.setInputFiles('.pic-add input[type=file]:not([capture])', file);
    await until(() => page.$('.pics .pic img'), 6000);
    t.ok(await page.$('.pics .pic img'), `${label}: a picture can be added to the past visit from the week view`);
  } finally { fs.rmSync(file, { force: true }); }
  await page.click('button:has-text("Done")');

  // a slot further back than the visit still shows as past, read-only, with no picture control (nobody booked it)
  await page.click('button:has-text("Earlier")'); await wait(500);
  const freePastSlot = await page.$('.slot.past:not(.mine-slot)');
  if (freePastSlot) t.ok(await freePastSlot.evaluate(e => e.disabled), `${label}: a past slot that was never booked by this visitor stays unclickable`);

  // back to the week that starts today, from an earlier week and from a later one
  t.ok(await page.$('.nav-today button') && /Back to today/.test(await page.$eval('.nav-today button', e => e.innerText)) && (await weekRange()) !== thisWeek, `${label}: two weeks back, there is a Back to today button`);
  t.ok(/←/.test(await page.$eval('.nav-today button', e => e.innerText)) === false, `${label}: pointing the way to today, which is later (no left arrow)`);
  await page.click('.nav-today button'); await wait(600);
  t.ok((await weekRange()) === thisWeek && await page.$('.nav-today') === null, `${label}: it goes back to the week that starts today, and the button goes away (${await weekRange()})`);
  await page.click('button:has-text("Later")'); await wait(500);
  t.ok((await weekRange()) !== thisWeek && /←/.test(await page.$eval('.nav-today button', e => e.innerText)), `${label}: a week ahead, it shows too, pointing back`);
  const bb = await page.$eval('.nav-today button', e => e.getBoundingClientRect().height);
  t.ok(bb >= 44, `${label}: and it is big enough to hit (${bb}px)`);
  await page.click('.nav-today button'); await wait(600);
  t.ok((await weekRange()) === thisWeek, `${label}: and takes you back from there too`);

  // the Overview (grid) layout has its own Earlier button, also usable for a non-admin
  await page.evaluate(() => [...document.querySelectorAll('.seg button')].find(b => b.textContent.includes('Overview')).click()); await wait(500);
  t.ok(!(await page.$eval('button:has-text("Earlier")', e => e.disabled)), `${label}: the Overview's Earlier button is not greyed out either`);
  const calRange = await page.$eval('.nav b', e => e.textContent);
  await page.click('button:has-text("Earlier")'); await wait(500);
  t.ok((await page.$eval('.nav b', e => e.textContent)) !== calRange, `${label}: and it moves the calendar back a month too`);

  t.ok(page.errs.length === 0, `${label}: no page errors ${page.errs.join(' | ')}`);
  await page.ctx.close();
}

// Admin → Schedule: the top of the tab (the Schedule settings / Calendar feed buttons, the hint, and the date nav)
// stays in view, and only the days (with their slots) scroll beneath it as one area, regardless of exactly where
// the pointer is over that area, rather than the whole page scrolling. The public booking page is unaffected.
async function runAdminSchedule(t, S, browser, label) {
  const today = new Date().toISOString().slice(0, 10);
  await S.patchDb(d => {
    for (let h = 8; h < 22; h++) d.bookings.push({ id: 'admsched-' + h, key: 'guest-adm-' + h, name: 'Visitor ' + h, partySize: 1, date: today, start: `${String(h).padStart(2, '0')}:00`, contact: '07700 900' + (100 + h), createdAt: new Date().toISOString() });
  });
  const p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 800 }, scale: 1 });
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  await p.waitForSelector('.sched-days');
  const info = await p.$eval('.sched-days', e => ({ scroll: e.scrollHeight, client: e.clientHeight }));
  t.ok(info.scroll > info.client, `${label}: a day with many slots makes the whole days area scroll rather than stretching the page (${info.scroll}px of content in a ${info.client}px box)`);
  t.ok(await p.locator('.slot', { hasText: 'Visitor 8' }).first().isVisible(), `${label}: the first slot is visible without having to scroll`);

  const navBottom = () => p.$eval('.nav', e => e.getBoundingClientRect().bottom);
  const actionsTop = () => p.$eval('.actions', e => e.getBoundingClientRect().top);
  const before = { nav: await navBottom(), actions: await actionsTop() };
  // scroll from the middle of the days area itself, not some narrow strip, since that is the real-world gesture
  const box = await p.$eval('.sched-days', e => e.getBoundingClientRect());
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.wheel(0, 400); await wait(300);
  const scrollTop = await p.$eval('.sched-days', e => e.scrollTop);
  t.ok(scrollTop > 0, `${label}: scrolling over the days area moves its contents`);
  t.ok(await navBottom() === before.nav && await actionsTop() === before.actions, `${label}: and the buttons above (Schedule settings, Calendar feed) and the date nav stay exactly where they were`);
  t.ok(await p.$eval('.view', e => e.scrollHeight <= e.clientHeight + 2), `${label}: the page itself never needed to scroll; the days area did that internally`);
  // back to today, in the admin's list: the date nav stays put and so does the page
  const adminRange = await p.$eval('.nav b', e => e.textContent);
  t.ok(await p.$('.nav-today') === null, `${label}: on the week that starts today there is no Back to today button`);
  await p.click('.nav button:has-text("Later")'); await wait(500);
  t.ok((await p.$eval('.nav b', e => e.textContent)) !== adminRange && await p.$('.sched-panel > .nav-today button') !== null, `${label}: a week ahead, the admin's list has it`);
  t.ok(await p.$eval('.view', e => e.scrollHeight <= e.clientHeight + 2), `${label}: and the page still does not need to scroll`);
  await p.click('.nav-today button'); await wait(600);
  t.ok((await p.$eval('.nav b', e => e.textContent)) === adminRange && await p.$('.nav-today') === null, `${label}: it brings the admin back to the week that starts today`);
  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();

  const q = await openAs(browser, S, null, { path: '/', viewport: { width: 430, height: 900 }, scale: 1 });
  await q.waitForSelector('.day .slot');
  t.ok(await q.$('.sched-panel') === null, `${label}: the public booking page keeps its days and slots as before, with no inner scroll box (that is Admin → Schedule only)`);
  t.ok(q.errs.length === 0, `${label}: no page errors on the public page ${q.errs.join(' | ')}`);
  await q.ctx.close();
}

(async () => {
  const t = suite('Booking UI');
  const S = await startApp();
  const browsers = [];
  try {
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, wk, 'WebKit'); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }

    await runAdminSchedule(t, S, chrome, 'Chrome');
    try { await runAdminSchedule(t, S, browsers[1], 'WebKit'); } catch (e) { t.ok(false, 'WebKit admin schedule run failed: ' + e.message); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
