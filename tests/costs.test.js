'use strict';
// Texts (off by default, a monthly allowance per board, one budget and a kill
// switch for the site), the cap on pictures, visit pictures that expire, the warning for a board nobody uses, small bodies for anyone not
// signed in, and the operator (sign-in, numbers only, suspend, delete, message an owner, erase someone on request).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { suite, startApp, makeUsers, stubServer, wait, until, approveBoard } = require('./helpers');

const t = suite('Costs and the operator');

async function req(S, url, { body, headers = {}, method } = {}) {
  try {
    const r = await fetch(S.base + url, { method: method || (body === undefined ? 'GET' : 'POST'), redirect: 'manual',
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch {}
    const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []);
    const setCookie = sc.find(c => c.startsWith('vs=')) || sc.find(c => c.startsWith('vo=')) || '';
    return { status: r.status, ok: r.ok, j, text, setCookie, cookie: setCookie.split(';')[0] };
  } catch (e) { return { status: 0, ok: false, j: {}, text: '', setCookie: '', cookie: '' }; }
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const hashOf = pw => { const salt = crypto.randomBytes(16); return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`; };

(async () => {
  const sms = await stubServer(() => ({ body: { messages: [{ status: '0' }] } }));
  const OPPW = 'operator-password-123';
  const S = await startApp({ accounts: true, env: {
    ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', VONAGE_API_KEY: 'k', VONAGE_API_SECRET: 's', VONAGE_SMS_URL: sms.base + '/sms',
    SMS_TENANT_ALLOWANCE: '2', SMS_MONTHLY_BUDGET: '4', STORAGE_CAP_MB: '0.0004', ARCHIVE_AFTER_MONTHS: '0', OPERATOR_EMAIL: 'op@example.com', OPERATOR_PASSWORD_HASH: hashOf(OPPW) } });
  const plain = await startApp({ accounts: true });   // no operator settings
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const recOf = slug => Object.values(plat().tenants).find(r => r.slug === slug);
    const dirOf = slug => path.join(S.DATA, 'tenants', recOf(slug).id);
    const mailsTo = email => S.mail.mails.filter(m => m.to[0] === email);
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

    const makeBoard = async (email, name, boardName) => {
      const m = await req(S, '/api/platform/boards/create', { body: { email, name, boardName, password: 'board-owner-pw-1' } });
      await wait(150);
      const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { body: { email, code: S.mail.code() } });
      await approveBoard(S, m.j.slug);
      return { slug: m.j.slug, owner: { cookie: v.cookie }, ownerId: v.j.user && v.j.user.id, email };
    };
    const join = async (b, name, email) => {
      const inv = await req(S, `/b/${b.slug}/api/admin/board`, { headers: b.owner });
      await req(S, `/b/${b.slug}/api/auth/signup`, { body: { name, email, password: 'visitor-pass-1', accessCode: inv.j.joinCode } });
      await wait(150);
      const v = await req(S, `/b/${b.slug}/api/auth/verify`, { body: { email, code: S.mail.code() } });
      return { cookie: v.cookie, id: v.j.user && v.j.user.id };
    };
    const ward = await makeUsers(S, { sam: 'Sam Okafor' });
    const A = await makeBoard('owa@example.com', 'Owa Alpha', 'Board A'), B = await makeBoard('owb@example.com', 'Owb Beta', 'Board B');
    const C = await makeBoard('owc@example.com', 'Owc Gamma', 'Board C'), D = await makeBoard('owd@example.com', 'Owd Delta', 'Board D');
    const visA = await join(A, 'Vic A', 'vica@example.com');
    const text = async (b, owner, bookingId) => req(S, `/b/${b.slug}/api/admin/bookings/message`, { body: { bookingId, via: 'sms', message: 'Hello' }, headers: owner });
    const bookWithPhone = async (b, who) => {
      await req(S, `/b/${b.slug}/api/book`, { body: { name: 'Vic', date: day, start: '15:00', contact: '07700900123' }, headers: { cookie: who.cookie } });
      const mine = await req(S, `/b/${b.slug}/api/mine`, { headers: { cookie: who.cookie } });
      return ((mine.j.bookings || mine.j.mine || [])[0] || {}).id;
    };
    const smsSeen = () => sms.seen.length;

    // ---------- texts: off by default on a new board, on for the original ward ----------
    const cfg = async (b) => (await req(S, `${b ? '/b/' + b.slug : ''}/api/week`, { headers: b ? A.owner : { cookie: ward.sam.cookie } })).text;
    t.ok(/"smsReminders":true/.test(await cfg(null)), 'the original ward still offers text reminders');
    t.ok(/"smsReminders":false/.test(await cfg(A)), 'a new board does not offer text reminders until its owner turns them on');
    const u0 = await req(S, `/b/${A.slug}/api/admin/usage`, { headers: A.owner });
    t.ok(u0.ok && u0.j.sms.on === false && u0.j.sms.allowance === 2 && u0.j.sms.left === 2 && u0.j.storage.capBytes > 0, 'the owner sees texts off, an allowance of 2, and the space cap');
    t.ok((await req(S, `/b/${A.slug}/api/admin/usage`, { headers: { cookie: visA.cookie } })).status === 403, 'a visitor cannot see usage');
    const bkA = await bookWithPhone(A, visA);
    const off = await text(A, A.owner, bkA);
    t.ok(off.j.ok === false && /switched off/i.test(off.j.problem || '') && smsSeen() === 0, 'a text from a board with texts off is refused in plain words and nothing goes to the text service');
    t.ok((await req(S, `/b/${A.slug}/api/admin/sms`, { body: { on: true }, headers: { cookie: visA.cookie } })).status === 403, 'a visitor cannot switch texts on');
    t.ok((await req(S, `/b/${A.slug}/api/admin/sms`, { body: { on: true }, headers: A.owner })).j.on === true && /"smsReminders":true/.test(await cfg(A)), 'the owner switches texts on, and the booking form offers them');

    // ---------- the allowance for one board ----------
    const t1 = await text(A, A.owner, bkA), t2 = await text(A, A.owner, bkA), t3 = await text(A, A.owner, bkA);
    t.ok(t1.j.ok && t2.j.ok && smsSeen() === 2, 'two texts go out');
    t.ok(t3.j.ok === false && /used its texts/i.test(t3.j.problem || '') && smsSeen() === 2, 'the third is stopped by the board\'s allowance, and not sent');
    const u1 = (await req(S, `/b/${A.slug}/api/admin/usage`, { headers: A.owner })).j.sms;
    t.ok(u1.used === 2 && u1.left === 0, 'usage says 2 used and 0 left');
    await text(A, A.owner, bkA);
    t.ok(await until(() => mailsTo('owa@example.com').some(m => /used its texts/i.test(m.subject)), 3000, 50) && mailsTo('owa@example.com').filter(m => /used its texts/i.test(m.subject)).length === 1, 'the owner is emailed once that texts have paused');

    // ---------- the budget for the whole site, and its alerts ----------
    const bB = await (async () => { await req(S, `/b/${B.slug}/api/admin/sms`, { body: { on: true }, headers: B.owner }); return bookWithPhone(B, await join(B, 'Vic B', 'vicb@example.com')); })();
    const b1 = await text(B, B.owner, bB), b2 = await text(B, B.owner, bB);
    t.ok(b1.j.ok && b2.j.ok && smsSeen() === 4, 'board B sends two, which uses the site\'s whole budget of 4');
    await req(S, `/b/${C.slug}/api/admin/sms`, { body: { on: true }, headers: C.owner });
    const visC = await join(C, 'Vic C', 'vicc@example.com'), bC = await bookWithPhone(C, visC);
    const over = await text(C, C.owner, bC);
    t.ok(over.j.ok === false && /whole|site has used/i.test(over.j.problem || '') && smsSeen() === 4, 'board C is stopped by the site\'s budget');
    await until(() => mailsTo('op@example.com').some(m => /100%/.test(m.subject)), 3000, 50);
    const alerts = mailsTo('op@example.com').map(m => m.subject);
    t.ok(alerts.some(s => /50%/.test(s)) && alerts.some(s => /80%/.test(s)) && alerts.some(s => /100%/.test(s)) && new Set(alerts.filter(s => /%/.test(s))).size === alerts.filter(s => /%/.test(s)).length, 'the operator is emailed at 50, 80 and 100 per cent, once each');

    // ---------- the operator ----------
    t.ok((await req(plain, '/api/operator/summary')).status === 404 && (await req(plain, '/api/operator/login', { body: { email: 'op@example.com', password: OPPW } })).status === 404, 'with no operator settings the operator routes do not exist');
    t.ok((await req(S, '/api/operator/summary')).status === 401 && (await req(S, '/api/operator/boards')).status === 401, 'without signing in they refuse');
    t.ok((await req(S, '/api/operator/summary', { headers: { cookie: 'vo=9999999999999.forged' } })).status === 401 && (await req(S, '/api/operator/summary', { headers: A.owner })).status === 401, 'a made-up cookie and a board owner\'s cookie are refused');
    const badEmail = await req(S, '/api/operator/login', { body: { email: 'x@example.com', password: OPPW } }), badPw = await req(S, '/api/operator/login', { body: { email: 'op@example.com', password: 'wrong-password-1' } });
    t.ok(badEmail.status === 403 && badPw.status === 403 && badEmail.text === badPw.text, 'a wrong address and a wrong password get the same answer');
    const n = S.mail.mails.length;
    const li = await req(S, '/api/operator/login', { body: { email: 'op@example.com', password: OPPW } });
    await until(() => S.mail.mails.length > n, 3000, 50);
    const opCode = (S.mail.mails[S.mail.mails.length - 1].text.match(/\b(\d{6})\b/) || [])[1];
    t.ok(li.ok && li.j.step === 'code' && opCode && S.mail.mails[S.mail.mails.length - 1].to[0] === 'op@example.com', 'the right password sends a code to the operator\'s address');
    t.ok((await req(S, '/api/operator/verify', { body: { code: '000000' } })).status === 400, 'a wrong code is refused');
    const vf = await req(S, '/api/operator/verify', { body: { code: opCode } });
    t.ok(vf.ok && /Path=\/api\/operator/.test(vf.setCookie) && /HttpOnly/.test(vf.setCookie) && /SameSite=Strict/.test(vf.setCookie), 'the right code signs in, with a cookie only for the operator routes');
    t.ok((await req(S, '/api/operator/verify', { body: { code: opCode } })).status === 400, 'and the code works once');
    const OP = { cookie: vf.cookie };
    const sum = await req(S, '/api/operator/summary', { headers: OP }), list = await req(S, '/api/operator/boards', { headers: OP });
    t.ok(sum.ok && sum.j.sms.used === 4 && sum.j.sms.budget === 4 && sum.j.boards.active >= 5, 'the summary shows the site\'s texts and how many boards there are');
    t.ok(list.ok && list.j.boards.length === 5 && list.j.boards.some(b => b.original) && !/"hash"|"code"|Vic/.test(list.text), 'the board list has no passwords, and none of what a board holds (no names of visitors)');
    t.ok(list.j.boards.find(b => b.id === recOf(A.slug).id).owners.map(o => o.email).join() === 'owa@example.com', "but it names each board's owners (name and email)");
    const rowA = list.j.boards.find(b => b.id === recOf(A.slug).id);
    t.ok(rowA && rowA.accounts === 2 && rowA.visits === 1 && rowA.smsUsed === 2 && rowA.smsAllowance === 2 && rowA.storageBytes === 0, 'each row has accounts, visits, space used and texts used');
    const idA = recOf(A.slug).id, idB = recOf(B.slug).id, idC = recOf(C.slug).id, idD = recOf(D.slug).id, idWard = plat().defaultTenant;

    // raise the budget, kill switch, per-board allowance
    t.ok((await req(S, '/api/operator/sms', { body: { budget: 10 }, headers: OP })).j.budget === 10, 'the operator raises the budget');
    const okC = await text(C, C.owner, bC);
    t.ok(okC.j.ok && smsSeen() === 5, 'and board C can text again');
    await req(S, '/api/operator/sms', { body: { killed: true }, headers: OP });
    const killed = await text(C, C.owner, bC);
    t.ok(killed.j.ok === false && /paused/i.test(killed.j.problem || '') && smsSeen() === 5 && /"smsReminders":false/.test(await cfg(A)), 'the kill switch stops every text and hides the reminder box');
    await req(S, '/api/operator/sms', { body: { killed: false }, headers: OP });
    t.ok((await req(S, '/api/operator/boards/sms', { body: { id: idA, allowance: 5 }, headers: OP })).ok && (await text(A, A.owner, bkA)).j.ok, 'the operator gives board A a bigger allowance and it can text again');
    t.ok((await req(S, '/api/operator/boards/sms', { body: { id: idWard, allowance: 1 }, headers: OP })).status === 400 && (await req(S, '/api/operator/boards/sms', { body: { id: idA, allowance: -3 }, headers: OP })).status === 400, 'the original ward and a bad number are refused');
    // a text the service refuses does not use any of the allowance
    const before = (await req(S, `/b/${A.slug}/api/admin/usage`, { headers: A.owner })).j.sms.used;
    sms.reply(() => ({ body: { messages: [{ status: '4', 'error-text': 'Bad credentials' }] } }));
    const fail = await text(A, A.owner, bkA);
    sms.reply(() => ({ body: { messages: [{ status: '0' }] } }));
    t.ok(fail.j.ok === false && (await req(S, `/b/${A.slug}/api/admin/usage`, { headers: A.owner })).j.sms.used === before, 'a text the service refuses is not counted');
    // the month turning over
    await S.patchPlatform(p => { p.sms.month = '2020-01'; p.sms.used = 99; p.tenants[idA].smsMonth = '2020-01'; });
    const afterMonth = await req(S, `/b/${A.slug}/api/admin/usage`, { headers: A.owner });
    t.ok(afterMonth.j.sms.used === 0 && (await req(S, '/api/operator/summary', { headers: OP })).j.sms.used === 0, 'a new month starts every count from nothing');

    // ---------- space for pictures ----------
    const addPic = b => req(S, `/b/${b.slug}/api/admin/pictures/add`, { body: { photo: PNG }, headers: b.owner });
    const names = []; let refused = null;
    for (let i = 0; i < 12 && !refused; i++) { const r = await addPic(B); if (r.ok) names.push(r.j.name); else refused = r; }
    t.ok(names.length >= 3 && names.length <= 7 && refused && refused.status === 413 && /space/i.test(refused.j.error), `board B can add ${names.length} pictures, then is told its space is used up`);
    const uB = (await req(S, `/b/${B.slug}/api/admin/usage`, { headers: B.owner })).j.storage;
    t.ok(uB.usedBytes > 0 && uB.usedBytes <= uB.capBytes, 'usage shows the space used, under the cap');
    t.ok((await req(S, `/b/${B.slug}/api/photo/add`, { body: { id: bB, photo: PNG }, headers: { cookie: (await req(S, `/b/${B.slug}/api/auth/login`, { body: { email: 'vicb@example.com', password: 'visitor-pass-1' } })).cookie } })).status === 413, 'visit pictures share the same space');
    await req(S, `/b/${B.slug}/api/admin/pictures/remove`, { body: { name: names[0] }, headers: B.owner });
    t.ok((await addPic(B)).ok, 'removing one makes room for another');
    let wardOk = 0; for (let i = 0; i < 8; i++) if ((await req(S, '/api/admin/pictures/add', { body: { photo: PNG }, headers: { cookie: ward.sam.cookie } })).ok) wardOk++;
    t.ok(wardOk === 8, 'the original ward has no cap');

    // ---------- visit pictures expire; a board nobody uses is warned ----------
    const visC2 = await req(S, `/b/${C.slug}/api/auth/login`, { body: { email: 'vicc@example.com', password: 'visitor-pass-1' } });
    const dayAgo = n => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    await req(S, `/b/${C.slug}/api/photo/add`, { body: { id: bC, photo: PNG }, headers: { cookie: visC2.cookie } });
    // Make C's visit 100 days old, add a second visit 80 days old that has a picture too, and make C look unused for 14 months.
    await S.patchPlatform(p => {
      const cd = path.join(S.DATA, 'tenants', p.tenants[idC].id), file = path.join(cd, 'db.json'), d = JSON.parse(fs.readFileSync(file, 'utf8'));
      const first = d.bookings[0]; first.date = dayAgo(100);
      d.bookings.push({ ...first, id: 'eighty' + crypto.randomBytes(3).toString('hex'), date: dayAgo(80), photos: first.photos.map(f => f) });
      fs.writeFileSync(file, JSON.stringify(d));
      p.tenants[idC].lastActive = dayAgo(430);
    });
    const dbC = () => JSON.parse(fs.readFileSync(path.join(dirOf(C.slug), 'db.json'), 'utf8'));
    t.ok(await until(() => dbC().bookings.find(b => b.date === dayAgo(100)).photos.length === 0, 6000, 100), 'a visit picture goes 90 days after the visit');
    t.ok(dbC().bookings.find(b => b.date === dayAgo(80)).photos.length === 1, 'and one from 80 days ago stays');
    t.ok(await until(() => mailsTo('owc@example.com').some(m => /still wanted/i.test(m.subject)), 4000, 50), 'the owner of a board unused for over a year is asked whether it is still wanted');
    t.ok(plat().tenants[idC].warnedInactive && !plat().tenants[idWard].warnedInactive, 'the warning is noted on the board, and the original ward is never sent one');
    await S.restart();
    await wait(1200);
    t.ok(mailsTo('owc@example.com').filter(m => /still wanted/i.test(m.subject)).length === 1, 'and it is not sent again after a restart');
    await req(S, `/b/${C.slug}/api/auth/me`, { headers: C.owner }); await req(S, `/b/${C.slug}/api/week`, { headers: C.owner });
    t.ok(plat().tenants[idC].lastActive === new Date().toISOString().slice(0, 10) && !plat().tenants[idC].warnedInactive, 'signing in counts as using the board, and clears the warning');
    const uC = (await req(S, `/b/${C.slug}/api/admin/usage`, { headers: C.owner })).j;
    t.ok(uC.visitPictures.keepDays === 90 && uC.visitPictures.expiringSoon === 1, 'the owner is told that one picture goes within two weeks');
    await req(S, '/api/book', { body: { name: 'Sam', date: day, start: '15:00' }, headers: { cookie: ward.sam.cookie } });
    const wm = (await req(S, '/api/mine', { headers: { cookie: ward.sam.cookie } })).j, wardId = ((wm.bookings || wm.mine || [])[0] || {}).id;
    await req(S, '/api/photo/add', { body: { id: wardId, photo: PNG }, headers: { cookie: ward.sam.cookie } });
    await S.patchDb(d => { d.bookings.forEach(b => { b.date = dayAgo(200); }); });
    await wait(1500);
    t.ok(JSON.parse(fs.readFileSync(path.join(S.DATA, 'tenants', idWard, 'db.json'), 'utf8')).bookings.some(b => (b.photos || []).length === 1), 'the original ward keeps its visit pictures however old');

    // ---------- small requests from people who are not signed in ----------
    const big = JSON.stringify({ email: 'a@example.com', junk: 'x'.repeat(100_000) });
    const bigFind = await req(S, '/api/platform/find', { body: big }), bigLogin = await req(S, `/b/${A.slug}/api/auth/login`, { body: big });
    t.ok((bigFind.status === 413 || bigFind.status === 0) && (bigLogin.status === 413 || bigLogin.status === 0), 'a large body to the platform or a sign-in is refused');
    t.ok((await req(S, '/healthz')).ok, 'and the server carries on');

    // ---------- suspend, delete, message, erase on request ----------
    t.ok((await req(S, '/api/operator/boards/status', { body: { id: idB, status: 'suspended' }, headers: OP })).ok && (await req(S, `/b/${B.slug}/api/week`, { headers: B.owner })).status === 404, 'a suspended board is not found by anyone');
    t.ok((await req(S, '/api/operator/boards/status', { body: { id: idB, status: 'active' }, headers: OP })).ok && (await req(S, `/b/${B.slug}/api/week`, { headers: B.owner })).ok, 'and opens again when the operator says so');
    // ---------- the master account of the original ward is the operator in the browser ----------
    const M = { cookie: ward.sam.cookie };
    t.ok((await req(S, '/api/operator/me', { headers: M })).j.via === 'master' && (await req(S, '/api/operator/boards', { headers: M })).ok, 'the master account, signed in on the original ward, can use the operator routes without the separate login');
    t.ok((await req(S, '/api/operator/me', { headers: A.owner })).status === 401 && (await req(S, '/api/operator/me', { headers: { cookie: (await makeUsers(S, { bystander: 'Bea Stander' })).bystander.cookie } })).status === 401 && (await req(S, '/api/operator/me')).status === 401, 'a board owner, an ordinary account on the ward and nobody are refused');
    const listM = await req(S, '/api/operator/boards', { headers: M });
    t.ok(listM.j.boards.every(b => /^[a-z0-9]{6,32}$/.test(b.slug)) && !/Vic/.test(listM.text), "the list has each board's address, owners and numbers, and none of what a board holds");
    t.ok((await req(S, '/api/operator/boards/archive', { body: { id: idB }, headers: M })).ok && (await req(S, `/b/${B.slug}/api/week`, { headers: B.owner })).status === 404 && !(await req(S, '/api/operator/boards', { headers: M })).j.boards.some(b => b.id === idB) && (await req(S, '/api/operator/archives', { headers: M })).j.archives.some(a => a.id === idB), 'archiving takes a board off the site and lists it among the archives (see archive.test.js)');
    const arcB = (await req(S, '/api/operator/archives', { headers: M })).j.archives.find(a => a.id === idB);
    t.ok((await req(S, '/api/operator/archives/restore', { body: { file: arcB.file }, headers: M })).ok && (await req(S, `/b/${B.slug}/api/week`, { headers: B.owner })).ok, 'and restoring it opens it again');
    const wrongPw = await req(S, '/api/operator/boards/delete', { body: { id: idD, confirm: 'DELETE', currentPassword: 'not-the-password' }, headers: M });
    t.ok(wrongPw.status === 403 && plat().tenants[idD], 'as the master account, deleting a board needs the password again, and a wrong one deletes nothing');
    t.ok((await req(S, '/api/operator/boards/status', { body: { id: idWard, status: 'suspended' }, headers: OP })).status === 400 && (await req(S, '/api/operator/boards/delete', { body: { id: idWard, confirm: 'DELETE' }, headers: OP })).status === 400, 'the original ward cannot be suspended or deleted from here');
    const msg = await req(S, '/api/operator/boards/message', { body: { id: idC, subject: 'Hello', message: 'Please check your board.' }, headers: OP });
    t.ok(msg.ok && msg.j.sent === 1 && !/@/.test(msg.text) && await until(() => mailsTo('owc@example.com').some(m => /Please check your board/.test(m.text)), 3000, 50), 'the operator can message an owner; the server finds the address and the operator never sees it');
    t.ok((await req(S, '/api/operator/boards/delete', { body: { id: idD }, headers: OP })).status === 400, 'deleting needs the word DELETE');
    const delD = await req(S, '/api/operator/boards/delete', { body: { id: idD, confirm: 'DELETE' }, headers: OP });
    t.ok(delD.ok && !plat().tenants[idD] && !fs.existsSync(path.join(S.DATA, 'tenants', idD)), 'the operator can delete a board, folder and all');
    const ask = { email: 'vica@example.com' };
    t.ok((await req(S, '/api/operator/erase', { body: ask, headers: OP })).status === 400 && (await req(S, '/api/operator/erase', { body: { ...ask, reference: 'T-1' }, headers: OP })).status === 400, 'an erasure on request needs a reference and a confirmation that identity was checked');
    t.ok((await req(S, '/api/operator/erase', { body: { email: 'nobody@example.com', reference: 'T-1', identityChecked: true }, headers: OP })).status === 404, 'and an address with no account');
    const er = await req(S, '/api/operator/erase', { body: { ...ask, reference: 'T-7', identityChecked: true }, headers: OP });
    t.ok(er.ok && er.j.requestId && await until(async () => (await req(S, '/api/platform/erase/status?id=' + er.j.requestId)).j.state === 'finished', 15000, 150), 'the operator starts the same erasure on request, and it finishes');
    const entry = plat().erasureLog.find(e => e.id === er.j.requestId);
    t.ok(entry && entry.via === 'operator' && entry.reference === 'T-7' && !JSON.stringify(plat()).includes('@'), 'the log says it came from the operator, with the reference and no address');
    t.ok(!JSON.parse(fs.readFileSync(path.join(dirOf(A.slug), 'db.json'), 'utf8')).users.some(u => u.email === 'vica@example.com'), 'and the person is gone from the board');
    const sum2 = await req(S, '/api/operator/summary', { headers: OP });
    t.ok(sum2.ok && Array.isArray(sum2.j.errors) && !/@/.test(sum2.text), 'the summary lists recent warnings with no addresses in them');
    t.ok((await req(S, '/api/operator/logout', { body: {}, headers: OP })).ok, 'signing out works');
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { sms.close(); await S.close(); await plain.close(); }
  process.exit(t.done() ? 1 : 0);
})();
