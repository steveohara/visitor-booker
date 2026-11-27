'use strict';
// Admin → Board → Invite people, in a real browser (Chrome, and WebKit for iPad): copy buttons, making a new join code on the original ward, a link made
// for one email address (copied, or emailed), and the journey of the person who opens it: Create your account with their address filled
// in and no join code, the emailed code, and signed in. Phone and wide, light and dark. Resend is a stand-in, so nothing real is sent.
const fs = require('fs');
const path = require('path');
const { suite, startApp, launch, openAs, call, wait, until } = require('./helpers');

const t = suite('Board invitations (browser)');
const SHOTS = process.env.SHOTS ? fs.mkdirSync(process.env.SHOTS, { recursive: true }) || process.env.SHOTS : null;   // set SHOTS=/tmp/x to keep screenshots to look at
// The page's clipboard is replaced by a stand-in that remembers what was copied (a test browser may not let a page use the real one).
const CLIPBOARD_STUB = () => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { (window.__copied ||= []).push(text); } }, configurable: true });
const EMDASH = String.fromCharCode(0x2014);

(async () => {
  const browsers = [], apps = [];
  try {
    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      const S = await startApp({ accounts: true, env: { ACCESS_CODE: 'sunflower', MASTER_ACCOUNT: 'sam@example.com' } });   // a fresh ward each time: making a new code changes it
      apps.push(S);
      await call(S, '/api/auth/signup', { name: 'Sam Okafor', email: 'sam@example.com', password: 'correct-horse-9', accessCode: 'sunflower' });
      await wait(200);
      const sam = await call(S, '/api/auth/verify', { email: 'sam@example.com', code: S.mail.code() });
      t.ok(sam.ok, `${kind}: the owner of the original ward is signed in`);
      const joinCodeText = p => p.locator('.help', { hasText: 'Invite people' }).locator('div', { hasText: /^Join code/ }).last().locator('b').innerText();

      // ---------- phone, light ----------
      const p = await openAs(b, S, sam, { path: '/admin/board', scheme: 'light', init: CLIPBOARD_STUB });
      await p.waitForSelector('text=Invite people', { timeout: 15000 });
      await wait(500);
      t.ok(/sunflower/.test(await joinCodeText(p)), `${kind}: the card shows the code the original ward really uses`);
      t.ok(await p.getByText(/set on the server \(ACCESS_CODE\)/).isVisible(), `${kind}: it says that code is set on the server`);
      const noteAt = await p.getByText(/set on the server \(ACCESS_CODE\)/).boundingBox();
      const joinAt = await p.locator('.help', { hasText: 'Invite people' }).locator('b', { hasText: 'sunflower' }).boundingBox();
      const addrAt = await p.locator('.help', { hasText: 'Invite people' }).locator('b', { hasText: /^\/b\// }).boundingBox();
      t.ok(noteAt.y > joinAt.y + joinAt.height - 2 && noteAt.y + noteAt.height <= addrAt.y + 2, `${kind}: and the note sits directly under the Join code row, above the Board address (join ${Math.round(joinAt.y)}, note ${Math.round(noteAt.y)}, address ${Math.round(addrAt.y)})`);

      // one person's invitation: a box for their email address, with a copy button and an email button at its end
      const box = p.getByRole('textbox', { name: 'Email address to invite' });
      const mailBtn = p.getByRole('button', { name: 'Email the invitation' }), copyBtn = p.getByRole('button', { name: 'Copy an invitation link' });
      const mb = await mailBtn.boundingBox(), cb = await copyBtn.boundingBox(), bb = await box.boundingBox();
      t.ok(await p.locator('input[aria-label="Invitation link"]').count() === 0, `${kind}: the old link box, which held the join code, is gone`);
      t.ok(await mailBtn.locator('svg').count() === 1 && await mailBtn.getAttribute('title') === 'Email the invitation' && await copyBtn.locator('svg').count() === 1 && (await copyBtn.innerText()).trim() === '' && /invitation link/.test(await copyBtn.getAttribute('title')), `${kind}: the copy and email buttons are icon buttons with names and tooltips`);
      t.ok(cb.x >= bb.x + bb.width - 1 && mb.x >= cb.x + cb.width - 1 && Math.abs((cb.y + cb.height / 2) - (bb.y + bb.height / 2)) < 6 && Math.abs((mb.y + mb.height / 2) - (bb.y + bb.height / 2)) < 6 && mb.x + mb.width <= 430, `${kind}: both icons sit at the end of the email box, on its row, and fit on a phone`);
      t.ok(mb.width >= 44 && mb.height >= 44 && cb.width >= 44 && cb.height >= 44 && Math.abs(mb.height - bb.height) <= 4, `${kind}: both are big enough targets, as tall as the box beside them (${Math.round(mb.width)} x ${Math.round(mb.height)} against ${Math.round(bb.height)})`);
      const copied = () => p.evaluate(() => (window.__copied || []).slice(-1)[0]);
      const copiedCount = () => p.evaluate(() => (window.__copied || []).length);
      const note = () => p.locator('.help', { hasText: 'Invite people' }).locator('[role=status]').last().innerText();
      await copyBtn.click();
      t.ok(/Type the email address/.test(await note()) && await copiedCount() === 0, `${kind}: with no address typed, copying says to type one and copies nothing`);
      await box.fill('not an address'); await copyBtn.click();
      t.ok(/Type the email address/.test(await note()) && await copiedCount() === 0, `${kind}: so does an address that is not one`);
      const annAddr = `${kind}-ann@example.com`;
      await box.fill(annAddr); await copyBtn.click();
      t.ok(await until(async () => /^https:\/\/visits\.example\.org\/\?i=\S+&e=/.test(await copied() || ''), 4000, 100), `${kind}: with an address typed, the link made for it is copied: ${(await copied() || '').slice(0, 70)}...`);
      const link = new URL(await copied());
      t.ok(link.searchParams.get('e') === annAddr && !/sunflower|[?&]j=/.test(link.href), `${kind}: it has that address in it, and not the join code`);
      t.ok(await until(async () => /Invitation link copied/.test(await p.locator('.toast').innerText().catch(() => '')), 4000, 100) && /works for .* only, until/.test(await note()), `${kind}: a message says it was copied, who it is for and until when`);
      await box.press('Enter');
      t.ok(await until(async () => await copiedCount() === 2, 4000, 100), `${kind}: pressing Enter in the box copies a link too`);

      // the join code and the board address each have a copy button at the end of their row
      const card = p.locator('.help', { hasText: 'Invite people' });
      const copyCode = p.getByRole('button', { name: 'Copy the join code' }), copyAddr = p.getByRole('button', { name: 'Copy the board address' });
      const ccb = await copyCode.boundingBox(), cab = await copyAddr.boundingBox(), codeBox = await card.locator('b', { hasText: 'sunflower' }).boundingBox();
      const addrText = (await card.locator('b', { hasText: /^\/b\// }).innerText()).trim(), addrBox = await card.locator('b', { hasText: /^\/b\// }).boundingBox();
      t.ok(await copyCode.locator('svg').count() === 1 && await copyCode.getAttribute('title') === 'Copy the join code' && await copyAddr.locator('svg').count() === 1 && await copyAddr.getAttribute('title') === 'Copy the board address', `${kind}: the join code and the board address each have a copy icon button with a name and a tooltip`);
      t.ok(ccb.x >= codeBox.x + codeBox.width - 1 && Math.abs((ccb.y + ccb.height / 2) - (codeBox.y + codeBox.height / 2)) < 6 && ccb.x + ccb.width <= (await p.getByRole('button', { name: 'Make a new code' }).boundingBox()).x + 1, `${kind}: the join code's copy button follows the code, before the round arrows`);
      t.ok(cab.x >= addrBox.x + addrBox.width - 1 && Math.abs((cab.y + cab.height / 2) - (addrBox.y + addrBox.height / 2)) < 6 && cab.x + cab.width <= 430, `${kind}: the board address's copy button follows the address, and fits on a phone`);
      t.ok(ccb.width === 36 && ccb.height === 36 && cab.width === 36 && cab.height === 36, `${kind}: both are the same 36 px icon button as the Users list`);
      await copyCode.click();
      t.ok(await until(async () => await copied() === 'sunflower', 4000, 100) && await until(async () => /Join code copied/.test(await p.locator('.toast').innerText().catch(() => '')), 4000, 100), `${kind}: the join code button copies the code and says so`);
      await copyAddr.click();
      t.ok(await until(async () => await copied() === S.base + addrText, 4000, 100) && await until(async () => /Board address copied/.test(await p.locator('.toast').innerText().catch(() => '')), 4000, 100), `${kind}: the board address button copies the full address (${S.base}${addrText}) and says so`);

      // the text buttons on the other cards are the compact ones used on the Users and Operator pages, not stretched across the card
      const editBtn = p.getByRole('button', { name: 'Edit board details' }), eb = await editBtn.boundingBox(), cardBox = await p.locator('.help', { hasText: 'About this board' }).boundingBox();
      t.ok(await editBtn.evaluate(e => e.classList.contains('small')) && eb.width < cardBox.width * 0.7 && eb.height < 40, `${kind}: Edit board details is a compact button at its own width (${Math.round(eb.width)} x ${Math.round(eb.height)} in a card ${Math.round(cardBox.width)} wide)`);
      // the new code button is an icon at the end of the Join code row
      const cycle = p.getByRole('button', { name: 'Make a new code' }), cyb = await cycle.boundingBox();
      const codeB = await p.locator('.help', { hasText: 'Invite people' }).locator('b', { hasText: 'sunflower' }).boundingBox();
      t.ok(await cycle.locator('svg').count() === 1 && (await cycle.innerText()).trim() === '' && await cycle.getAttribute('title') === 'Make a new code', `${kind}: Make a new code is an icon button with a name and a tooltip, not a text button`);
      t.ok(Math.abs((cyb.y + cyb.height / 2) - (codeB.y + codeB.height / 2)) < 6 && cyb.x >= codeB.x + codeB.width - 1, `${kind}: it sits at the end of the row that shows the join code`);
      t.ok(cyb.width === 36 && cyb.height === 36 && cyb.x + cyb.width <= 430, `${kind}: it is the same icon button and fits on a phone (${Math.round(cyb.width)} x ${Math.round(cyb.height)})`);
      if (SHOTS) await p.locator('.help', { hasText: 'Invite people' }).screenshot({ path: path.join(SHOTS, `${kind}-card-phone-light.png`) });

      // ---------- the email sheet ----------
      const sheet = () => p.locator('.scrim:not(.closing) .sheet');
      await mailBtn.click();
      await sheet().waitFor({ timeout: 5000 });
      const text = await sheet().innerText();
      t.ok(/Email the invitation/.test(text) && /made for them/.test(text) && /24 hours/.test(text) && /does not contain the join code/.test(text) && !/security precaution|separately/i.test(text), `${kind}: the sheet says each person gets a link made for them, for 24 hours, with no join code`);
      t.ok(await sheet().locator('textarea[name=emails]').inputValue() === annAddr, `${kind}: and the address typed in the box is already in it`);
      t.ok(!text.includes(EMDASH) && /can send 30 more invitations today/.test(text), `${kind}: no em dashes in the sheet, and it says how many invitations are left today`);
      const before = S.mail.mails.length;
      await sheet().locator('textarea[name=emails]').fill('');
      await sheet().getByRole('button', { name: 'Send' }).click();
      await wait(400);
      t.ok(S.mail.mails.length === before && await sheet().isVisible(), `${kind}: sending with nothing typed in sends nothing`);
      await sheet().locator('textarea[name=emails]').fill('not an address');
      await sheet().getByRole('button', { name: 'Send' }).click();
      t.ok(await until(async () => /not a full email address/.test(await sheet().locator('.auth-err').innerText()), 5000, 100), `${kind}: a wrong address is explained in the sheet`);
      t.ok(S.mail.mails.length === before, `${kind}: and nothing was sent`);
      await sheet().locator('textarea[name=emails]').fill(`${kind}-ann@example.com\n${kind}-bob@example.com`);
      if (SHOTS) await sheet().screenshot({ path: path.join(SHOTS, `${kind}-sheet-phone-light.png`) });
      await sheet().getByRole('button', { name: 'Send' }).click();
      t.ok(await until(async () => S.mail.mails.length === before + 2, 8000, 100), `${kind}: two invitations are sent`);
      t.ok(await until(async () => /2 invitations sent/.test(await p.locator('.toast').innerText().catch(() => '')), 5000, 100), `${kind}: and a message says so`);
      t.ok(await until(async () => (await p.locator('.scrim:not(.closing)').count()) === 0, 5000, 100), `${kind}: the sheet closes`);
      const sent = S.mail.mails.slice(before), body = sent.map(m => (m.html || '') + (m.text || '')).join('\n');
      t.ok(sent.every(m => /Sam Okafor/.test(m.subject)) && sent.map(m => m.to[0]).sort().join() === `${kind}-ann@example.com,${kind}-bob@example.com`, `${kind}: each address got its own email from Sam`);
      t.ok(!/sunflower/.test(body) && !/[?&]j=/.test(body), `${kind}: and the join code is in none of them`);
      const annMail = sent.find(m => m.to[0] === annAddr), mailLink = new URL((annMail.text.match(/https:\/\/visits\.example\.org\/\S+/) || [])[0]);
      t.ok(mailLink.searchParams.get('e') === annAddr && /24 hours/.test(annMail.text), `${kind}: each has a link made for that address`);

      // ---------- making a new code (not available on the original ward before) ----------
      const newCode = p.getByRole('button', { name: 'Make a new code' });
      t.ok(await newCode.isVisible(), `${kind}: the original ward's owner has the Make a new code button`);
      await newCode.click();
      await sheet().waitFor({ timeout: 5000 });
      t.ok(/ACCESS_CODE/.test(await sheet().innerText()) && /stop working at once/.test(await sheet().innerText()), `${kind}: the sheet says what stops working, and that it replaces the server's code`);
      await sheet().getByRole('button', { name: 'Keep it' }).click();
      await wait(500);
      t.ok(/sunflower/.test(await joinCodeText(p)), `${kind}: Keep it changes nothing`);
      await newCode.click();
      await sheet().waitFor({ timeout: 5000 });
      await sheet().getByRole('button', { name: 'Make a new code' }).click();
      t.ok(await until(async () => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(await joinCodeText(p)), 8000, 150), `${kind}: the card now shows a new code`);
      const code = await joinCodeText(p);
      await until(async () => (await p.locator('.scrim').count()) === 0, 5000, 100);   // the confirm sheet mentions ACCESS_CODE while it fades out
      t.ok(!(await p.getByText(/set on the server \(ACCESS_CODE\)/).count()), `${kind}: once a new code has been made the note is gone, and the card shows the new code`);
      t.ok((await call(S, '/api/auth/signup', { name: 'Old Code', email: `${kind}-old@example.com`, password: 'correct-horse-9', accessCode: 'sunflower' })).status === 403, `${kind}: the old code no longer lets anyone join`);

      // ---------- the person who gets the link ----------
      // the first link was made before the new code, which cancels it, so make a fresh one
      const { link: freshLink } = (await call(S, '/api/admin/board/invite-link', { email: `${kind}-vera@example.com` }, { cookie: sam.cookie })).j;
      const fl = new URL(freshLink), openPath = fl.pathname + fl.search;
      const v = await openAs(b, S, null, { path: openPath, scheme: 'light' });
      await v.waitForSelector('.auth-screen', { timeout: 15000 });
      await wait(400);
      t.ok(!/[?&](i|e)=/.test(v.url()), `${kind}: the address bar is cleaned up: ${v.url()}`);
      t.ok(await v.locator('.auth-head h1').innerText() === 'Create your account' && /You have been invited/.test(await v.locator('.auth-head').innerText()), `${kind}: the link opens Create your account directly, not the sign-in screen`);
      const em = v.locator('input[name=email]');
      t.ok(await em.inputValue() === `${kind}-vera@example.com` && await em.getAttribute('readonly') !== null, `${kind}: their address is already filled in and fixed`);
      t.ok(await v.locator('input[name=accessCode]').count() === 0 && /Your invitation is for this email address/.test(await v.locator('.auth-screen').innerText()), `${kind}: and it does not ask for a join code`);
      // someone who already has an account can still get to the sign-in screen, with their address in the box
      await v.getByRole('button', { name: 'I already have an account' }).click(); await wait(300);
      t.ok(/You have been invited/.test(await v.locator('.auth-screen').innerText()) && await v.locator('input[name=email]').inputValue() === `${kind}-vera@example.com` && await v.getByRole('button', { name: 'Sign in', exact: true }).isVisible(), `${kind}: I already have an account goes to the sign-in screen, with the address in the box`);
      await v.getByRole('button', { name: 'Create an account' }).click(); await wait(300);
      t.ok(await v.locator('.auth-head h1').innerText() === 'Create your account' && await v.locator('input[name=email]').getAttribute('readonly') !== null, `${kind}: and Create an account brings the invited sign-up back`);
      if (SHOTS) await v.locator('.auth-card').screenshot({ path: path.join(SHOTS, `${kind}-signup-invited.png`) });
      await v.locator('input[name=name]').fill('Vera Visitor');
      await v.locator('input[name=password]').fill('visitor-password-1');
      await v.getByRole('button', { name: 'Create account' }).click();
      await v.locator('input[name=code]').waitFor({ timeout: 15000 });
      await wait(300);
      t.ok(/6-digit code/.test(await v.locator('.auth-screen').innerText()), `${kind}: they are asked for the 6-digit code emailed to them`);
      await v.locator('input[name=code]').fill(S.mail.code());
      await v.waitForSelector('.tabs button, nav button', { timeout: 15000 });
      t.ok(!(await v.locator('.auth-screen').count()), `${kind}: and they are signed in`);
      t.ok(await v.evaluate(() => !sessionStorage.getItem('ainv')), `${kind}: the invitation is forgotten once it has been used`);
      t.ok(v.errs.length === 0, `${kind}: (invited person) nothing broken in the console` + (v.errs.length ? ': ' + v.errs.slice(0, 3).join(' | ') : ''));
      await v.ctx.close();
      // a link that is wrong (changed) is turned away with a plain message, and the join code box is offered instead
      const bad = new URL(freshLink); bad.searchParams.set('i', bad.searchParams.get('i').slice(0, -2) + 'xx'); bad.searchParams.set('e', `${kind}-zed@example.com`);
      const z = await openAs(b, S, null, { path: bad.pathname + bad.search, scheme: 'light' });
      await z.waitForSelector('.auth-screen', { timeout: 15000 }); await wait(400);
      await z.locator('input[name=name]').fill('Zed'); await z.locator('input[name=password]').fill('visitor-password-1');
      await z.getByRole('button', { name: 'Create account' }).click();
      t.ok(await until(async () => { const tx = await z.locator('.auth-screen').innerText().catch(() => ''); return /invitation/i.test(tx) && /run out|different email/.test(tx) && /Create an account/.test(tx); }, 8000, 150), `${kind}: a changed link is refused with a message about the invitation, back at the sign-in screen`);
      t.ok(!S.mail.mails.some(m => m.to[0] === `${kind}-zed@example.com`), `${kind}: and nothing was emailed to that address`);
      await z.ctx.close();

      // ---------- the count of invitations left, wide, dark ----------
      await p.ctx.close();
      const w = await openAs(b, S, sam, { path: '/admin/board', scheme: 'dark', viewport: { width: 1180, height: 820 }, scale: 1.5 });
      await w.waitForSelector('text=Invite people', { timeout: 15000 });
      await wait(400);
      const wm = await w.getByRole('button', { name: 'Email the invitation' }).boundingBox(), wc = await w.getByRole('button', { name: 'Copy an invitation link' }).boundingBox();
      t.ok(Math.abs((wm.y + wm.height / 2) - (wc.y + wc.height / 2)) < 4, `${kind}: wide and dark, the email button is still beside the copy button, at the end of the email box`);
      if (SHOTS) await w.locator('.help', { hasText: 'Invite people' }).screenshot({ path: path.join(SHOTS, `${kind}-card-wide-dark.png`) });
      await w.getByRole('button', { name: 'Email the invitation' }).click();
      await w.locator('.scrim:not(.closing) .sheet').waitFor({ timeout: 5000 });
      if (SHOTS) await w.locator('.scrim:not(.closing) .sheet').screenshot({ path: path.join(SHOTS, `${kind}-sheet-wide-dark.png`) });
      await w.keyboard.press('Escape');
      t.ok(await until(async () => (await w.locator('.scrim:not(.closing)').count()) === 0, 4000, 100), `${kind}: Escape closes the sheet`);
      t.ok(w.errs.length === 0, `${kind}: nothing was broken in the console` + (w.errs.length ? ': ' + w.errs.slice(0, 3).join(' | ') : ''));
      await w.ctx.close();
    }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); for (const S of apps) await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
