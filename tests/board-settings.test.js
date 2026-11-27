'use strict';
// Where settings live: Admin → Schedule → Schedule Settings holds only schedule settings, and Admin → Board holds the board's name and details
// (the person visited, the place, the notice, the website icon) and the email and text check. The board name can be changed at any time and goes
// into emails; the board's address and id never change. Every admin gets the About card; the owner-only cards stay for owners.
const fs = require('fs');
const path = require('path');
const { suite, startApp, makeUsers, call, launch, openAs, wait, until, readTenantDb } = require('./helpers');

const t = suite('Board name and where settings live');

(async () => {
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com' } });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Shah' });   // Sam is the master account, so an owner
    const owner = { cookie: users.sam.cookie }, helperCookie = { cookie: users.priya.cookie };
    const platform = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const idOf = () => { const r = platform().tenants[platform().defaultTenant]; return r.id + ' ' + r.slug + ' ' + r.joinCode; };
    const id0 = idOf();
    const cfg = async () => readTenantDb(S.DATA).config;   // every change is written to the board's db.json as it is made
    t.ok((await call(S, '/api/admin/users/role', { id: users.priya.id, role: 'helper' }, owner)).ok, 'Priya is made a helper');

    // ---------- the board name, on the server ----------
    const before = await cfg();
    let r = await call(S, '/api/admin/config', { config: { title: '   ' } }, owner);
    t.ok(r.status === 400 && /name/.test(r.j.error) && (await cfg()).title === before.title, 'the board name cannot be emptied (every message would have a blank in it)');
    r = await call(S, '/api/admin/config', { config: { title: "Joe's visits" } }, owner);
    t.ok(r.ok && (await cfg()).title === "Joe's visits" && (await cfg()).slotMinutes === before.slotMinutes && JSON.stringify((await cfg()).hours) === JSON.stringify(before.hours), 'a new board name can be saved on its own, leaving the schedule settings as they were');
    r = await call(S, '/api/admin/config', { config: { slotMinutes: 30 } }, owner);
    t.ok(r.ok && (await cfg()).slotMinutes === 30 && (await cfg()).title === "Joe's visits", 'and schedule settings can be saved on their own, leaving the name');
    t.ok(idOf() === id0 && readTenantDb(S.DATA).config.title === "Joe's visits", 'renaming does not touch the board\'s id or address (its id and address are the same)');
    const mails = S.mail.mails.length;
    await call(S, '/api/admin/board/invite', { emails: 'friend@example.com' }, owner);
    await until(async () => S.mail.mails.length > mails);
    const m = S.mail.mails[S.mail.mails.length - 1];
    t.ok(/Joe's visits/.test(m.subject) && /Joe's visits/.test(m.text) && /Joe&#39;s visits/.test(m.html) && !/Book a visit/.test(m.subject + m.text), 'emails use the new board name');
    t.ok((await call(S, '/api/admin/config', { config: { title: 'Helper was here' } }, helperCookie)).ok, 'a helper can change the details too (the Board tab is open to every admin)');
    await call(S, '/api/admin/config', { config: { title: "Joe's visits" } }, owner);
    t.ok((await call(S, '/api/admin/board/invite', { emails: 'x@example.com' }, helperCookie)).status === 403, 'but not send invitations: that stays with owners');

    // ---------- in a browser ----------
    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      await call(S, '/api/admin/config', { config: { title: "Joe's visits" } }, owner);   // each browser starts from the same name
      const p = await openAs(b, S, users.sam, { path: '/admin', scale: 1 });
      await p.waitForSelector('button:has-text("Schedule settings")', { timeout: 15000 });

      // Schedule Settings: only the schedule
      await p.click('button:has-text("Schedule settings")');
      const sheet = p.locator('.scrim:not(.closing) .sheet');
      await sheet.waitFor({ timeout: 5000 });
      const text = await sheet.innerText();
      t.ok(await sheet.locator('h3').innerText() === 'Schedule Settings', `${kind}: the dialog is titled Schedule Settings`);
      t.ok(/Slot length/.test(text) && /Bookable days ahead/.test(text) && /Visiting hours/.test(text) && /Show visitor names/.test(text) && /Reset all bookings/.test(text), `${kind}: it has the schedule settings, the hours and Reset all bookings`);
      t.ok(!/Name of person|Photo of them|Location|Notice for visitors|Website icon|Board name|Check email and text|league/i.test(text), `${kind}: and none of the board's details, the messaging check or the league`);
      await p.keyboard.press('Escape'); await wait(700);

      // Board tab: the About card and Edit board details
      await p.click('.seg button:has-text("Board")');
      await p.waitForSelector('text=About this board', { timeout: 10000 });
      const about = p.locator('.help', { hasText: 'About this board' });
      t.ok(/Joe's visits/.test(await about.innerText()) && /Invite people/.test(await p.locator('body').innerText()), `${kind}: the Board tab shows the board name, with the owner's cards below`);
      // About this board shows everything Edit board details changes. First with nothing chosen, then with every detail set.
      if (kind === 'chrome') {
        const empty = await about.innerText();
        t.ok(/Person being visited\s*Not set/.test(empty) && /Photo\s*Not set/.test(empty) && /Location \/ ward\s*Not set/.test(empty) && /Map link\s*Not set/.test(empty) && /Notice for visitors\s*Not set/.test(empty) && /Website icon\s*Not set/.test(empty), `${kind}: with nothing chosen, every detail is listed as Not set`);
        const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
        t.ok((await call(S, '/api/admin/config', { config: { personName: 'Grandma Jane', personPhotoUrl: PNG, faviconUrl: PNG, location: 'Rowan Ward', mapUrl: 'https://maps.app.goo.gl/AbC123xyz', notice: 'Please use the hand gel.\nVisiting is 3 to 7.' } }, owner)).ok, `${kind}: every detail is set`);
        await p.reload(); await p.waitForSelector('text=About this board', { timeout: 15000 }); await wait(500);
      }
      const full = await about.innerText();
      if (kind === 'chrome') {
        t.ok(/Person being visited\s*Grandma Jane/.test(full) && /Location \/ ward\s*Rowan Ward/.test(full) && /Map link\s*Check where it goes/.test(full) && /Notice for visitors\s*Please use the hand gel\.\s*Visiting is 3 to 7\./.test(full), `${kind}: the card lists the person, the place, the map link and the whole notice`);
        t.ok(await about.locator('img.photo').count() === 1 && await about.locator('img.favicon').count() === 1 && !/Photo\s*Not set|Website icon\s*Not set/.test(full), `${kind}: and shows their photo and the website icon as pictures`);
        t.ok(await about.locator('a[href^="https://maps.app.goo.gl/"]').getAttribute('target') === '_blank' && /noopener/.test(await about.locator('a[href^="https://maps.app.goo.gl/"]').getAttribute('rel')), `${kind}: the map link opens in a new tab`);
      }
      t.ok(['Board name', 'Person being visited', 'Photo', 'Location / ward', 'Map link', 'Notice for visitors', 'Website icon'].every(l => full.includes(l)), `${kind}: every field in Edit board details has a line on the card`);
      await p.click('button:has-text("Edit board details")');
      await sheet.waitFor({ timeout: 5000 });
      t.ok(await sheet.locator('h3').innerText() === 'Board details', `${kind}: Edit board details opens Board details`);
      const dt = await sheet.innerText();
      t.ok(/Board name/.test(dt) && /Name of person being visited/.test(dt) && /Location \/ ward/.test(dt) && /Notice for visitors/.test(dt) && /Website icon/.test(dt) && !/Slot length|Visiting hours|Reset all/.test(dt), `${kind}: it has the board's name and details and none of the schedule settings`);
      t.ok(/address stays the same/.test(dt), `${kind}: and says renaming never changes the address`);
      const name = sheet.locator('input').first();
      t.ok(await name.inputValue() === "Joe's visits" && await name.getAttribute('required') !== null, `${kind}: the name box starts with the current name and is required`);
      await name.fill('');
      await sheet.getByRole('button', { name: 'Save' }).click(); await wait(500);
      t.ok(await sheet.isVisible() && (await cfg()).title === "Joe's visits", `${kind}: an empty name is not saved`);
      const newName = `Grandad Joe (${kind})`;
      await name.fill(newName);
      await sheet.getByRole('button', { name: 'Save' }).click();
      t.ok(await until(async () => (await cfg()).title === newName, 6000, 100), `${kind}: Save keeps the new name`);
      t.ok(await until(async () => /Grandad Joe/.test(await about.innerText()) && (await p.title()).includes(newName), 6000, 100), `${kind}: the card and the page title use it at once`);
      t.ok(await p.locator('button:has-text("Check email and text settings")').count() === 1, `${kind}: the email and text check is on the Board tab`);
      t.ok(p.errs.length === 0, `${kind}: nothing broken in the console` + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();

      // a helper: the About card and the check, but not the owner's cards
      const h = await openAs(b, S, users.priya, { path: '/admin/board', scale: 1 });
      await h.waitForSelector('text=About this board', { timeout: 15000 });
      await wait(500);
      const body = await h.locator('body').innerText();
      t.ok(/Edit board details/.test(body) && /Check email and text settings/.test(body) && !/Invite people|Download everything|Space and texts|Delete this board/.test(body), `${kind}: a helper gets the About card and the messaging check, not the owner's cards`);
      await h.click('button:has-text("Edit board details")');
      await h.locator('.scrim:not(.closing) .sheet').waitFor({ timeout: 5000 });
      t.ok(await h.locator('.scrim:not(.closing) .sheet h3').innerText() === 'Board details', `${kind}: and can edit the details`);
      t.ok(h.errs.length === 0, `${kind}: (helper) nothing broken in the console`);
      await h.ctx.close();
    }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
