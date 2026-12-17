'use strict';
// Leaving a board, handing it over, downloading it, deleting it, and one person erasing
// or exporting their accounts on every board at once. Several boards in one app, on a throwaway data folder.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { suite, startApp, makeUsers, wait, until, approveBoard } = require('./helpers');

const t = suite('Boards: leaving, deleting and erasing');

async function req(S, url, { body, headers = {}, method } = {}) {
  const r = await fetch(S.base + url, { method: method || (body === undefined ? 'GET' : 'POST'), redirect: 'manual',
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer()), text = buf.toString('utf8'); let j = {}; try { j = JSON.parse(text); } catch {}
  const setCookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
  return { status: r.status, ok: r.ok, j, text, buf, headers: r.headers, setCookie, cookie: setCookie.split(';')[0] };
}
// Reads a zip made by the app with nothing but zlib, and checks every checksum.
const CRC = (() => { const x = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; x[n] = c >>> 0; } return x; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])), n = buf.readUInt16LE(end + 10), out = {};
  let off = buf.readUInt32LE(end + 16);
  for (let i = 0; i < n; i++) {
    const crc = buf.readUInt32LE(off + 16), csize = buf.readUInt32LE(off + 20), nl = buf.readUInt16LE(off + 28), el = buf.readUInt16LE(off + 30), cl = buf.readUInt16LE(off + 32), lo = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nl), start = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
    const data = zlib.inflateRawSync(buf.subarray(start, start + csize));
    out[name] = { data, crcOk: crc32(data) === crc };
    off += 46 + nl + el + cl;
  }
  return out;
}

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' } });
  const off = await startApp({ accounts: true });
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const recOf = slug => Object.values(plat().tenants).find(r => r.slug === slug);
    const dirOf = slug => path.join(S.DATA, 'tenants', recOf(slug).id);
    const dbOf = slug => JSON.parse(fs.readFileSync(path.join(dirOf(slug), 'db.json'), 'utf8'));
    const mailsTo = email => S.mail.mails.filter(m => m.to[0] === email);
    const codeFor = async (email, ask) => {
      const n = S.mail.mails.length;
      const r = await ask();
      if (!await until(() => S.mail.mails.length > n && S.mail.mails[S.mail.mails.length - 1].to[0] === email, 4000, 50)) return { r, code: null };
      return { r, code: (S.mail.mails[S.mail.mails.length - 1].text.match(/\b(\d{6})\b/) || [])[1] };
    };
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

    // ---------- set up: the original ward and four boards, with one person (zed) on several of them ----------
    const ward = await makeUsers(S, { sam: 'Sam Okafor', zed: 'Zed Marsh' });
    const makeBoard = async (email, name, boardName) => {
      const m = await req(S, '/api/platform/boards/create', { body: { email, name, boardName, password: 'board-owner-pw-1' } });
      const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { body: { email, code: await until(() => S.mail.code(), 3000, 50).then(() => S.mail.code()) } });
      await approveBoard(S, m.j.slug);
      return { slug: m.j.slug, owner: { cookie: v.cookie }, ok: m.ok && v.ok };
    };
    const A = await makeBoard('owen@example.com', 'Owen Reid', 'Ward Nine');
    const Bd = await makeBoard('zed@example.com', 'Zed Marsh', 'Zed Solo Board');
    const C = await makeBoard('cal@example.com', 'Cal Park', 'Ward Ten');
    const D = await makeBoard('dee@example.com', 'Dee Fox', 'Ward Eleven');
    t.ok(A.ok && Bd.ok && C.ok && D.ok, 'four boards are made and opened');
    const joinOn = async (b, name, email) => {
      const inv = await req(S, `/b/${b.slug}/api/admin/board`, { headers: b.owner });
      await req(S, `/b/${b.slug}/api/auth/signup`, { body: { name, email, password: 'visitor-pass-1', accessCode: inv.j.joinCode } });
      await wait(120);
      const v = await req(S, `/b/${b.slug}/api/auth/verify`, { body: { email, code: S.mail.code() } });
      return { cookie: v.cookie, id: v.j.user && v.j.user.id };
    };
    const wes = await joinOn(A, 'Wes Quill', 'wes@example.com'), zedA = await joinOn(A, 'Zed Marsh', 'zed@example.com'), zed2 = await joinOn(A, 'Zed Marsh Two', 'zed2@example.com'), raeA = await joinOn(A, 'Rae Dunn', 'rae@example.com');
    const tam = await joinOn(C, 'Tam Lowe', 'tam@example.com'), zedC = await joinOn(C, 'Zed Marsh', 'zed@example.com'), raeC = await joinOn(C, 'Rae Dunn', 'rae@example.com');
    t.ok(wes.id && zedA.id && zed2.id && raeA.id && tam.id && zedC.id && raeC.id, 'people join with the join code, zed on three boards and the original ward');
    const book = (path0, cookie, start = '15:00') => req(S, path0 + '/api/book', { body: { name: 'Visitor', date: day, start }, headers: { cookie } });
    t.ok((await book('', ward.zed.cookie)).ok && (await book(`/b/${A.slug}`, zedA.cookie)).ok && (await book(`/b/${Bd.slug}`, zedA.cookie)).status !== 200, 'zed books on the ward and on A (and A\'s sign-in does not work on B)');
    const zedB = await req(S, `/b/${Bd.slug}/api/auth/login`, { body: { email: 'zed@example.com', password: 'board-owner-pw-1' } });
    t.ok((await book(`/b/${Bd.slug}`, zedB.cookie)).ok && (await book(`/b/${C.slug}`, zedC.cookie)).ok && (await book(`/b/${A.slug}`, wes.cookie, '16:00')).ok, 'and on B (where zed is the only owner) and C; wes books on A');
    // zed writes a sentence on the Talk board owen made on A
    const tb = await req(S, `/b/${A.slug}/api/talk/create`, { body: {}, headers: A.owner });
    await req(S, `/b/${A.slug}/api/talk/invite`, { body: { id: tb.j.id, userId: zedA.id, role: 'edit' }, headers: A.owner });
    for (const ch of 'hi') await req(S, `/b/${A.slug}/api/talk/act`, { body: { id: tb.j.id, a: 'letter', ch }, headers: { cookie: zedA.cookie } });
    t.ok((await req(S, `/b/${A.slug}/api/talk/act`, { body: { id: tb.j.id, a: 'speak' }, headers: { cookie: zedA.cookie } })).ok && dbOf(A.slug).talk[0].history.length === 1, 'zed says a sentence on the Talk board owen made');

    // ---------- leaving one board ----------
    const bak = path.join(dirOf(A.slug), 'backups');
    fs.writeFileSync(path.join(bak, 'db-2020-01-01.json'), fs.readFileSync(path.join(dirOf(A.slug), 'db.json')));   // an old copy that still holds wes
    const leave = (b, who, over = {}) => req(S, `/b/${b.slug}/api/auth/account/delete`, { body: { currentPassword: 'visitor-pass-1', confirm: 'DELETE', ...over }, headers: { cookie: who.cookie } });
    t.ok((await leave(A, wes, { confirm: '' })).status === 400 && (await leave(A, wes, { currentPassword: 'wrong-one-123' })).status === 403, 'leaving a board needs the word DELETE and the right password');
    t.ok((await req(S, `/b/${A.slug}/api/auth/account/delete`, { body: { currentPassword: 'visitor-pass-1', confirm: 'DELETE' } })).status === 401, 'and being signed in');
    const left = await leave(A, wes);
    t.ok(left.ok && left.j.visits === 1 && /Max-Age=0/.test(left.headers.get('set-cookie') || ''), 'wes leaves board A: the visit goes with the account and the cookie is cleared');
    t.ok(!dbOf(A.slug).users.some(u => u.email === 'wes@example.com') && dbOf(A.slug).bookings.length === 1, 'wes and wes\'s visit are gone from the board, the other visit stays');
    t.ok(fs.readdirSync(bak).every(f => !fs.readFileSync(path.join(bak, f), 'utf8').includes('wes@example.com')) && left.j.backupsCleaned >= 1, 'and from the saved daily copies');
    t.ok(dbOf(A.slug).users.some(u => u.email === 'zed@example.com') && (await req(S, `/b/${C.slug}/api/auth/me`, { headers: { cookie: zedC.cookie } })).j.user, 'other people, and the same email on other boards, are untouched');

    // ---------- a board always has an owner ----------
    const cUsers = await req(S, `/b/${C.slug}/api/admin/users`, { headers: C.owner });
    const tamRow = cUsers.j.users.find(u => u.email === 'tam@example.com');
    const calLeave = () => req(S, `/b/${C.slug}/api/auth/account/delete`, { body: { currentPassword: 'board-owner-pw-1', confirm: 'DELETE' }, headers: C.owner });
    const sole = await calLeave();
    t.ok(sole.status === 400 && sole.j.soleOwner === true, 'the only owner cannot leave: they are told to hand the board over or delete it');
    t.ok((await req(S, `/b/${C.slug}/api/admin/users/role`, { body: { id: tamRow.id, role: 'owner' }, headers: C.owner })).j.role === 'owner', 'cal makes tam an owner (the handover)');
    t.ok((await calLeave()).ok, 'now cal can leave');
    t.ok((await req(S, `/b/${C.slug}/api/auth/account/delete`, { body: { currentPassword: 'visitor-pass-1', confirm: 'DELETE' }, headers: { cookie: tam.cookie } })).status === 400, 'and tam, now the only owner, cannot');
    const adminDel = await req(S, `/b/${C.slug}/api/admin/users/delete`, { body: { id: tamRow.id, confirm: 'DELETE' }, headers: { cookie: tam.cookie } });
    t.ok(adminDel.status === 400, 'an owner cannot delete themselves from the Users list either');
    t.ok((await req(S, `/b/${C.slug}/api/admin/users`, { headers: { cookie: tam.cookie } })).j.users.length === 3, 'the board has tam, zed and rae left');

    // ---------- downloading a board ----------
    const cDir = dirOf(C.slug);
    fs.mkdirSync(path.join(cDir, 'pictures'), { recursive: true });
    const pic = Buffer.from('89504e470d0a1a0a00000000', 'hex');
    fs.writeFileSync(path.join(cDir, 'pictures', 'gran.png'), pic);
    const zipRes = await req(S, `/b/${C.slug}/api/admin/board/export`, { headers: { cookie: tam.cookie } });
    const files = zipRes.ok ? unzip(zipRes.buf) : {};
    t.ok(zipRes.ok && zipRes.headers.get('content-type') === 'application/zip' && /attachment/.test(zipRes.headers.get('content-disposition')), 'the owner downloads the board as a zip file');
    t.ok(Object.values(files).length >= 2 && Object.values(files).every(f => f.crcOk), 'every file in the zip is intact (checksums match)');
    t.ok(files['pictures/gran.png'] && files['pictures/gran.png'].data.equals(pic), 'the board\'s pictures are in it');
    const exported = files['board.json'] ? files['board.json'].data.toString() : '';
    t.ok(/Ward Ten/.test(exported) && /zed@example.com/.test(exported) && JSON.parse(exported).bookings.length === 1, 'and so are its accounts and visits');
    t.ok(!/"hash"|scrypt\$|"code"|"key"|"tv"/.test(exported), 'but nothing that signs people in (password hashes, codes, device keys)');
    t.ok((await req(S, `/b/${C.slug}/api/admin/board/export`, { headers: { cookie: zedC.cookie } })).status === 403, 'a visitor cannot download the board');

    // ---------- send me everything (one person, every board) ----------
    const before = S.mail.mails.length;
    const unknown = await req(S, '/api/platform/me/code', { body: { email: 'nobody@example.com', purpose: 'export' } });
    const known = await codeFor('zed@example.com', () => req(S, '/api/platform/me/code', { body: { email: 'zed@example.com', purpose: 'export' } }));
    t.ok(unknown.ok && known.r.ok && unknown.text === known.r.text && mailsTo('nobody@example.com').length === 0 && known.code, 'asking for a code gets the same answer for any address, and only an address with an account is emailed');
    const again = S.mail.mails.length;
    await req(S, '/api/platform/me/code', { body: { email: 'zed@example.com', purpose: 'export' } });
    await wait(300);
    t.ok(S.mail.mails.length === again, 'a second request straight away sends no second email');
    t.ok((await req(S, '/api/platform/me/code', { body: { email: 'bad', purpose: 'export' } })).status === 400 && (await req(S, '/api/platform/me/code', { body: { email: 'zed@example.com', purpose: 'other' } })).status === 400, 'a bad address or purpose is refused');
    t.ok((await req(S, '/api/platform/export/data', { body: { email: 'zed@example.com', code: '000000' } })).status === 400, 'a wrong code gives nothing');
    t.ok((await req(S, '/api/platform/erase/summary', { body: { email: 'zed@example.com', code: known.code } })).status === 400, 'and an export code cannot be used to erase');
    const exp = await req(S, '/api/platform/export/data', { body: { email: 'zed@example.com', code: known.code } });
    t.ok(exp.ok && /attachment/.test(exp.headers.get('content-disposition')) && exp.j.boards.length === 4, 'the right code gives everything held about zed, from all four boards');
    t.ok(exp.j.boards.every(b => b.visits.length === 1) && exp.j.boards.some(b => b.messages.length === 1 && /^hi/i.test(b.messages[0].text)), 'their visits and what they said');
    t.ok(!/scrypt\$|"hash"|zed2@|rae@example|wes@/.test(exp.text), 'with no password hash and nothing about anyone else');
    t.ok((await req(S, '/api/platform/export/data', { body: { email: 'zed@example.com', code: known.code } })).status === 400, 'a code works once');

    // ---------- erase me everywhere ----------
    await S.restart();   // forgets the wrong tries so far: one address is shut out after 8 of them, and this part makes 5 on purpose
    const eraseAsk = () => req(S, '/api/platform/me/code', { body: { email: 'zed@example.com', purpose: 'erase' } });
    const e1 = await codeFor('zed@example.com', eraseAsk);
    t.ok(e1.r.ok && e1.code, 'a code is emailed for erasing too');
    for (let i = 0; i < 5; i++) await req(S, '/api/platform/erase/summary', { body: { email: 'zed@example.com', code: '000000' } });
    t.ok((await req(S, '/api/platform/erase/summary', { body: { email: 'zed@example.com', code: e1.code } })).status === 400, 'five wrong codes use the code up, even if the right one comes next');
    const e2 = await codeFor('zed@example.com', eraseAsk);
    const sum = await req(S, '/api/platform/erase/summary', { body: { email: 'zed@example.com', code: e2.code } });
    t.ok(sum.ok && sum.j.boards.length === 4 && sum.j.boardsDeleted === 1, 'a new code shows what will go: four boards, and one of them (where zed is the only owner) will be deleted');
    const sole1 = sum.j.boards.find(b => b.deletesBoard);
    t.ok(sole1 && sole1.visits === 1 && sole1.accounts === 1 && !/zed|Zed|Ward|owen|Solo/.test(sum.text), 'with real numbers and no names or board names');
    t.ok((await req(S, '/api/platform/erase/confirm', { body: { ticket: sum.j.ticket, confirm: 'yes' } })).status === 400 && (await req(S, '/api/platform/erase/confirm', { body: { ticket: 'made-up', confirm: 'ERASE' } })).status === 400, 'nothing starts without the word ERASE and a real ticket');
    fs.writeFileSync(path.join(bak, 'db-2020-01-02.json'), fs.readFileSync(path.join(dirOf(A.slug), 'db.json')));   // another old copy, holding zed
    const bDir = dirOf(Bd.slug), bId = recOf(Bd.slug).id;
    const go = await req(S, '/api/platform/erase/confirm', { body: { ticket: sum.j.ticket, confirm: 'ERASE' } });
    t.ok(go.ok && go.j.requestId, 'confirming starts the erasure and gives a reference');
    t.ok((await req(S, '/api/platform/erase/confirm', { body: { ticket: sum.j.ticket, confirm: 'ERASE' } })).status === 400, 'a ticket works once');
    const fin = await until(async () => { const s = await req(S, '/api/platform/erase/status?id=' + go.j.requestId); return s.j.state === 'finished' ? s.j : null; }, 15000, 100);
    t.ok(fin && fin.boardsRemovedFrom === 4 && fin.boardsDeleted === 1, 'it finishes: removed from four boards, one board deleted');
    t.ok((await req(S, '/api/platform/erase/status?id=nope')).status === 404, 'the reference is the only way to ask how it went');
    t.ok(!(await req(S, '/api/auth/me', { headers: { cookie: ward.zed.cookie } })).j.user && !(await req(S, `/b/${A.slug}/api/auth/me`, { headers: { cookie: zedA.cookie } })).j.user, 'zed is signed out everywhere at once');
    t.ok(!fs.existsSync(bDir) && !plat().tenants[bId] && (await req(S, `/b/${Bd.slug}/api/auth/me`)).status === 404, 'the board zed alone owned is gone, with its folder');
    const wardDb = JSON.parse(fs.readFileSync(path.join(S.DATA, 'tenants', plat().defaultTenant, 'db.json'), 'utf8'));
    t.ok(!wardDb.users.some(u => u.email === 'zed@example.com') && wardDb.users.some(u => u.email === 'sam@example.com') && wardDb.bookings.length === 0, 'zed and zed\'s visit are gone from the original ward, and sam is still there');
    const aDb = dbOf(A.slug), cDb = dbOf(C.slug);
    t.ok(!aDb.users.some(u => u.email === 'zed@example.com') && aDb.users.some(u => u.email === 'zed2@example.com') && aDb.users.some(u => u.email === 'rae@example.com') && aDb.bookings.length === 0, 'zed is gone from A and an address that only looks similar (zed2) is not, nor is anyone else');
    t.ok(!cDb.users.some(u => u.email === 'zed@example.com') && cDb.users.some(u => u.email === 'rae@example.com') && cDb.bookings.length === 0, 'and from C');
    t.ok(aDb.talk[0].history.length === 1 && (await req(S, `/b/${A.slug}/api/talk/state?id=${tb.j.id}`, { headers: A.owner })).j.history[0].by === 'Former member', 'what zed said on owen\'s board stays, as "Former member"');
    t.ok(fs.readdirSync(bak).every(f => !fs.readFileSync(path.join(bak, f), 'utf8').includes('zed@example.com')), 'and zed is cleared from the saved daily copies');
    const tail = plat();
    const entry = tail.erasureLog.find(e => e.id === go.j.requestId);
    t.ok(entry && entry.boardsRemovedFrom === 4 && entry.boardsDeleted === 1 && !Object.keys(tail.erasureJobs).length, 'the registry keeps a log entry for it and no job is left over');
    t.ok(!/zed|Zed/.test(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')), 'and nothing in the registry names zed, in the log or anywhere else');
    const bye = mailsTo('zed@example.com').pop();
    t.ok(bye && /erased/.test(bye.subject) && /4 boards/.test(bye.text) && /1 board was deleted/.test(bye.text) && bye.text.includes(go.j.requestId), 'zed gets a last email saying what was done');
    t.ok((await req(S, '/api/platform/erase/summary', { body: { email: 'zed@example.com', code: e2.code } })).status === 400, 'and the code cannot be used again');
    const none = await codeFor('zed@example.com', eraseAsk);
    t.ok(none.code === null || mailsTo('zed@example.com').pop().subject === bye.subject, 'an address with no accounts left is sent nothing');

    // ---------- an erasure that was running when the server stopped carries on ----------
    const cId = recOf(C.slug).id;
    await S.patchPlatform(p => { p.erasureJobs['jobresume1'] = { id: 'jobresume1', email: 'rae@example.com', eraseBackups: true, started: new Date().toISOString(), done: [cId], removedFrom: 0, deleted: 0, skipped: 0 }; });
    const resumed = await until(async () => { const s = await req(S, '/api/platform/erase/status?id=jobresume1'); return s.j.state === 'finished' ? s.j : null; }, 15000, 100);
    t.ok(resumed && resumed.boardsRemovedFrom === 1, 'after a restart the half-done erasure finishes by itself');
    t.ok(!dbOf(A.slug).users.some(u => u.email === 'rae@example.com') && dbOf(C.slug).users.some(u => u.email === 'rae@example.com'), 'a board it had already finished is not touched again, and the rest are done');

    // ---------- the account that is set on the server cannot be erased by email ----------
    const s1 = await codeFor('sam@example.com', () => req(S, '/api/platform/me/code', { body: { email: 'sam@example.com', purpose: 'erase' } }));
    const sSum = await req(S, '/api/platform/erase/summary', { body: { email: 'sam@example.com', code: s1.code } });
    t.ok(sSum.ok && sSum.j.boards.length === 1 && sSum.j.boards[0].master === true, 'the master account is flagged in the summary');
    const sGo = await req(S, '/api/platform/erase/confirm', { body: { ticket: sSum.j.ticket, confirm: 'ERASE' } });
    const sFin = await until(async () => { const s = await req(S, '/api/platform/erase/status?id=' + sGo.j.requestId); return s.j.state === 'finished' ? s.j : null; }, 15000, 100);
    t.ok(sFin && sFin.boardsRemovedFrom === 0 && (await req(S, '/api/auth/me', { headers: { cookie: ward.sam.cookie } })).j.user, 'and is left alone (the operator changes MASTER_ACCOUNT on the server)');
    t.ok(plat().erasureLog.find(e => e.id === sGo.j.requestId).skipped === 1, 'the log says one account was left for the operator');

    // ---------- the limits ----------
    let last; for (let i = 0; i < 11; i++) last = await req(off, '/api/platform/me/code', { body: { email: 'x@example.com', purpose: 'erase' } });
    t.ok(last.status === 429, 'asking for codes over and over is stopped');

    // ---------- deleting a whole board ----------
    const dbId = recOf(D.slug).id, dDir = dirOf(D.slug);
    const dTalk = await req(S, `/b/${D.slug}/api/talk/create`, { body: {}, headers: D.owner });
    const summary = await req(S, `/b/${D.slug}/api/admin/board/summary`, { headers: D.owner });
    t.ok(summary.ok && summary.j.accounts === 1 && summary.j.talkBoards === 1 && summary.j.canDelete === true, 'the owner is shown what deleting the board would remove, in numbers');
    t.ok((await req(S, `/b/${D.slug}/api/admin/board/summary`, { headers: { cookie: raeA.cookie } })).status !== 200, 'only an owner can see that');
    const delD = over => req(S, `/b/${D.slug}/api/admin/board/delete`, { body: { currentPassword: 'board-owner-pw-1', confirm: 'DELETE', ...over }, headers: D.owner });
    t.ok((await delD({ confirm: 'delete' })).status === 400 && (await delD({ currentPassword: 'wrong-pass-12' })).status === 403 && fs.existsSync(dDir), 'it needs the word DELETE and the owner\'s password');
    t.ok((await req(S, `/api/admin/board/delete`, { body: { currentPassword: 'correct-horse-9', confirm: 'DELETE' }, headers: { cookie: ward.sam.cookie } })).status === 400, 'the original board cannot be deleted from the app');
    const stream = await fetch(`${S.base}/b/${D.slug}/api/talk/stream?id=${dTalk.j.id}`, { headers: D.owner });
    const reader = stream.body.getReader();
    await reader.read();
    const gone = delD({});
    const ended = Promise.race([(async () => { for (;;) { const { done } = await reader.read(); if (done) return true; } })(), wait(5000).then(() => false)]);
    const dRes = await gone;
    t.ok(dRes.ok && dRes.j.accounts === 1 && /Max-Age=0/.test(dRes.headers.get('set-cookie') || ''), 'the owner deletes the board');
    t.ok(!fs.existsSync(dDir) && !plat().tenants[dbId] && (await req(S, `/b/${D.slug}/api/auth/me`)).status === 404, 'its folder and its place in the registry are gone, and its address finds nothing');
    t.ok(await ended, 'a live Talk board stream on it is closed');
    t.ok(!fs.existsSync(path.join(S.DATA, 'deleted-boards')), 'no copy is kept unless asked for');
    // a board deleted with a safety copy kept
    const cLive = await fetch(`${S.base}/b/${C.slug}/api/talk/mine`, { headers: { cookie: tam.cookie } });
    t.ok(cLive.ok, 'another board carries on working');
    const delC = await req(S, `/b/${C.slug}/api/admin/board/delete`, { body: { currentPassword: 'visitor-pass-1', confirm: 'DELETE', eraseBackups: false }, headers: { cookie: tam.cookie } });
    const kept = fs.existsSync(path.join(S.DATA, 'deleted-boards')) ? fs.readdirSync(path.join(S.DATA, 'deleted-boards')) : [];
    t.ok(delC.ok && delC.j.copyKept === true && kept.length === 1 && kept[0].startsWith(cId) && !fs.existsSync(cDir), 'deleted with "keep a copy": the folder goes and the data is kept as one file');
    t.ok(JSON.parse(fs.readFileSync(path.join(S.DATA, 'deleted-boards', kept[0]), 'utf8')).config.personName === 'Ward Ten', 'and the file is that board\'s data');
    t.ok(Object.keys(plat().tenants).length === 2 && (await req(S, `/b/${A.slug}/api/auth/me`, { headers: A.owner })).j.user, 'the original ward and board A are still there');

    // ---------- it all survives a restart ----------
    await S.restart();
    t.ok(Object.keys(plat().tenants).length === 2 && (await req(S, `/b/${A.slug}/api/auth/me`, { headers: A.owner })).j.user && !(await req(S, `/b/${C.slug}/api/auth/me`)).ok, 'after a restart: the same two boards, nothing brought back');
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { await S.close(); await off.close(); }
  process.exit(t.done() ? 1 : 0);
})();
