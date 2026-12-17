// Zip files are never built in memory: the owner's download of a board, archiving a board, downloading an archive and restoring one all work on a board
// with about 250 MB of files while the server's memory (resident size, from ps) stays far below that. Also: the zips are valid, the temporary file for a
// download is gone afterwards, and a restored board's files are byte for byte what was archived.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { execFile, execFileSync } = require('child_process');
const { suite, startApp, makeUsers, wait, until, approveBoard } = require('./helpers');

const t = suite('Zip files are streamed, not held in memory');
const MB = 1048576, LIMIT_MB = 100;   // the whole of the files is about 250 MB; the old code needed several times that at once

async function call(S, url, { body, headers = {} } = {}) {
  const r = await fetch(S.base + url, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
  return { status: r.status, ok: r.ok, j, cookie: sc.split(';')[0] };
}
const rssMb = pid => new Promise(res => execFile('ps', ['-o', 'rss=', '-p', String(pid)], (e, out) => res(e ? 0 : parseInt(out, 10) / 1024)));
// Runs fn while the server's memory is sampled; returns what it returned and how far the memory went above where it started.
async function watched(S, fn) {
  const base = await rssMb(S.srv.pid); let peak = base, stop = false;
  const sampler = (async () => { while (!stop) { peak = Math.max(peak, await rssMb(S.srv.pid)); await wait(30); } })();
  try { return { value: await fn(), grew: Math.round(peak - base) }; } finally { stop = true; await sampler; }
}
async function download(S, url, headers, dest) {
  const r = await fetch(S.base + url, { headers });
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(dest));
  return r;
}
const sha = file => new Promise((ok, no) => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', c => h.update(c)).on('end', () => ok(h.digest('hex'))).on('error', no); });
const hasUnzip = (() => { try { execFileSync('unzip', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const unzipOk = file => { try { execFileSync('unzip', ['-tq', file], { stdio: 'pipe' }); return true; } catch { return false; } };

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' } });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-zipstream-'));
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const ward = await makeUsers(S, { sam: 'Sam Okafor' });
    const M = { cookie: ward.sam.cookie };
    const m = await call(S, '/api/platform/boards/create', { body: { email: 'ada@example.com', name: 'Ada Archer', boardName: 'Big Board', password: 'board-owner-pw-1' } });
    await wait(150);
    const v = await call(S, `/b/${m.j.slug}/api/auth/verify`, { body: { email: 'ada@example.com', code: S.mail.code() } });
    await approveBoard(S, m.j.slug);
    const owner = { cookie: v.cookie };
    const id = Object.values(plat().tenants).find(r => r.slug === m.j.slug).id, dir = path.join(S.DATA, 'tenants', id);

    // About 250 MB on the board's disk: six pictures of random bytes (they do not compress) and one big text file in the daily copies (it does).
    const originals = {};
    const put = async (rel, bytes, make) => {
      const full = path.join(dir, rel), h = crypto.createHash('sha256'); fs.mkdirSync(path.dirname(full), { recursive: true });
      const fd = fs.openSync(full, 'w');
      for (let n = 0; n < bytes; n += 10 * MB) { const c = make(Math.min(10 * MB, bytes - n)); h.update(c); fs.writeSync(fd, c); }
      fs.closeSync(fd); originals[rel] = h.digest('hex');
    };
    for (let i = 0; i < 6; i++) await put(`pictures/photo-big${i}.jpg`, 35 * MB, n => crypto.randomBytes(n));
    await put('backups/db-2026-01-01.json', 40 * MB, n => Buffer.alloc(n, '{"visits":[1,2,3,4,5,6,7,8,9]}\n'));
    t.ok(Object.keys(originals).length === 7, 'a board with about 250 MB of files is set up');
    await wait(1500);   // let the server settle after the sign-up

    // ---------- the owner's download ----------
    const exportFile = path.join(work, 'export.zip');
    const dl = await watched(S, () => download(S, `/b/${m.j.slug}/api/admin/board/export`, owner, exportFile));
    const size = fs.statSync(exportFile).size;
    t.ok(dl.value.ok && /zip/.test(dl.value.headers.get('content-type')) && size > 200 * MB && +dl.value.headers.get('content-length') === size, `the owner's download is a zip of the whole board (${Math.round(size / MB)} MB) with its length stated`);
    t.ok(dl.grew < LIMIT_MB, `and the server's memory grew by ${dl.grew} MB while it was made and sent (limit ${LIMIT_MB} MB)`);
    t.ok(!hasUnzip || unzipOk(exportFile), hasUnzip ? 'the zip passes unzip -t' : 'unzip is not installed here, so the zip was not tested with it');
    t.ok(!fs.existsSync(path.join(S.DATA, 'tmp')) || fs.readdirSync(path.join(S.DATA, 'tmp')).length === 0, 'and nothing is left in the temporary folder afterwards');

    // ---------- archiving ----------
    const arch = await watched(S, () => call(S, '/api/operator/boards/archive', { body: { id }, headers: M }));
    const file = arch.value.j.file, archived = path.join(S.DATA, 'archive', String(file));
    t.ok(arch.value.ok && fs.existsSync(archived) && !fs.existsSync(dir), `the board is archived (${file && Math.round(fs.statSync(archived).size / MB)} MB) and taken off the site`);
    t.ok(arch.grew < LIMIT_MB, `and the server's memory grew by ${arch.grew} MB while it was packed and checked (limit ${LIMIT_MB} MB)`);
    t.ok(!hasUnzip || unzipOk(archived), hasUnzip ? 'the archive passes unzip -t' : 'unzip is not installed here');
    t.ok(!fs.existsSync(archived + '.partial'), 'with no half-made file left');

    // ---------- downloading the archive ----------
    const copy = path.join(work, 'copy.zip');
    const got = await watched(S, () => download(S, `/api/operator/archives/download?file=${file}`, M, copy));
    t.ok(got.value.ok && await sha(copy) === await sha(archived), 'the archive is sent as it is on the disk');
    t.ok(got.grew < LIMIT_MB, `and the server's memory grew by ${got.grew} MB while it was sent (limit ${LIMIT_MB} MB)`);

    // ---------- restoring ----------
    const back = await watched(S, () => call(S, '/api/operator/archives/restore', { body: { file }, headers: M }));
    t.ok(back.value.ok && fs.existsSync(dir), 'the archive is restored');
    t.ok(back.grew < LIMIT_MB, `and the server's memory grew by ${back.grew} MB while it was unpacked (limit ${LIMIT_MB} MB)`);
    let same = true; for (const [rel, hash] of Object.entries(originals)) if (!fs.existsSync(path.join(dir, rel)) || await sha(path.join(dir, rel)) !== hash) { same = false; console.log('  differs:', rel); }
    t.ok(same, 'every file is back byte for byte, the big ones too');
    t.ok((await call(S, `/b/${m.j.slug}/api/week`, { headers: owner })).ok, 'and the board opens again for its owner');

    // ---------- a leftover from a crash ----------
    fs.mkdirSync(path.join(S.DATA, 'tmp'), { recursive: true }); fs.writeFileSync(path.join(S.DATA, 'tmp', 'export-dead.zip'), 'half');
    await S.restart(); await wait(800);
    t.ok(!fs.existsSync(path.join(S.DATA, 'tmp', 'export-dead.zip')), 'a download file left by a crash is removed at start-up');
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { await S.close(); fs.rmSync(work, { recursive: true, force: true }); }
  process.exit(t.done() ? 1 : 0);
})();
