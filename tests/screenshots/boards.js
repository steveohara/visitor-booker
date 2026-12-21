'use strict';
// Takes the Help screenshots for boards (see docs/multi-tenant.md):
//   boards-signin, boards-signin-desktop, boards-make, boards-waiting, boards-waiting-page, boards-about-board, boards-owner-invite, boards-owner-invite-email, boards-signup-invited, boards-owner-space, boards-delete-board, boards-leave, boards-erase-ask, boards-erase-confirm
//   node tests/screenshots/boards.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/boards.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, launch, wait, approveBoard } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const sheetShot = async (page, name) => {
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await wait(350);
  await page.locator('.scrim:not(.closing) .sheet').last().screenshot({ path: path.join(OUT, name + '.png') }); console.log('shot', name);
};
async function req(S, url, body, headers = {}) {
  const r = await fetch(S.base + url, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
  return { ok: r.ok, j, cookie: sc.split(';')[0] };
}

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', VONAGE_API_KEY: 'demo', VONAGE_API_SECRET: 'demo', VONAGE_SMS_URL: 'http://127.0.0.1:9/none', SMS_TENANT_ALLOWANCE: '30' } });
  const browser = await launch('chrome');
  const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2 });
  try {
    const page = await ctx.newPage();
    await page.goto(S.base + '/signin'); await page.waitForSelector('.auth-screen'); await wait(600);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.locator('.auth-card').screenshot({ path: path.join(OUT, 'boards-signin.png') }); console.log('shot boards-signin');

    await page.getByRole('button', { name: 'Make a new board' }).click(); await wait(600);
    const sh = page.locator('.scrim:not(.closing) .sheet');
    await sh.locator('input[name=boardName]').fill('Grandad Joe');
    await sh.locator('input[name=name]').fill('Olive Reid');
    await sh.locator('input[name=email]').fill('olive@example.com');
    await sh.locator('input[name=password]').fill('a-long-password');
    await sheetShot(page, 'boards-make');
    // The same sheet, sent for another board: the emailed code, then what the owner is told (the board waits for the operator), then its address.
    await sh.locator('input[name=boardName]').fill('Auntie Ivy'); await sh.locator('input[name=name]').fill('Ivy Park'); await sh.locator('input[name=email]').fill('ivy@example.com');
    await sh.getByRole('button', { name: 'Make the board' }).click();
    await sh.locator('input[name=code]').waitFor({ timeout: 12000 }); await wait(500);
    await sh.locator('input[name=code]').fill(S.mail.code());
    await sh.getByRole('button', { name: 'Confirm my email' }).click();
    await page.getByText('Thank you, your email is confirmed').waitFor({ timeout: 12000 });
    await sheetShot(page, 'boards-waiting');
    const opMail = S.mail.mails.filter(m => /New board to approve/.test(m.subject)).pop(), waitSlug = (opMail.text.match(/\/b\/([a-z0-9]+)\//) || [])[1];
    await page.keyboard.press('Escape'); await wait(400);
    await page.goto(S.base + `/b/${waitSlug}/`); await page.getByText('This board is waiting for approval').waitFor(); await wait(400);
    await page.locator('main').screenshot({ path: path.join(OUT, 'boards-waiting-page.png') }); console.log('shot boards-waiting-page');
    await ctx.close();

    // an owner, a board with a few pictures, and a visitor
    const made = await req(S, '/api/platform/boards/create', { email: 'olive@example.com', name: 'Olive Reid', boardName: 'Grandad Joe', password: 'a-long-password' });
    await wait(300);
    const v = await req(S, `/b/${made.j.slug}/api/auth/verify`, { email: 'olive@example.com', code: S.mail.code() });
    await approveBoard(S, made.j.slug);   // every new board waits for the operator
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    for (let i = 0; i < 3; i++) await req(S, `/b/${made.j.slug}/api/admin/pictures/add`, { photo: PNG }, { cookie: v.cookie });
    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await req(S, `/b/${made.j.slug}/api/book`, { name: 'Olive Reid', date: day, start: '15:00' }, { cookie: v.cookie });
    await req(S, `/b/${made.j.slug}/api/admin/config`, { config: { title: "Grandad Joe's visits", personPhotoUrl: await (async () => { const c = await browser.newContext({ viewport: { width: 200, height: 200 } }); const pg = await c.newPage(); const u = await pg.evaluate(() => { const cv = document.createElement('canvas'); cv.width = cv.height = 160; const x = cv.getContext('2d'); x.fillStyle = '#e8b04a'; x.fillRect(0, 0, 160, 160); x.fillStyle = '#fff'; x.beginPath(); x.arc(80, 62, 30, 0, 7); x.fill(); x.fillRect(40, 100, 80, 60); return cv.toDataURL('image/jpeg', 0.85); }); await c.close(); return u; })(),
      faviconUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', location: "Rowan Ward, St Helen's Hospital", mapUrl: 'https://maps.app.goo.gl/AbC123xyz', notice: 'Please use the hand gel on the way in.' } }, { cookie: v.cookie });
    const ctx2 = await browser.newContext({ viewport: { width: 430, height: 1100 }, deviceScaleFactor: 2 });
    await ctx2.addCookies([{ name: 'vs', value: v.cookie.slice(3), url: S.base + `/b/${made.j.slug}/` }]);
    const p2 = await ctx2.newPage();
    await p2.goto(S.base + `/b/${made.j.slug}/admin/board`); await p2.waitForSelector('text=Invite people'); await wait(900);
    await p2.evaluate(() => document.activeElement && document.activeElement.blur());
    await p2.locator('.help', { hasText: 'About this board' }).screenshot({ path: path.join(OUT, 'boards-about-board.png') }); console.log('shot boards-about-board');
    await p2.getByRole('textbox', { name: 'Email address to invite' }).fill('anna@example.com');
    await p2.locator('.help', { hasText: 'Invite people' }).screenshot({ path: path.join(OUT, 'boards-owner-invite.png') }); console.log('shot boards-owner-invite');
    await p2.getByRole('button', { name: 'Email the invitation' }).click(); await wait(600);
    await p2.locator('.scrim:not(.closing) textarea[name=emails]').fill('anna@example.com\nben@example.com'); await wait(200);
    await sheetShot(p2, 'boards-owner-invite-email');
    await p2.keyboard.press('Escape'); await wait(500);
    await p2.locator('.help', { hasText: 'Space and texts' }).screenshot({ path: path.join(OUT, 'boards-owner-space.png') }); console.log('shot boards-owner-space');
    await p2.getByRole('button', { name: 'Delete this board…' }).click(); await wait(600);
    await sheetShot(p2, 'boards-delete-board');
    await p2.keyboard.press('Escape'); await wait(500);
    await p2.goto(S.base + `/b/${made.j.slug}/settings`); await p2.waitForSelector('text=Delete my account'); await wait(500);
    await p2.getByRole('button', { name: 'Delete my account…' }).click(); await wait(600);
    await sheetShot(p2, 'boards-leave');
    await ctx2.close();

    // the person who gets an invitation link: Create an account with their address filled in and no join code
    const inv = await req(S, `/b/${made.j.slug}/api/admin/board/invite-link`, { email: 'anna@example.com' }, { cookie: v.cookie });
    const il = new URL(inv.j.link);
    const ctxI = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2 });
    const pI = await ctxI.newPage();
    await pI.goto(S.base + il.pathname + il.search); await pI.waitForSelector('.auth-screen'); await wait(600);
    await pI.locator('input[name=name]').fill('Anna Brown'); await pI.evaluate(() => document.activeElement && document.activeElement.blur());
    await pI.locator('.auth-card').screenshot({ path: path.join(OUT, 'boards-signup-invited.png') }); console.log('shot boards-signup-invited');
    await ctxI.close();

    const ctx3 = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1.5 });   // the information and erase links are shown on a computer only
    const p3 = await ctx3.newPage();
    await p3.goto(S.base + '/signin'); await p3.waitForSelector('.auth-screen'); await wait(600);
    await p3.evaluate(() => document.activeElement && document.activeElement.blur());
    await p3.locator('.auth-card').screenshot({ path: path.join(OUT, 'boards-signin-desktop.png') }); console.log('shot boards-signin-desktop');
    await p3.getByRole('button', { name: 'Erase me from every board' }).click(); await wait(500);
    await p3.locator('.scrim .sheet input[name=email]').fill('olive@example.com');
    await sheetShot(p3, 'boards-erase-ask');
    await p3.getByRole('button', { name: 'Email me a code' }).click();
    await p3.locator('.scrim .sheet input[name=code]').waitFor({ state: 'visible' }); await wait(300);
    await p3.locator('.scrim .sheet input[name=code]').fill(S.mail.code());
    await p3.getByRole('button', { name: 'Show me what will be erased' }).click();
    await p3.locator('.scrim:not(.closing) .sheet input[name=confirm]').waitFor(); await wait(500);
    await sheetShot(p3, 'boards-erase-confirm');
    await ctx3.close();
  } finally { await browser.close(); await S.close(); }
})().catch(e => { console.error(e); process.exit(1); });
