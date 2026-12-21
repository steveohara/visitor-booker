'use strict';
// The board screens in a real browser (Chrome, and WebKit for iPad). Making a board, finding one by its
// join code, joining it, the app working under /b/<address>/ (addresses, Back, reload), the owner's Board tab (invite, space and texts, download,
// delete), leaving a board, and "Send me my information" and "Erase me from every board" from the sign-in screen.
const fs = require('fs');
const path = require('path');
const { suite, startApp, wait, until, launch, approveBoard } = require('./helpers');

const t = suite('Boards in the browser');

const errOf = async (loc) => { await until(async () => (await loc.innerText().catch(() => '')).length > 0, 5000, 100); return loc.innerText(); };
(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', VONAGE_API_KEY: 'k', VONAGE_API_SECRET: 's', VONAGE_SMS_URL: 'http://127.0.0.1:9/none' } });
  const browsers = [];
  try {
    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      const problems = [];
      const open = async (viewport = { width: 430, height: 900 }) => {
        const ctx = await b.newContext({ viewport, acceptDownloads: true }), page = await ctx.newPage();
        page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|access control checks/.test(m.text())) problems.push(m.text().slice(0, 160)); });
        page.on('pageerror', e => { if (!/access control checks/.test(String(e))) problems.push(String(e).slice(0, 160)); });   // WebKit says this when a page is left while it is still loading
        return { ctx, page };
      };
      const k = kind === 'chrome' ? 'c' : 'w';
      const ownerEmail = `owner-${k}@example.com`, visEmail = `vis-${k}@example.com`;
      const lastCode = async () => { await wait(250); return S.mail.code(); };
      const btn = (page, name) => page.getByRole('button', { name, exact: false }).first();
      const slugOf = page => (page.url().match(/\/b\/([a-z0-9]+)\//) || [])[1];

      // ---------- making a board from the sign-in screen ----------
      const o = await open(), p = o.page;
      await p.goto(S.base + '/signin');
      await btn(p, 'Make a new board').click();
      await wait(300);   // the screen puts the cursor in its first box a moment after it opens
      const sheet = p.locator('.scrim:not(.closing) .sheet');
      await sheet.locator('input[name=boardName]').fill('Grandad Joe');
      await sheet.locator('input[name=name]').fill('Olive Owner');
      await sheet.locator('input[name=email]').fill(ownerEmail);
      await sheet.locator('input[name=password]').fill('owner-password-1');
      await sheet.getByRole('button', { name: 'Make the board' }).click();
      await p.locator('.scrim:not(.closing) .sheet input[name=code]').waitFor({ timeout: 12000 }).catch(async e => { console.log('STUCK', await p.evaluate(() => JSON.stringify({ btn: document.querySelector('.scrim:not(.closing) .sheet button[type=submit]')?.disabled, txt: document.querySelector('.scrim:not(.closing) .sheet')?.innerText.slice(-80), scrims: document.querySelectorAll('.scrim').length, err: document.querySelector('.scrim:not(.closing) .sheet .auth-err')?.textContent, valid: document.querySelector('.scrim:not(.closing) .sheet form')?.checkValidity(), vals: [...document.querySelectorAll('.scrim:not(.closing) .sheet input')].map(i => i.name + '=' + i.value.length) })), S.mail.mails.length); throw e; });
      t.ok(await p.locator('.scrim:not(.closing) .sheet').getByText('Check your email').isVisible(), `${kind}: making a board asks for the emailed code`);
      await p.locator('.scrim:not(.closing) .sheet input[name=code]').fill(await lastCode());
      await p.getByRole('button', { name: 'Confirm my email' }).click();
      const waiting = p.locator('.scrim:not(.closing) .sheet');
      await waiting.getByText('Thank you, your email is confirmed').waitFor({ timeout: 10000 });
      t.ok(/not open yet/.test(await waiting.innerText()) && !/\/b\//.test(p.url()), `${kind}: confirming the email says the board is waiting for approval, and does not open it`);
      await waiting.getByRole('button', { name: 'Close' }).click();
      // The operator is emailed, and the email names the board's address; until it is approved that address only says so.
      await until(() => S.mail.mails.some(m => m.to.includes('sam@example.com') && /New board to approve: Grandad Joe/.test(m.subject) && m.text.includes(ownerEmail)), 5000, 100);
      const opMail = S.mail.mails.filter(m => m.to.includes('sam@example.com') && /New board to approve: Grandad Joe/.test(m.subject) && m.text.includes(ownerEmail)).pop();
      const slug = (opMail.text.match(/\/b\/([a-z0-9]+)\//) || [])[1];
      t.ok(!!slug && opMail.text.includes('https://visits.example.org/admin/operator'), `${kind}: the operator is emailed, with the board's address and a link to approve it`);
      await p.goto(S.base + `/b/${slug}/`);
      await p.getByText('This board is waiting for approval').waitFor({ timeout: 10000 });
      t.ok(!(await p.locator('.auth-screen').count()), `${kind}: until it is approved its address only says it is waiting`);
      t.ok((await approveBoard(S, slug)).ok, `${kind}: the operator approves it`);
      await p.goto(S.base + `/b/${slug}/`);
      await p.waitForSelector('nav, .tabs, .hero', { timeout: 10000 });
      t.ok(!!slug && (await p.locator('body').innerText()).length > 50 && !(await p.locator('.auth-screen').count()), `${kind}: once approved the board opens at /b/<address>/ with its owner still signed in`);

      // ---------- the app under the board's address ----------
      await p.goto(S.base + `/b/${slug}/settings`);
      await p.waitForSelector('text=Account settings', { timeout: 15000 });
      t.ok(p.url().endsWith(`/b/${slug}/settings`), `${kind}: a screen's own address works under the board (reload keeps it)`);
      await p.goto(S.base + `/b/${slug}/`);
      await p.waitForSelector('.tabs button, nav button', { timeout: 15000 });
      await p.getByRole('button', { name: /^Visits|My visits/i }).first().click().catch(() => {});
      await wait(300);
      const here = new URL(p.url()).pathname;
      t.ok(here.startsWith(`/b/${slug}/`), `${kind}: moving between screens keeps the address under /b/<address>/ (${here})`);
      await p.goBack().catch(() => {});

      // ---------- the owner's Board tab ----------
      await p.goto(S.base + `/b/${slug}/admin/board`);
      await p.waitForSelector('text=Invite people', { timeout: 20000 });
      const card = p.locator('.help', { hasText: 'Invite people' });
      const inviteCode = async () => ((await card.locator('div', { hasText: /^Join code/ }).last().locator('b').innerText()).match(/[A-Z2-9]{4}-[A-Z2-9]{4}/) || [])[0];
      const code = await inviteCode();
      t.ok(!!code && (await card.innerText()).includes(`/b/${slug}/`) && await p.getByRole('textbox', { name: 'Email address to invite' }).isVisible(), `${kind}: the Board tab shows the join code, the board address and a box to invite someone by email`);
      t.ok(await p.getByText('Space and texts').isVisible() && await p.getByText(/of .* MB|\d+ KB|\d\.\d MB/).first().isVisible(), `${kind}: it shows the space used`);
      const dl = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.getByRole('link', { name: 'Download the zip' }).click()]);
      t.ok(/^board-.*\.zip$/.test(dl[0].suggestedFilename()), `${kind}: the owner can download the board as a zip`);
      await btn(p, 'Make a new code').click();
      await p.getByRole('button', { name: 'Make a new code' }).last().click();
      await until(async () => (await inviteCode()) !== code, 6000, 150);
      const code2 = await inviteCode();
      t.ok(code2 && code2 !== code, `${kind}: a new join code replaces the old one`);

      // ---------- someone else finds the board by its code and joins ----------
      const v = await open(), q = v.page;
      await q.goto(S.base + '/signin');
      await wait(300);
      await q.locator('input[name=board]').fill(code);
      await btn(q, 'Create an account').click();
      t.ok(/No board/.test(await errOf(q.locator('.auth-err'))), `${kind}: the old code finds nothing`);
      await q.locator('input[name=board]').fill(code2.toLowerCase().replace('-', ' '));
      await btn(q, 'Create an account').click();
      await q.waitForURL(new RegExp(`/b/${slug}/\\?j=|/b/${slug}/$`), { timeout: 15000 });
      await q.waitForSelector('.auth-screen', { timeout: 15000 });
      await btn(q, 'Create an account').click();
      await wait(300);   // the screen puts the cursor in its first box a moment after it opens
      t.ok(await q.locator('input[name=accessCode]').inputValue() === code2, `${kind}: finding a board by code carries the code into the sign-up form`);
      await q.locator('input[name=name]').fill('Vera Visitor');
      await q.locator('input[name=email]').fill(visEmail);
      await q.locator('input[name=password]').fill('visitor-password-1');
      await q.getByRole('button', { name: 'Create account' }).click();
      await q.locator('input[name=code]').waitFor({ timeout: 15000 }).catch(async e => { console.log('STUCKQ', await q.evaluate(() => document.querySelector('.auth-screen')?.innerText.slice(0, 300))); throw e; });
      await q.locator('input[name=code]').fill(await lastCode());
      await q.waitForSelector('.tabs button, nav button', { timeout: 10000 });
      t.ok(!(await q.locator('.auth-screen').count()), `${kind}: the visitor joins and is signed in`);
      t.ok((await q.evaluate(() => document.cookie)) === '', `${kind}: the sign-in cookie cannot be read by the page (HttpOnly)`);

      // the visitor does not see the owner's tab
      await q.goto(S.base + `/b/${slug}/admin/board`);
      await wait(800);
      t.ok(!(await q.getByText('Invite people').count()), `${kind}: a visitor does not get the Board tab`);

      // ---------- leaving a board ----------
      await q.goto(S.base + `/b/${slug}/settings`);
      await q.waitForSelector('text=Delete my account', { timeout: 15000 });
      await btn(q, 'Delete my account…').click();
      await wait(300);   // the screen puts the cursor in its first box a moment after it opens
      await q.locator('.scrim:not(.closing) .sheet input[name=password]').fill('visitor-password-1');
      await q.locator('.scrim:not(.closing) .sheet input[name=confirm]').fill('delete me');
      await q.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Delete my account' }).click();
      t.ok((await errOf(q.locator('.scrim:not(.closing) .sheet .auth-err'))).length > 0, `${kind}: leaving needs the word DELETE`);
      await q.locator('.scrim:not(.closing) .sheet input[name=confirm]').fill('DELETE');
      await q.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Delete my account' }).click();
      await q.waitForSelector('.auth-screen', { timeout: 15000 });
      t.ok(await q.locator('.auth-screen').innerText().then(x => /deleted/i.test(x)), `${kind}: the account is deleted and the sign-in screen says so`);
      await v.ctx.close();

      // the only owner cannot leave
      await p.goto(S.base + `/b/${slug}/settings`);
      await p.waitForSelector('text=Delete my account', { timeout: 15000 });
      await btn(p, 'Delete my account…').click();
      await wait(300);   // the screen puts the cursor in its first box a moment after it opens
      await p.locator('.scrim:not(.closing) .sheet input[name=password]').fill('owner-password-1');
      await p.locator('.scrim:not(.closing) .sheet input[name=confirm]').fill('DELETE');
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Delete my account' }).click();
      t.ok(await until(async () => /only owner|hand/i.test(await p.locator('.scrim:not(.closing) .sheet .auth-err').innerText()), 5000, 100), `${kind}: the only owner is told to hand the board over first`);
      await p.keyboard.press('Escape');

      // ---------- the sign-in screen asks which board ----------
      const w = await open(); const wp = w.page;
      await wp.goto(S.base + '/signin'); await wp.waitForSelector('.auth-screen'); await wait(400);
      const boardBox = wp.locator('input[name=board]');
      const platNow = JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')), wardSlug = platNow.tenants[platNow.defaultTenant].slug;
      t.ok(await boardBox.count() === 1 && await boardBox.inputValue() === '' && await boardBox.getAttribute('placeholder') === 'Board address', `${kind}: with boards on, a stranger's sign-in screen has an empty Board box (the site's own board is not assumed; see signin-generic.test.js)`);
      t.ok(await wp.getByRole('button', { name: 'Make a new board' }).getAttribute('title') === 'Make a new board', `${kind}: with a + button beside it whose tooltip says what it does`);
      t.ok(!(await wp.getByRole('button', { name: 'Erase me from every board' }).isVisible()) , `${kind}: the erase and information links are not shown on a phone`);
      await boardBox.fill(slug); await wp.locator('input[name=email]').fill(ownerEmail); await wp.locator('input[name=password]').fill('owner-password-1');
      await wp.getByRole('button', { name: 'Sign in', exact: true }).click();
      await wp.waitForURL(new RegExp(`/b/${slug}/$`), { timeout: 15000 });
      await wp.waitForSelector('.tabs button, nav button', { timeout: 15000 });
      t.ok(!(await wp.locator('.auth-screen').count()) && await wp.evaluate(() => localStorage.getItem('vboard')) === slug, `${kind}: naming a board signs in to that board, and the device remembers it`);
      await wp.evaluate(() => fetch('/b/' + localStorage.getItem('vboard') + '/api/auth/logout', { method: 'POST' }));
      await wp.goto(S.base + '/signin'); await wp.waitForSelector('.auth-screen'); await wait(400);
      t.ok(await wp.locator('input[name=board]').inputValue() === slug, `${kind}: next time the Board box is filled in from what the device remembers`);
      await wp.goto(S.base + `/b/${slug}/`); await wp.waitForSelector('.auth-screen'); await wait(400);
      t.ok(await wp.locator('input[name=board]').inputValue() === slug, `${kind}: on a board's own address it holds that board`);
      await wp.locator('input[name=board]').fill('nosuchboard'); await wp.locator('input[name=email]').fill(ownerEmail); await wp.locator('input[name=password]').fill('owner-password-1');
      await wp.getByRole('button', { name: 'Sign in', exact: true }).click();
      t.ok(/No board/.test(await errOf(wp.locator('.auth-err'))), `${kind}: an unknown board says so`);
      await wp.locator('input[name=board]').fill('');
      await wp.locator('input[name=email]').fill(ownerEmail); await wp.locator('input[name=password]').fill('owner-password-1');
      await wp.getByRole('button', { name: 'Sign in', exact: true }).click(); await wait(500);
      t.ok(await wp.locator('.auth-screen').count() === 1 && await wp.locator('input[name=board]:invalid').count() === 1, `${kind}: the Board box has to be filled in`);
      await wp.getByRole('button', { name: 'Make a new board' }).click();
      t.ok(await wp.locator('.scrim:not(.closing) .sheet').getByText('Make a new board').first().waitFor({ timeout: 5000 }).then(() => true, () => false), `${kind}: the + button opens the make a board form`);
      await w.ctx.close();

      const problemsBeforeErase = problems.slice();   // after the erasure the owner's open page is polling a board that no longer exists
      // ---------- send me my information, and erase me everywhere (from the sign-in screen, no sign-in needed) ----------
      const e = await open({ width: 1180, height: 820 }), r = e.page;   // these links are shown on a computer only
      await r.goto(S.base + '/signin');
      await btn(r, 'Send me my information').click();
      await wait(300);   // the screen puts the cursor in its first box a moment after it opens
      await r.locator('.scrim:not(.closing) .sheet input[name=email]').fill(ownerEmail);
      await r.getByRole('button', { name: 'Email me a code' }).click();
      await r.locator('.scrim:not(.closing) .sheet input[name=code]').waitFor({ state: 'visible', timeout: 6000 });
      await r.locator('.scrim:not(.closing) .sheet input[name=code]').fill(await lastCode());
      const [file] = await Promise.all([r.waitForEvent('download', { timeout: 15000 }), r.getByRole('button', { name: 'Download my information' }).click()]);
      const saved = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
      t.ok(file.suggestedFilename() === 'my-information.json' && JSON.stringify(saved).includes('Olive Owner') && !/hash|password/i.test(JSON.stringify(saved)), `${kind}: "Send me my information" downloads a file with their details and no password`);
      await r.reload();
      await btn(r, 'Erase me from every board').click();
      await wait(300);   // the screen puts the cursor in its first box a moment after it opens
      await r.locator('.scrim:not(.closing) .sheet input[name=email]').fill(ownerEmail);
      await r.getByRole('button', { name: 'Email me a code' }).click();
      await r.locator('.scrim:not(.closing) .sheet input[name=code]').waitFor({ state: 'visible', timeout: 6000 });
      await r.locator('.scrim:not(.closing) .sheet input[name=code]').fill(await lastCode());
      await r.getByRole('button', { name: 'Show me what will be erased' }).click();
      await r.locator('.scrim:not(.closing) .sheet input[name=confirm]').waitFor({ timeout: 15000 });
      const warn = await r.locator('.scrim:not(.closing) .sheet').innerText();
      t.ok(/1 board/.test(warn) && /only owner/.test(warn) && !/Grandad|Olive/.test(warn), `${kind}: it shows numbers (one board, which will be deleted) and no names`);
      await r.locator('.scrim:not(.closing) .sheet input[name=confirm]').fill('erase');
      await r.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Erase everything' }).click();
      t.ok((await errOf(r.locator('.scrim:not(.closing) .sheet .auth-err'))).length > 0, `${kind}: erasing needs the word ERASE`);
      await r.locator('.scrim:not(.closing) .sheet input[name=confirm]').fill('ERASE');
      await r.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Erase everything' }).click();
      t.ok(await r.waitForSelector('text=/Finished/', { timeout: 20000 }).then(() => true, () => false), `${kind}: the erasure runs and says when it is finished`);
      const plat = JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
      t.ok(!Object.values(plat.tenants).some(x => x.slug === slug), `${kind}: and the board is gone`);
      t.ok(problemsBeforeErase.length === 0, `${kind}: nothing was refused or broken in the console` + (problemsBeforeErase.length ? ': ' + problemsBeforeErase.slice(0, 3).join(' | ') : ''));
      await o.ctx.close(); await e.ctx.close();
    }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
