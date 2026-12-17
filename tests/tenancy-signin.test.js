'use strict';
// Finding a board by address or join code, making one (with the emailed code), joining it,
// roles, and that one board's sign-in, cookies, admins and files do not work on another. Several boards in one app, on a throwaway data folder.
const fs = require('fs');
const path = require('path');
const { suite, startApp, makeUsers, wait, approveBoard } = require('./helpers');

const t = suite('Boards: finding, making and joining');

async function req(S, url, { body, headers = {}, method } = {}) {
  const r = await fetch(S.base + url, { method: method || (body === undefined ? 'GET' : 'POST'), redirect: 'manual',
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch {}
  const setCookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
  return { status: r.status, ok: r.ok, j, text, headers: r.headers, setCookie, cookie: setCookie.split(';')[0] };
}

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' } });
  const off = await startApp({ accounts: true });   // the same app with new boards left switched off (the default)
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Shah' });   // the original ward, at the site's root
    const home = plat().tenants[plat().defaultTenant];
    const lastMail = () => S.mail.mails[S.mail.mails.length - 1];
    const codeNow = async () => { await wait(150); return S.mail.code(); };

    // ---------- every board has an address and a join code ----------
    t.ok(/^[a-z0-9]{6,32}$/.test(home.slug) && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(home.joinCode), `the original ward has a random address and a join code like ${home.joinCode.slice(0, 2)}**-****`);
    t.ok(!/[01OI]/.test(home.joinCode.replace('-', '')), 'the join code leaves out the letters and digits that look alike (0, O, 1, I)');

    // ---------- finding a board ----------
    const find = label => req(S, '/api/platform/find', { body: { label } });
    const bySlug = await find(home.slug), byCode = await find(home.joinCode.toLowerCase().replace('-', ' ')), byDash = await find(home.joinCode);
    t.ok(bySlug.ok && bySlug.j.slug === home.slug && bySlug.j.joinCode === undefined, 'the address finds its board, and does not give the join code back');
    t.ok(byCode.ok && byCode.j.slug === home.slug && byCode.j.joinCode === home.joinCode && byDash.j.slug === home.slug, 'the join code finds it too, in any case and with or without the dash, and gives the code back to fill in');
    const nope = await find('zzzzzzzzzz'), wrong = await find('ABCD-2345');
    t.ok(nope.status === 404 && wrong.status === 404 && nope.text === wrong.text, 'an unknown address and a wrong join code get the same answer');

    // ---------- links and QR codes: /?b=... ----------
    const viaSlug = await req(S, '/?b=' + home.slug), viaCode = await req(S, '/?b=' + home.joinCode), viaNone = await req(S, '/?b=nothing-here');
    t.ok(viaSlug.status === 302 && viaSlug.headers.get('location') === `/b/${home.slug}/`, '/?b=address goes on to /b/address/');
    t.ok(viaCode.status === 302 && viaCode.headers.get('location') === `/b/${home.slug}/?j=${home.joinCode}`, '/?b=code goes on to the board with the code carried along to fill in');
    t.ok(viaNone.status === 404, '/?b= with an unknown board is not found');
    const noSlash = await req(S, '/b/' + home.slug);
    t.ok(noSlash.status === 302 && noSlash.headers.get('location') === `/b/${home.slug}/`, '/b/address without the last slash is sent to /b/address/');
    t.ok((await req(S, '/b/nothere1/api/auth/me')).status === 404 && (await req(S, '/b/NOT-a-slug!/api/auth/me')).status === 404, 'an unknown board address is not found, and so is a made-up one');
    t.ok(viaSlug.headers.get('referrer-policy') === 'no-referrer' && noSlash.headers.get('referrer-policy') === 'no-referrer', 'every answer says the address must not be passed on to other sites (Referrer-Policy: no-referrer)');
    const board = await req(S, `/b/${home.slug}/`);
    t.ok(board.status === 200 && /<title>/.test(board.text) && !/not ready yet/.test(board.text) && board.text.includes('const BASE ='), 'the screens open under /b/address/: the same app, which works out its board from the address');
    t.ok((await req(S, `/b/${home.slug}/admin`)).status === 200 && (await req(S, `/b/${home.slug}/talk`)).status === 200, 'and so do its own screen addresses');

    // ---------- the original ward through its address ----------
    const rootMe = await req(S, '/api/auth/me', { headers: { cookie: users.sam.cookie } });
    const slugMe = await req(S, `/b/${home.slug}/api/auth/me`, { headers: { cookie: users.sam.cookie } });
    t.ok(rootMe.j.user && rootMe.j.user.role === 'owner' && slugMe.j.user && slugMe.j.user.id === users.sam.id, 'the original ward answers at its address too, and its master account is an owner there');
    const rootLogin = await req(S, '/api/auth/login', { body: { email: 'priya@example.com', password: 'correct-horse-9' } });
    t.ok(/Path=\/;/.test(rootLogin.setCookie), 'the original ward keeps its cookie for the whole site (Path=/), so nobody is signed out');
    const priyaMe = (await req(S, '/api/auth/me', { headers: { cookie: users.priya.cookie } })).j.user;
    t.ok(priyaMe.role === 'visitor' && priyaMe.admin === false, 'an ordinary account is a visitor');

    // ---------- the site's own address tells a stranger nothing about the original ward ----------
    // Somebody with no session may be there to make a board of their own, so the root shows the plain sign-in screen. A board's own address, an invitation
    // made for one person, and a site that does not allow new boards all still show the board.
    const wardAdmin = { cookie: users.sam.cookie, ...S.adminHeaders };
    await req(S, '/api/admin/config', { body: { config: { title: 'Visit Margaret', personName: 'Margaret', personPhotoUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', theme: 'rose' } }, headers: wardAdmin });
    const stranger = await req(S, '/api/auth/me');
    t.ok(stranger.ok && stranger.j.enabled === true && stranger.j.generic === true && stranger.j.user === null, 'with no session the site\'s own address gives the plain, generic sign-in answer');
    t.ok(!/Margaret|Visit|rose|config-image|themes\//.test(stranger.text) && !('title' in stranger.j) && !('personName' in stranger.j) && !('personPhotoUrl' in stranger.j) && !('theme' in stranger.j) && !('backgroundUrl' in stranger.j) && !('slug' in stranger.j) && !('needsAccessCode' in stranger.j),
      'and it carries no name, person, photo, colours, picture, board address or code requirement: ' + stranger.text);
    const wardOwn = await req(S, `/b/${home.slug}/api/auth/me`);
    t.ok(wardOwn.j.title === 'Visit Margaret' && wardOwn.j.personName === 'Margaret' && wardOwn.j.theme === 'rose' && /^(\/b\/[a-z0-9]+)?\/config-image\/person\?v=/.test(wardOwn.j.personPhotoUrl) && wardOwn.j.generic === undefined,
      'the ward\'s own board address still shows its name, person, photo and colours, for a device that remembers it: ' + wardOwn.text);
    t.ok((await req(S, '/api/auth/me', { headers: { cookie: 'vs=not-a-session' } })).j.generic === true, 'a made-up or old session cookie is no different from none');
    const signedInRoot = (await req(S, '/api/auth/me', { headers: { cookie: users.sam.cookie } })).j;
    t.ok(signedInRoot.generic === undefined && signedInRoot.title === 'Visit Margaret' && signedInRoot.user && signedInRoot.slug === home.slug, 'someone signed in at the site\'s own address gets everything as before');
    const inviteLink = (await req(S, '/api/admin/board/invite-link', { body: { email: 'new@example.com' }, headers: { cookie: users.sam.cookie } })).j.link;
    const invQs = new URL(inviteLink).search;
    const invited = (await req(S, '/api/auth/me' + invQs)).j;
    t.ok(invited.generic === undefined && invited.title === 'Visit Margaret' && invited.personName === 'Margaret', 'a link made for one person that checks out shows the ward it is for');
    const forged = new URLSearchParams(invQs); forged.set('e', 'someone.else@example.com');
    t.ok((await req(S, '/api/auth/me?' + forged)).j.generic === true && (await req(S, '/api/auth/me?i=junk&e=new@example.com')).j.generic === true, 'but a link for another address, or a made-up one, shows nothing');
    t.ok((await req(off, '/api/auth/me')).j.generic === undefined, 'a site that does not allow new boards is one ward, and keeps showing it');

    // ---------- making a board ----------
    t.ok((await req(off, '/api/platform/boards/create', { body: { email: 'x@example.com', name: 'X', boardName: 'X', password: 'longenough1' } })).status === 404, 'making a board is switched off unless the operator allows it');
    t.ok((await req(S, '/api/platform/config')).j.boardsOpen === true && (await req(off, '/api/platform/config')).j.boardsOpen === false, 'the page can ask whether boards can be made');
    const mk = (over = {}) => req(S, '/api/platform/boards/create', { body: { email: 'owen@example.com', name: 'Owen Reid', boardName: 'Ward Nine', password: 'owen-password-1', ...over } });
    t.ok((await mk({ email: 'not an email' })).status === 400 && (await mk({ password: 'short' })).status === 400, 'a board needs a real email address and a password of at least 8 characters');
    const made = await mk();
    t.ok(made.ok && /^[a-z0-9]{6,32}$/.test(made.j.slug) && made.j.email === 'owen@example.com', 'a board is made, and the reply gives its address');
    const B = made.j.slug;
    const mailB = lastMail();
    t.ok(mailB.to[0] === 'owen@example.com' && /\b\d{6}\b/.test(mailB.subject), 'a 6-digit code goes to the owner by email');
    t.ok((await req(S, `/b/${B}/api/auth/me`)).status === 404 && (await req(S, `/b/${B}/api/auth/login`, { body: { email: 'owen@example.com', password: 'owen-password-1' } })).status === 404, 'until the code is entered the board is closed: nobody can see it or sign in');
    t.ok((await find(B)).status === 404, 'and it cannot be found by address either');
    const platText = fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8');
    t.ok(!/owen/i.test(platText) && !/Ward Nine/.test(platText), 'the registry holds no email, name or board name');
    t.ok(plat().tenants[Object.keys(plat().tenants).find(k => plat().tenants[k].slug === B)].status === 'pending', 'the new board is waiting for its owner');
    t.ok((await mk()).status === 429, 'the same email cannot make a second board the same day');

    const badCode = await req(S, `/b/${B}/api/auth/verify`, { body: { email: 'owen@example.com', code: '000000' } });
    t.ok(badCode.status === 400, 'a wrong code does not open the board');
    const verified = await req(S, `/b/${B}/api/auth/verify`, { body: { email: 'owen@example.com', code: await codeNow() } });
    t.ok(verified.ok && verified.j.user.role === 'owner' && verified.j.user.admin === true, 'the right code opens the board and the person who made it is its owner');
    t.ok(new RegExp(`Path=/b/${B};`).test(verified.setCookie), `their cookie is for the board only (Path=/b/${B})`);
    const owen = { cookie: verified.cookie };
    t.ok(verified.j.awaiting === true && Object.values(plat().tenants).find(r => r.slug === B).status === 'awaiting', 'but it is not open yet: it waits for the operator to approve it');
    t.ok((await req(S, `/b/${B}/api/auth/me`, { headers: owen })).status === 404 && (await find(B)).status === 404, 'until then even its owner cannot use it, and it cannot be found');
    t.ok((await approveBoard(S, B)).ok, 'the operator approves it');
    const brec = plat().tenants[Object.keys(plat().tenants).find(k => plat().tenants[k].slug === B)];
    t.ok(brec.status === 'active' && fs.existsSync(path.join(S.DATA, 'tenants', brec.id, 'db.json')), 'the board is now open and has its own folder');
    const bdb = JSON.parse(fs.readFileSync(path.join(S.DATA, 'tenants', brec.id, 'db.json'), 'utf8'));
    const hdb = JSON.parse(fs.readFileSync(path.join(S.DATA, 'tenants', plat().defaultTenant, 'db.json'), 'utf8'));
    t.ok(bdb.config.personName === 'Ward Nine' && bdb.users.length === 1 && !hdb.users.some(u => u.email === 'owen@example.com') && !JSON.stringify(hdb).includes('Ward Nine'), 'the owner and the board name are kept in the new board only');
    t.ok((await find(B)).ok, 'and now it can be found');

    // ---------- the owner's invitation ----------
    const inv = await req(S, `/b/${B}/api/admin/board`, { headers: owen });
    t.ok(inv.ok && inv.j.slug === B && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(inv.j.joinCode) && inv.j.invitePath === `/b/${B}/?j=${inv.j.joinCode}`, 'the owner can see the board address and join code to share');
    t.ok((await find(inv.j.joinCode)).j.slug === B, 'the join code finds this board and not another');

    // ---------- joining ----------
    const join = (name, email, accessCode, pw = 'visitor-pass-1') => req(S, `/b/${B}/api/auth/signup`, { body: { name, email, password: pw, accessCode } });
    t.ok((await join('Vic Hall', 'vic@example.com', '')).status === 403 && (await join('Vic Hall', 'vic@example.com', 'ABCD-2345')).status === 403, 'without the join code, or with a wrong one, no account is made');
    t.ok(!lastMail().to.includes('vic@example.com'), 'and no email is sent');
    const okJoin = await join('Vic Hall', 'vic@example.com', inv.j.joinCode.toLowerCase().replace('-', ''));
    t.ok(okJoin.ok, 'with the join code (typed in any style) the account is made and a code is emailed');
    const vic = await req(S, `/b/${B}/api/auth/verify`, { body: { email: 'vic@example.com', code: await codeNow() } });
    t.ok(vic.ok && vic.j.user.role === 'visitor' && vic.j.user.admin === false, 'a person who joins is a visitor');
    const asVic = { cookie: vic.cookie };
    t.ok((await req(S, `/b/${B}/api/admin/users`, { headers: asVic })).status === 403 && (await req(S, `/b/${B}/api/admin/board`, { headers: asVic })).status === 403, 'a visitor cannot open the admin section or see the join code');
    t.ok((await req(S, `/b/${B}/api/auth/me`)).j.needsAccessCode === true, 'the sign-up form is told a join code is needed');

    // ---------- roles ----------
    const ownerList = await req(S, `/b/${B}/api/admin/users`, { headers: owen });
    const vicRow = ownerList.j.users.find(u => u.email === 'vic@example.com'), owenRow = ownerList.j.users.find(u => u.email === 'owen@example.com');
    t.ok(ownerList.ok && ownerList.j.users.length === 2 && ownerList.j.roles === true && vicRow.role === 'visitor' && owenRow.role === 'owner', 'the owner sees only this board\'s people, each with a role');
    const setRole = (id, role, h = owen) => req(S, `/b/${B}/api/admin/users/role`, { body: { id, role }, headers: h });
    t.ok((await setRole(owenRow.id, 'visitor')).status === 400, 'an owner cannot change their own role');
    t.ok((await setRole(vicRow.id, 'king')).status === 400 && (await setRole('nobody', 'helper')).status === 404, 'only owner, helper or visitor, and only for an account that exists');
    t.ok((await setRole(vicRow.id, 'helper', asVic)).status === 403, 'a visitor cannot give out roles');
    t.ok((await setRole(vicRow.id, 'helper')).j.role === 'helper', 'the owner makes Vic a helper');
    const helperMe = (await req(S, `/b/${B}/api/auth/me`, { headers: asVic })).j.user;
    t.ok(helperMe.role === 'helper' && helperMe.admin === true, 'Vic is now told they are a helper with access to the admin section');
    t.ok((await req(S, `/b/${B}/api/admin/users`, { headers: asVic })).ok && (await req(S, `/b/${B}/api/admin/stats`, { headers: asVic })).ok, 'a helper can open the admin section');
    t.ok((await setRole(owenRow.id, 'visitor', asVic)).status === 403 && (await req(S, `/b/${B}/api/admin/board`, { headers: asVic })).status === 403
      && (await req(S, `/b/${B}/api/admin/board/rotate`, { body: {}, headers: asVic })).status === 403
      && (await req(S, `/b/${B}/api/admin/users/admin`, { body: { id: owenRow.id, admin: false }, headers: asVic })).status === 403, 'but a helper cannot change roles, make admins, or see or change the join code');
    t.ok((await setRole(vicRow.id, 'visitor')).j.role === 'visitor' && (await req(S, `/b/${B}/api/admin/users`, { headers: asVic })).status === 403, 'the owner takes it back and Vic is refused at once');

    // ---------- changing the join code ----------
    const rot = await req(S, `/b/${B}/api/admin/board/rotate`, { body: {}, headers: owen });
    t.ok(rot.ok && rot.j.joinCode !== inv.j.joinCode, 'the owner makes a new join code');
    t.ok((await join('Una Boyd', 'una@example.com', inv.j.joinCode)).status === 403, 'the old code no longer lets anyone join');
    t.ok((await find(inv.j.joinCode)).status === 404 && (await find(rot.j.joinCode)).j.slug === B, 'and no longer finds the board, while the new one does');
    t.ok((await req(S, `/b/${B}/api/auth/me`, { headers: asVic })).j.user.id === vic.j.user.id, 'people who already have accounts carry on, signed in');
    t.ok((await join('Una Boyd', 'una@example.com', rot.j.joinCode)).ok, 'the new code works');
    const wardRot = await req(S, `/api/admin/board/rotate`, { body: {}, headers: { cookie: users.sam.cookie } });
    t.ok(wardRot.ok && wardRot.j.joinCode !== home.joinCode && (await req(S, `/b/${home.slug}/api/auth/me`)).j.needsAccessCode === true, 'the original ward\'s owner can make a new code too, and from then on a code is needed there (see board-invite.test.js)');

    // ---------- one board cannot reach another ----------
    // Sam has an account on the original ward (and is its master admin). Sam also joins board B with the same email and a different password.
    const samB = await join('Sam Okafor', 'sam@example.com', rot.j.joinCode, 'sam-on-board-b-9');
    const samBv = await req(S, `/b/${B}/api/auth/verify`, { body: { email: 'sam@example.com', code: await codeNow() } });
    t.ok(samB.ok && samBv.ok, 'the same email can have an account on two boards');
    t.ok((await req(S, `/b/${B}/api/auth/login`, { body: { email: 'sam@example.com', password: 'correct-horse-9' } })).status === 403, 'the password from the other board does not sign in here');
    t.ok((await req(S, `/b/${B}/api/auth/login`, { body: { email: 'sam@example.com', password: 'sam-on-board-b-9' } })).ok && (await req(S, '/api/auth/login', { body: { email: 'sam@example.com', password: 'sam-on-board-b-9' } })).status === 403, 'and each password only works on its own board');
    t.ok(samBv.j.user.admin === false && samBv.j.user.master === false && samBv.j.user.role === 'visitor', 'MASTER_ACCOUNT is the original ward\'s master only: the same email is an ordinary visitor on another board');
    t.ok((await req(S, `/b/${B}/api/admin/stats`, { headers: { cookie: samBv.cookie } })).status === 403, 'and gets no admin section there');
    t.ok(!(await req(S, `/b/${B}/api/admin/stats`, { headers: { 'x-admin': 'test-admin' } })).ok && (await req(S, '/api/admin/stats', { headers: { cookie: users.sam.cookie } })).ok, 'ADMIN_PASSWORD does not open another board\'s admin section');
    t.ok((await req(S, `/b/${B}/api/auth/me`, { headers: { cookie: users.sam.cookie } })).j.user === null, 'a cookie from the original ward is not accepted on a board');
    t.ok((await req(S, '/api/auth/me', { headers: { cookie: owen.cookie } })).j.user === null, 'and a board\'s cookie is not accepted on the original ward');
    const both = await req(S, `/b/${B}/api/auth/me`, { headers: { cookie: users.sam.cookie + '; ' + owen.cookie } });
    t.ok(both.j.user && both.j.user.role === 'owner', 'a browser that sends both cookies is still signed in to the board with the right one');
    t.ok(!(await req(S, `/b/${B}/api/admin/users`, { headers: owen })).j.users.some(u => u.email === 'priya@example.com'), 'the original ward\'s people are not in the board\'s list');
    // calendar feeds: each board has its own address for "all visits", and it only ever shows that board's visits
    const visitDay = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    t.ok((await req(S, '/api/book', { body: { name: 'Sam', date: visitDay, start: '15:00' }, headers: { cookie: users.sam.cookie } })).ok
      && (await req(S, `/b/${B}/api/book`, { body: { name: 'Owen', date: visitDay, start: '15:00' }, headers: owen })).ok, 'a visit is booked on each board');
    const ics = (await req(S, '/api/admin/check', { headers: { cookie: users.sam.cookie } })).j.icsPath;
    const ownerIcs = (await req(S, `/b/${B}/api/admin/check`, { headers: owen })).j.icsPath;
    const hasVisit = r => r.status === 200 && /BEGIN:VEVENT/.test(r.text);
    t.ok(ics && ownerIcs && ics !== ownerIcs, 'each board has its own "all visits" calendar address');
    t.ok(hasVisit(await req(S, ics)) && hasVisit(await req(S, `/b/${B}${ownerIcs}`)), 'each works on its own board');
    t.ok(!hasVisit(await req(S, `/b/${B}${ics}`)) && !hasVisit(await req(S, ownerIcs)), 'and shows no visits on the other one');

    // a second board
    const madeC = await mk({ email: 'cora@example.com', name: 'Cora Lane', boardName: 'Ward Ten', password: 'cora-password-1' });
    const C = madeC.j.slug;
    const cOwner = await req(S, `/b/${C}/api/auth/verify`, { body: { email: 'cora@example.com', code: await codeNow() } });
    await approveBoard(S, C);
    t.ok(madeC.ok && cOwner.ok, 'a second board can be made and opened');
    t.ok((await req(S, `/b/${C}/api/auth/me`, { headers: owen })).j.user === null && (await req(S, `/b/${B}/api/auth/me`, { headers: { cookie: cOwner.cookie } })).j.user === null, 'one board\'s owner is a stranger on the other');
    t.ok((await req(S, `/b/${C}/api/admin/users`, { headers: owen })).status === 401 || (await req(S, `/b/${C}/api/admin/users`, { headers: owen })).status === 403, 'and has no access to its admin section');

    // ---------- restart, and boards nobody confirms ----------
    await S.restart();
    t.ok((await req(S, `/b/${B}/api/auth/me`, { headers: owen })).j.user.role === 'owner', 'after a restart the board\'s owner is still signed in');
    const pend = await mk({ email: 'pat@example.com', name: 'Pat Lowe', boardName: 'Ward Eleven', password: 'pat-password-11' });
    const prec = () => Object.values(plat().tenants).find(r => r.slug === pend.j.slug);
    const pdir = path.join(S.DATA, 'tenants', prec().id);
    t.ok(pend.ok && prec().status === 'pending' && fs.existsSync(pdir), 'a board made but never confirmed is waiting');
    await S.patchPlatform(p => { for (const r of Object.values(p.tenants)) if (r.status === 'pending') r.created = new Date(Date.now() - 8 * 86_400_000).toISOString(); });
    t.ok(!prec() && !fs.existsSync(pdir), 'after a week it is removed, folder and all');
    t.ok(plat().tenants[brec.id] && fs.existsSync(path.join(S.DATA, 'tenants', brec.id, 'db.json')), 'and the boards that were confirmed are untouched');
    // a daily cap on new boards for the whole site
    const capped = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', MAX_NEW_BOARDS_PER_DAY: '1' } });
    try {
      const mkc = e => req(capped, '/api/platform/boards/create', { body: { email: e, name: 'A Person', boardName: 'A Ward', password: 'long-enough-1' } });
      t.ok((await mkc('one@example.com')).ok && (await mkc('two@example.com')).status === 429, 'the site-wide daily limit on new boards is kept');
    } finally { await capped.close(); }
  } catch (e) { t.ok(false, 'unexpected error: ' + (e && e.stack || e)); }
  finally { await S.close(); await off.close(); }
  process.exit(t.done() ? 1 : 0);
})();
