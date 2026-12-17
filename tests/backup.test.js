'use strict';
// Encrypted backups of the data folder to a folder or an S3-style store, restoring them (all, as at a
// time, one check without writing), the restore drill, a deleted board's copies going, and people who asked to be erased staying erased after a restore.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawnSync, spawn } = require('child_process');
const { suite, startApp, makeUsers, wait, until, approveBoard } = require('./helpers');
const L = require('../scripts/backup-lib');

const t = suite('Backups and restores');
const ROOT = path.join(__dirname, '..');
const KEY = crypto.randomBytes(32).toString('hex');
const run = (script, args, env) => {
  const r = spawnSync('node', [path.join(ROOT, 'scripts', script), ...args], { env: { ...process.env, BACKUP_KEY: KEY, ...env }, encoding: 'utf8', timeout: 60000 });
  return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
};
// The same, without stopping this process (a stand-in store in this very process has to be able to answer).
const runAsync = (script, args, env) => new Promise(resolve => {
  const p = spawn('node', [path.join(ROOT, 'scripts', script), ...args], { env: { ...process.env, BACKUP_KEY: KEY, ...env } });
  let out = '', err = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
  p.on('close', code => resolve({ code, out: out.trim(), err: err.trim() }));
});
async function req(S, url, { body, headers = {} } = {}) {
  const r = await fetch(S.base + url, { method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch {}
  const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
  return { status: r.status, ok: r.ok, j, text, cookie: sc.split(';')[0] };
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const walk = d => { try { return fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]); } catch { return []; } };

// A stand-in for an S3 store: checks every request is signed and that the body matches the hash the request declares; lists two keys a page.
function s3Stub() {
  const objects = new Map(), seen = { bad: 0, ok: 0 };
  const srv = http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks), u = new URL(req.url, 'http://x'), parts = u.pathname.split('/').filter(Boolean), key = decodeURIComponent(parts.slice(1).join('/'));
      const signed = /^AWS4-HMAC-SHA256 Credential=ACCESS\/\d{8}\/eu-west-2\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/.test(req.headers.authorization || '');
      const hashOk = req.headers['x-amz-content-sha256'] === crypto.createHash('sha256').update(body).digest('hex');
      if (!signed || !hashOk || parts[0] !== 'bucket1') { seen.bad++; res.statusCode = 403; return res.end('<Error>bad signature</Error>'); }
      seen.ok++;
      if (req.method === 'PUT') { objects.set(key, { body, at: new Date().toISOString() }); return res.end(); }
      if (req.method === 'DELETE') { objects.delete(key); res.statusCode = 204; return res.end(); }
      if (req.method === 'GET' && !key) {
        const prefix = u.searchParams.get('prefix') || '', all = [...objects.keys()].filter(k => k.startsWith(prefix)).sort();
        const start = +(u.searchParams.get('continuation-token') || 0), page = all.slice(start, start + 2), more = start + 2 < all.length;
        res.setHeader('content-type', 'application/xml');
        return res.end(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + 2}</NextContinuationToken>` : ''}${page.map(k => `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key><Size>${objects.get(k).body.length}</Size><LastModified>${objects.get(k).at}</LastModified></Contents>`).join('')}</ListBucketResult>`);
      }
      if (req.method === 'GET' && objects.has(key)) return res.end(objects.get(key).body);
      res.statusCode = 404; res.end('<Error>NoSuchKey</Error>');
    });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${srv.address().port}`, objects, seen, close: () => srv.close() })));
}

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' } });
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-bk-')), made = [store];
  const s3 = await s3Stub();
  let S2 = null;
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const recOf = slug => Object.values(plat().tenants).find(r => r.slug === slug);
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const env = { DATA_DIR: S.DATA, BACKUP_DIR: store };
    const makeBoard = async (email, name, boardName) => {
      const m = await req(S, '/api/platform/boards/create', { body: { email, name, boardName, password: 'board-owner-pw-1' } });
      await wait(150);
      const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { body: { email, code: S.mail.code() } });
      await approveBoard(S, m.j.slug);
      return { slug: m.j.slug, owner: { cookie: v.cookie } };
    };
    const book = async (b, name, start = '15:00', headers = b.owner) => req(S, `/b/${b.slug}/api/book`, { body: { name, date: day, start, contact: '07700900123' }, headers });
    const ward = await makeUsers(S, { sam: 'Sam Okafor' });
    const A = await makeBoard('owena@example.com', 'Owena Alpha', 'Backup Board A'), B = await makeBoard('owenb@example.com', 'Owenb Beta', 'Backup Board B');
    await book(A, 'Alpha Visitor'); await book(B, 'Beta Visitor');
    const mineA = (await req(S, `/b/${A.slug}/api/mine`, { headers: A.owner })).j; const bkA = ((mineA.bookings || mineA.mine || [])[0] || {}).id;
    const ph = await req(S, `/b/${A.slug}/api/photo/add`, { body: { id: bkA, photo: PNG }, headers: A.owner });
    const pic = await req(S, `/b/${A.slug}/api/admin/pictures/add`, { body: { photo: PNG }, headers: A.owner });
    t.ok(bkA && ph.ok && pic.ok, 'two boards and the original ward, with visits and pictures');
    const idA = recOf(A.slug).id, idB = recOf(B.slug).id, idWard = plat().defaultTenant;

    // ---------- settings errors ----------
    t.ok(run('backup.js', [], { DATA_DIR: S.DATA, BACKUP_DIR: store, BACKUP_KEY: '' }).code === 1 && /BACKUP_KEY/.test(run('backup.js', [], { DATA_DIR: S.DATA, BACKUP_DIR: store, BACKUP_KEY: 'short' }).err), 'no key, or a key that is the wrong size, stops it with a plain message');
    t.ok(/Say where backups go/.test(run('backup.js', [], { DATA_DIR: S.DATA, BACKUP_DIR: '', S3_BUCKET: '' }).err) && /platform\.json/.test(run('backup.js', [], { DATA_DIR: os.tmpdir(), BACKUP_DIR: store }).err), 'no destination, or a folder that is not a data folder, is refused');
    t.ok(/^[0-9a-f]{64}$/.test(run('backup.js', ['--new-key'], {}).out), '--new-key makes a 64 character key');

    // ---------- a backup to a folder ----------
    const b1 = run('backup.js', [], env);
    t.ok(b1.code === 0 && /3 boards sent/.test(b1.out), 'the first run sends all three boards: ' + (b1.out || b1.err));
    const keys = () => walk(store).map(f => path.relative(store, f).split(path.sep).join('/')).sort();
    t.ok(keys().filter(k => k.startsWith(`tenants/${idA}/`)).length === 1 && keys().some(k => k.startsWith('platform/')) && keys().filter(k => k.startsWith('tenants/')).length === 3, 'one object for each board, and one for the list of boards');
    const raw = walk(store).map(f => fs.readFileSync(f));
    const plainHits = raw.filter(b => /example\.com|Backup Board|Alpha Visitor|07700900123|"users"|PNG/.test(b.toString('latin1')));
    t.ok(raw.every(b => b.subarray(0, 4).toString() === 'VBK1') && plainHits.length === 0, 'every object is encrypted: no address, name, number or JSON can be read in any of them');
    const first = keys().find(k => k.startsWith(`tenants/${idA}/`));
    const files = L.untar(L.open(fs.readFileSync(path.join(store, first)), L.keyFrom(KEY))).map(f => f.name).sort();
    t.ok(files.includes('db.json') && files.some(n => n.startsWith('pictures/')) && files.some(n => n.startsWith('booking-photos/')) && !files.some(n => /^(thumbs|backups)\//.test(n)), 'inside: the data, pictures and visit pictures, and not thumbnails or the daily copies');
    t.ok(!JSON.stringify(walk(S.DATA).filter(f => /backup-state/.test(f))).includes('example.com') && fs.readFileSync(path.join(S.DATA, 'backup-state.json'), 'utf8').length < 2000, 'the only thing kept in the data folder is a small file of fingerprints');

    // ---------- the health check says how fresh the backup is ----------
    const hz = (await req(S, '/healthz')).j;
    t.ok(hz.ok === true && hz.backup && hz.backup.ageHours < 1 && hz.backup.stale === false, 'the health check says the last backup is fresh');
    const longAgo = new Date(Date.now() - 40 * 3_600_000); fs.utimesSync(path.join(S.DATA, 'backup-state.json'), longAgo, longAgo);
    t.ok((await req(S, '/healthz')).j.backup.stale === true, 'and warns when it is over 36 hours old');
    fs.utimesSync(path.join(S.DATA, 'backup-state.json'), new Date(), new Date());

    // ---------- only what changed ----------
    const b2 = run('backup.js', [], env);
    t.ok(/0 boards sent, 3 unchanged/.test(b2.out), 'a second run sends no board again: ' + b2.out);
    await wait(1200);
    await book(B, 'Beta Second', '16:00');
    const b3 = run('backup.js', [], env);
    t.ok(/1 board sent, 2 unchanged/.test(b3.out) && keys().filter(k => k.startsWith(`tenants/${idB}/`)).length === 2, 'after one board changes, only that board is sent');
    const between = new Date(Date.now() + 200).toISOString();   // after the runs so far, before the next backup
    await wait(1600);
    await book(B, 'Beta Third', '17:00');
    t.ok(/3 boards sent, 0 unchanged/.test(run('backup.js', ['--full'], env).out), 'a full run sends every board again');

    // ---------- restoring ----------
    const out1 = path.join(os.tmpdir(), 'vb-restore-' + crypto.randomBytes(4).toString('hex')); made.push(out1);
    const r1 = run('restore.js', ['--to', out1], env);
    t.ok(r1.code === 0 && /restored 3 of 3 boards/.test(r1.out), 'restoring puts all three boards back: ' + (r1.out || r1.err));
    const dbRestored = id => JSON.parse(fs.readFileSync(path.join(out1, 'tenants', id, 'db.json'), 'utf8'));
    t.ok(dbRestored(idB).bookings.length === 3 && dbRestored(idA).bookings.length === 1 && fs.readdirSync(path.join(out1, 'tenants', idA, 'pictures')).length === 1, 'with their visits and pictures (the newest copy of each): ' + JSON.stringify([dbRestored(idB).bookings.length, dbRestored(idA).bookings.length, fs.readdirSync(path.join(out1, 'tenants', idA, 'pictures'))]));
    t.ok(run('restore.js', ['--to', out1], env).code === 1 && /not empty/.test(run('restore.js', ['--to', out1], env).err), 'it will not write into a folder that already has things in it');
    const bad = run('restore.js', ['--to', out1 + '-x'], { ...env, BACKUP_KEY: crypto.randomBytes(32).toString('hex') });
    t.ok(bad.code === 1 && /wrong key/.test(bad.err) && !fs.existsSync(out1 + '-x/tenants'), 'with the wrong key it fails and writes nothing');
    const old = run('restore.js', ['--to', out1 + '-old', '--at', between], env); made.push(out1 + '-old');
    t.ok(old.code === 0 && JSON.parse(fs.readFileSync(path.join(out1 + '-old', 'tenants', idB, 'db.json'), 'utf8')).bookings.length === 2, '--at gives the board as it was at that time (two visits, not three)');
    t.ok(run('restore.js', ['--verify'], env).code === 0 && !/^$/.test(run('restore.js', ['--verify'], env).out), '--verify decrypts and reads everything and writes nothing');
    // damage and tricks
    const victim = walk(store).filter(f => f.includes(`tenants${path.sep}${idA}`)).sort().pop(), good = fs.readFileSync(victim);
    const flipped = Buffer.from(good); flipped[40] ^= 1; fs.writeFileSync(victim, flipped);
    t.ok(/wrong key, or the backup has been changed/.test(run('restore.js', ['--verify'], env).err), 'a backup that has been changed is caught, not restored');
    fs.writeFileSync(victim, good);
    const evil = L.seal(L.tarOf([{ name: '../escaped.txt', data: Buffer.from('x') }, { name: 'db.json', data: Buffer.from('{}') }]), L.keyFrom(KEY));
    fs.mkdirSync(path.join(store, 'tenants', idA), { recursive: true }); fs.writeFileSync(path.join(store, 'tenants', idA, '29990101-000000.vbk'), evil);
    const dst = path.join(os.tmpdir(), 'vb-evil-' + crypto.randomBytes(4).toString('hex')); made.push(dst, dst + '-escaped.txt');
    const ev = run('restore.js', ['--to', path.join(dst, 'data')], env);
    t.ok(ev.code === 1 && /unsafe path/.test(ev.err) && !fs.existsSync(path.join(dst, 'escaped.txt')), 'a backup with a path that climbs out of the folder is refused');
    fs.rmSync(path.join(store, 'tenants', idA, '29990101-000000.vbk'));

    // ---------- the restored data runs ----------
    S2 = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' }, seed: DATA => fs.cpSync(out1, DATA, { recursive: true }) });
    const weekB = await req(S2, `/b/${B.slug}/api/week`, { headers: B.owner });
    t.ok(weekB.ok && weekB.text.includes('Beta Third'), 'an app started on the restored folder shows the board with the owner still signed in (same SESSION_SECRET): ' + weekB.status + weekB.text.slice(0, 100));
    t.ok((await req(S2, `/b/${A.slug}/pictures/${fs.readdirSync(path.join(out1, 'tenants', idA, 'pictures'))[0]}`, { headers: A.owner })).ok, 'and the pictures are served');
    await S2.close(); S2 = null;

    // ---------- the drill ----------
    const drill = run('restore-drill.js', [], { ...env, SESSION_SECRET: 'test-session-secret' });
    t.ok(drill.code === 0 && /DRILL PASSED: 3 boards/.test(drill.out), 'the restore drill restores, starts the app on it, checks it and cleans up: ' + (drill.out || drill.err).slice(0, 200));
    t.ok(run('restore-drill.js', [], env).code === 1, 'and refuses to run without the live SESSION_SECRET');

    // ---------- old copies go, a deleted board's copies go ----------
    const oldKey = `tenants/${idB}/20200101-000000.vbk`; fs.writeFileSync(path.join(store, oldKey), good);
    const del = await req(S, `/b/${A.slug}/api/admin/board/delete`, { body: { currentPassword: 'board-owner-pw-1', confirm: 'DELETE' }, headers: A.owner });
    const b4 = run('backup.js', [], env);
    t.ok(del.ok && b4.code === 0 && !keys().includes(oldKey) && keys().some(k => k.startsWith(`tenants/${idB}/`)), 'an old copy is removed but the newest copy of the board stays');
    t.ok(!keys().some(k => k.startsWith(`tenants/${idA}/`)), 'no copy of the deleted board is left in the store');

    // ---------- to an S3 store ----------
    const envS3 = { DATA_DIR: S.DATA, S3_BUCKET: 'bucket1', S3_ENDPOINT: s3.url, S3_REGION: 'eu-west-2', S3_ACCESS_KEY: 'ACCESS', S3_SECRET_KEY: 'secret', BACKUP_DIR: '' };
    const s = await runAsync('backup.js', ['--full'], envS3);
    t.ok(s.code === 0 && /2 boards sent/.test(s.out) && s3.seen.bad === 0 && s3.seen.ok >= 4, 'a backup to an S3 store works, every request signed with a matching body hash: ' + (s.out || s.err).slice(0, 150) + JSON.stringify(s3.seen));
    t.ok([...s3.objects.keys()].length === 3 && [...s3.objects.values()].every(o => o.body.subarray(0, 4).toString() === 'VBK1'), 'and what is stored there is encrypted: ' + [...s3.objects.keys()].join(','));
    const out2 = path.join(os.tmpdir(), 'vb-restore-s3-' + crypto.randomBytes(4).toString('hex')); made.push(out2);
    const rs = await runAsync('restore.js', ['--to', out2], envS3);
    t.ok(rs.code === 0 && /restored 2 of 2 boards/.test(rs.out) && s3.seen.bad === 0, 'restoring from it works (the listing was read two keys at a time): ' + (rs.out || rs.err).slice(0, 150));
    t.ok(run('backup.js', [], { ...envS3, S3_SECRET_KEY: '' }).code === 1 && /S3_SECRET_KEY/.test(run('backup.js', [], { ...envS3, S3_SECRET_KEY: '' }).err), 'an S3 setting that is missing is named');

    // ---------- people who were erased stay erased after a restore ----------
    const quentin = await (async () => {
      const inv = await req(S, `/b/${B.slug}/api/admin/board`, { headers: B.owner });
      await req(S, `/b/${B.slug}/api/auth/signup`, { body: { name: 'Quentin Zebra', email: 'quentin@example.com', password: 'quentin-pass-123', accessCode: inv.j.joinCode } });
      await wait(150);
      return (await req(S, `/b/${B.slug}/api/auth/verify`, { body: { email: 'quentin@example.com', code: S.mail.code() } })).j.user;
    })();
    await wait(1200);
    t.ok(/\d board/.test(run('backup.js', [], env).out), 'a backup is made while the person is on board B');
    const stampBefore = new Date().toISOString();
    await wait(1200);
    const ask = async purpose => { const n = S.mail.mails.length; await req(S, '/api/platform/me/code', { body: { email: 'quentin@example.com', purpose } }); await until(() => S.mail.mails.length > n, 4000, 50); return (S.mail.mails[S.mail.mails.length - 1].text.match(/\b(\d{6})\b/) || [])[1]; };
    const sum = await req(S, '/api/platform/erase/summary', { body: { email: 'quentin@example.com', code: await ask('erase') } });
    const go = await req(S, '/api/platform/erase/confirm', { body: { ticket: sum.j.ticket, confirm: 'ERASE' } });
    await until(async () => (await req(S, '/api/platform/erase/status?id=' + go.j.requestId)).j.state === 'finished', 15000, 150);
    const erasedText = fs.readFileSync(path.join(S.DATA, 'erased.json'), 'utf8');
    t.ok(/"h": ?"[0-9a-f]{64}"/.test(erasedText) && !/quentin|@/i.test(erasedText), 'an erasure is noted as a hash and a date, never an address: ' + erasedText.slice(0, 120));
    const e1 = run('backup.js', [], env);
    t.ok(keys().some(k => k.startsWith('erased/')) && /sent/.test(e1.out), 'the erased list is backed up');
    const out3 = path.join(os.tmpdir(), 'vb-restore-old-' + crypto.randomBytes(4).toString('hex')); made.push(out3);
    const r3 = run('restore.js', ['--to', out3, '--at', stampBefore], env);
    t.ok(r3.code === 0 && JSON.stringify(JSON.parse(fs.readFileSync(path.join(out3, 'tenants', idB, 'db.json'), 'utf8')).users).includes('quentin@example.com'), 'restoring from before the erasure brings the person back in the data (as it must)');
    S2 = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' }, seed: DATA => fs.cpSync(out3, DATA, { recursive: true }) });
    // wait for the last thing the app does (the log entry, written after the account is removed), not the first, or the restart below can cut it short on a busy machine
    const gone = await until(() => JSON.parse(fs.readFileSync(path.join(S2.DATA, 'platform.json'), 'utf8')).erasureLog.some(e => e.via === 'erased-list'), 8000, 150);
    await S2.restart();   // save has happened on the way down
    const afterUsers = JSON.parse(fs.readFileSync(path.join(S2.DATA, 'tenants', idB, 'db.json'), 'utf8')).users;
    t.ok(gone && !JSON.stringify(afterUsers).includes('quentin@example.com'), 'but the app, started on that folder, removes them again from the erased list');
    t.ok(JSON.parse(fs.readFileSync(path.join(S2.DATA, 'platform.json'), 'utf8')).erasureLog.some(e => e.via === 'erased-list' && !JSON.stringify(e).includes('@')), 'and logs that, without an address');
    // someone who signs up again later with the same address is a new account and stays
    const inv2 = await req(S, `/b/${B.slug}/api/admin/board`, { headers: B.owner });
    await req(S, `/b/${B.slug}/api/auth/signup`, { body: { name: 'Quentin Again', email: 'quentin@example.com', password: 'quentin-pass-123', accessCode: inv2.j.joinCode } });
    await wait(150); await req(S, `/b/${B.slug}/api/auth/verify`, { body: { email: 'quentin@example.com', code: S.mail.code() } });
    await S.restart();
    await wait(1500);
    t.ok(JSON.parse(fs.readFileSync(path.join(S.DATA, 'tenants', idB, 'db.json'), 'utf8')).users.some(u => u.email === 'quentin@example.com'), 'a new account made later with the same address is left alone');
    void quentin; void ward; void idWard;
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { if (S2) await S2.close(); s3.close(); await S.close(); for (const d of made) fs.rmSync(d, { recursive: true, force: true }); }
  process.exit(t.done() ? 1 : 0);
})();
