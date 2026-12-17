'use strict';
// Takes the Help screenshots for the operator screen: operator-site, operator-boards, operator-archive, operator-archives, operator-space, operator-delete, operator-approvals, operator-approve, operator-turn-down
//   node tests/screenshots/operator.js                     writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/operator.js      writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, makeUsers, launch, openAs, wait, approveBoard } = require('../helpers');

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
    const mk = async (email, name, boardName, title) => {
      const m = await req(S, '/api/platform/boards/create', { email, name, boardName, password: 'a-long-password' }); await wait(250);
      const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { email, code: S.mail.code() });
      await approveBoard(S, m.j.slug);   // every new board waits for the operator
      await req(S, `/b/${m.j.slug}/api/admin/config`, { config: { title } }, { cookie: v.cookie });
      return { slug: m.j.slug, cookie: v.cookie };
    };
    // Two more boards that are only waiting for the operator (made last, so the other pictures are as they were).
    const waiting = async (email, name, boardName) => {
      const m = await req(S, '/api/platform/boards/create', { email, name, boardName, password: 'a-long-password' }); await wait(250);
      await req(S, `/b/${m.j.slug}/api/auth/verify`, { email, code: S.mail.code() });
    };
    const boards = [await mk('olive@example.com', 'Olive Reid', 'Grandad', 'Visiting Grandad'), await mk('otto@example.com', 'Otto Hale', 'Ward 9', 'Ward 9 visits'), await mk('ola@example.com', 'Ola Park', 'Auntie May', 'Visits for Auntie May')];
    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    for (const [i, b] of boards.entries()) for (let k = 0; k <= i; k++) await req(S, `/b/${b.slug}/api/book`, { name: 'Visitor', date: day, start: ['15:00', '16:00', '17:00'][k] }, { cookie: b.cookie });
    const ids = Object.values(JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).tenants);
    const M = { cookie: users.sam.cookie };
    await req(S, '/api/operator/boards/storage', { id: ids.find(r => r.slug === boards[1].slug).id, capMb: 500 }, M);
    // a fourth board, unused, that is archived
    const old = await mk('olga@example.com', 'Olga Finch', 'Cousin Pete', 'Visiting Pete');
    await req(S, '/api/operator/boards/archive', { id: Object.values(JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).tenants).find(r => r.slug === old.slug).id }, M);
    const p = await openAs(browser, S, users.sam, { path: '/admin/operator', viewport: { width: 430, height: 3400 }, scale: 2 });
    await p.waitForSelector('text=The site'); await wait(900);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.locator('.help', { hasText: /^The site/ }).first().screenshot({ path: path.join(OUT, 'operator-site.png') }); console.log('shot operator-site');
    await p.locator('.help', { hasText: /^Boards \(\d+\)/ }).last().screenshot({ path: path.join(OUT, 'operator-boards.png') }); console.log('shot operator-boards');
    await p.locator('.help', { hasText: /^Archived boards \(/ }).last().screenshot({ path: path.join(OUT, 'operator-archives.png') }); console.log('shot operator-archives');
    await p.getByRole('button', { name: /^Archive Visit/ }).first().click(); await wait(600);
    await p.evaluate(() => document.activeElement && document.activeElement.blur()); await wait(300);
    await p.locator('.scrim:not(.closing) .sheet').last().screenshot({ path: path.join(OUT, 'operator-archive.png') }); console.log('shot operator-archive');
    await p.getByRole('button', { name: 'Keep it' }).or(p.getByRole('button', { name: 'Cancel' })).last().click(); await wait(500);
    await p.getByRole('button', { name: /^Space for / }).first().click(); await wait(600);
    await p.evaluate(() => document.activeElement && document.activeElement.blur()); await wait(300);
    await p.locator('.scrim:not(.closing) .sheet').last().screenshot({ path: path.join(OUT, 'operator-space.png') }); console.log('shot operator-space');
    await p.getByRole('button', { name: 'Close' }).last().click(); await wait(500);
    await p.getByRole('button', { name: /^Delete Visit/ }).first().click(); await wait(600);
    await p.evaluate(() => document.activeElement && document.activeElement.blur()); await wait(300);
    await p.locator('.scrim:not(.closing) .sheet').last().screenshot({ path: path.join(OUT, 'operator-delete.png') }); console.log('shot operator-delete');
    await p.ctx.close();

    // ---------- boards waiting for approval: the box at the top, and the two sheets ----------
    await waiting('ivy@example.com', 'Ivy Park', 'Auntie Ivy');   // one only: a site allows five new boards an hour from one address
    const q = await openAs(browser, S, users.sam, { path: '/admin/operator', viewport: { width: 430, height: 1400 }, scale: 2 });
    await q.waitForSelector('#op-approvals'); await wait(900);
    await q.evaluate(() => document.activeElement && document.activeElement.blur());
    await q.locator('#op-approvals').screenshot({ path: path.join(OUT, 'operator-approvals.png') }); console.log('shot operator-approvals');
    await q.getByRole('button', { name: /^Approve Auntie Ivy/ }).click(); await wait(600);
    await q.evaluate(() => document.activeElement && document.activeElement.blur()); await wait(300);
    await q.locator('.scrim:not(.closing) .sheet').last().screenshot({ path: path.join(OUT, 'operator-approve.png') }); console.log('shot operator-approve');
    await q.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Close' }).click(); await wait(700);
    await q.getByRole('button', { name: /^Turn down Auntie Ivy/ }).click(); await wait(600);
    await q.locator('.scrim:not(.closing) .sheet input[name=reason]').fill('We could not tell who this board is for'); await wait(200);
    await q.evaluate(() => document.activeElement && document.activeElement.blur()); await wait(300);
    await q.locator('.scrim:not(.closing) .sheet').last().screenshot({ path: path.join(OUT, 'operator-turn-down.png') }); console.log('shot operator-turn-down');
    await q.ctx.close();
  } finally { await browser.close(); await S.close(); }
})().catch(e => { console.error(e); process.exit(1); });
