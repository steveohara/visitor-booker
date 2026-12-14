'use strict';
// Takes the Help screenshots for who can see visit pictures (Admin → Board → Visit pictures): admin-visit-pictures, admin-visit-pictures-confirm
//   node tests/screenshots/visit-pictures.js                  writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/visit-pictures.js   writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, launch, openAs, wait, until, readTenantDb } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com' } });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const p = await openAs(browser, S, users.sam, { path: '/admin/board', viewport: { width: 430, height: 1300 }, scale: 2 });
    const card = p.locator('.help:has(b:text-is("Visit pictures"))');
    await card.waitFor({ timeout: 15000 });
    await card.scrollIntoViewIfNeeded(); await wait(400);
    await card.screenshot({ path: path.join(OUT, 'admin-visit-pictures.png') }); console.log('shot admin-visit-pictures');

    // Turn them off, so the card offers the way back and the sheet asks before sharing them again
    await card.getByRole('button', { name: 'Make them private' }).click();
    await until(async () => readTenantDb(S.DATA).config.sharePictures === false, 6000, 100);
    await card.getByRole('button', { name: 'Let everyone see them' }).waitFor({ timeout: 6000 });
    await card.getByRole('button', { name: 'Let everyone see them' }).click();
    const sheet = p.locator('.scrim:not(.closing) .sheet');
    await sheet.waitFor({ timeout: 5000 }); await wait(700);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await sheet.screenshot({ path: path.join(OUT, 'admin-visit-pictures-confirm.png') }); console.log('shot admin-visit-pictures-confirm');
    await p.ctx.close();
  } finally { await browser.close(); await S.close(); }
})().catch(e => { console.error(e); process.exit(1); });
