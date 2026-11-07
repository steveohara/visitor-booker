'use strict';
// Takes the Help screenshots for the admin Schedule tab and its slot sheet:
//   admin-schedule, admin-slot-detail, admin-slot-message
//   node tests/screenshots/schedule.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/schedule.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app. The text goes to a stand-in for Vonage, never a real phone.
const fs = require('fs');
const path = require('path');
const { ROOT, stubServer, startApp, call, makeUsers, asUser, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const sheetShot = async (page, name) => {
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.locator('.sheet').last().screenshot({ path: path.join(OUT, name + '.png') }); console.log('shot', name);
};
const soon = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

(async () => {
  const vonage = await stubServer(() => ({ body: { messages: [{ status: '0' }] } }));
  const S = await startApp({ accounts: true, env: { VONAGE_API_KEY: 'demo-key-1234', VONAGE_API_SECRET: 'demo-secret-5678', VONAGE_SMS_URL: vonage.base + '/sms/json', VONAGE_SMS_FROM: 'VisitBooker', MAIL_FROM: 'Visit Margaret <visits@example.org>', MASTER_ACCOUNT: 'sam@example.com' } });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital", notice: 'Please use the hand gel on the way in.' } }, { ...S.adminHeaders, ...asUser(users.sam) });
    // Three made-up visits: one with a phone the visitor opted in to being texted on and an email, one with only a
    // landline, and a third with nothing but a name, so the schedule picture shows a realistic mix.
    await S.patchDb(d => {
      d.bookings.push(
        { id: 'sv1', key: 'guest-shot-1', name: 'Pat Gentle', partySize: 2, contact: '07700 900777', email: 'pat@example.com', smsPhone: '+447700900777', note: 'Bringing a get-well card', date: soon(1), start: '15:00', createdAt: new Date().toISOString() },
        { id: 'sv2', key: 'guest-shot-2', name: 'Robin Shaw', partySize: 1, contact: '01632 960000', email: 'robin@example.com', date: soon(1), start: '16:00', createdAt: new Date().toISOString() },
        { id: 'sv3', key: 'guest-shot-3', name: 'Alex Moreno', partySize: 1, date: soon(2), start: '15:00', createdAt: new Date().toISOString() });
    });
    const p = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 2 });
    await p.waitForSelector('.slot'); await wait(800);

    await p.setViewportSize({ width: 430, height: 1800 }); await wait(400);
    await p.screenshot({ path: path.join(OUT, 'admin-schedule.png'), clip: { x: 0, y: 0, width: 430, height: 1800 } }); console.log('shot admin-schedule');
    await p.setViewportSize({ width: 430, height: 900 }); await wait(300);

    // the slot sheet: a visitor's phone and email, each with a button to message them directly
    await p.locator('.slot', { hasText: 'Pat Gentle' }).click();
    await p.waitForSelector('.sheet h3'); await wait(500);
    await sheetShot(p, 'admin-slot-detail');

    await p.locator('.sheet .um-btn[aria-label="Email Pat Gentle"]').click();
    await p.waitForSelector('.sheet h3:has-text("Email Pat Gentle")'); await wait(400);
    await p.fill('.sheet input[aria-label=Subject]', 'Visit confirmed');
    await p.fill('.sheet textarea', "Hello, your visit to Margaret tomorrow at 3pm is confirmed. See you then.");
    await sheetShot(p, 'admin-slot-message');
    await p.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); vonage.close(); }
})();
