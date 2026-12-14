'use strict';
// Who can see the pictures people add to their visits (the Visit memories on the Photos tab). A board setting, on by default: everyone on the
// board sees them. Turned off, each person sees only their own (admins always see all). The server decides; the screen follows.
const fs = require('fs');
const path = require('path');
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until, makePng, readTenantDb } = require('./helpers');

const t = suite('Visit pictures: who can see them');

(async () => {
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com' } });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', vic: 'Vic Visitor', zoe: 'Zoe Zhang', pat: 'Pat Patient' });
    const adm = asUser(users.sam), vic = asUser(users.vic), zoe = asUser(users.zoe), pat = asUser(users.pat);
    const png = path.join(S.DATA, 'visit.png'); makePng(png, 200, 150);
    const PHOTO = 'data:image/png;base64,' + fs.readFileSync(png).toString('base64');
    const setConfig = (config, who = adm) => call(S, '/api/admin/config', { config }, who);
    const mem = async who => (await call(S, '/api/memories', undefined, who)).j.memories;
    const names = list => list.map(m => m.name).sort().join(',');

    // Vic and Zoe each book a visit and add a picture. Pat, the person being visited, has not booked anything.
    const slots = (await call(S, '/api/week', undefined, adm)).j.days.flatMap(d => d.slots.filter(s => !s.past && !s.block).map(s => ({ date: d.date, start: s.start })));
    const book = async (who, name, slot) => {
      const r = await call(S, '/api/book', { name, partySize: 1, date: slot.date, start: slot.start, photo: PHOTO }, who);
      t.ok(r.ok && r.j.created.length === 1, `${name} books a visit with a picture`);
      const mine = (await call(S, '/api/mine', undefined, who)).j.bookings.find(x => x.date === slot.date && x.start === slot.start);
      t.ok(mine && mine.photos.length === 1, `${name}'s visit holds the picture`);
      return { id: mine.id, file: mine.photos[0] };
    };
    const vicVisit = await book(vic, 'Vic Visitor', slots[0]);
    const zoeVisit = await book(zoe, 'Zoe Zhang', slots[1]);

    // ---------- on by default
    let c = (await call(S, '/api/week', undefined, pat)).j.config;
    t.ok(c.sharePictures === true, 'a board shares visit pictures by default, and tells everyone so');
    let m = await mem(pat);
    t.ok(m.length === 2 && names(m) === 'Vic Visitor,Zoe Zhang', 'Pat, who booked nothing, sees both visitors\' pictures: ' + names(m));
    t.ok(m.every(x => x.mine === false && x.canChange === false && x.photos.length === 1), 'none of them is marked as Pat\'s, and Pat may not change any');
    const img = await fetch(S.base + `/booking-photos/${vicVisit.file}`, { headers: pat });
    t.ok(img.status === 200 && img.headers.get('content-type') === 'image/png', 'and the picture itself opens for Pat');
    m = await mem(vic);
    t.ok(m.length === 2 && m.find(x => x.id === vicVisit.id).mine === true && m.find(x => x.id === vicVisit.id).canChange === true && m.find(x => x.id === zoeVisit.id).canChange === false, 'Vic sees both, and may change only his own');
    m = await mem(adm);
    t.ok(m.length === 2 && m.every(x => x.canChange === true), 'the admin sees both and may change both');
    let r = await call(S, '/api/photo/remove', { id: vicVisit.id, file: vicVisit.file }, pat);
    t.ok(r.status === 404 && (await mem(vic)).length === 2, 'Pat cannot remove a visitor\'s picture');
    r = await call(S, '/api/photo/add', { id: vicVisit.id, photo: PHOTO }, zoe);
    t.ok(r.status === 404, 'and Zoe cannot add one to Vic\'s visit');
    r = await call(S, '/api/memories');
    t.ok(r.status === 401, 'signed out, nothing is shown');

    // ---------- only admins may change it
    r = await setConfig({ sharePictures: false }, pat);
    t.ok(r.status === 403 && (await mem(pat)).length === 2, 'a visitor cannot turn it off');
    r = await setConfig({ sharePictures: false });
    t.ok(r.ok && r.j.config.sharePictures === false, 'an admin turns it off');
    t.ok(readTenantDb(S.DATA).config.sharePictures === false, 'it is written to the board\'s data');

    // ---------- off: each person sees only their own
    t.ok((await mem(pat)).length === 0, 'Pat now sees none');
    m = await mem(vic);
    t.ok(m.length === 1 && m[0].id === vicVisit.id && m[0].mine, 'Vic sees only his own');
    m = await mem(zoe);
    t.ok(m.length === 1 && m[0].id === zoeVisit.id, 'Zoe sees only hers');
    t.ok((await mem(adm)).length === 2, 'the admin still sees both');
    t.ok((await call(S, '/api/week', undefined, pat)).j.config.sharePictures === false, 'and everyone is told it is off');

    // ---------- on again, and what a name shows when the board hides names
    r = await setConfig({ sharePictures: true, showNames: false });
    t.ok(r.ok && r.j.config.sharePictures === true, 'turned on again');
    m = await mem(pat);
    t.ok(m.length === 2 && m.every(x => x.name === 'A visitor'), 'with names hidden, Pat sees "A visitor", not the names: ' + names(m));
    m = await mem(vic);
    t.ok(m.find(x => x.id === vicVisit.id).name === 'Vic Visitor' && m.find(x => x.id === zoeVisit.id).name === 'A visitor', 'Vic sees his own name and not Zoe\'s');
    t.ok(names(await mem(adm)) === 'Vic Visitor,Zoe Zhang', 'the admin sees the names');
    await setConfig({ showNames: true });

    // ---------- a board saved before this setting existed shares them, and a save that does not mention it leaves it alone
    await S.patchDb(d => { delete d.config.sharePictures; });
    t.ok((await call(S, '/api/week', undefined, pat)).j.config.sharePictures === true && (await mem(pat)).length === 2, 'a board from before the setting existed shares them (on by default)');
    await setConfig({ sharePictures: false });
    await setConfig({ title: 'Ward visits' });
    t.ok((await mem(pat)).length === 0, 'saving something else leaves it as it was');
    await S.restart();
    t.ok((await mem(pat)).length === 0 && (await mem(vic)).length === 1, 'and it survives a restart');
    await setConfig({ sharePictures: true });

    // ---------- on the screen
    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      await setConfig({ sharePictures: true });

      // Pat opens Photos
      const p = await openAs(b, S, users.pat, { path: '/photos', scale: 1 });
      await p.waitForSelector('.polaroid', { timeout: 15000 });
      const caps = (await p.locator('.polaroid .cap').allInnerTexts()).map(x => x.split('\n')[0]).sort();
      t.ok(caps.length === 2 && caps.join(',') === 'Vic Visitor,Zoe Zhang', `${kind}: Pat sees both visitors' pictures under Visit memories: ` + caps.join(','));
      t.ok(/Picture from Vic Visitor's visit/.test(await p.locator('.polaroid').first().getAttribute('aria-label') + await p.locator('.polaroid').nth(1).getAttribute('aria-label')), `${kind}: with a label that says whose it is`);
      await p.locator('.polaroid').first().click();
      await p.waitForSelector('.lightbox', { timeout: 5000 });
      t.ok(await p.locator('.lightbox .lb-delete').count() === 0, `${kind}: Pat can open one full size, with no Delete button`);
      await p.keyboard.press('Escape'); await wait(500);

      // Vic: Delete only on his own
      const v = await openAs(b, S, users.vic, { path: '/photos', scale: 1 });
      await v.waitForSelector('.polaroid', { timeout: 15000 });
      const own = v.locator('.polaroid', { hasText: 'You' }), other = v.locator('.polaroid', { hasText: 'Zoe Zhang' });
      await other.click(); await v.waitForSelector('.lightbox', { timeout: 5000 });
      t.ok(await v.locator('.lightbox .lb-delete').count() === 0, `${kind}: Vic has no Delete on Zoe's picture`);
      await v.keyboard.press('Escape'); await wait(500);
      await own.click(); await v.waitForSelector('.lightbox', { timeout: 5000 });
      t.ok(await v.locator('.lightbox .lb-delete').count() === 1, `${kind}: but has Delete on his own`);
      t.ok(v.errs.length === 0 && p.errs.length === 0, `${kind}: nothing broken in the console` + [...v.errs, ...p.errs].slice(0, 3).join(' | '));
      await v.ctx.close();

      // The admin turns it off and on from Admin → Board
      const a = await openAs(b, S, users.sam, { path: '/admin/board', scale: 1 });
      await a.waitForSelector('text=Visit pictures', { timeout: 15000 });
      const card = a.locator('.help', { hasText: 'Visit pictures' }).filter({ hasText: 'Who can see them' });
      t.ok(/Who can see them\s*Everyone on this board/.test(await card.innerText()), `${kind}: the Board tab says everyone can see them`);
      await card.getByRole('button', { name: 'Make them private' }).click();
      t.ok(await until(async () => readTenantDb(S.DATA).config.sharePictures === false, 6000, 100), `${kind}: Make them private turns it off`);
      t.ok(await until(async () => /Only the person who added them/.test(await card.innerText()) && await card.getByRole('button', { name: 'Let everyone see them' }).count() === 1, 6000, 100), `${kind}: the card says so and offers the way back`);
      await p.reload(); await p.waitForSelector('.mosaic, .empty-state', { timeout: 15000 }); await wait(500);
      t.ok(await p.locator('.polaroid').count() === 0 && !/Visit memories/.test(await p.locator('body').innerText()), `${kind}: Pat now sees no Visit memories`);
      await card.getByRole('button', { name: 'Let everyone see them' }).click();
      const sheet = a.locator('.scrim:not(.closing) .sheet');
      await sheet.waitFor({ timeout: 5000 });
      t.ok(/Let everyone on this board see visit pictures/.test(await sheet.innerText()) && readTenantDb(S.DATA).config.sharePictures === false, `${kind}: turning it on asks first, and has not changed anything yet`);
      await sheet.getByRole('button', { name: 'Keep them private' }).click(); await wait(700);
      t.ok(readTenantDb(S.DATA).config.sharePictures === false, `${kind}: Keep them private leaves it off`);
      await card.getByRole('button', { name: 'Let everyone see them' }).click();
      await sheet.waitFor({ timeout: 5000 });
      await sheet.getByRole('button', { name: 'Let everyone see them' }).click();
      t.ok(await until(async () => readTenantDb(S.DATA).config.sharePictures === true, 6000, 100), `${kind}: confirming turns it on`);
      await p.reload(); await p.waitForSelector('.polaroid', { timeout: 15000 });
      t.ok(await p.locator('.polaroid').count() === 2, `${kind}: and Pat sees them again`);
      t.ok(a.errs.length === 0, `${kind}: (admin) nothing broken in the console` + a.errs.slice(0, 3).join(' | '));
      await a.ctx.close(); await p.ctx.close();
    }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
