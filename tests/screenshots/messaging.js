'use strict';
// Takes the Help screenshots for the admin's Schedule Settings and Board details sheets and the "Check email and text settings" sheet:
//   admin-settings, admin-board-details, admin-check-messages, admin-check-messages-problem, admin-users, admin-message-user, admin-make-admin
//   node tests/screenshots/messaging.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/messaging.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app. The email goes to a stand-in for Resend and the text to a stand-in for Vonage.
const fs = require('fs');
const path = require('path');
const { ROOT, stubServer, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const sheetShot = async (page, name) => {
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.locator('.sheet').last().screenshot({ path: path.join(OUT, name + '.png') }); console.log('shot', name);
};

(async () => {
  const vonage = await stubServer(() => ({ body: { messages: [{ status: '0' }] } }));
  const S = await startApp({ accounts: true, env: { VONAGE_API_KEY: 'demo-key-1234', VONAGE_API_SECRET: 'demo-secret-5678', VONAGE_SMS_URL: vonage.base + '/sms/json', VONAGE_SMS_FROM: 'VisitBooker', MAIL_FROM: 'Visit Margaret <visits@example.org>', MASTER_ACCOUNT: 'sam@example.com' } });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker', dev: 'Dev Shah' });
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital", notice: 'Please use the hand gel on the way in.' } }, { ...S.adminHeaders, ...asUser(users.sam) });
    // Sam is the master admin (MASTER_ACCOUNT), so the admin section opens with no password; Priya is made an admin too, for the Users picture
    await call(S, '/api/admin/users/admin', { id: users.priya.id, admin: true }, asUser(users.sam));
    const p = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 2 });
    await p.waitForSelector('button:has-text("Schedule settings")'); await wait(800);
    await p.click('button:has-text("Schedule settings")'); await p.waitForSelector('.sheet h3:has-text("Schedule Settings")'); await wait(500);

    await p.setViewportSize({ width: 430, height: 2600 }); await wait(500);
    await sheetShot(p, 'admin-settings');
    await p.keyboard.press('Escape'); await wait(700);
    // the board's name, the person visited, the place and the notice are in Admin -> Board
    await p.click('.seg button:has-text("Board")'); await p.waitForSelector('button:has-text("Edit board details")'); await wait(600);
    await p.click('button:has-text("Edit board details")'); await p.waitForSelector('.sheet h3:has-text("Board details")'); await wait(500);
    await sheetShot(p, 'admin-board-details');
    await p.keyboard.press('Escape'); await wait(700);
    await p.setViewportSize({ width: 430, height: 1300 }); await wait(500);

    await p.click('button:has-text("Check email and text settings")'); await p.waitForSelector('.sheet h3:has-text("Check email and text settings")'); await wait(500);
    await p.fill('.ms-sec input[type=email]', 'priya@example.com');
    await p.click('button:has-text("Send test email")');
    await until(async () => /Sent to/.test(await p.$eval('.ms-sec:nth-of-type(1) .ms-result', e => e.innerText)));
    await p.fill('.ms-sec input[type=tel]', '07700 900123');
    await p.click('button:has-text("Send test text")');
    await until(async () => /Handed to/.test(await p.$eval('.ms-sec:nth-of-type(2) .ms-result', e => e.innerText)));
    await wait(500);
    await sheetShot(p, 'admin-check-messages');

    vonage.reply(() => ({ body: { messages: [{ status: '29', 'error-text': 'Non White-listed Destination - rejected' }] } }));
    await p.click('button:has-text("Send test text")');
    await until(async () => /Not sent/.test(await p.$eval('.ms-sec:nth-of-type(2) .ms-result', e => e.innerText)));
    await wait(500);
    await sheetShot(p, 'admin-check-messages-problem');
    await p.ctx.close();

    // the Users list: a small button beside the email address, and beside a mobile number, to write to that person
    await S.patchDb(d => {
      const key = e => d.users.find(u => u.email === e).key, soon = n => { const x = new Date(Date.now() + n * 864e5); return x.toISOString().slice(0, 10); };
      d.bookings.push({ id: 'b1', key: key('priya@example.com'), date: soon(3), start: '15:00', contact: '07700 900456', createdAt: new Date().toISOString() },
        { id: 'b2', key: key('tom@example.com'), date: soon(5), start: '16:00', contact: '07700 900789', createdAt: new Date().toISOString() },
        { id: 'b3', key: key('sam@example.com'), date: soon(6), start: '15:00', createdAt: new Date().toISOString() });
      for (const [e, played, wins, points] of [['priya@example.com', 5, 3, 310], ['sam@example.com', 6, 4, 380], ['tom@example.com', 4, 2, 150]]) d.users.find(u => u.email === e).gameStats = { played, wins, points, guesses: played * 4 };
    });
    const u = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 430, height: 1300 }, scale: 2 });
    await u.waitForSelector('button:has-text("Schedule settings")'); await wait(800);
    await u.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Users')).click());
    await u.waitForSelector('.item .um-btn'); await wait(600);
    await u.screenshot({ path: path.join(OUT, 'admin-users.png'), clip: { x: 0, y: 0, width: 430, height: 1300 } }); console.log('shot admin-users');
    await u.locator('.item', { hasText: 'Priya Nair' }).locator('.um-btn[aria-label="Text Priya Nair"]').click();
    await u.waitForSelector('.sheet h3:has-text("Text Priya Nair")'); await wait(400);
    await u.fill('.sheet textarea', 'Hello Priya, your visit on Friday is now at 4pm. Please reply if that does not suit you.');
    await sheetShot(u, 'admin-message-user');
    await u.click('.sheet button:has-text("Close")'); await wait(400);
    await u.locator('.item', { hasText: 'Tom Becker' }).locator('button:has-text("Make admin…")').click();
    await u.waitForSelector('.sheet h3:has-text("Make Tom Becker an admin?")'); await wait(400);
    await sheetShot(u, 'admin-make-admin');
    await u.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); vonage.close(); }
})();
