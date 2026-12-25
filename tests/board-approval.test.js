'use strict';
// Every new board waits for the operator before anyone can use it.
// Confirming the email moves a board from "pending" to "awaiting"; the operator is emailed (with a link to Admin, Operator); nothing on the board works
// until the operator approves it; turning it down removes it and tells the owner. A board is never removed for waiting, and with nobody able to approve,
// no board can be made.
const fs = require('fs');
const path = require('path');
const { suite, startApp, call, wait, until, approveBoard } = require('./helpers');

const t = suite('New boards wait for the operator');

(async () => {
  const OPS = 'ops@example.com', MASTER = 'sam@example.com';
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: MASTER, OPERATOR_EMAIL: OPS } });
  const none = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1' } });
  const onlyAddress = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', OPERATOR_EMAIL: OPS } });   // an address for alerts, but no way to sign in as the operator
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const recOf = slug => Object.values(plat().tenants).find(r => r.slug === slug);
    const mailsTo = (to, from = 0) => S.mail.mails.slice(from).filter(m => m.to.includes(to));
    const html = async (url) => { const r = await fetch(S.base + url); return { status: r.status, type: r.headers.get('content-type') || '', csp: r.headers.get('content-security-policy') || '', text: await r.text() }; };
    const create = (over = {}) => call(S, '/api/platform/boards/create', { email: 'owen@example.com', name: 'Owen Reid', boardName: 'Ward Nine', password: 'owen-password-1', ...over });
    const confirm = async (slug, email) => { await until(() => S.mail.mails.some(m => m.to.includes(email) && /\b\d{6}\b/.test(m.subject)), 3000, 25); const code = [...S.mail.mails].reverse().find(m => m.to.includes(email) && /\b\d{6}\b/.test(m.subject)).subject.match(/\b(\d{6})\b/)[1]; return call(S, `/b/${slug}/api/auth/verify`, { email, code }); };

    // ---------- the operator is not asked until the owner has confirmed ----------
    const mark0 = S.mail.mails.length;
    const A = await create();
    t.ok(A.ok && A.j.slug, 'a board is made');
    t.ok(recOf(A.j.slug).status === 'pending', 'it is pending until its owner confirms the email');
    await wait(300);
    t.ok(!mailsTo(OPS, mark0).length && !mailsTo(MASTER, mark0).length, 'the operator is not emailed before the owner has confirmed their address');

    // ---------- confirming moves it to awaiting, signs the owner in, and emails the operator ----------
    const mark1 = S.mail.mails.length;
    const v = await confirm(A.j.slug, 'owen@example.com');
    t.ok(v.ok && v.j.awaiting === true && v.j.user && v.j.user.role === 'owner' && v.cookie, 'confirming the email says the board is awaiting approval, and signs the owner in');
    t.ok(recOf(A.j.slug).status === 'awaiting' && recOf(A.j.slug).awaitingSince, 'the board is now awaiting approval, not active');
    await until(() => mailsTo(OPS, mark1).length && mailsTo(MASTER, mark1).length, 3000, 25);
    const toOps = mailsTo(OPS, mark1)[0], toMaster = mailsTo(MASTER, mark1)[0];
    t.ok(toOps && toMaster, 'the operator address and the master account are both emailed');
    t.ok(/New board to approve: Ward Nine/.test(toOps.subject), 'the subject names the board');
    t.ok(toOps.text.includes('https://visits.example.org/admin/operator'), 'the email has a link to Admin, Operator on the site');
    t.ok(/Ward Nine/.test(toOps.text) && /Owen Reid \(owen@example\.com\)/.test(toOps.text) && toOps.text.includes(`https://visits.example.org/b/${A.j.slug}/`), 'it names the board, who made it and the address it will have');
    t.ok(!/password|\b\d{6}\b/i.test(toOps.text), 'it holds no password and no code');
    t.ok(mailsTo(OPS, mark1).length === 1 && mailsTo(MASTER, mark1).length === 1, 'each is emailed once');

    // ---------- nothing on an awaiting board works ----------
    const owner = { cookie: v.cookie };
    const page = await html(`/b/${A.j.slug}/`);
    t.ok(page.status === 200 && /text\/html/.test(page.type) && /waiting for approval/i.test(page.text), 'its address shows a page that says it is waiting for approval');
    t.ok(!/Ward Nine|owen/i.test(page.text) && !/<script/i.test(page.text) && /default-src 'none'/.test(page.csp), 'that page says nothing about the board, has no script, and has its own tight policy');
    t.ok((await html(`/b/${A.j.slug}/admin/board`)).text === page.text && (await html(`/b/${A.j.slug}/settings`)).text === page.text, 'every page address under it shows the same page');
    t.ok((await fetch(S.base + `/b/${A.j.slug}`, { redirect: 'manual' })).status === 200, 'also without the trailing slash');
    const calls = [['/api/auth/me'], ['/api/week'], ['/api/admin/board'], ['/api/admin/users'], ['/api/talk/state']];
    for (const [u] of calls) t.ok((await call(S, `/b/${A.j.slug}${u}`, undefined, owner)).status === 404, `the owner's own session cannot use ${u} yet`);
    t.ok((await call(S, `/b/${A.j.slug}/api/auth/login`, { email: 'owen@example.com', password: 'owen-password-1' })).status === 404, 'nobody can sign in to it');
    t.ok((await call(S, `/b/${A.j.slug}/api/auth/signup`, { name: 'Vic', email: 'vic@example.com', password: 'visitor-pass-1', accessCode: 'ABCD-2345' })).status === 404, 'nobody can join it');
    t.ok((await call(S, '/api/platform/find', { label: A.j.slug })).status === 404, 'it cannot be found by address');
    t.ok(!JSON.stringify(plat()).match(/owen|Ward Nine/i), 'the registry still holds no name or email');
    const op = await call(S, '/api/operator/boards', undefined, owner);
    t.ok(op.status === 401, "the board's owner cannot use the operator routes");
    t.ok((await call(S, '/api/operator/boards/approve', { id: recOf(A.j.slug).id })).status === 401 && (await call(S, '/api/operator/boards/reject', { id: recOf(A.j.slug).id })).status === 401, 'nobody who is not the operator can approve or turn down');

    // ---------- the operator sees it ----------
    const ok = await call(S, '/api/auth/signup', { name: 'Sam Okafor', email: MASTER, password: 'correct-horse-9' });
    await until(() => mailsTo(MASTER).some(m => /\b\d{6}\b/.test(m.subject)), 3000, 25);
    const samIn = await call(S, '/api/auth/verify', { email: MASTER, code: [...mailsTo(MASTER)].reverse().find(m => /\b\d{6}\b/.test(m.subject)).subject.match(/\b(\d{6})\b/)[1] });
    const sam = { cookie: samIn.cookie };
    t.ok(ok.ok && samIn.ok && samIn.j.user.master === true, 'the master account signs in');
    const list = await call(S, '/api/operator/boards', undefined, sam);
    const row = (list.j.boards || []).find(b => b.slug === A.j.slug);
    t.ok(row && row.status === 'awaiting' && row.title !== undefined && row.owners.length === 1 && row.owners[0].email === 'owen@example.com' && row.person === 'Ward Nine', 'the operator list shows it as awaiting, with its name and owner');
    t.ok((await call(S, '/api/operator/summary', undefined, sam)).j.boards.awaiting === 1, 'the site summary counts it');
    t.ok((await call(S, '/api/operator/boards/status', { id: row.id, status: 'active' }, sam)).status === 400, 'Open again cannot be used to skip the approval');
    t.ok((await call(S, '/api/operator/boards/archive', { id: row.id }, sam)).status === 400, 'an awaiting board cannot be archived');

    // ---------- it is not removed for waiting ----------
    const B = await create({ email: 'pam@example.com', name: 'Pam Pending', boardName: 'Never Confirmed' });
    await S.patchPlatform(p => { for (const r of Object.values(p.tenants)) if (r.slug === A.j.slug || r.slug === B.j.slug) r.created = new Date(Date.now() - 10 * 86_400_000).toISOString(); });
    t.ok(!!recOf(A.j.slug) && !recOf(B.j.slug), 'ten days on, a board nobody confirmed is removed, but one waiting for the operator stays');
    t.ok(recOf(A.j.slug).status === 'awaiting', 'and it is still awaiting after a restart');
    t.ok((await html(`/b/${A.j.slug}/`)).text === page.text && (await call(S, `/b/${A.j.slug}/api/auth/me`, undefined, owner)).status === 404, 'still closed after the restart');

    // ---------- approve ----------
    t.ok((await call(S, '/api/operator/boards/approve', { id: 'nope' }, sam)).status === 400 && (await call(S, '/api/operator/boards/approve', { id: plat().defaultTenant }, sam)).status === 400, 'approving something that is not a board, or the original board, is refused');
    const mark2 = S.mail.mails.length;
    const ap = await call(S, '/api/operator/boards/approve', { id: recOf(A.j.slug).id }, sam);
    t.ok(ap.ok && recOf(A.j.slug).status === 'active' && !recOf(A.j.slug).awaitingSince, 'approving opens the board');
    await until(() => mailsTo('owen@example.com', mark2).length, 3000, 25);
    const ready = mailsTo('owen@example.com', mark2)[0];
    t.ok(/ready/.test(ready.subject) && ready.text.includes(`https://visits.example.org/b/${A.j.slug}/`) && ready.html.includes(`https://visits.example.org/b/${A.j.slug}/`), 'the owner is emailed, with the link to the board');
    t.ok(!/\b\d{6}\b/.test(ready.text.replace(/b\/[a-z0-9]+\//g, '')), 'that email holds no 6-digit confirmation code');
    const joinCode = recOf(A.j.slug).joinCode;
    t.ok(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(joinCode) && ready.text.includes(`Your join code is ${joinCode}`) && ready.html.includes(joinCode) && /Your join code/i.test(ready.html), 'it also gives the board\'s join code, labelled as such: ' + joinCode);
    t.ok(/friends and family/i.test(ready.text) && /Board.*box/i.test(ready.text) && /Create an account/.test(ready.text) && /do not need the join code/i.test(ready.text), 'and says what the code is for, how people use it, and that the owner does not need it to sign in');
    t.ok(!/\u2014/.test(ready.text + ready.html), 'with no em dash in it');
    const me = await call(S, `/b/${A.j.slug}/api/auth/me`, undefined, owner);
    t.ok(me.ok && me.j.user && me.j.user.email === 'owen@example.com' && me.j.user.role === 'owner', 'the owner, who was signed in when they confirmed, is signed in to the open board');
    t.ok((await call(S, '/api/platform/find', { label: A.j.slug })).ok, 'it can be found now');
    t.ok((await call(S, `/b/${A.j.slug}/api/auth/login`, { email: 'owen@example.com', password: 'owen-password-1' })).ok, 'and the owner can sign in with their password');
    t.ok((await html(`/b/${A.j.slug}/`)).text !== page.text, 'its address now shows the app');
    t.ok((await call(S, '/api/operator/boards/approve', { id: recOf(A.j.slug).id }, sam)).status === 400, 'a board that is already open cannot be approved again');
    t.ok((await call(S, '/api/operator/boards/reject', { id: recOf(A.j.slug).id }, sam)).status === 400 && !!recOf(A.j.slug), 'and an open board cannot be "turned down" (it would delete real data)');

    // ---------- turn down ----------
    const C = await create({ email: 'cora@example.com', name: 'Cora Cole', boardName: 'Not Wanted' });
    t.ok((await call(S, '/api/operator/boards/approve', { id: recOf(C.j.slug).id }, sam)).status === 400 && (await call(S, '/api/operator/boards/reject', { id: recOf(C.j.slug).id }, sam)).status === 400, 'a board whose owner has not confirmed cannot be approved or turned down');
    const cv = await confirm(C.j.slug, 'cora@example.com');
    t.ok(cv.ok && cv.j.awaiting, 'a second board waits');
    const cid = recOf(C.j.slug).id, cdir = path.join(S.DATA, 'tenants', cid);
    t.ok(fs.existsSync(cdir), 'it has a folder');
    const mark3 = S.mail.mails.length;
    const rj = await call(S, '/api/operator/boards/reject', { id: cid, reason: 'We could not tell who this is for' }, sam);
    t.ok(rj.ok && !recOf(C.j.slug) && !fs.existsSync(cdir), 'turning it down removes the board and its folder');
    await until(() => mailsTo('cora@example.com', mark3).length, 3000, 25);
    const no = mailsTo('cora@example.com', mark3)[0];
    t.ok(/not approved/.test(no.subject) && /We could not tell who this is for/.test(no.text) && /Not Wanted/.test(no.subject), 'the owner is emailed, with the reason');
    t.ok((await html(`/b/${C.j.slug}/`)).status === 404 && (await call(S, `/b/${C.j.slug}/api/auth/me`, undefined, { cookie: cv.cookie })).status === 404, 'its address no longer exists');
    t.ok((await call(S, '/api/operator/boards/reject', { id: cid }, sam)).status === 400, 'turning it down twice is refused');
    // without a reason
    const D = await create({ email: 'dan@example.com', name: 'Dan Dale', boardName: 'Also Not Wanted' });
    await confirm(D.j.slug, 'dan@example.com');
    const mark4 = S.mail.mails.length;
    t.ok((await call(S, '/api/operator/boards/reject', { id: recOf(D.j.slug).id }, sam)).ok, 'a board can be turned down without a reason');
    await until(() => mailsTo('dan@example.com', mark4).length, 3000, 25);
    t.ok(!/reason/i.test(mailsTo('dan@example.com', mark4)[0].text), 'and the email does not mention one');
    t.ok(!fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8').match(/dan@|cora@|owen@/), 'the registry holds no email address');

    // ---------- the helper makes a board usable ----------
    const E = await create({ email: 'eve@example.com', name: 'Eve East', boardName: 'Ward Ten' });
    const ev = await confirm(E.j.slug, 'eve@example.com');
    t.ok((await call(S, `/b/${E.j.slug}/api/auth/me`, undefined, { cookie: ev.cookie })).status === 404, 'a board is closed before approval');
    const viaHelper = await approveBoard(S, E.j.slug);
    t.ok(viaHelper.ok && (await call(S, `/b/${E.j.slug}/api/auth/me`, undefined, { cookie: ev.cookie })).ok, 'and the test helper approves it the way the operator does');

    // ---------- nobody to approve: no board can be made ----------
    const n1 = await call(none, '/api/platform/boards/create', { email: 'x@example.com', name: 'X Person', boardName: 'X', password: 'longenough1' });
    t.ok(n1.status === 503 && /cannot be made/i.test(n1.j.error), 'with no operator account set up, no board can be made');
    t.ok((await call(none, '/api/platform/config')).j.boardsOpen === false, 'and the page is told boards are not open');
    t.ok(!none.mail.mails.length, 'no email is sent');
    const n2 = await call(onlyAddress, '/api/platform/boards/create', { email: 'x@example.com', name: 'X Person', boardName: 'X', password: 'longenough1' });
    t.ok(n2.status === 503 && (await call(onlyAddress, '/api/platform/config')).j.boardsOpen === false, 'an operator address with no way to sign in as the operator is not enough either');
    t.ok((await call(S, '/api/platform/config')).j.boardsOpen === true, 'with an operator, boards are open');
  } finally { await S.close(); await none.close(); await onlyAddress.close(); }
  process.exit(t.done() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
