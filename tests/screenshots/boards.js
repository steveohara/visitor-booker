'use strict';
// Takes the Help screenshots for boards (see docs/multi-tenant.md):
//   boards-signin, boards-signin-desktop, boards-make, boards-owner-invite, boards-owner-space, boards-delete-board, boards-leave, boards-erase-ask, boards-erase-confirm
//   node tests/screenshots/boards.js                       writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/boards.js        writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, launch, wait } = require('../helpers');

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
    await page.goto(S.base + '/'); await page.waitForSelector('.auth-screen'); await wait(600);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.locator('.auth-card').screenshot({ path: path.join(OUT, 'boards-signin.png') }); console.log('shot boards-signin');

    await page.getByRole('button', { name: 'Make a new board' }).click(); await wait(600);
    const sh = page.locator('.scrim:not(.closing) .sheet');
    await sh.locator('input[name=boardName]').fill('Grandad Joe');
    await sh.locator('input[name=name]').fill('Olive Reid');
    await sh.locator('input[name=email]').fill('olive@example.com');
    await sh.locator('input[name=password]').fill('a-long-password');
    await sheetShot(page, 'boards-make');
    await ctx.close();

    // an owner, a board with a few pictures, and a visitor
    const made = await req(S, '/api/platform/boards/create', { email: 'olive@example.com', name: 'Olive Reid', boardName: 'Grandad Joe', password: 'a-long-password' });
    await wait(300);
    const v = await req(S, `/b/${made.j.slug}/api/auth/verify`, { email: 'olive@example.com', code: S.mail.code() });
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    for (let i = 0; i < 3; i++) await req(S, `/b/${made.j.slug}/api/admin/pictures/add`, { photo: PNG }, { cookie: v.cookie });
    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await req(S, `/b/${made.j.slug}/api/book`, { name: 'Olive Reid', date: day, start: '15:00' }, { cookie: v.cookie });
    const ctx2 = await browser.newContext({ viewport: { width: 430, height: 1100 }, deviceScaleFactor: 2 });
    await ctx2.addCookies([{ name: 'vs', value: v.cookie.slice(3), url: S.base + `/b/${made.j.slug}/` }]);
    const p2 = await ctx2.newPage();
    await p2.goto(S.base + `/b/${made.j.slug}/admin/board`); await p2.waitForSelector('text=Invite people'); await wait(900);
    await p2.evaluate(() => document.activeElement && document.activeElement.blur());
    await p2.evaluate(() => { const i = document.querySelector('input[aria-label="Invitation link"]'); i.value = i.value.replace(/^https?:\/\/[^\/]+/, 'https://visits.example.org'); });
    await p2.locator('.help', { hasText: 'Invite people' }).screenshot({ path: path.join(OUT, 'boards-owner-invite.png') }); console.log('shot boards-owner-invite');
    await p2.locator('.help', { hasText: 'Space and texts' }).screenshot({ path: path.join(OUT, 'boards-owner-space.png') }); console.log('shot boards-owner-space');
    await p2.getByRole('button', { name: 'Delete this board…' }).click(); await wait(600);
    await sheetShot(p2, 'boards-delete-board');
    await p2.keyboard.press('Escape'); await wait(500);
    await p2.goto(S.base + `/b/${made.j.slug}/settings`); await p2.waitForSelector('text=Delete my account'); await wait(500);
    await p2.getByRole('button', { name: 'Delete my account…' }).click(); await wait(600);
    await sheetShot(p2, 'boards-leave');
    await ctx2.close();

    const ctx3 = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1.5 });   // the information and erase links are shown on a computer only
    const p3 = await ctx3.newPage();
    await p3.goto(S.base + '/'); await p3.waitForSelector('.auth-screen'); await wait(600);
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
