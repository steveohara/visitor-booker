'use strict';
// Admin → Board, on the server: an owner can make a new join code (on the original ward too, where it replaces ACCESS_CODE), and can email the
// invitation link. The email never holds the join code, keeps no address, and a board can only send so many a day. Resend is a stand-in.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { suite, stubServer, startApp, call, wait, until, tenantDbFile, tenantKey, approveBoard } = require('./helpers');

const t = suite('Board invitations (API)');

const CODE_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const EMDASH = String.fromCharCode(0x2014);

(async () => {
  const apps = [], stubs = [];
  const start = async opts => { const S = await startApp(opts); apps.push(S); return S; };
  try {
    // ---------- the original ward, with ACCESS_CODE set on the server ----------
    const S = await start({ accounts: true, env: { ACCESS_CODE: 'sunflower', MASTER_ACCOUNT: 'sam@example.com', ALLOW_NEW_BOARDS: '1', MAX_INVITES_PER_DAY: '3' } });
    const join = async (name, email, accessCode, base = '') => {
      const r = await call(S, base + '/api/auth/signup', { name, email, password: 'correct-horse-9', accessCode });
      if (!r.ok) return r;
      await wait(150);
      return call(S, base + '/api/auth/verify', { email, code: S.mail.code() });
    };
    const sam = await join('Sam Okafor', 'sam@example.com', 'sunflower'), priya = await join('Priya Shah', 'priya@example.com', 'sunflower');
    t.ok(sam.ok && priya.ok, 'the owner and a visitor join with the server code');
    const owner = { cookie: sam.cookie }, visitor = { cookie: priya.cookie };
    const slug = JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).tenants[JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).defaultTenant].slug;

    let info = await call(S, '/api/admin/board', undefined, owner);
    t.ok(info.ok && info.j.joinCode === 'sunflower' && info.j.codeSetOnServer === true && info.j.invitePath === `/b/${slug}/?j=sunflower`, 'the original ward shows the code it really uses (ACCESS_CODE), and says it is set on the server');
    t.ok(info.j.invitesLeft === 3 && info.j.inviteMax === 3, 'the owner is told how many invitations the board can still send today');

    // ---------- emailing the invitation ----------
    const invite = (emails, who = owner, base = '') => call(S, base + '/api/admin/board/invite', { emails }, who.cookie ? who : {});
    const before = S.mail.mails.length;
    let r = await invite('Ann@Example.com, ann@example.com\nbob@example.com');
    t.ok(r.ok && r.j.sent === 2 && r.j.invitesLeft === 1 && r.j.results.every(x => x.ok), 'two different addresses are sent to (the same one twice, in any case, counts once)');
    await until(async () => S.mail.mails.length >= before + 2);
    const sent = S.mail.mails.slice(before);
    t.ok(sent.length === 2 && sent.map(m => m.to.join()).sort().join() === 'ann@example.com,bob@example.com', 'each person gets their own email');
    const m = sent.find(x => x.to[0] === 'ann@example.com'), body = (m.html || '') + (m.text || '');
    t.ok(/Sam Okafor/.test(m.subject) && /invited you/.test(m.subject), 'it says who invited them: ' + m.subject);
    const linkOf = mail => new URL((mail.text.match(/https:\/\/visits\.example\.org\/\S+/) || [])[0]);
    const annUrl = linkOf(m), annToken = annUrl.searchParams.get('i');
    t.ok(annUrl.pathname === '/' && annUrl.searchParams.get('e') === 'ann@example.com' && /^[0-9a-z]{1,10}\.[A-Za-z0-9_-]{43}$/.test(annToken), 'it links to the board with a token and the address it is for');
    t.ok(m.html.includes('href="https://visits.example.org/?i=') && m.html.includes('Create your account'), 'and the button in the email is that same link');
    t.ok(linkOf(sent.find(x => x.to[0] === 'bob@example.com')).searchParams.get('i') !== annToken, 'each person gets a different link');
    t.ok(!/sunflower/i.test(body) && !/[?&]j=/.test(body) && !/[?&]code=/.test(body), 'the join code is not in the email, and the link does not carry it');
    t.ok(/24 hours/.test(m.text) && /24 hours/.test(m.html) && /ann@example\.com only/.test(m.text) && !/separately|join code/i.test(m.text.replace(/does not|not in/g, '')), 'it says the link is for that address only and lasts 24 hours, and no longer talks about a code coming separately');
    t.ok(!body.includes(EMDASH) && !/ -- /.test(body), 'the email has no em dashes');
    t.ok(m.html.includes('bgcolor="#2f5fd0"'), 'it is the same rich email as the booking ones, with a button');
    // a link for someone to copy and send themselves
    const mk = (email, who = owner, base = '') => call(S, base + '/api/admin/board/invite-link', { email }, who.cookie ? who : {});
    r = await mk('Link@Example.com');
    const linkUrl = new URL(r.j.link || 'x:');
    t.ok(r.ok && r.j.email === 'link@example.com' && linkUrl.origin + linkUrl.pathname === 'https://visits.example.org/' && linkUrl.searchParams.get('e') === 'link@example.com' && linkUrl.searchParams.get('i'), 'an owner can make a link for one address to copy');
    t.ok(Math.abs(r.j.expires - (Date.now() + 86_400_000)) < 300_000, 'it lasts a day');
    t.ok((await mk('x@example.com', visitor)).status === 403 && (await mk('not-an-address')).status === 400 && (await mk('')).status === 400, 'a visitor cannot make one, and the address has to be a real one');
    const stored = fs.readFileSync(tenantDbFile(S.DATA), 'utf8') + fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8');
    t.ok(!/ann@example\.com|bob@example\.com|link@example\.com/i.test(stored) && !stored.includes(annToken), 'no address and no token is kept anywhere');

    // ---------- the link works for that address, on this board, for a day, and instead of the join code ----------
    const signupWith = (email, invite, base = '') => call(S, base + '/api/auth/signup', { name: 'Ann Lee', email, password: 'correct-horse-9', invite });
    t.ok((await signupWith('ann@example.com', undefined)).status === 403, 'without a join code or an invitation, nobody can make an account');
    r = await signupWith('bob@example.com', annToken);
    t.ok(r.status === 403 && r.j.accessDenied && /invitation/.test(r.j.error), 'one person\'s link does not work for another address: ' + r.j.error);
    t.ok((await signupWith('ann@example.com', annToken.slice(0, -1) + (annToken.endsWith('A') ? 'B' : 'A'))).status === 403 && (await signupWith('ann@example.com', annToken.replace(/^[0-9a-z]+/, '0'))).status === 403 && (await signupWith('ann@example.com', 'rubbish')).status === 403, 'a changed or made-up token is refused');
    const key = tenantKey(S.DATA, 'test-session-secret'), tid = JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).defaultTenant;
    const forge = (email, exp) => exp.toString(36) + '.' + crypto.createHmac('sha256', key).update(['invite', tid, email, exp, 'sunflower'].join('|')).digest('base64url');
    const nowS = Math.floor(Date.now() / 1000);
    t.ok((await signupWith('late@example.com', forge('late@example.com', nowS - 5))).status === 403, 'a link that has run out is refused, even though it is correctly signed');
    t.ok((await signupWith('far@example.com', forge('far@example.com', nowS + 7 * 86400))).status === 403, 'and so is one that claims to last longer than a day');
    await S.restart();   // the refusals above used up the sign-up allowance for this address (10 an hour, and a lockout after 8 wrong attempts)
    t.ok((await signupWith('okay@example.com', forge('okay@example.com', nowS + 3600))).ok, 'while a correctly signed one that has not run out is accepted (so the refusals above are about the time, not the format)');
    const mailsBefore = S.mail.mails.length;
    r = await signupWith('ann@example.com', annToken);
    t.ok(r.ok, 'the right address with its own link can sign up, with no join code');
    await until(async () => S.mail.mails.length > mailsBefore);
    const annCodeMail = S.mail.mails[S.mail.mails.length - 1];
    t.ok(annCodeMail.to[0] === 'ann@example.com' && /\b\d{6}\b/.test(annCodeMail.subject + annCodeMail.text), 'and still has to enter the 6-digit code emailed to that address');
    const ver = await call(S, '/api/auth/verify', { email: 'ann@example.com', code: ((annCodeMail.subject + annCodeMail.text).match(/\b(\d{6})\b/) || [])[1] });
    t.ok(ver.ok && ver.j.user.role === 'visitor' && ver.j.user.admin === false, 'which makes an ordinary visitor account');

    const mailCount = S.mail.mails.length;   // nothing below may send more
    // ---------- who may, and what is checked ----------
    t.ok((await invite('x@example.com', visitor)).status === 403 && (await invite('x@example.com', {})).status === 401, 'a visitor cannot send invitations, and neither can someone signed out');
    t.ok((await invite('')).status === 400 && (await invite('   ')).status === 400, 'at least one address is needed');
    t.ok((await invite('not-an-address')).status === 400 && (await invite('a@example.com, b@@example.com')).status === 400, 'every address must be a full address, and nothing is sent if one is not');
    t.ok((await invite(Array.from({ length: 11 }, (_, i) => `p${i}@example.com`).join(','))).status === 400, 'no more than ten at a time');
    t.ok(S.mail.mails.length === mailCount, 'none of those sent anything');

    // ---------- the daily limit (3 here) is per board and counts only what was sent ----------
    r = await invite('c@example.com, d@example.com');
    t.ok(r.status === 400 && /1 more invitation/.test(r.j.error) && S.mail.mails.length === mailCount, 'asking for more than are left is refused, and says how many are left: ' + r.j.error);
    r = await invite('c@example.com');
    t.ok(r.ok && r.j.invitesLeft === 0, 'the last one is sent');
    r = await invite('d@example.com');
    t.ok(r.status === 400 && /tomorrow/.test(r.j.error), 'after that the board has to wait until tomorrow: ' + r.j.error);
    t.ok((await call(S, '/api/admin/board', undefined, owner)).j.invitesLeft === 0, 'and the Board tab is told it has none left');

    // ---------- making a new join code on the original ward ----------
    t.ok((await call(S, '/api/admin/board/rotate', {}, visitor)).status === 403, 'a visitor cannot make a new code');
    const dee = (await call(S, '/api/admin/board/invite-link', { email: 'dee@example.com' }, owner)).j, deeToken = new URL(dee.link).searchParams.get('i');
    const rot = await call(S, '/api/admin/board/rotate', {}, owner);
    t.ok(rot.ok && CODE_RE.test(rot.j.joinCode) && rot.j.invitePath === `/b/${slug}/?j=${rot.j.joinCode}`, 'the owner of the original ward can make a new join code now: ' + rot.j.joinCode);
    t.ok((await join('Una Boyd', 'una@example.com', 'sunflower')).status === 403, 'the code set on the server stops working');
    t.ok((await call(S, '/api/auth/signup', { name: 'Dee', email: 'dee@example.com', password: 'correct-horse-9', invite: deeToken })).status === 403, 'making a new code also cancels the invitation links already sent out');
    const dee2 = (await call(S, '/api/admin/board/invite-link', { email: 'dee@example.com' }, owner)).j;
    t.ok((await call(S, '/api/auth/signup', { name: 'Dee', email: 'dee@example.com', password: 'correct-horse-9', invite: new URL(dee2.link).searchParams.get('i') })).ok, 'and a new link made after that works');
    t.ok((await join('Una Boyd', 'una@example.com', rot.j.joinCode.toLowerCase().replace('-', ' '))).ok, 'the new code lets a new person join (in any case, with or without the dash)');
    info = await call(S, '/api/admin/board', undefined, owner);
    t.ok(info.j.joinCode === rot.j.joinCode && info.j.codeSetOnServer === false, 'the Board tab shows the new code and no longer says it is set on the server');
    t.ok((await call(S, '/api/auth/me', undefined, visitor)).j.user.id === priya.j.user.id, 'people who already have an account carry on, signed in');
    t.ok((await call(S, `/b/${slug}/api/auth/me`)).j.needsAccessCode === true, 'the sign-up form is still told a code is needed');
    await S.restart();
    t.ok((await join('Vera Lowe', 'vera@example.com', 'sunflower')).status === 403 && (await join('Vera Lowe', 'vera@example.com', rot.j.joinCode)).ok, 'a restart keeps the new code (the server code does not come back)');

    // ---------- a board made on the site: its own limit, and its address in the link ----------
    const made = await call(S, '/api/platform/boards/create', { email: 'owen@example.com', name: 'Owen Reid', boardName: 'Ward Nine', password: 'owen-password-1' });
    t.ok(made.ok, 'a board is made');
    await wait(200);
    const ov = await call(S, `/b/${made.j.slug}/api/auth/verify`, { email: 'owen@example.com', code: S.mail.code() });
    await approveBoard(S, made.j.slug, { extra: { accessCode: 'sunflower' } });
    const owen = { cookie: ov.cookie };
    const bBefore = S.mail.mails.length;
    r = await invite('eve@example.com', owen, `/b/${made.j.slug}`);
    t.ok(r.ok && r.j.invitesLeft === 2, 'the new board has its own count (the original ward having used its three does not matter)');
    await until(async () => S.mail.mails.length > bBefore);
    const bm = S.mail.mails[S.mail.mails.length - 1], bBody = (bm.html || '') + (bm.text || '');
    const bInfo = (await call(S, `/b/${made.j.slug}/api/admin/board`, undefined, owen)).j;
    t.ok(bm.html.includes(`https://visits.example.org/b/${made.j.slug}/`) && /Owen Reid/.test(bm.subject) && /Ward Nine/.test(bBody), 'its email links to its own address and names its own board');
    t.ok(!bBody.includes(bInfo.joinCode) && !bBody.includes(bInfo.joinCode.replace('-', '')), 'and does not hold its join code either');
    t.ok((await call(S, `/b/${made.j.slug}/api/auth/signup`, { name: 'Ann Lee', email: 'ann@example.com', password: 'correct-horse-9', invite: annToken })).status === 403, 'a link made on the original ward does not work on another board, even for the same address');
    const bl = (await call(S, `/b/${made.j.slug}/api/admin/board/invite-link`, { email: 'zoe@example.com' }, owen)).j;
    t.ok(new URL(bl.link).pathname === `/b/${made.j.slug}/` && (await call(S, `/b/${made.j.slug}/api/auth/signup`, { name: 'Zoe', email: 'zoe@example.com', password: 'correct-horse-9', invite: new URL(bl.link).searchParams.get('i') })).ok, 'a link made on a board points at that board and lets that address in with no join code');
    t.ok((await call(S, '/api/auth/signup', { name: 'Zoe', email: 'zoe@example.com', password: 'correct-horse-9', invite: new URL(bl.link).searchParams.get('i') })).status === 403, 'and does not work on the original ward');
    const bRot = await call(S, `/b/${made.j.slug}/api/admin/board/rotate`, {}, owen);
    t.ok(bRot.ok && bRot.j.joinCode !== bInfo.joinCode, 'making a new code still works on an ordinary board');

    // ---------- the original ward with no ACCESS_CODE: no code is needed until the owner makes one ----------
    const open = await start({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com' } });
    const ojoin = async (name, email, accessCode) => {
      const x = await call(open, '/api/auth/signup', { name, email, password: 'correct-horse-9', accessCode });
      if (!x.ok) return x;
      await wait(150);
      return call(open, '/api/auth/verify', { email, code: open.mail.code() });
    };
    const oSam = await ojoin('Sam Okafor', 'sam@example.com');
    t.ok(oSam.ok, 'with no code set, anyone can make an account');
    const oInfo = await call(open, '/api/admin/board', undefined, { cookie: oSam.cookie });
    t.ok(oInfo.j.joinCode === '' && oInfo.j.codeSetOnServer === false && /^\/b\/[a-z0-9]+\/$/.test(oInfo.j.invitePath), 'the Board tab says no code is needed, and the invitation link has none in it');
    const oRot = await call(open, '/api/admin/board/rotate', {}, { cookie: oSam.cookie });
    t.ok(oRot.ok && CODE_RE.test(oRot.j.joinCode), 'the owner can ask for a code');
    t.ok((await ojoin('Una Boyd', 'una@example.com')).status === 403 && (await ojoin('Una Boyd', 'una@example.com', oRot.j.joinCode)).ok, 'and from then on a new person needs it');

    // ---------- Resend refuses one address ----------
    const resend = await stubServer(e => e.json && e.json.to[0] === 'bad@example.com' ? { status: 422, body: { message: 'Invalid `to` field.' } } : {}); stubs.push(resend);
    const flaky = await start({ env: { MASTER_ACCOUNT: 'sam@example.com', RESEND_API_KEY: 'resend-key-AAAA1111', RESEND_API_URL: resend.base + '/emails', MAIL_FROM: 'Visits <visits@example.org>', PUBLIC_URL: 'https://visits.example.org' } });
    await call(flaky, '/api/auth/signup', { name: 'Sam Okafor', email: 'sam@example.com', password: 'correct-horse-9' });
    await until(async () => resend.seen.length > 0);
    const codeMail = resend.seen[resend.seen.length - 1].json;
    const fv = await call(flaky, '/api/auth/verify', { email: 'sam@example.com', code: ((codeMail.html || '') + (codeMail.text || '')).match(/\b(\d{6})\b/)[1] });
    const fOwner = { cookie: fv.cookie };
    r = await call(flaky, '/api/admin/board/invite', { emails: ['good@example.com', 'bad@example.com'] }, fOwner);
    const good = r.j.results.find(x => x.email === 'good@example.com'), bad = r.j.results.find(x => x.email === 'bad@example.com');
    t.ok(r.ok && r.j.sent === 1 && good.ok && bad.ok === false && /address/i.test(bad.problem) && !/resend-key/.test(JSON.stringify(r.j)), 'when the email service refuses one address, that one is reported (in plain words) and the other still goes');
    t.ok(r.j.invitesLeft === 29, 'only the one that was sent counts towards the day\'s limit');
    t.ok((await call(flaky, '/api/admin/board/invite', { emails: 'bad@example.com' }, fOwner)).j.ok === false, 'if none go, it says so');
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const S of apps) await S.close(); for (const s of stubs) s.close(); }
  process.exit(t.done() ? 1 : 0);
})();
