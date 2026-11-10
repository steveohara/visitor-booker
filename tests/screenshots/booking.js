'use strict';
// Takes the Help screenshots for the public Book tab: week-list-view, week-overview
//   node tests/screenshots/booking.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/booking.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app, booked as a guest (no account), the same way a visitor would.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const soon = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const visitorKey = 'd'.repeat(20);   // this script's own made-up visitor, so one booking can show as "Yours"

(async () => {
  const S = await startApp();
  const browser = await launch('chrome');
  try {
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital", notice: 'Please use the hand gel on the way in.' } }, S.adminHeaders);
    // a mix of other people's bookings (some full days, some with just one), a day the ward has closed to visitors,
    // and one booking under this script's own key so it shows as "Yours"
    await S.patchDb(d => {
      d.bookings.push(
        { id: 'shot-1', key: 'guest-shot-priya', name: 'Priya Nair', partySize: 2, date: soon(1), start: '15:00', createdAt: new Date().toISOString() },
        { id: 'shot-2', key: 'guest-shot-tom', name: 'Tom Becker', partySize: 1, date: soon(1), start: '17:00', createdAt: new Date().toISOString() },
        { id: 'shot-3', key: 'guest-shot-jean', name: 'Aunt Jean', partySize: 1, date: soon(2), start: '15:00', createdAt: new Date().toISOString() },
        { id: 'shot-4', key: 'guest-shot-dev', name: 'Dev Shah', partySize: 1, date: soon(2), start: '17:00', createdAt: new Date().toISOString() },
        { id: 'shot-5', key: visitorKey, name: 'You', partySize: 2, date: soon(2), start: '18:00', createdAt: new Date().toISOString(), photos: [] },
        { id: 'shot-6', key: 'guest-shot-robin', name: 'Robin Shaw', partySize: 1, date: soon(5), start: '15:00', createdAt: new Date().toISOString() },
        { id: 'shot-7', key: 'guest-shot-alex', name: 'Alex Moreno', partySize: 1, date: soon(5), start: '16:00', createdAt: new Date().toISOString() },
        { id: 'shot-8', key: 'guest-shot-sam', name: 'Sam Okafor', partySize: 1, date: soon(9), start: '15:00', createdAt: new Date().toISOString() });
    });
    await call(S, '/api/admin/block', { date: soon(6), reason: 'Ward deep clean' }, S.adminHeaders);

    const p = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 2 });
    await p.evaluate(k => localStorage.setItem('vkey', k), visitorKey);
    await p.reload(); await wait(800);
    await p.waitForSelector('.day .slot');
    await p.screenshot({ path: path.join(OUT, 'week-list-view.png') }); console.log('shot week-list-view');

    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(b => b.textContent.includes('Overview')).click());
    await p.waitForSelector('.cal-day'); await wait(500);
    await p.screenshot({ path: path.join(OUT, 'week-overview.png') }); console.log('shot week-overview');
    await p.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
})();
