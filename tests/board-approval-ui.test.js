'use strict';
// The operator's approval screen in a real browser (Chrome, and WebKit): boards waiting for approval are in their own box at the top of Admin, Operator
// (the page the email links to), each with its owner and Approve and Turn down. Approving opens the board and turning down removes it. A visitor who is
// not signed in who follows the email link is asked to sign in and then lands on that page. Also the screen the new owner sees.
const fs = require('fs');
const path = require('path');
const { suite, startApp, call, makeUsers, wait, until, launch, openAs } = require('./helpers');

const t = suite('Approving new boards in the browser');

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' } });
  const browsers = [];
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const recOf = slug => Object.values(plat().tenants).find(r => r.slug === slug);
    const users = await makeUsers(S, { sam: 'Sam Okafor', pat: 'Pat Plain' });
    const makeAwaiting = async (email, name, boardName) => {
      const m = await call(S, '/api/platform/boards/create', { email, name, boardName, password: 'board-owner-pw-1' });
      await wait(200);
      const v = await call(S, `/b/${m.j.slug}/api/auth/verify`, { email, code: S.mail.code() });
      return { slug: m.j.slug, cookie: v.cookie, ok: m.ok && v.ok && v.j.awaiting === true };
    };

    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      const k = kind === 'chrome' ? 'c' : 'w';
      const listed0 = Object.values(plat().tenants).filter(r => r.status !== 'awaiting').length;   // boards in the list below the box (the Chrome run leaves its own behind)
      const A = await makeAwaiting(`ola-${k}@example.com`, 'Ola Alpha', `Approve Me ${k}`), B = await makeAwaiting(`olu-${k}@example.com`, 'Olu Beta', `Turn Me Down ${k}`);
      t.ok(A.ok && B.ok, `${kind}: two boards are waiting`);

      // ---------- the screen the new owner sees ----------
      const own = await openAs(b, S, { cookie: A.cookie }, { path: `/b/${A.slug}/`, scale: 1 });
      const ownText = await own.locator('body').innerText();
      t.ok(/waiting for approval/i.test(ownText) && !(await own.locator('.auth-screen').count()) && !/Approve Me/.test(ownText), `${kind}: opening the board's address says it is waiting, and shows nothing about the board`);
      await own.ctx.close();

      // ---------- the operator's page ----------
      const p = await openAs(b, S, users.sam, { path: '/admin/operator', viewport: { width: 430, height: 1000 }, scale: 1 });
      const problems = [];
      p.on('pageerror', e => { if (!/access control checks/.test(String(e))) problems.push(String(e).slice(0, 160)); });
      await p.waitForSelector('#op-approvals', { timeout: 15000 });
      const box = p.locator('#op-approvals');
      let text = await box.innerText();
      t.ok(/Waiting for your approval \(2\)/.test(text) && text.includes(`Approve Me ${k}`) && text.includes(`Turn Me Down ${k}`), `${kind}: the box at the top lists both boards`);
      t.ok(text.includes('Ola Alpha') && text.includes(`ola-${k}@example.com`) && text.includes(`/b/${A.slug}/`) && /Waiting for your approval/.test(text), `${kind}: each shows its owner's name and email and its address`);
      t.ok(await box.getByRole('button', { name: `Approve Approve Me ${k}` }).isVisible() && await box.getByRole('button', { name: `Turn down Approve Me ${k}` }).isVisible(), `${kind}: each has Approve and Turn down buttons`);
      const boxTop = await box.evaluate(el => el.getBoundingClientRect().top), siteTop = await p.locator('.help', { hasText: 'The site' }).first().evaluate(el => el.getBoundingClientRect().top);
      t.ok(boxTop < siteTop, `${kind}: the box comes before the site settings, where the email link lands`);
      const listText = await p.locator('.help', { hasText: /^Boards \(/ }).first().innerText();
      t.ok(listText.startsWith(`Boards (${listed0})`) && !listText.includes(`Approve Me ${k}`), `${kind}: the board list below does not repeat them, and its count leaves them out`);
      t.ok(!(await box.getByRole('button', { name: /^Delete|^Disable|^Archive/ }).count()), `${kind}: a waiting board has no other controls`);

      // approve
      await box.getByRole('button', { name: `Approve Approve Me ${k}` }).click();
      const sheet = p.locator('.scrim:not(.closing) .sheet');
      await sheet.waitFor({ timeout: 5000 });
      t.ok(/Approve this board\?/.test(await sheet.innerText()) && !(await sheet.locator('button.danger').count()), `${kind}: Approve asks first, and its button is not the red kind`);
      const mark = S.mail.mails.length;
      await sheet.getByRole('button', { name: 'Approve it' }).click();
      await until(async () => /Waiting for your approval \(1\)/.test(await p.locator('#op-approvals').innerText()), 8000, 150);
      t.ok(recOf(A.slug).status === 'active' && !(await p.locator('#op-approvals').innerText()).includes(`Approve Me ${k}`), `${kind}: approving opens the board and takes it out of the box`);
      t.ok((await p.locator('.help', { hasText: /^Boards \(/ }).first().innerText()).startsWith(`Boards (${listed0 + 1})`), `${kind}: it joins the board list`);
      await until(() => S.mail.mails.slice(mark).some(m => m.to.includes(`ola-${k}@example.com`) && /ready/.test(m.subject)), 5000, 100);
      t.ok(true, `${kind}: its owner is emailed`);
      const opened = await call(S, `/b/${A.slug}/api/auth/me`, undefined, { cookie: A.cookie });
      t.ok(opened.ok && opened.j.user && opened.j.user.role === 'owner', `${kind}: the new owner is signed in to the open board`);

      // ---------- the link in the email: signed out, sign in, land on the page ----------
      const q = await openAs(b, S, null, { path: '/admin/operator', viewport: { width: 430, height: 1000 }, scale: 1 });
      await q.waitForSelector('.auth-screen', { timeout: 15000 });
      await q.locator('input[name=board]').fill(plat().tenants[plat().defaultTenant].slug);   // the email says which address to type
      await q.locator('input[name=email]').fill('sam@example.com');
      await q.locator('input[name=password]').fill(users.sam.password);
      await q.locator('.auth-screen button[type=submit]').first().click();
      await q.waitForSelector('#op-approvals', { timeout: 15000 });
      t.ok(new URL(q.url()).pathname === '/admin/operator' && (await q.locator('#op-approvals').innerText()).includes(`Turn Me Down ${k}`), `${kind}: following the email link signed out asks for a sign-in, then shows the board waiting`);
      await q.ctx.close();

      // turn down, with a reason; cancelling first leaves it alone
      await p.locator('#op-approvals').getByRole('button', { name: `Turn down Turn Me Down ${k}` }).click();
      await sheet.waitFor({ timeout: 5000 });
      await sheet.getByRole('button', { name: 'Close' }).click();
      await wait(400);
      t.ok(!!recOf(B.slug) && recOf(B.slug).status === 'awaiting', `${kind}: closing the Turn down sheet changes nothing`);
      await p.locator('#op-approvals').getByRole('button', { name: `Turn down Turn Me Down ${k}` }).click();
      await sheet.waitFor({ timeout: 5000 });
      t.ok(/removed/.test(await sheet.innerText()) && await sheet.locator('button.danger').isVisible(), `${kind}: Turn down says the board is removed, and its button is the red kind`);
      await sheet.locator('input[name=reason]').fill('Not a real ward');
      const mark2 = S.mail.mails.length;
      await sheet.getByRole('button', { name: 'Turn it down' }).click();
      await until(async () => /No new board is waiting/.test(await p.locator('#op-approvals').innerText()), 8000, 150);
      t.ok(!recOf(B.slug), `${kind}: turning it down removes the board and empties the box`);
      await until(() => S.mail.mails.slice(mark2).some(m => m.to.includes(`olu-${k}@example.com`) && /Not a real ward/.test(m.text)), 5000, 100);
      t.ok(true, `${kind}: its owner is emailed, with the reason`);
      t.ok(!problems.length, `${kind}: no errors in the page: ${problems.join(' | ')}`);
      await p.ctx.close();

      // ---------- an ordinary account does not get any of it ----------
      const pat = await openAs(b, S, users.pat, { path: '/admin/operator', scale: 1 });
      t.ok(!(await pat.locator('#op-approvals').count()), `${kind}: an ordinary account does not see the approval box`);
      await pat.ctx.close();
    }
  } finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
