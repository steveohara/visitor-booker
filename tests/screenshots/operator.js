'use strict';
// Takes the Help screenshots for the operator screen: operator-site, operator-boards, operator-delete
//   node tests/screenshots/operator.js                     writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/operator.js      writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, makeUsers, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
async function req(S, url, body, headers = {}) {
  const r = await fetch(S.base + url, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
  return { j, cookie: sc.split(';')[0] };
}
(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', VONAGE_API_KEY: 'demo', VONAGE_API_SECRET: 'demo', VONAGE_SMS_URL: 'http://127.0.0.1:9/none', SMS_MONTHLY_BUDGET: '200' } });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const mk = async (email, name, boardName) => { const m = await req(S, '/api/platform/boards/create', { email, name, boardName, password: 'a-long-password' }); await wait(250); const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { email, code: S.mail.code() }); return { slug: m.j.slug, cookie: v.cookie }; };
    const boards = [await mk('o1@example.com', 'Olive Reid', 'One'), await mk('o2@example.com', 'Otto Hale', 'Two'), await mk('o3@example.com', 'Ola Park', 'Three')];
    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    for (const [i, b] of boards.entries()) for (let k = 0; k <= i; k++) await req(S, `/b/${b.slug}/api/book`, { name: 'Visitor', date: day, start: ['15:00', '16:00', '17:00'][k] }, { cookie: b.cookie });
    const ids = Object.values(JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).tenants);
    await req(S, '/api/operator/boards/status', { id: ids.find(r => r.slug === boards[2].slug).id, status: 'archived' }, { cookie: users.sam.cookie });
    const p = await openAs(browser, S, users.sam, { path: '/admin/operator', viewport: { width: 430, height: 1300 }, scale: 2 });
    await p.waitForSelector('text=The site'); await wait(900);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.locator('.help', { hasText: 'The site' }).first().screenshot({ path: path.join(OUT, 'operator-site.png') }); console.log('shot operator-site');
    await p.locator('.help', { hasText: 'Boards (' }).last().screenshot({ path: path.join(OUT, 'operator-boards.png') }); console.log('shot operator-boards');
    await p.getByRole('button', { name: /^Delete \// }).first().click(); await wait(600);
    await p.evaluate(() => document.activeElement && document.activeElement.blur()); await wait(300);
    await p.locator('.scrim:not(.closing) .sheet').last().screenshot({ path: path.join(OUT, 'operator-delete.png') }); console.log('shot operator-delete');
    await p.ctx.close();
  } finally { await browser.close(); await S.close(); }
})().catch(e => { console.error(e); process.exit(1); });
