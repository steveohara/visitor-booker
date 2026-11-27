'use strict';
// Seven small things about how the server behaves, none of them a feature: a request body keeps its characters when it arrives in pieces; the app
// page and the Help site are sent compressed; Help files are cached only as long as their names say they can be; the Strict-Transport-Security
// header; data files are flushed to disk before they are renamed into place; passwords are stored with a higher scrypt cost (and older hashes
// still work and are upgraded). The browser side of the last item in the list, focus staying inside a sheet, is in tests/modal-focus.test.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { suite, startApp, call, makeUsers, asUser, readTenantDb, ROOT, wait } = require('./helpers');

// One plain request with exactly the headers given (fetch would add and undo its own compression), answering { status, headers, body: Buffer }.
function raw(S, urlPath, { headers = {}, method = 'GET', pieces } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: S.port, path: urlPath, method, headers }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    (async () => { for (const piece of pieces || []) { req.write(piece); await wait(150); } req.end(); })();
  });
}
const unzip = r => r.headers['content-encoding'] === 'br' ? zlib.brotliDecompressSync(r.body) : r.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(r.body) : r.body;

(async () => {
  const t = suite('Server hardening');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-hardening-'));
  // ---- a stand-in Help site: a few big and small files, hashed and un-hashed
  const HELP = path.join(work, 'help-dist');
  const bigPage = '<!doctype html><title>Help</title>' + '<p>Some help text that repeats and so compresses well.</p>'.repeat(200);
  const put = (rel, text) => { const f = path.join(HELP, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  put('index.html', bigPage); put('404.html', '<!doctype html><title>Not found</title>' + '<p>Nothing here.</p>'.repeat(100));
  put('_astro/app.AbC123.css', 'body{margin:0}'.repeat(200)); put('favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg">' + ' '.repeat(2000) + '</svg>');
  put('pagefind/pagefind.js', 'export default 1;'.repeat(200)); put('pagefind/pagefind-entry.json', '{"version":"1"}'.repeat(100));
  put('pagefind/index/en_abc123.pf_index', 'x'.repeat(50)); put('pagefind/fragment/en_def456.pf_fragment', 'y'.repeat(50)); put('pagefind/pagefind.en_0123456789.pf_meta', 'z'.repeat(50));
  put('tiny.txt', 'hello');

  // ---- an older-style operator hash, and a new one made by the script people are told to run
  const legacyHash = pw => { const salt = crypto.randomBytes(16); return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`; };
  const OP_PW = 'operator-password-123';
  const opHashNew = execFileSync('node', [path.join(ROOT, 'scripts', 'hash-password.js')], { env: { ...process.env, HASH_THIS: OP_PW } }).toString().trim();

  // ---- a preload that records which files the server flushes (fsync), so the test can see the flush happen
  const fsyncLog = path.join(work, 'fsync.log'), preload = path.join(work, 'preload.js');
  fs.writeFileSync(preload, `const fs = require('fs'), open = fs.openSync, sync = fs.fsyncSync, names = new Map();
fs.openSync = function (p, ...a) { const fd = open.call(this, p, ...a); names.set(fd, String(p)); return fd; };
fs.fsyncSync = function (fd) { fs.appendFileSync(process.env.FSYNC_LOG, (names.get(fd) || '?') + '\\n'); return sync.call(this, fd); };\n`);

  const S = await startApp({ accounts: true, env: { HELP_DIR: HELP, NODE_OPTIONS: '--require ' + preload, FSYNC_LOG: fsyncLog, OPERATOR_EMAIL: 'op@example.org', OPERATOR_PASSWORD_HASH: opHashNew } });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);

    // ================= 1. a request body arriving in pieces keeps its characters
    const name = 'Zoë Ångström 😀 Lane';
    const json = Buffer.from(JSON.stringify({ name }));
    const cuts = [json.indexOf(0xC3) + 1, json.indexOf(0xF0) + 2];   // inside the two bytes of "ë", and inside the four bytes of the emoji
    const pieces = [json.subarray(0, cuts[0]), json.subarray(cuts[0], cuts[1]), json.subarray(cuts[1])];
    let r = await raw(S, '/api/auth/account/update', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': json.length, cookie: users.sam.cookie }, pieces });
    t.ok(r.status === 200, 'a name sent in three pieces, cut in the middle of two characters, is accepted: ' + r.status);
    const me = (await call(S, '/api/auth/me', undefined, as('sam'))).j.user;
    t.ok(me.name === name, `and comes back exactly as sent, not with replacement characters: "${me.name}"`);

    // ================= 2. the app page is compressed
    const page = fs.readFileSync(path.join(ROOT, 'public', 'index.html'));
    const plain = await raw(S, '/', { headers: { 'accept-encoding': 'identity' } });
    t.ok(plain.status === 200 && !plain.headers['content-encoding'] && plain.body.equals(page), `with no compression asked for, the app page is sent as it is (${page.length} bytes)`);
    const br = await raw(S, '/', { headers: { 'accept-encoding': 'gzip, deflate, br' } });
    t.ok(br.headers['content-encoding'] === 'br' && unzip(br).equals(page) && br.body.length < page.length / 3, `asked for brotli, it is brotli and decompresses to the same page (${br.body.length} bytes)`);
    const gz = await raw(S, '/', { headers: { 'accept-encoding': 'gzip' } });
    t.ok(gz.headers['content-encoding'] === 'gzip' && unzip(gz).equals(page) && gz.body.length < page.length / 3, `asked for gzip only, it is gzip (${gz.body.length} bytes)`);
    t.ok(/Accept-Encoding/i.test(br.headers.vary || '') && /script-src/.test(br.headers['content-security-policy'] || '') && br.headers['cache-control'] === 'no-cache' && !!br.headers.etag, 'it says the answer varies by encoding, and still carries the content security policy, with no-cache and an ETag so it is revalidated rather than kept (see conditional-get.test.js)');
    const noGz = await raw(S, '/', { headers: { 'accept-encoding': 'gzip;q=0, br;q=0' } });
    t.ok(!noGz.headers['content-encoding'] && noGz.body.equals(page), 'an encoding refused with q=0 is not used');
    t.ok((await raw(S, '/play/games', { headers: { 'accept-encoding': 'br' } })).headers['content-encoding'] === 'br', 'other app addresses (a bookmark of /play/games) are compressed too');

    // ================= 3. the Help site: compressed, and cached only as long as the names allow
    const index = await raw(S, '/help/', { headers: { 'accept-encoding': 'br, gzip' } });
    t.ok(index.status === 200 && index.headers['content-encoding'] === 'br' && unzip(index).toString() === bigPage && index.headers['cache-control'] === 'no-cache', 'a Help page is compressed and always revalidated');
    t.ok((await raw(S, '/help/tiny.txt', { headers: { 'accept-encoding': 'br' } })).headers['content-encoding'] === undefined, 'a tiny file is not worth compressing');
    const cache = async rel => (await raw(S, '/help/' + rel)).headers['cache-control'];
    t.ok(await cache('_astro/app.AbC123.css') === 'public, max-age=31536000, immutable', 'Astro\'s hashed files are kept for a year');
    t.ok(await cache('pagefind/index/en_abc123.pf_index') === 'public, max-age=31536000, immutable' && await cache('pagefind/fragment/en_def456.pf_fragment') === 'public, max-age=31536000, immutable' && await cache('pagefind/pagefind.en_0123456789.pf_meta') === 'public, max-age=31536000, immutable', 'so are the search index pieces, which are named by their content');
    t.ok(await cache('pagefind/pagefind-entry.json') === 'no-cache' && await cache('pagefind/pagefind.js') === 'no-cache' && await cache('favicon.svg') === 'no-cache', 'but the search entry file, the search script and the icon keep their names when they change, so they are revalidated');
    const entry = await raw(S, '/help/pagefind/pagefind-entry.json');
    const again = await raw(S, '/help/pagefind/pagefind-entry.json', { headers: { 'if-none-match': entry.headers.etag } });
    t.ok(entry.headers.etag && entry.headers['last-modified'] && again.status === 304 && again.body.length === 0 && again.headers['cache-control'] === 'no-cache', 'asking again with the ETag gets a 304 and no body');
    t.ok((await raw(S, '/help/pagefind/pagefind-entry.json', { headers: { 'if-modified-since': new Date(Date.now() + 86_400_000).toUTCString() } })).status === 304, 'asking with If-Modified-Since works too');
    t.ok((await raw(S, '/help/pagefind/pagefind-entry.json', { headers: { 'if-none-match': 'W/"nope"' } })).status === 200, 'a different ETag gets the file');
    put('pagefind/pagefind-entry.json', '{"version":"2"}'.repeat(150));
    const changed = await raw(S, '/help/pagefind/pagefind-entry.json', { headers: { 'if-none-match': entry.headers.etag } });
    t.ok(changed.status === 200 && changed.headers.etag !== entry.headers.etag && changed.body.toString().startsWith('{"version":"2"}'), 'once the file changes (a new Help build), the old ETag no longer matches and the new file is sent');
    const missing = await raw(S, '/help/no-such-page/', { headers: { 'if-none-match': 'W/"x"', 'accept-encoding': 'gzip' } });
    t.ok(missing.status === 404 && /Nothing here/.test(unzip(missing).toString()), 'a missing page still gets the Help 404 page, with a 404 status');
    t.ok((await raw(S, '/help/..%2F..%2Fserver.js')).status === 400, 'a path trying to leave the Help folder is refused');

    // ================= 4. Strict-Transport-Security
    const https = await raw(S, '/healthz', { headers: { 'x-forwarded-proto': 'https' } });
    const http_ = await raw(S, '/healthz');
    t.ok(https.headers['strict-transport-security'] === 'max-age=31536000; includeSubDomains', 'behind HTTPS the site tells browsers to use HTTPS for a year, subdomains included, the same as the proxy does');
    t.ok(!http_.headers['strict-transport-security'], 'over plain HTTP it says nothing (browsers ignore it there)');

    // ================= 5. data is flushed to disk before it is renamed into place
    const log = () => fs.existsSync(fsyncLog) ? fs.readFileSync(fsyncLog, 'utf8').split('\n').filter(Boolean) : [];
    const before = log().length;
    await call(S, '/api/auth/account/update', { name: 'Sam Okafor' }, as('sam'));
    const flushed = log().slice(before);
    t.ok(flushed.some(f => /db\.json\.tmp$/.test(f)), 'saving the board flushes db.json.tmp to the disk (fsync) before the rename: ' + flushed.join(', '));
    t.ok(!fs.existsSync(path.join(S.DATA, 'tenants')) || !fs.readdirSync(path.join(S.DATA, 'tenants')).some(id => fs.existsSync(path.join(S.DATA, 'tenants', id, 'db.json.tmp'))), 'and no .tmp file is left behind');
    t.ok(readTenantDb(S.DATA).users.some(u => u.name === 'Sam Okafor'), 'the saved file reads back');

    // ================= 6. passwords
    const stored = email => readTenantDb(S.DATA).users.find(u => u.email === email).hash;
    t.ok(/^scrypt\$32768\$8\$3\$[0-9a-f]{32}\$[0-9a-f]{128}$/.test(stored('sam@example.com')), 'a new account\'s password is stored with the cost kept in the hash (N=32768, r=8, p=3): ' + stored('sam@example.com').slice(0, 24) + '...');
    r = await call(S, '/api/auth/login', { email: 'sam@example.com', password: 'correct-horse-9' });
    t.ok(r.ok, 'and signing in with it works');
    t.ok((await call(S, '/api/auth/login', { email: 'sam@example.com', password: 'wrong-horse-9999' })).status === 403, 'a wrong password does not');
    // an account whose password was stored the old way
    await S.patchDb(d => { d.users.find(u => u.email === 'priya@example.com').hash = legacyHash('correct-horse-9'); });
    t.ok(!/^scrypt\$\d+\$/.test(stored('priya@example.com')), 'Priya\'s password is now stored the old way (no cost in it)');
    t.ok((await call(S, '/api/auth/login', { email: 'priya@example.com', password: 'wrong-horse-9999' })).status === 403 && !/^scrypt\$\d+\$/.test(stored('priya@example.com')), 'a wrong password on an old hash is refused and changes nothing');
    r = await call(S, '/api/auth/login', { email: 'priya@example.com', password: 'correct-horse-9' });
    t.ok(r.ok && r.cookie, 'the right password on an old hash still signs her in');
    t.ok(/^scrypt\$32768\$8\$3\$/.test(stored('priya@example.com')), 'and her password is now stored at the new cost');
    t.ok((await call(S, '/api/auth/login', { email: 'priya@example.com', password: 'correct-horse-9' })).ok, 'and still works afterwards');
    // a damaged or tampered hash is refused, quickly, without trying to allocate what it asks for
    await S.patchDb(d => { d.users.find(u => u.email === 'priya@example.com').hash = 'scrypt$1073741824$8$3$' + '00'.repeat(16) + '$' + '00'.repeat(64); });
    const t0 = Date.now();
    r = await call(S, '/api/auth/login', { email: 'priya@example.com', password: 'correct-horse-9' });
    t.ok(r.status === 403 && Date.now() - t0 < 3000, `a stored cost far beyond anything this server writes is refused at once (${Date.now() - t0} ms)`);
    // the operator password: made by scripts/hash-password.js (new form), and an older-form hash
    t.ok(/^scrypt\$32768\$8\$3\$/.test(opHashNew), 'scripts/hash-password.js writes the new form');
    r = await call(S, '/api/operator/login', { email: 'op@example.org', password: OP_PW });
    t.ok(r.ok && r.j.step === 'code', 'and the server accepts a password hashed by it: ' + JSON.stringify(r.j));
    t.ok((await call(S, '/api/operator/login', { email: 'op@example.org', password: 'not-the-password-1' })).status === 403, 'but not another password');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); fs.rmSync(work, { recursive: true, force: true }); }

  // ---- an operator hash in the older form is still accepted (a separate run: the hash is fixed when the app starts)
  const S2 = await startApp({ accounts: true, env: { OPERATOR_EMAIL: 'op@example.org', OPERATOR_PASSWORD_HASH: legacyHashFor('operator-password-123') } });
  try {
    const r = await call(S2, '/api/operator/login', { email: 'op@example.org', password: 'operator-password-123' });
    t.ok(r.ok && r.j.step === 'code', 'an operator password hashed the older way still works: ' + JSON.stringify(r.j));
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S2.close(); }
  process.exit(t.done() ? 1 : 0);

  function legacyHashFor(pw) { const salt = crypto.randomBytes(16); return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`; }
})();
