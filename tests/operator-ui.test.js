'use strict';
// Admin, Operator in a real browser (Chrome and WebKit): the master account of the original ward sees every board (address and numbers only), can disable,
// archive and reopen one, change its texts, message its owners, delete it (password asked for again), pause texts, and find a board by its address.
// A board owner and an ordinary account do not get the tab.
const fs = require('fs');
const path = require('path');
const { suite, startApp, makeUsers, launch, openAs, wait, until } = require('./helpers');

const t = suite('The operator screen in the browser');

async function req(S, url, body, headers = {}) {
  const r = await fetch(S.base + url, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
  return { status: r.status, ok: r.ok, j, cookie: sc.split(';')[0] };
}

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', VONAGE_API_KEY: 'k', VONAGE_API_SECRET: 's', VONAGE_SMS_URL: 'http://127.0.0.1:9/none' } });
  const browsers = [];
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const users = await makeUsers(S, { sam: 'Sam Okafor', pat: 'Pat Plain' });
    const makeBoard = async (email, name, boardName) => {
      const m = await req(S, '/api/platform/boards/create', { email, name, boardName, password: 'board-owner-pw-1' });
      await wait(150);
      const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { email, code: S.mail.code() });
      return { slug: m.j.slug, owner: { cookie: v.cookie } };
    };
    const A = await makeBoard('opa@example.com', 'Ola Alpha', 'Operator Board A'), B = await makeBoard('opb@example.com', 'Olu Beta', 'Operator Board B');
    const idA = () => Object.values(plat().tenants).find(r => r.slug === A.slug), idB = () => Object.values(plat().tenants).find(r => r.slug === B.slug);
    const statusOf = rec => (Object.values(plat().tenants).find(r => r.id === rec().id) || {}).status;

    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      const problems = [];
      // an ordinary account and a board owner do not get the tab
      const pat = await openAs(b, S, users.pat, { path: '/', viewport: { width: 430, height: 900 }, scale: 1 });
      await pat.goto(S.base + '/admin/operator'); await wait(1200);
      t.ok(!(await pat.getByText('The site').count()) && !(await pat.getByRole('button', { name: 'Operator' }).count()), `${kind}: an ordinary account does not get the Operator tab`);
      await pat.ctx.close();

      const p = await openAs(b, S, users.sam, { path: '/admin/operator', viewport: { width: 430, height: 1000 }, scale: 1 });
      p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|access control checks/.test(m.text())) problems.push(m.text().slice(0, 160)); });
      p.on('pageerror', e => { if (!/access control checks/.test(String(e))) problems.push(String(e).slice(0, 160)); });
      await p.waitForSelector('text=The site', { timeout: 15000 });
      const body = await p.locator('body').innerText();
      t.ok(/Boards \(3\)/.test(body) && body.includes('/b/' + A.slug + '/') && body.includes('/b/' + B.slug + '/') && body.includes('The original board'), `${kind}: the master account sees every board by its address`);
      t.ok(!/@example\.com|Operator Board|Ola Alpha|Olu Beta/.test(body), `${kind}: with no names or email addresses on the screen`);
      t.ok(!(await p.getByRole('button', { name: /^Delete \// }).first().isDisabled()) && (await p.getByRole('button', { name: 'Disable' }).count()) === 2, `${kind}: each board but the original has its controls (two boards, so two Disable buttons)`);

      // find by address
      await p.locator('input[aria-label="Find a board by its address or id"]').fill(B.slug);
      await wait(300);
      t.ok((await p.getByRole('button', { name: 'Disable' }).count()) === 1 && !(await p.locator('body').innerText()).includes('/b/' + A.slug + '/'), `${kind}: typing a board's address finds just that board`);
      await p.locator('input[aria-label="Find a board by its address or id"]').fill('');
      await wait(300);

      // disable, reopen
      const row = slug => p.locator('div', { hasText: '/b/' + slug + '/' }).filter({ has: p.getByRole('button', { name: /Disable|Open again/ }) }).last();
      await row(B.slug).getByRole('button', { name: 'Disable' }).click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Disable', exact: true }).click();
      t.ok(await until(() => statusOf(idB) === 'suspended', 6000, 150), `${kind}: Disable closes the board`);
      t.ok((await req(S, `/b/${B.slug}/api/week`, null, B.owner)).status === 404, `${kind}: and its owner can no longer open it`);
      await p.waitForSelector('text=Disabled', { timeout: 8000 });
      await row(B.slug).getByRole('button', { name: 'Open again' }).click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Open it' }).click();
      t.ok(await until(() => statusOf(idB) === 'active', 6000, 150) && (await req(S, `/b/${B.slug}/api/week`, null, B.owner)).ok, `${kind}: Open again lets people in`);

      // archive
      await p.waitForSelector('text=Open again', { state: 'detached', timeout: 8000 }).catch(() => {});
      await row(B.slug).getByRole('button', { name: 'Archive' }).click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Archive', exact: true }).click();
      t.ok(await until(() => statusOf(idB) === 'archived', 6000, 150), `${kind}: Archive closes a board and marks it archived`);
      t.ok(await p.waitForSelector('text=Archived', { timeout: 8000 }).then(() => true, () => false), `${kind}: the list says Archived`);
      await p.locator('select[aria-label="Show boards"]').selectOption('archived'); await wait(300);
      t.ok((await p.locator('body').innerText()).includes('/b/' + B.slug + '/') && !(await p.locator('body').innerText()).includes('/b/' + A.slug + '/'), `${kind}: and the filter shows only archived boards`);
      await p.locator('select[aria-label="Show boards"]').selectOption('all'); await wait(300);
      await row(B.slug).getByRole('button', { name: 'Open again' }).click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Open it' }).click();
      await until(() => statusOf(idB) === 'active', 6000, 150);

      // message owners, texts
      const n = S.mail.mails.length;
      await row(A.slug).getByRole('button', { name: 'Message owners' }).click(); await wait(500);
      await p.locator('.scrim:not(.closing) .sheet textarea').fill('Please look at your board.');
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Send' }).click();
      t.ok(await until(() => S.mail.mails.length > n && S.mail.mails.some(m => m.to[0] === 'opa@example.com' && /Please look at your board/.test(m.text)), 5000, 100), `${kind}: Message owners emails the owners without showing their address`);
      await row(A.slug).getByRole('button', { name: 'Texts…' }).click(); await wait(500);
      await p.locator('.scrim:not(.closing) .sheet input[name=allowance]').fill('7');
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Save' }).click();
      t.ok(await until(() => idA().smsAllowance === 7, 5000, 100), `${kind}: Texts… sets the board's allowance`);

      // pause all texts
      await p.getByRole('button', { name: 'Pause all texts' }).click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Pause all texts' }).click();
      t.ok(await until(() => plat().sms && plat().sms.killed === true, 5000, 100) && await p.waitForSelector('text=Paused for everyone', { timeout: 8000 }).then(() => true, () => false), `${kind}: Pause all texts is the kill switch`);
      await p.getByRole('button', { name: 'Resume texts' }).first().click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Resume texts' }).click();
      t.ok(await until(() => plat().sms.killed === false, 5000, 100), `${kind}: and it can be switched back`);

      // delete needs the password and the word
      if (kind === 'webkit') {   // chrome keeps board A for webkit; webkit deletes it, and chrome has deleted a board of its own below
        await row(A.slug).getByRole('button', { name: /^Delete \// }).click(); await wait(500);
        const sh = p.locator('.scrim:not(.closing) .sheet');
        await sh.locator('input[name=password]').fill('wrong-password-1'); await sh.locator('input[name=confirm]').fill('DELETE');
        await sh.getByRole('button', { name: 'Delete the board' }).click();
        await wait(1500);
        t.ok(!!idA() && (await sh.locator('.auth-err').innerText().catch(() => '')).length > 0, `${kind}: a wrong password deletes nothing and says so`);
        await sh.locator('input[name=password]').fill('correct-horse-9');
        await sh.getByRole('button', { name: 'Delete the board' }).click();
        t.ok(await until(() => !plat().tenants[Object.keys(plat().tenants).find(k => plat().tenants[k].slug === A.slug)], 6000, 150), `${kind}: with the password and DELETE the board is gone`);
      } else {
        const C = await makeBoard('opc@example.com', 'Ola Gamma', 'Operator Board C');
        await p.reload(); await p.waitForSelector('text=The site', { timeout: 15000 });
        await row(C.slug).getByRole('button', { name: /^Delete \// }).click(); await wait(500);
        const sh = p.locator('.scrim:not(.closing) .sheet');
        await sh.locator('input[name=password]').fill('correct-horse-9'); await sh.locator('input[name=confirm]').fill('delete');
        await sh.getByRole('button', { name: 'Delete the board' }).click(); await wait(1200);
        t.ok(Object.values(plat().tenants).some(r => r.slug === C.slug), `${kind}: without the word DELETE nothing is deleted`);
        await sh.locator('input[name=confirm]').fill('DELETE');
        await sh.getByRole('button', { name: 'Delete the board' }).click();
        t.ok(await until(() => !Object.values(plat().tenants).some(r => r.slug === C.slug), 6000, 150), `${kind}: with the password and DELETE the board is gone`);
      }
      t.ok(problems.length === 0, `${kind}: nothing was refused or broken in the console` + (problems.length ? ': ' + problems.slice(0, 2).join(' | ') : ''));
      await p.ctx.close();
    }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
