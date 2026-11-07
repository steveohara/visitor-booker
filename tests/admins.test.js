'use strict';
// Admin accounts: with email on and MASTER_ACCOUNT set, only admin accounts can open the admin section (the shared password no longer does),
// the master account is always an admin, admins make and remove other admins (never themselves, never the master), and every admin is emailed
// when a visit is booked or cancelled. Without MASTER_ACCOUNT the admin password works as before (the other tests cover that).
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('./helpers');

(async () => {
  const t = suite('Admin accounts');
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: '  Sam@Example.com ' } });   // spaces and capitals are tidied
  const browser = await launch('chrome');
  let L = null;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom <b>Becker</b>', zoe: 'Zoe Lane' });
    const as = k => asUser(users[k]);
    const me = async k => (await call(S, '/api/auth/me', undefined, as(k))).j;
    const check = async (k, extra = {}) => (await call(S, '/api/admin/check', undefined, { ...as(k), ...extra })).status;
    const setAdmin = (k, who, admin) => call(S, '/api/admin/users/admin', { id: users[who].id, admin }, as(k));

    // ---------- who is an admin
    const m = await me('sam');
    t.ok(m.adminRoles === true && m.user.admin === true && m.user.master === true, 'the account named in MASTER_ACCOUNT is the master admin (the address is matched without spaces or capitals)');
    t.ok((await me('priya')).user.admin === false, 'other accounts are not admins to begin with');
    t.ok(await check('sam') === 200, 'the master opens the admin section with no password');
    t.ok(await check('priya') === 403 && await check('priya', S.adminHeaders) === 403, 'anyone else is refused, even with the old admin password');
    const r403 = await call(S, '/api/admin/users', undefined, { ...as('priya'), ...S.adminHeaders });
    t.ok(r403.status === 403 && /Only admins/.test(r403.j.error) && !r403.j.users, 'and gets none of the admin data (here the Users list): "' + r403.j.error + '"');
    for (let i = 0; i < 10; i++) await call(S, '/api/admin/check', undefined, { ...as('priya'), 'x-admin': 'guess' + i });
    t.ok(await check('sam') === 200, 'refused requests do not lock out the real admins (there is no password to guess)');
    const wk = (await call(S, '/api/week?days=7', undefined, as('priya'))).j;
    t.ok(wk.admin === false, 'the week view does not treat a non-admin as the admin');

    // ---------- the Users list says who the admins are
    let list = (await call(S, '/api/admin/users', undefined, as('sam'))).j;
    const row = k => list.users.find(u => u.id === users[k].id);
    t.ok(list.roles === true && list.me === users.sam.id && row('sam').admin && row('sam').master && !row('priya').admin, 'the Users list marks the master admin, and says who is looking');

    // ---------- making and removing admins
    let r = await setAdmin('sam', 'priya', true);
    t.ok(r.ok && (await me('priya')).user.admin === true && await check('priya') === 200, 'the master makes Priya an admin, and she can open the admin section');
    r = await setAdmin('priya', 'tom', true);
    t.ok(r.ok && await check('tom') === 200, 'an admin who is not the master can make someone else an admin too');
    r = await setAdmin('priya', 'tom', false);
    t.ok(r.ok && await check('tom') === 403 && (await me('tom')).user.admin === false, 'and stop them being one: they are refused straight away');
    r = await setAdmin('priya', 'priya', false);
    t.ok(r.status === 400 && /yourself/.test(r.j.error) && await check('priya') === 200, 'nobody can stop themselves being an admin: "' + r.j.error + '"');
    r = await setAdmin('sam', 'sam', false);
    t.ok(r.status === 400 && await check('sam') === 200, 'not even the master');
    r = await setAdmin('priya', 'sam', false);
    t.ok(r.status === 400 && /master account/.test(r.j.error) && await check('sam') === 200, 'nobody can stop the master being an admin: "' + r.j.error + '"');
    r = await setAdmin('tom', 'tom', true);
    t.ok(r.status === 403 && await check('tom') === 403, 'someone who is not an admin cannot make themselves (or anyone) an admin');
    await call(S, '/api/auth/signup', { name: 'Una Confirmed', email: 'una@example.com', password: 'correct-horse-9' });
    const una = (await call(S, '/api/admin/users', undefined, as('sam'))).j.users.find(u => u.email === 'una@example.com');
    r = await call(S, '/api/admin/users/admin', { id: una.id, admin: true }, as('sam'));
    t.ok(r.status === 400 && /confirmed/.test(r.j.error), 'an account that has not been confirmed cannot be made an admin');

    // ---------- protecting the master and yourself
    r = await call(S, '/api/admin/users/block', { id: users.sam.id, blocked: true }, as('priya'));
    t.ok(r.status === 400 && /master/.test(r.j.error) && await check('sam') === 200, 'the master account cannot be blocked');
    r = await call(S, '/api/admin/users/delete', { id: users.sam.id, confirm: 'DELETE' }, as('priya'));
    t.ok(r.status === 400 && (await me('sam')).user, 'or deleted');
    r = await call(S, '/api/admin/users/block', { id: users.priya.id, blocked: true }, as('priya'));
    t.ok(r.status === 400 && /your own/.test(r.j.error), 'an admin cannot block their own account');
    r = await call(S, '/api/admin/users/delete', { id: users.priya.id, confirm: 'DELETE' }, as('priya'));
    t.ok(r.status === 400, 'or delete it');
    await setAdmin('sam', 'zoe', true);
    r = await call(S, '/api/admin/users/block', { id: users.zoe.id, blocked: true }, as('sam'));
    t.ok(r.ok && (await call(S, '/api/admin/check', undefined, as('zoe'))).status === 401, 'another admin can be blocked: they are signed out at once');
    await call(S, '/api/admin/users/block', { id: users.zoe.id, blocked: false }, as('sam'));
    await setAdmin('sam', 'zoe', false);

    // ---------- the emails to admins
    const free = async n => {
      const w = (await call(S, '/api/week?days=21', undefined, as('tom'))).j, out = [];
      for (const d of w.days) for (const sl of d.slots) if (!sl.past && !sl.full && !sl.block && !d.dayBlock && d.date <= w.maxDate && !sl.bookings.length && out.length < n) out.push({ date: d.date, start: sl.start });
      return out;
    };
    const slots = await free(3);
    t.ok(slots.length === 3, 'there are free slots to book (' + slots.map(x => x.date + ' ' + x.start).join(', ') + ')');
    const mails = () => S.mail.mails;
    const since = n => mails().slice(n);
    const adminMail = list => list.filter(x => /^(Booked|Cancelled): /.test(x.subject));
    let n0 = mails().length;
    r = await call(S, '/api/book', { ...slots[0], name: 'Tom <b>Becker</b>', partySize: 2, contact: '07700 900123', note: 'Bringing <flowers>' }, as('tom'));
    t.ok(r.ok, 'Tom books a visit');
    await until(async () => adminMail(since(n0)).length >= 2, 3000);
    let got = adminMail(since(n0));
    const to = got.map(x => x.to.join()).sort().join();
    t.ok(to === 'priya@example.com,sam@example.com', 'every admin is emailed about it (the master and Priya), and nobody else: ' + to);
    const one = got[0];
    t.ok(/^Booked: Tom <b>Becker<\/b>, \w+day \d+ \w+, \d\d:\d\d–\d\d:\d\d$/.test(one.subject), 'the subject says who and when: ' + one.subject);
    t.ok(/Tom <b>Becker<\/b> booked a visit\./.test(one.text) && /People: 2 people/.test(one.text) && /07700 900123/.test(one.text) && /Bringing <flowers>/.test(one.text) && /tom@example\.com/.test(one.text) && /because you are an admin/.test(one.text), 'it says who booked, the slot, how many people, their phone, note and account, and why the admin is getting it');
    t.ok(!/<b>Becker<\/b>|<flowers>/.test(one.html) && /Tom &lt;b&gt;Becker&lt;\/b&gt;/.test(one.html), 'names and notes are escaped in the email, so nothing typed can change it');
    t.ok(since(n0).some(x => x.to.join() === 'tom@example.com' && /^Visit confirmed/.test(x.subject)), 'Tom still gets his own confirmation');

    // a repeating booking: one email per admin listing every visit
    n0 = mails().length;
    const wkly = await free(1);
    r = await call(S, '/api/book', { ...wkly[0], name: 'Tom Becker', partySize: 1, repeatWeeks: 2 }, as('tom'));
    await until(async () => adminMail(since(n0)).length >= 2, 3000);
    got = adminMail(since(n0));
    t.ok(got.length === 2 && got.every(x => (x.text.match(/^- /gm) || []).length === r.j.created.length), `a repeating booking sends one email to each admin, listing all ${r.j.created.length} visits`);

    // cancelling
    const mine = (await call(S, '/api/week?days=21', undefined, as('tom'))).j.days.flatMap(d => d.slots.flatMap(sl => sl.bookings.filter(b => b.mine).map(b => ({ ...b, date: d.date, start: sl.start }))));
    n0 = mails().length;
    r = await call(S, '/api/cancel', { id: mine.find(b => b.date === slots[0].date && b.start === slots[0].start).id }, as('tom'));
    await until(async () => adminMail(since(n0)).length >= 2, 3000);
    got = adminMail(since(n0));
    t.ok(r.ok && got.length === 2 && got.every(x => /^Cancelled: Tom <b>Becker<\/b>, /.test(x.subject) && /cancelled a visit/.test(x.text)), 'when Tom cancels, every admin is told which visit was cancelled');

    // an admin acting: the others are told, the admin who did it is not, and it says who did it
    n0 = mails().length;
    r = await call(S, '/api/admin/book', { ...(await free(1))[0], name: 'Zoe Lane', userId: users.zoe.id, partySize: 1 }, as('priya'));
    await until(async () => adminMail(since(n0)).length >= 1, 3000); await wait(300);
    got = adminMail(since(n0));
    t.ok(r.ok && got.map(x => x.to.join()).join() === 'sam@example.com', 'when Priya (an admin) books for Zoe, the other admin is told, and Priya is not');
    t.ok(/Priya Nair \(an admin\) booked a visit for Zoe Lane\./.test(got[0].text) && /zoe@example\.com/.test(got[0].text), 'and it says Priya booked it for Zoe');
    const zoeVisit = (await call(S, '/api/week?days=21', undefined, as('sam'))).j.days.flatMap(d => d.slots.flatMap(sl => sl.bookings.filter(b => b.name === 'Zoe Lane')))[0];   // Zoe was signed out when she was blocked, so the admin's view is used
    n0 = mails().length;
    await call(S, '/api/admin/cancel', { id: zoeVisit.id }, as('sam'));
    await until(async () => adminMail(since(n0)).length >= 1, 3000); await wait(300);
    got = adminMail(since(n0));
    t.ok(got.map(x => x.to.join()).join() === 'priya@example.com' && /Sam Okafor \(an admin\) cancelled a visit for Zoe Lane\./.test(got[0].text), 'when the master cancels Zoe\'s visit, Priya is told who cancelled it');
    n0 = mails().length;
    await call(S, '/api/book', { ...(await free(1))[0], name: 'Sam Okafor', partySize: 1 }, as('sam'));
    await until(async () => adminMail(since(n0)).length >= 1, 3000); await wait(300);
    t.ok(adminMail(since(n0)).map(x => x.to.join()).join() === 'priya@example.com', 'an admin booking their own visit: only the other admins are told');

    // someone who stops being an admin stops getting them
    await setAdmin('sam', 'priya', false);
    n0 = mails().length;
    const more = await free(1);
    await call(S, '/api/book', { ...more[0], name: 'Tom Becker', partySize: 1 }, as('tom'));
    await wait(800);
    t.ok(adminMail(since(n0)).map(x => x.to.join()).join() === 'sam@example.com', 'once Priya is no longer an admin, only the master is emailed');
    await setAdmin('sam', 'priya', true);

    // the calendar feed still works for admins
    const ics = (await call(S, '/api/admin/check', undefined, as('sam'))).j.icsPath;
    const feed = await fetch(S.base + ics);
    t.ok(/^\/ics\/all-[A-Za-z0-9_-]{24}\.ics$/.test(ics) && feed.ok && /BEGIN:VCALENDAR/.test(await feed.text()), 'the admins\' calendar feed of every visit still works');

    // ---------- in the browser
    const p = await openAs(browser, S, users.sam, { path: '/admin/users' });
    await p.waitForSelector('.item');
    t.ok(await p.evaluate(() => !document.querySelector('input[placeholder="Admin password"]')) && await p.evaluate(() => !!document.querySelector('.tabs button[aria-label="Admin"]')), 'the master opens Admin → Users with no password to type, and has an Admin tab');
    const card = name => p.locator('.item', { hasText: name });
    t.ok(/Master admin/.test(await card('Sam Okafor').innerText()) && /You/.test(await card('Sam Okafor').innerText()) && /Admin/.test(await card('Priya Nair').innerText()), 'the cards show the master admin, "You", and the other admin');
    const samBtns = await card('Sam Okafor').locator('.user-actions button').allInnerTexts();
    t.ok(!samBtns.some(x => /admin|Block|Delete/i.test(x)), 'on your own card there is no admin button, and no Block or Delete: ' + samBtns.join(', '));
    t.ok(/Stop being admin/.test((await card('Priya Nair').locator('.user-actions').innerText())), 'another admin has "Stop being admin…"');
    await card('Zoe Lane').locator('button:has-text("Make admin…")').click();
    await p.waitForSelector('.sheet'); const sheetText = await p.innerText('.sheet');
    t.ok(/Make Zoe Lane an admin\?/.test(sheetText) && /everything you can/.test(sheetText) && /email whenever a visit is booked or cancelled/.test(sheetText), 'making someone an admin asks first, and says what it means');
    await p.click('.sheet button[type=submit]');
    t.ok(await until(async () => /Admin/.test(await card('Zoe Lane').innerText()) && /Stop being admin/.test(await card('Zoe Lane').innerText()), 4000), 'after confirming, Zoe\'s card says Admin');
    t.ok((await call(S, '/api/admin/users', undefined, as('sam'))).j.users.find(u => u.id === users.zoe.id).admin === true, 'and she is an admin on the server');
    t.ok(!(await card('Una Confirmed').locator('button:has-text("Make admin")').count()), 'an unconfirmed account has no "Make admin…" button');
    t.ok(p.errs.length === 0, 'no page errors ' + p.errs.join(' | '));
    await p.ctx.close();
    const q = await openAs(browser, S, users.priya, { path: '/admin/users' });
    await q.waitForSelector('.item');
    const masterBtns = await q.locator('.item', { hasText: 'Sam Okafor' }).locator('.user-actions').innerText();
    t.ok(!/admin…|Block|Delete/.test(masterBtns) && /always an admin/.test(masterBtns), 'to another admin, the master\'s card has no admin, Block or Delete buttons, and says why');
    await q.ctx.close();

    // ---------- Admin -> Users fills the window and only the cards scroll, with the summary, sort bar and build line staying put
    await S.patchDb(d => { for (let i = 0; i < 20; i++) d.users.push({ id: 'extra' + i, key: 'extrakey' + i, email: `extra${i}@example.com`, name: `Extra Person ${i}`, verified: true, createdAt: Date.now() }); });
    const u = await openAs(browser, S, users.sam, { path: '/admin/users', viewport: { width: 430, height: 800 }, scale: 1 });
    await u.waitForSelector('.users-panel .list .item');
    const listInfo = await u.$eval('.users-panel .list', e => ({ scroll: e.scrollHeight, client: e.clientHeight }));
    t.ok(listInfo.scroll > listInfo.client, `the Users list scrolls inside its own box once there are enough accounts (${listInfo.scroll}px of cards in a ${listInfo.client}px box)`);
    t.ok(!(await u.$eval('.view', e => e.scrollHeight > e.clientHeight + 2)), 'the page itself does not need to scroll; the list does that internally');
    const sortTop = await u.$eval('.sort-bar', e => e.getBoundingClientRect().top);
    await u.locator('.users-panel .list').hover();
    await u.mouse.wheel(0, 400); await wait(300);
    t.ok(await u.$eval('.users-panel .list', e => e.scrollTop) > 0, 'scrolling the list actually moves it');
    t.ok(await u.$eval('.sort-bar', e => e.getBoundingClientRect().top) === sortTop, 'and the summary and sort bar above it stay exactly where they were');
    t.ok(/Build /.test(await u.evaluate(() => document.body.innerText)), 'the build line stays visible, pinned below the list');
    t.ok(u.errs.length === 0, 'no page errors on the long Users list ' + u.errs.join(' | '));
    await u.ctx.close();

    // ---------- Admin -> Insights fills the window too: the seg tabs stay put, only the KPIs/charts scroll
    const ins = await openAs(browser, S, users.sam, { path: '/admin/insights', viewport: { width: 430, height: 700 }, scale: 1 });
    await ins.waitForSelector('.insights-panel'); await wait(400);
    const insInfo = await ins.$eval('.insights-panel', e => ({ scroll: e.scrollHeight, client: e.clientHeight }));
    t.ok(insInfo.scroll > insInfo.client, `the Insights charts scroll inside their own box (${insInfo.scroll}px of content in a ${insInfo.client}px box)`);
    t.ok(!(await ins.$eval('.view', e => e.scrollHeight > e.clientHeight + 2)), 'the page itself does not need to scroll; the charts do that internally');
    const segBottom = await ins.$eval('.seg', e => e.getBoundingClientRect().bottom);
    const insBox = await ins.$eval('.insights-panel', e => e.getBoundingClientRect());
    await ins.mouse.move(insBox.x + insBox.width / 2, insBox.y + insBox.height / 2);
    await ins.mouse.wheel(0, 400); await wait(300);
    t.ok(await ins.$eval('.insights-panel', e => e.scrollTop) > 0, 'scrolling over the charts moves them');
    t.ok(await ins.$eval('.seg', e => e.getBoundingClientRect().bottom) === segBottom, 'and the Schedule/Insights/Users tabs above stay exactly where they were');
    t.ok(ins.errs.length === 0, 'no page errors on Insights ' + ins.errs.join(' | '));
    await ins.ctx.close();

    const n = await openAs(browser, S, users.tom, { path: '/admin' });
    await wait(1500);
    t.ok(new URL(n.url()).pathname === '/' && await n.evaluate(() => !document.querySelector('.tabs button[aria-label="Admin"]')) && /Only admins can open the admin section/.test(await n.innerText('body')), 'someone who is not an admin has no Admin tab, and /admin says only admins can open it and shows Book a visit');
    t.ok(n.errs.length === 0, 'no page errors for a non-admin ' + n.errs.join(' | '));
    await n.ctx.close();

    // ---------- without MASTER_ACCOUNT nothing changes: the password, and no emails to anyone
    L = await startApp({ accounts: true });
    const lu = await makeUsers(L, { sam: 'Sam Okafor' });
    t.ok((await call(L, '/api/admin/check', undefined, asUser(lu.sam))).status === 403 && (await call(L, '/api/admin/check', undefined, { ...asUser(lu.sam), ...L.adminHeaders })).status === 200, 'without MASTER_ACCOUNT the admin section still uses the admin password');
    t.ok((await call(L, '/api/auth/me', undefined, asUser(lu.sam))).j.adminRoles === false, 'and the app knows admins are not accounts there');
    const r2 = await call(L, '/api/admin/users/admin', { id: lu.sam.id, admin: true }, { ...asUser(lu.sam), ...L.adminHeaders });
    t.ok(r2.status === 400 && /MASTER_ACCOUNT/.test(r2.j.error), 'and nobody can be made an admin, with a reason that names MASTER_ACCOUNT');
    const lw = (await call(L, '/api/week?days=21', undefined, asUser(lu.sam))).j;
    const ls = lw.days.flatMap(d => d.slots.filter(sl => !sl.past && !sl.full && !sl.block && !d.dayBlock).map(sl => ({ date: d.date, start: sl.start })))[0];
    const ln = L.mail.mails.length;
    await call(L, '/api/book', { ...ls, name: 'Sam Okafor', partySize: 1 }, asUser(lu.sam)); await wait(800);
    t.ok(L.mail.mails.slice(ln).every(x => !/^(Booked|Cancelled): /.test(x.subject)), 'no admin emails are sent there');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); if (L) await L.close(); }
  process.exit(t.done() ? 1 : 0);
})();
