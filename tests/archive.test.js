'use strict';
// Operator: each board's name and admins in the list, a space limit for one board, archiving a board into a zip (by hand, and after a time of no use),
// listing, downloading, uploading, restoring and deleting archives, the checks on an uploaded zip, a crash part way, and the archives in the encrypted backups.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawnSync, execFileSync } = require('child_process');
const { suite, startApp, makeUsers, wait, until, approveBoard } = require('./helpers');

const t = suite('Archiving boards');
const ROOT = path.join(__dirname, '..');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function req(S, url, { body, headers = {}, raw } = {}) {
  try {
    const r = await fetch(S.base + url, { method: body === undefined && raw === undefined ? 'GET' : 'POST', redirect: 'manual',
      headers: { ...(raw !== undefined ? { 'content-type': 'application/zip' } : body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });
    const buf = Buffer.from(await r.arrayBuffer()), text = buf.toString('utf8'); let j = {}; try { j = JSON.parse(text); } catch {}
    const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
    return { status: r.status, ok: r.ok, j, text, buf, type: r.headers.get('content-type') || '', disposition: r.headers.get('content-disposition') || '', cookie: sc.split(';')[0] };
  } catch (e) { return { status: 0, ok: false, j: {}, text: '', buf: Buffer.alloc(0), type: '', disposition: '', cookie: '' }; }
}
// A stored zip, made here so a test can build an archive that is wrong in a particular way.
function zipStore(files) {
  const parts = [], central = []; let off = 0;
  for (const f of files) {
    const nm = Buffer.from(f.name), d = Buffer.from(f.data), crc = zlib.crc32(d);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt32LE(crc, 14); l.writeUInt32LE(d.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    parts.push(l, nm, d); central.push(c, nm); off += 30 + nm.length + d.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
const hasUnzip = (() => { try { execFileSync('unzip', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', STORAGE_CAP_MB: '1' } });
  const customDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-archive-'));
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const recOf = slug => Object.values(plat().tenants).find(r => r.slug === slug);
    const ARCH = path.join(S.DATA, 'archive');
    const zips = (dir = ARCH) => { try { return fs.readdirSync(dir).filter(f => f.endsWith('.zip')); } catch { return []; } };
    const today = new Date().toISOString().slice(0, 10), daysAgo = n => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

    const makeBoard = async (email, name, boardName) => {
      const m = await req(S, '/api/platform/boards/create', { body: { email, name, boardName, password: 'board-owner-pw-1' } });
      await wait(150);
      const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { body: { email, code: S.mail.code() } });
      await approveBoard(S, m.j.slug);
      await req(S, `/b/${m.j.slug}/api/admin/config`, { body: { config: { title: boardName } }, headers: { cookie: v.cookie } });   // the board's name (it starts as "Book a visit")
      return { slug: m.j.slug, owner: { cookie: v.cookie }, ownerId: v.j.user && v.j.user.id, email };
    };
    const ward = await makeUsers(S, { sam: 'Sam Okafor', pat: 'Pat Plain' });
    const M = { cookie: ward.sam.cookie }, PW = ward.sam.password;
    const A = await makeBoard('ada@example.com', 'Ada Archer', 'Ward Seven'), B = await makeBoard('bo@example.com', 'Bo Bell', 'Birch Court'), C = await makeBoard('cy@example.com', 'Cy Cole', 'Cedar House');
    const idA = recOf(A.slug).id, idB = recOf(B.slug).id, idC = recOf(C.slug).id, idWard = plat().defaultTenant;
    // Board A has a visit, a visit picture and a gallery picture.
    await req(S, `/b/${A.slug}/api/book`, { body: { name: 'Ada', date: day, start: '15:00' }, headers: A.owner });
    const mine = (await req(S, `/b/${A.slug}/api/mine`, { headers: A.owner })).j, visitId = ((mine.bookings || mine.mine || [])[0] || {}).id;
    const vp = await req(S, `/b/${A.slug}/api/photo/add`, { body: { id: visitId, photo: PNG }, headers: A.owner });
    const gp = await req(S, `/b/${A.slug}/api/admin/pictures/add`, { body: { photo: PNG }, headers: A.owner });
    t.ok(visitId && vp.ok && gp.ok, 'three boards, one with a visit, a visit picture and a gallery picture');

    // ---------- the list shows names and admins ----------
    const list = await req(S, '/api/operator/boards', { headers: M });
    const rowA = list.j.boards.find(b => b.id === idA);
    t.ok(rowA && rowA.title === 'Ward Seven' && rowA.person === 'Ward Seven' && rowA.owners.length === 1 && rowA.owners[0].name === 'Ada Archer' && rowA.owners[0].email === 'ada@example.com', "each board's list entry has its name and its admin's name and email");
    t.ok(list.j.boards.find(b => b.original).owners.some(o => o.email === 'sam@example.com'), 'and the original board shows its admin');
    t.ok(rowA.storageCapBytes === 1048576 && rowA.storageCapOverrideMb === null && rowA.storageBytes > 0, 'with the space used and the limit that applies');

    // ---------- a space limit for one board ----------
    const usage = async b => (await req(S, `/b/${b.slug}/api/admin/usage`, { headers: b.owner })).j.storage.capBytes;
    t.ok(await usage(B) === 1048576, 'a board follows the site limit to begin with');
    t.ok((await req(S, '/api/operator/boards/storage', { body: { id: idB, capMb: 5 }, headers: M })).ok && await usage(B) === 5 * 1048576 && await usage(C) === 1048576, 'the operator gives one board its own limit, and the others keep the site limit');
    t.ok((await req(S, '/api/operator/boards/storage', { body: { id: idB, capMb: 0.0004 }, headers: M })).ok, 'a small limit can be set');
    const names = []; let refused = null;
    for (let i = 0; i < 12 && !refused; i++) { const r = await req(S, `/b/${B.slug}/api/admin/pictures/add`, { body: { photo: PNG }, headers: B.owner }); if (r.ok) names.push(r.j.name); else refused = r; }
    t.ok(names.length >= 1 && refused && refused.status === 413, `the board's own limit is used: ${names.length} pictures, then it is full`);
    t.ok((await req(S, '/api/operator/boards/storage', { body: { id: idB, capMb: 0 }, headers: M })).ok && await usage(B) === null && (await req(S, `/b/${B.slug}/api/admin/pictures/add`, { body: { photo: PNG }, headers: B.owner })).ok, '0 means no limit for that board');
    t.ok((await req(S, '/api/operator/boards', { headers: M })).j.boards.find(b => b.id === idB).storageCapOverrideMb === 0, 'and the list says so');
    t.ok((await req(S, '/api/operator/boards/storage', { body: { id: idB, capMb: null }, headers: M })).ok && await usage(B) === 1048576, 'blank puts it back on the site limit');
    for (const bad of [-1, 'lots', 2_000_000]) t.ok((await req(S, '/api/operator/boards/storage', { body: { id: idB, capMb: bad }, headers: M })).status === 400, `a limit of ${JSON.stringify(bad)} is refused`);
    t.ok((await req(S, '/api/operator/boards/storage', { body: { id: idWard, capMb: 3 }, headers: M })).status === 400, 'the original board is not changed');

    // ---------- who can use the archive routes ----------
    const nobody = [['/api/operator/archives'], ['/api/operator/archives/download?file=x.zip'], ['/api/operator/archives/upload', { raw: Buffer.from('x') }], ['/api/operator/boards/archive', { body: { id: idA } }],
      ['/api/operator/archives/restore', { body: { file: 'x' } }], ['/api/operator/archives/delete', { body: { file: 'x', confirm: 'DELETE' } }], ['/api/operator/archive-after', { body: { months: 1 } }], ['/api/operator/inactive-after', { body: { months: 1 } }], ['/api/operator/boards/storage', { body: { id: idA, capMb: 1 } }]];
    let refusedAll = true;
    for (const [url, opts] of nobody) for (const headers of [{}, A.owner, { cookie: ward.pat.cookie }]) if ((await req(S, url, { ...opts, headers })).status !== 401) refusedAll = false;
    t.ok(refusedAll && !zips().length && !!plat().tenants[idA], 'nobody signed out, no board owner and no ordinary account can use any of them');

    // ---------- archiving a board by hand ----------
    const keepCookie = A.owner;
    t.ok((await req(S, '/api/operator/boards/archive', { body: { id: idWard }, headers: M })).status === 400, 'the original board cannot be archived');
    const pending = await req(S, '/api/platform/boards/create', { body: { email: 'pend@example.com', name: 'Pen Ding', boardName: 'Not confirmed', password: 'board-owner-pw-1' } });
    t.ok((await req(S, '/api/operator/boards/archive', { body: { id: recOf(pending.j.slug).id }, headers: M })).status === 400, 'a board still waiting for its owner cannot be archived');
    const before = recOf(A.slug), dirA = path.join(S.DATA, 'tenants', idA);
    const arc = await req(S, '/api/operator/boards/archive', { body: { id: idA }, headers: M });
    t.ok(arc.ok && /^t[0-9a-f]{12}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.zip$/.test(arc.j.file) && zips().length === 1 && zips()[0] === arc.j.file, 'archiving writes one zip to data/archive named by the board id and the time');
    t.ok(!plat().tenants[idA] && !fs.existsSync(dirA) && (await req(S, `/b/${A.slug}/api/week`, { headers: keepCookie })).status === 404, 'and takes the board off the site: no entry, no folder, and its address is not found');
    t.ok(!fs.readdirSync(ARCH).some(f => f.endsWith('.partial')), 'nothing half written is left behind');
    const file = arc.j.file, zipBytes = fs.readFileSync(path.join(ARCH, file));
    if (hasUnzip) {
      const zp = path.join(ARCH, file), listing = execFileSync('unzip', ['-Z1', zp], { encoding: 'utf8' }).split('\n').filter(Boolean);
      let ok = true; try { execFileSync('unzip', ['-tq', zp], { stdio: 'pipe' }); } catch { ok = false; }
      t.ok(ok && listing[0] === 'archive.json' && listing.includes('board/db.json') && listing.filter(n => n.startsWith('board/pictures/')).length === 1 && listing.filter(n => n.startsWith('board/booking-photos/')).length === 1 && listing.some(n => n.startsWith('board/backups/')) && !listing.some(n => /thumbs/.test(n)), 'the zip is a valid zip with the manifest, db.json, the pictures, the visit picture and the daily copies, and no thumbnails');
      const man = JSON.parse(execFileSync('unzip', ['-p', zp, 'archive.json'], { encoding: 'utf8' }));
      t.ok(man.format === 'visitor-booker-board-archive' && man.title === 'Ward Seven' && man.reason === 'manual' && man.board.id === idA && man.board.slug === A.slug && man.board.joinCode === before.joinCode && man.owners[0].email === 'ada@example.com' && man.counts.visits === 1, 'the manifest says which board it is, its name, owners and counts');
    } else t.ok(true, '(unzip is not installed here, so the zip was only checked by restoring it below)');

    // ---------- the list of archives ----------
    const al = await req(S, '/api/operator/archives', { headers: M });
    const row = (al.j.archives || [])[0];
    t.ok(al.ok && al.j.archives.length === 1 && row.file === file && row.title === 'Ward Seven' && row.slug === A.slug && row.id === idA && row.reason === 'manual' && row.owners[0].name === 'Ada Archer' && row.counts.accounts === 1 && row.counts.visits === 1 && row.size === zipBytes.length, 'the archive is listed with its name, address, id, admin, counts and size');
    t.ok(!/"db"|password|"hash"/.test(al.text), 'the list carries no passwords or other contents of the board');
    t.ok((await req(S, '/api/operator/summary', { headers: M })).j.archive.count === 1 && (await req(S, '/api/operator/summary', { headers: M })).j.archive.dir === ARCH, 'the summary counts archives and says where they are kept');

    // ---------- download ----------
    const dl = await req(S, '/api/operator/archives/download?file=' + file, { headers: M });
    t.ok(dl.ok && dl.type === 'application/zip' && dl.disposition.includes(file) && dl.buf.equals(zipBytes), 'download gives the same zip file, as an attachment');
    for (const bad of ['../platform.json', '..%2Fplatform.json', 'platform.json', file + '.partial', 'tabcdefabcdef-2026-01-01T00-00-00Z.zip', '']) t.ok((await req(S, '/api/operator/archives/download?file=' + bad, { headers: M })).status === 404, `download refuses ${JSON.stringify(bad)}`);

    // ---------- restore ----------
    const rs = await req(S, '/api/operator/archives/restore', { body: { file }, headers: M });
    const back = recOf(A.slug);
    t.ok(rs.ok && rs.j.slug === A.slug && back && back.id === idA && back.status === 'active' && back.joinCode === before.joinCode && back.lastActive === today, 'restoring brings the board back with the same id, address and join code, open, and used today');
    t.ok(!zips().length && fs.existsSync(path.join(dirA, 'db.json')), 'the archive file is removed and the folder is back');
    const wk = await req(S, `/b/${A.slug}/api/week`, { headers: keepCookie });
    const mine2 = (await req(S, `/b/${A.slug}/api/mine`, { headers: keepCookie })).j, v2 = (mine2.bookings || mine2.mine || [])[0];
    t.ok(wk.ok && v2 && v2.id === visitId && (v2.photos || []).length === 1, "the owner's old sign-in still works and the visit and its picture are there");
    const pics = await req(S, `/b/${A.slug}/api/pictures`, { headers: keepCookie });
    t.ok(pics.ok && JSON.stringify(pics.j).includes(gp.j.name), 'and the gallery picture is listed');
    t.ok((await req(S, '/api/operator/archives/restore', { body: { file }, headers: M })).status === 404, 'restoring the same archive again finds nothing');

    // ---------- an archive of a board that is already on the site cannot be restored over it ----------
    const a2 = await req(S, '/api/operator/boards/archive', { body: { id: idA }, headers: M });
    const bytes2 = fs.readFileSync(path.join(ARCH, a2.j.file));
    const up0 = await req(S, '/api/operator/archives/upload', { raw: bytes2, headers: M });
    t.ok(up0.status === 409 && zips().length === 1, 'uploading the same archive twice is refused');
    t.ok((await req(S, '/api/operator/archives/restore', { body: { file: a2.j.file }, headers: M })).ok, 'the second archive restores too');
    await wait(1100);   // archives are named to the second
    const a3 = await req(S, '/api/operator/boards/archive', { body: { id: idA }, headers: M });
    await req(S, '/api/operator/archives/upload', { raw: bytes2, headers: M });
    t.ok(zips().length === 2, 'an upload of an earlier archive of the same board sits beside the newer one');
    const r3 = await req(S, '/api/operator/archives/restore', { body: { file: a3.j.file }, headers: M });
    const r4 = await req(S, '/api/operator/archives/restore', { body: { file: a2.j.file }, headers: M });
    t.ok(r3.ok && r4.status === 409 && /already/i.test(r4.j.error) && zips().length === 1, 'while that board is on the site, its other archive cannot be restored over it, and is kept');
    fs.rmSync(path.join(ARCH, a2.j.file), { force: true });

    // ---------- delete is permanent, and asks again ----------
    const a4 = await req(S, '/api/operator/boards/archive', { body: { id: idC }, headers: M });
    const del = body => req(S, '/api/operator/archives/delete', { body: { file: a4.j.file, ...body }, headers: M });
    t.ok((await del({ confirm: 'DELETE', currentPassword: 'not-the-password' })).status === 403 && zips().includes(a4.j.file), 'a wrong password deletes nothing');
    t.ok((await del({ confirm: 'delete', currentPassword: PW })).status === 400 && zips().includes(a4.j.file), 'without the word DELETE nothing is deleted');
    t.ok((await req(S, '/api/operator/archives/delete', { body: { file: '../platform.json', confirm: 'DELETE', currentPassword: PW }, headers: M })).status === 404 && fs.existsSync(path.join(S.DATA, 'platform.json')), 'a path is never accepted as a file name');
    const bytesC = fs.readFileSync(path.join(ARCH, a4.j.file));
    t.ok((await del({ confirm: 'DELETE', currentPassword: PW })).ok && !zips().includes(a4.j.file) && !plat().tenants[idC], 'with the password and DELETE the archive is gone for good, and the board is not on the site');
    t.ok((await req(S, '/api/operator/archives', { headers: M })).j.archives.length === 0, 'and it is no longer listed');

    // ---------- upload ----------
    const upC = await req(S, '/api/operator/archives/upload', { raw: bytesC, headers: M });
    t.ok(upC.ok && upC.j.file === a4.j.file && zips().includes(a4.j.file), 'an archive that was downloaded can be uploaded again, under the same name');
    const listC = (await req(S, '/api/operator/archives', { headers: M })).j.archives[0];
    t.ok(listC.title === 'Cedar House' && listC.owners[0].email === 'cy@example.com', 'and is listed with its name and admin');
    t.ok((await req(S, '/api/operator/archives/restore', { body: { file: a4.j.file }, headers: M })).ok && (await req(S, `/b/${C.slug}/api/week`, { headers: C.owner })).ok, 'and restored');
    // things that are not archives
    const man = { format: 'visitor-booker-board-archive', version: 1, archivedAt: new Date().toISOString(), reason: 'manual', title: 'Evil', owners: [], counts: {}, board: { id: 'tdeadbeef0001', slug: 'evilboardslug', rec: {} } };
    const dbOk = JSON.stringify({ config: {}, users: [], bookings: [] });
    const bads = {
      'text that is not a zip': Buffer.from('this is not a zip file at all, just some text'),
      'a zip with no manifest': zipStore([{ name: 'board/db.json', data: dbOk }]),
      'a manifest with no board': zipStore([{ name: 'archive.json', data: '{}' }, { name: 'board/db.json', data: dbOk }]),
      'a file outside the board folder': zipStore([{ name: 'archive.json', data: JSON.stringify(man) }, { name: 'board/db.json', data: dbOk }, { name: '../../escape.txt', data: 'x' }]),
      'a path that climbs out': zipStore([{ name: 'archive.json', data: JSON.stringify(man) }, { name: 'board/db.json', data: dbOk }, { name: 'board/pictures/../../../escape.txt', data: 'x' }]),
      'an unexpected folder': zipStore([{ name: 'archive.json', data: JSON.stringify(man) }, { name: 'board/db.json', data: dbOk }, { name: 'board/secrets/key.txt', data: 'x' }]),
      'a db.json that is not JSON': zipStore([{ name: 'archive.json', data: JSON.stringify(man) }, { name: 'board/db.json', data: '{not json' }]),
      'a board id that is not an id': zipStore([{ name: 'archive.json', data: JSON.stringify({ ...man, board: { id: '../tenants', slug: 'evilboardslug' } }) }, { name: 'board/db.json', data: dbOk }]),
    };
    for (const [what, buf] of Object.entries(bads)) { const r = await req(S, '/api/operator/archives/upload', { raw: buf, headers: M }); t.ok(r.status === 400 && !zips().length && !fs.readdirSync(ARCH).some(f => f.endsWith('.partial')), `an upload of ${what} is refused and leaves nothing behind`); }
    const damaged = Buffer.from(bytesC); damaged[50] ^= 0xff;
    t.ok((await req(S, '/api/operator/archives/upload', { raw: damaged, headers: M })).status === 400 && !zips().length, 'a zip that has been damaged is refused');
    // a good archive of a board that has the same address as a live one
    const clash = zipStore([{ name: 'archive.json', data: JSON.stringify({ ...man, board: { id: 'tdeadbeef0002', slug: A.slug, rec: {} } }) }, { name: 'board/db.json', data: dbOk }]);
    const upClash = await req(S, '/api/operator/archives/upload', { raw: clash, headers: M });
    const rClash = await req(S, '/api/operator/archives/restore', { body: { file: upClash.j.file }, headers: M });
    t.ok(upClash.ok && rClash.status === 409 && /address/i.test(rClash.j.error) && !fs.existsSync(path.join(S.DATA, 'tenants', 'tdeadbeef0002')) && !fs.existsSync(path.join(S.DATA, 'tenants', '.restoring-tdeadbeef0002')), 'an archive that would take another board\'s address is not restored and nothing is written');
    fs.rmSync(path.join(ARCH, upClash.j.file), { force: true });
    // a hostile archive that is well formed restores only what it holds, inside the board's folder
    const hostile = zipStore([{ name: 'archive.json', data: JSON.stringify({ ...man, board: { id: 'tdeadbeef0003', slug: 'hostileboardslug', joinCode: 'ABCD-EFGH', rec: { smsAllowance: -5, evil: 'x', status: 'archiving', storageCapMb: 'big' } } }) },
      { name: 'board/db.json', data: dbOk }, { name: 'board/pictures/photo-x.png', data: 'png' }]);
    const upH = await req(S, '/api/operator/archives/upload', { raw: hostile, headers: M });
    const rH = await req(S, '/api/operator/archives/restore', { body: { file: upH.j.file }, headers: M });
    const recH = plat().tenants.tdeadbeef0003;
    t.ok(upH.ok && rH.ok && recH && recH.status === 'active' && recH.smsAllowance === undefined && recH.evil === undefined && recH.storageCapMb === undefined && fs.existsSync(path.join(S.DATA, 'tenants', 'tdeadbeef0003', 'pictures', 'photo-x.png')), 'a restored board takes only the settings it is expected to have, and its status is always open');

    // ---------- the time of no use ----------
    const sum = async () => (await req(S, '/api/operator/summary', { headers: M })).j;
    t.ok((await sum()).archive.afterMonths === 3 && (await sum()).archive.defaultMonths === 3, 'a board is archived after 3 months of no use unless the operator says otherwise');
    for (const bad of [-1, 1.5, 'x', 241]) t.ok((await req(S, '/api/operator/archive-after', { body: { months: bad }, headers: M })).status === 400, `${JSON.stringify(bad)} months is refused`);
    t.ok((await req(S, '/api/operator/archive-after', { body: { months: 0 }, headers: M })).ok && (await sum()).archive.afterMonths === 0, 'the operator can switch automatic archiving off with 0');

    // ---------- the time before the owners are emailed ----------
    t.ok((await sum()).archive.warnMonths === 2 && (await sum()).archive.defaultWarnMonths === 2, 'owners are emailed after 2 months of no use unless the operator says otherwise');
    for (const bad of [-1, 1.5, 'x', 241]) t.ok((await req(S, '/api/operator/inactive-after', { body: { months: bad }, headers: M })).status === 400, `${JSON.stringify(bad)} months is refused as a warning time`);
    t.ok((await req(S, '/api/operator/inactive-after', { body: { months: 5 }, headers: M })).ok && (await sum()).archive.warnMonths === 5, 'the warning time can be set, and is more than 3 while archiving is off');
    const tooSoon = await req(S, '/api/operator/archive-after', { body: { months: 4 }, headers: M });
    t.ok(tooSoon.status === 400 && /warning time/i.test(tooSoon.j.error) && (await sum()).archive.afterMonths === 0, 'the archive time cannot be set shorter than the warning time');
    t.ok((await req(S, '/api/operator/archive-after', { body: { months: 5 }, headers: M })).ok, 'but the same number is fine');
    const tooLate = await req(S, '/api/operator/inactive-after', { body: { months: 6 }, headers: M });
    t.ok(tooLate.status === 400 && /before the archive/i.test(tooLate.j.error) && (await sum()).archive.warnMonths === 5, 'the warning time cannot be more than the archive time');
    t.ok((await req(S, '/api/operator/inactive-after', { body: { months: 0 }, headers: M })).ok && (await req(S, '/api/operator/archive-after', { body: { months: 1 }, headers: M })).ok, 'with no warning, any archive time is allowed');
    const backWarn = await req(S, '/api/operator/inactive-after', { body: { months: null }, headers: M });
    t.ok(backWarn.status === 400 && (await sum()).archive.warnMonths === 0, 'putting the warning back to the site setting (2) is refused while archiving is after 1 month');
    t.ok((await req(S, '/api/operator/archive-after', { body: { months: 0 }, headers: M })).ok && (await req(S, '/api/operator/inactive-after', { body: { months: null }, headers: M })).ok && (await sum()).archive.warnMonths === 2, 'with archiving off, blank puts the warning back to the site setting');
    await S.patchPlatform(p => { p.tenants[idB].lastActive = daysAgo(400); p.tenants[idC].lastActive = daysAgo(100); p.tenants[idWard].lastActive = daysAgo(900); });
    await wait(2000);
    t.ok(!zips().length && plat().tenants[idB] && plat().tenants[idC], 'with 0 months nothing is archived, however long it has been');
    t.ok((await req(S, '/api/operator/archive-after', { body: { months: 6 }, headers: M })).ok && (await sum()).archive.afterMonths === 6, 'a different number of months can be set');
    await S.restart();
    await wait(2000);
    const mailsTo = email => S.mail.mails.filter(m => m.to[0] === email && /still wanted/i.test(m.subject));
    t.ok(!zips().length && plat().tenants[idB] && plat().tenants[idB].warnedInactive === today && plat().tenants[idC].warnedInactive === today, 'a board unused for long enough is warned first, and not archived on the same day (here it was warned while archiving was off)');
    t.ok(mailsTo('bo@example.com').length === 1 && !/archived/i.test(mailsTo('bo@example.com')[0].text), 'and, with archiving off, the email does not say it will be archived');
    await S.restart(); await wait(1500);
    t.ok(!zips().length && mailsTo('bo@example.com').length === 1, 'a restart does not archive it, or warn it again');
    await S.patchPlatform(p => { p.tenants[idB].warnedInactive = daysAgo(20); p.tenants[idC].warnedInactive = daysAgo(20); });
    await wait(2000);
    t.ok(!plat().tenants[idB] && zips().some(f => f.startsWith(idB)) && plat().tenants[idC] && !zips().some(f => f.startsWith(idC)), 'the daily check archives a board unused for longer than that (400 days) and leaves one used 100 days ago');
    t.ok(plat().tenants[idWard] && plat().tenants[idA], 'the original board is never archived, nor is a board in use');
    t.ok((await req(S, '/api/operator/archives', { headers: M })).j.archives.find(a => a.id === idB).reason === 'inactivity', 'the archive says it was for lack of use');
    t.ok((await req(S, '/api/operator/archive-after', { body: { months: null }, headers: M })).ok && (await sum()).archive.afterMonths === 3, 'blank puts it back to the site setting');
    await S.restart();
    await until(() => !plat().tenants[idC], 8000, 150);
    t.ok(!plat().tenants[idC] && zips().filter(f => f.startsWith(idC)).length === 1, 'at 3 months the board unused for 100 days is archived at the next check');
    const arcB = (await req(S, '/api/operator/archives', { headers: M })).j.archives.find(a => a.id === idB);
    t.ok((await req(S, '/api/operator/archives/restore', { body: { file: arcB.file }, headers: M })).ok, 'restoring a board that was archived for lack of use');
    await S.restart(); await wait(2000);
    t.ok(plat().tenants[idB] && plat().tenants[idB].lastActive === today, 'it is not archived again at once: it counts as used today');

    // ---------- a crash part way ----------
    const arcC = (await req(S, '/api/operator/archives', { headers: M })).j.archives.find(a => a.id === idC);
    await req(S, '/api/operator/archive-after', { body: { months: 0 }, headers: M });
    fs.writeFileSync(path.join(ARCH, 'upload-1234.partial'), 'half');
    const stuckName = `${idA}-2026-01-01T00-00-00Z.zip`;
    fs.writeFileSync(path.join(ARCH, stuckName), 'would be a half-made archive');
    await S.patchPlatform(p => { Object.assign(p.tenants[idA], { status: 'archiving', statusWas: 'suspended', archiveFile: stuckName }); p.tenants[idB].status = 'archived'; });
    await wait(500);
    t.ok(plat().tenants[idA].status === 'suspended' && !plat().tenants[idA].archiveFile && !fs.existsSync(path.join(ARCH, stuckName)) && !fs.existsSync(path.join(ARCH, 'upload-1234.partial')), 'at start-up a board left part way through archiving is put back as it was, and the half-made file and stray files go');
    t.ok(plat().tenants[idB].status === 'suspended', 'and a board marked archived the old way is simply disabled');
    t.ok(fs.existsSync(path.join(ARCH, arcC.file)), 'while a finished archive is left alone');
    t.ok((await req(S, '/api/operator/boards/status', { body: { id: idB, status: 'archived' }, headers: M })).status === 400, '"archived" is no longer a status to choose');

    // ---------- the archive folder can be set ----------
    const cs = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', ARCHIVE_DIR: customDir } });
    try {
      const cw = await makeUsers(cs, { sam: 'Sam Okafor' });
      const m = await req(cs, '/api/platform/boards/create', { body: { email: 'dee@example.com', name: 'Dee', boardName: 'Elsewhere', password: 'board-owner-pw-1' } });
      await wait(150);
      await req(cs, `/b/${m.j.slug}/api/auth/verify`, { body: { email: 'dee@example.com', code: cs.mail.code() } });
      await approveBoard(cs, m.j.slug);
      const id = Object.values(JSON.parse(fs.readFileSync(path.join(cs.DATA, 'platform.json'), 'utf8')).tenants).find(r => r.slug === m.j.slug).id;
      const ar = await req(cs, '/api/operator/boards/archive', { body: { id }, headers: { cookie: cw.sam.cookie } });
      t.ok(ar.ok && zips(customDir).includes(ar.j.file) && !fs.existsSync(path.join(cs.DATA, 'archive')) && (await req(cs, '/api/operator/summary', { headers: { cookie: cw.sam.cookie } })).j.archive.dir === customDir, 'ARCHIVE_DIR sets where archives are kept');
    } finally { await cs.close(); }

    // ---------- the warning always comes before the archive ----------
    for (const [inactive, what] of [['12', 'INACTIVE_MONTHS set higher than the time to archive'], ['0', 'warnings switched off']]) {
      const w = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', INACTIVE_MONTHS: inactive } });
      try {
        const wp = () => JSON.parse(fs.readFileSync(path.join(w.DATA, 'platform.json'), 'utf8'));
        const m = await req(w, '/api/platform/boards/create', { body: { email: 'wes@example.com', name: 'Wes', boardName: 'Warned', password: 'board-owner-pw-1' } });
        await wait(150);
        await req(w, `/b/${m.j.slug}/api/auth/verify`, { body: { email: 'wes@example.com', code: w.mail.code() } });
        await approveBoard(w, m.j.slug);
        const id = Object.values(wp().tenants).find(r => r.slug === m.j.slug).id, wArch = path.join(w.DATA, 'archive');
        const warned = () => w.mail.mails.filter(x => x.to[0] === 'wes@example.com' && /still wanted/i.test(x.subject)).length;
        await w.patchPlatform(p => { p.tenants[id].lastActive = daysAgo(inactive === '0' ? 200 : 80); });
        await wait(2000);
        if (inactive === '12') {
          t.ok(warned() === 1 && wp().tenants[id] && !fs.existsSync(wArch), `with ${what}, the owner is still warned at 2 months, before the 3 months to archive`);
          const text = w.mail.mails.find(x => x.to[0] === 'wes@example.com' && /still wanted/i.test(x.subject)).text, due = (/archived on or after (\d{4}-\d{2}-\d{2})/.exec(text) || [])[1];
          t.ok(due && due >= new Date(Date.now() + 13 * 86_400_000).toISOString().slice(0, 10) && /restore/i.test(text), 'the email says the date from which it may be archived (at least two weeks away) and that it can be restored');
          await w.restart(); await wait(1500);
          t.ok(wp().tenants[id] && !fs.existsSync(wArch) && warned() === 1, 'and a day later it is still there, and not warned twice');
        }
        else t.ok(warned() === 0 && !wp().tenants[id] && fs.readdirSync(wArch).some(f => f.startsWith(id)), `with ${what}, an unused board is archived with no wait`);
      } finally { await w.close(); }
    }

    // ---------- the archives are in the encrypted backups ----------
    const KEY = crypto.randomBytes(32).toString('hex'), store = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-bk-')), restored = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-rs-'));
    const run = (script, args, env = {}) => { const r = spawnSync('node', [path.join(ROOT, 'scripts', script), ...args], { env: { ...process.env, DATA_DIR: S.DATA, BACKUP_DIR: store, BACKUP_KEY: KEY, ...env }, encoding: 'utf8', timeout: 60000 }); return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }; };
    const walk = d => { try { return fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]); } catch { return []; } };
    const keys = () => walk(store).map(f => path.relative(store, f).split(path.sep).join('/'));
    try {
      const held = zips();
      const b1 = run('backup.js', []);
      t.ok(b1.code === 0 && /1 archived board sent/.test(b1.out) && held.length === 1 && keys().some(k => k.startsWith(`archives/${held[0]}/`)), 'a backup sends the archive too: ' + (b1.out || b1.err));
      t.ok(walk(store).every(f => !/ada@example\.com|Ward Seven|Cedar House/.test(fs.readFileSync(f).toString('latin1'))), 'and nothing in the backup can be read without the key');
      t.ok(!/archived board sent/.test(run('backup.js', []).out), 'the next run does not send it again, as it has not changed');
      const rr = run('restore.js', ['--to', restored]);
      t.ok(rr.code === 0 && /1 archived board/.test(rr.out) && fs.readFileSync(path.join(restored, 'archive', held[0])).equals(fs.readFileSync(path.join(ARCH, held[0]))), 'a restore from the backup puts the archive back in the archive folder, byte for byte: ' + (rr.out || rr.err));
      const heldBytes = fs.readFileSync(path.join(ARCH, held[0]));
      const b4 = run('backup.js', [], { ARCHIVE_DIR: path.join(os.tmpdir(), 'visitor-booker-not-mounted-' + Date.now()) });
      t.ok(b4.code === 0 && /could not read the archive folder/.test(b4.err) && keys().some(k => k.startsWith('archives/')), 'a backup that cannot read a folder it was told about says so and does not drop the copies');
      fs.rmSync(path.join(ARCH, held[0]));
      const b3 = run('backup.js', []);
      t.ok(b3.code === 0 && !keys().some(k => k.startsWith('archives/')), 'deleting an archive removes its copies from the backups at the next run: ' + (b3.out || b3.err));
      t.ok(heldBytes.length > 0, '(the archive was kept in memory so the test can leave things as they were)');
    } finally { fs.rmSync(store, { recursive: true, force: true }); fs.rmSync(restored, { recursive: true, force: true }); }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { await S.close(); fs.rmSync(customDir, { recursive: true, force: true }); }
  process.exit(t.done() ? 1 : 0);
})();
