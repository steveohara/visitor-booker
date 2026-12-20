'use strict';
// Shared helpers for the tests. Every test starts its own throwaway copy of the app (its own temporary data folder, its own free
// port), so it never touches the real data or the developer's dev server on port 3000, and cleans up after itself.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000, step = 100) {
  const t = Date.now();
  for (;;) { try { const v = await fn(); if (v) return v; } catch {} if (Date.now() - t > ms) return false; await wait(step); }
}
// ---------- web push: a real subscriber keypair, and decrypting what the server really sent it ----------
// A push subscription with a real ECDH keypair, pointed at a stub HTTP server instead of a real push service, so a
// test can have the server really VAPID-sign and really AES-128-GCM-encrypt a push (RFC 8291/8292, via the `web-push`
// package) and then decrypt it itself to check the title and body -- rather than just trusting a request was made.
function pushSubscriptionFor(stub, subPath) {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const authSecret = crypto.randomBytes(16);
  return {
    subscription: { endpoint: stub.base + (subPath || '/push/' + crypto.randomBytes(6).toString('base64url')), keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: authSecret.toString('base64url') } },
    privateKey: ecdh.getPrivateKey(), publicKey: ecdh.getPublicKey(), authSecret,
  };
}
// HKDF (RFC 5869): extract then expand. A push message never needs more than one 32-byte block, so expand is one HMAC.
function hkdf(salt, ikm, info, len) {
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  return crypto.createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, len);
}
// Decrypts one aes128gcm push message body (RFC 8291) with the subscriber's own keys, returning the JSON payload the
// server sent (see pushLater in server.js: { title, body, url, tag }).
function decryptPush(sub, body) {
  const salt = body.subarray(0, 16), idLen = body.readUInt8(20), keyId = body.subarray(21, 21 + idLen), ciphertext = body.subarray(21 + idLen);
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(sub.privateKey);
  const sharedSecret = ecdh.computeSecret(keyId);
  const ecdhInfo = Buffer.concat([Buffer.from('WebPush: info\0'), sub.publicKey, keyId]);
  const ikm = hkdf(sub.authSecret, sharedSecret, ecdhInfo, 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const tag = ciphertext.subarray(ciphertext.length - 16), encrypted = ciphertext.subarray(0, ciphertext.length - 16);
  const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(tag);
  const plainPadded = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  let end = plainPadded.length;
  while (end > 0 && plainPadded[end - 1] === 0) end--;   // strip the zero padding; the byte just before it is the record delimiter (0x02, the last/only record)
  return JSON.parse(plainPadded.subarray(0, end - 1).toString('utf8'));
}
// A fixed, long-lived, throwaway self-signed certificate for 127.0.0.1/localhost, used only to stand in for a real
// push service (see pushStub below). `web-push` always speaks HTTPS, whatever scheme a subscription's endpoint uses,
// so the stand-in has to as well; a test trusts this one specific certificate by passing its file to the app under
// test as NODE_EXTRA_CA_CERTS (startApp's own env option), rather than weakening TLS validation anywhere.
const PUSH_TEST_CERT = `-----BEGIN CERTIFICATE-----
MIIDBDCCAeygAwIBAgIUAKcYaM/eO0ezS2h8xOwQwEnBy0cwDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJMTI3LjAuMC4xMB4XDTI2MTExMjEwMzE1NFoXDTQ2MTEw
NzEwMzE1NFowFDESMBAGA1UEAwwJMTI3LjAuMC4xMIIBIjANBgkqhkiG9w0BAQEF
AAOCAQ8AMIIBCgKCAQEA27yadaDfvy6T+fjVmjG01DRyx3yCm8WmPZky6iL40iFG
PbuPxyOJUD288SrmcxiIpUeIeMPg69vbDycabFbfj+sHGuF+qs/J+rYOy6shHCyP
3ewj+e4v2NHUd3dfiPgYq/fi9e3kzLjFggPbjeRJnYPHcezXU86gztNZQ/EBNFuJ
aecgjQ035ZmgZQrG9rOwmWXTY2qaE5+gh/mO1pZvYSNK+aEJl3dancADHnikFnSp
fU7dDJy68Lf2YBkeCrdQRmZVXVr65RiOGKaxeT9nGsg95SB5QNlW5WddnoyTLhrt
XT/XNNRlfVV0s2ADh1UYphexa+EqnHd/Xs7oYcJ1twIDAQABo04wTDAdBgNVHQ4E
FgQUsh+mOkxzAfNcI6m8sD7cl+CF35YwDwYDVR0TAQH/BAUwAwEB/zAaBgNVHREE
EzARhwR/AAABgglsb2NhbGhvc3QwDQYJKoZIhvcNAQELBQADggEBAD/60w1V9myZ
fW0KdNkD7brVflo7RjrcR89R3xC+Kcej4eLi4giGA14Dw4A9gyS82x9Lo73Gw9H+
0bzl05cxGY7j+ZGmaBpa+xmqxLmlHo2R61YnA1gi1dYRZbo1hT4hCeaQYlV4O/Ko
OIquhEaepiTqDuR63xaO0vAQO3Xc5b/Ki2ClDrvf0Yw1oFnpWmreB5Q6qBL/j2aj
A1yFTbut5g4u6wQIStG4roaK2e/5kNcoPjzcOAS7mwIgIdbW16b29TKanVPIzbr7
SSlw54KnmLqaKd7tzqKahnyqNqTNWFog1KlJCxSP43FtISjwfVNcz3N6g1Ap6Od2
2ZBw3+hgDHg=
-----END CERTIFICATE-----
`;
const PUSH_TEST_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDbvJp1oN+/LpP5
+NWaMbTUNHLHfIKbxaY9mTLqIvjSIUY9u4/HI4lQPbzxKuZzGIilR4h4w+Dr29sP
JxpsVt+P6wca4X6qz8n6tg7LqyEcLI/d7CP57i/Y0dR3d1+I+Bir9+L17eTMuMWC
A9uN5Emdg8dx7NdTzqDO01lD8QE0W4lp5yCNDTflmaBlCsb2s7CZZdNjapoTn6CH
+Y7Wlm9hI0r5oQmXd1qdwAMeeKQWdKl9Tt0MnLrwt/ZgGR4Kt1BGZlVdWvrlGI4Y
prF5P2cayD3lIHlA2VblZ12ejJMuGu1dP9c01GV9VXSzYAOHVRimF7Fr4Sqcd39e
zuhhwnW3AgMBAAECggEANoyoNapl0VLRVn2RHXHYh9OraN1+mQgkoGcfTiO3bIbp
Jpsg8tleFcb12FMDmbAOACX1ebF67WKLi8Pz2dBpOJOqlGBFb0cdR7mZi7MkiZeA
caHVPo8EXsmcernuRBT/HvXvaIkRw0bddUza3Os+4TUdNqmKvRnvLtkl8GlsmJ/o
t18IkmXYkeGv98hwYyparOxsAt10dLUlUkvjWE362ZrsAiXZSYMB4tyzrUG5z5mQ
GtHsohslUmN/hpjZNYpVhSmjXZdCe2np4eLJuAiCefKSa/pbIUfuRFT69BvL7XxF
FdR3S257erccbOsbMVfg0AhPagxkR++ywxOtHTxQtQKBgQD/E3j0GpOH4v0UmBNQ
Lnxujo6+CDdBaD0sOEm7MCP5Rgh6EP9DJMUNGndquUypmns8T/4dVwM7o/bRKg/B
EdhE3RXUz7FCqyCidpvU9v91/wtKGyUp5mrkjnGu03O+UsiITTcJQBc7AOYlscWY
GUKJE3U1c7sQYWu3FbEOHaGn4wKBgQDciFyBECITZYJzuABT9X9Nklsj4AceQjvt
RFCky9oU3s3YwGJXOEKUCfs50iNQtvFuDVlxc3gRyK+WI7ELvf2HtbSJaJbkQAkx
WZKGzaHkTwJ8tr/KcBbznTBWlvCElpai3jV1WJ7Abebye/UxYm1xi0TQmiCrMRQI
QHSatMSbHQKBgDsY990Wizfgj2JGGbNqEcpLnSbKIIM283VbVTnZXXxTjYM6jOmx
izYN+7zuUaS59fNzVRzXHBilVHoBlMTWrZTG5Ff6Bse7fkQl1tTwpR9hh+wTffjH
OdzaY9xtgVOHOo7Z1PZ/suIowynYlj83GwNHTtCjj6Or7pjsnaj3lIyhAoGAeX8+
x3Ql8d248xvqQlc8XXZGdAtWoJsI/PzoGQKeEWV2rvW+uCKsu3aMTByzjCJd/K2q
G1DsU4/m/KaJQdjYNs4qupE+oF2PMvsQOOhNSsUkr6TXISaD3o85NFtQAxwbvXsC
pLXAMG/cDrewLBb4CNgbf3mKigYt7SXll94DexkCgYEA+uUwXlZw4cwvuMUBbBgD
D1X1KIUmwD3jhHUHqt1fsnxOIjIHpO0YgKrT5tEBxo7+gJJkxySQ5zEzwGdXi3vm
lJBGfQxxCEU+VbOfZRl7smjANxW94G5ZZMiWZrRMu/Q2RJr36MJlNyS2PfzbT8gQ
qejFJfyGS1EiY2s+V+z01R8=
-----END PRIVATE KEY-----
`;
const PUSH_TEST_CERT_FILE = path.join(os.tmpdir(), 'visitor-booker-test-push-cert.pem');
fs.writeFileSync(PUSH_TEST_CERT_FILE, PUSH_TEST_CERT);
// A stand-in for a real push service. reply(entry) decides the answer ({ status, body }), default 201 with no body;
// every request is kept in `seen` (method, url, headers, the raw encrypted body) so a test can check what was sent
// without needing to decrypt it, or decrypt it with decryptPush above when it wants to check the actual content.
function pushStub(reply = () => ({})) {
  const seen = [];
  return new Promise(resolve => {
    const srv = https.createServer({ cert: PUSH_TEST_CERT, key: PUSH_TEST_KEY }, (req, res) => {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        const entry = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) };
        seen.push(entry);
        const r = { status: 201, body: '', ...(reply(entry) || {}) };
        res.statusCode = r.status; res.end(r.body);
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve({ seen, base: `https://127.0.0.1:${srv.address().port}`, certFile: PUSH_TEST_CERT_FILE, reply: fn => { reply = fn; }, close: () => srv.close() }));
  });
}
const freePort = () => new Promise((res, rej) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });

// ok(condition, message) prints one line per check; done() prints the final line and sets the exit code.
function suite(name) {
  let fails = 0;
  return {
    ok(c, m) { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); },
    done() { console.log(fails ? `\n${fails} FAILED` : `\n${name.toUpperCase()} PASSED`); return fails; },
  };
}

// A stand-in for Resend that remembers the mail it was asked to send, so a test can read confirmation codes.
function fakeMail() {
  const mails = [];
  const srv = http.createServer((req, res) => {
    let d = ''; req.on('data', c => d += c);
    req.on('end', () => { try { mails.push(JSON.parse(d)); } catch {} res.setHeader('content-type', 'application/json'); res.end('{"id":"x"}'); });
  });
  return new Promise(resolve => srv.listen(0, '127.0.0.1', () => resolve({
    mails, url: `http://127.0.0.1:${srv.address().port}/emails`, close: () => srv.close(),
    code() { const m = mails[mails.length - 1], t = m ? (m.html || '') + (m.text || '') + (m.subject || '') : '', c = t.match(/\b(\d{6})\b/); return c && c[1]; },
  })));
}

// A stand-in for an outside service (Resend, Vonage, Twilio). reply(request) decides the answer, { status, body } (or { drop: true } to hang up); every request is kept in `seen`.
function stubServer(reply = () => ({})) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let d = ''; req.on('data', c => d += c);
    req.on('end', () => {
      const entry = { method: req.method, url: req.url, headers: req.headers, raw: d };
      try { entry.json = JSON.parse(d); } catch { if (/urlencoded/.test(req.headers['content-type'] || '')) entry.form = Object.fromEntries(new URLSearchParams(d)); }
      seen.push(entry);
      const r = { status: 200, body: {}, ...(reply(entry) || {}) };
      if (r.drop) { req.socket.destroy(); return; }   // hang up without answering, like a service that cannot be reached
      res.statusCode = r.status; res.setHeader('content-type', 'application/json');
      res.end(typeof r.body === 'string' ? r.body : JSON.stringify(r.body));
    });
  });
  return new Promise(resolve => srv.listen(0, '127.0.0.1', () => resolve({
    seen, base: `http://127.0.0.1:${srv.address().port}`, reply: fn => { reply = fn; }, close: () => srv.close(),
  })));
}

// Where the app keeps the one tenant's data inside a data folder (platform.json names it). Returns null until the app has started once.
function tenantDir(DATA) {
  try { const p = JSON.parse(fs.readFileSync(path.join(DATA, 'platform.json'), 'utf8')); return path.join(DATA, 'tenants', p.defaultTenant); } catch { return null; }
}
const tenantDbFile = DATA => path.join(tenantDir(DATA), 'db.json');
const readTenantDb = DATA => JSON.parse(fs.readFileSync(tenantDbFile(DATA), 'utf8'));
// A session cookie value for an account, signed the way the app does it: with the tenant's key, which comes from SESSION_SECRET
// (the app must have started once, so the tenant exists). For tests that write accounts straight into the data and sign people in.
function tenantKey(DATA, masterSecret) {
  const p = JSON.parse(fs.readFileSync(path.join(DATA, 'platform.json'), 'utf8'));
  return crypto.createHmac('sha256', masterSecret).update('tenant:' + p.defaultTenant).digest('hex');
}
function sessionValue(DATA, masterSecret, uid, tv = 0) {
  const key = tenantKey(DATA, masterSecret);
  const v = `${uid}.${tv}.${Date.now() + 86400000}`;
  return `${v}.${crypto.createHmac('sha256', key).update(v).digest('base64url')}`;
}

// A throwaway app. `env` adds environment variables; `accounts: true` turns accounts on with a fake mailer.
// `seed(DATA)` writes files into the data folder before the app first starts (for example an old single-ward install to migrate).
async function startApp({ env = {}, accounts = false, seed = null } = {}) {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-test-'));
  if (seed) seed(DATA);
  const mail = accounts ? await fakeMail() : null;
  const port = await freePort();
  // The email and text services are switched off unless a test turns them on (pointing at a stand-in), so a key in the developer's own
  // environment can never make a test send a real email or text.
  const noServices = { RESEND_API_KEY: '', RESEND_API_URL: '', VONAGE_API_KEY: '', VONAGE_API_SECRET: '', VONAGE_SMS_URL: '', TWILIO_ACCOUNT_SID: '', TWILIO_AUTH_TOKEN: '', TWILIO_FROM_NUMBER: '', TWILIO_API_URL: '',
    DO_INFERENCE_API_KEY: '', DO_INFERENCE_URL: '', DO_INFERENCE_MODEL: '' };
  const full = { ...process.env, ...noServices, PUSH_ENDPOINT_ALLOW_LOCAL: '1', MIN_FREE_DISK_MB: '0', PORT: String(port), DATA_DIR: DATA, PICTURES_DIR: path.join(DATA, 'pictures'), ADMIN_PASSWORD: 'test-admin', SESSION_SECRET: 'test-session-secret', ...env };
  if (accounts) Object.assign(full, { RESEND_API_KEY: 'fake', RESEND_API_URL: mail.url, PUBLIC_URL: 'https://visits.example.org', MAIL_FROM: 'Visits <visits@example.org>' });
  const S = { base: `http://127.0.0.1:${port}`, port, DATA, mail, srv: null, log: '', adminHeaders: { 'x-admin': 'test-admin' } };
  const spawnIt = async () => {
    S.srv = spawn('node', [path.join(ROOT, 'server.js')], { cwd: ROOT, env: full, stdio: ['ignore', 'ignore', 'pipe'] });
    S.srv.stderr.on('data', d => { S.log += d; process.stderr.write(d); });   // kept so a test can check what the server wrote to its log
    await until(async () => (await fetch(S.base + '/healthz')).ok, 8000, 50);
  };
  await spawnIt();
  // Stops the app (hard = killed at once, with no chance to save, like a crash) and starts it again on the same folder.
  S.restart = async (hard = false) => {
    await new Promise(r => { S.srv.once('exit', r); S.srv.kill(hard ? 'SIGKILL' : 'SIGTERM'); });
    await spawnIt();
  };
  // Stop the server (SIGTERM saves), let a function edit db.json, start it again. For fixing what would be random (a word, a grid).
  S.patchDb = async fn => {
    await new Promise(r => { S.srv.once('exit', r); S.srv.kill('SIGTERM'); });
    const f = tenantDbFile(DATA), d = JSON.parse(fs.readFileSync(f, 'utf8'));
    fn(d); fs.writeFileSync(f, JSON.stringify(d));
    await spawnIt();
  };
  // Same, for platform.json (the tenant registry): stop, let a function edit it, start again.
  S.patchPlatform = async fn => {
    await new Promise(r => { S.srv.once('exit', r); S.srv.kill('SIGTERM'); });
    const f = path.join(DATA, 'platform.json'), d = JSON.parse(fs.readFileSync(f, 'utf8'));
    fn(d); fs.writeFileSync(f, JSON.stringify(d));
    await spawnIt();
  };
  S.close = async () => {
    try { S.srv.kill(); } catch {}
    if (mail) mail.close();
    await wait(100);
    fs.rmSync(DATA, { recursive: true, force: true });
  };
  return S;
}

// POST/GET JSON. Returns { ok, status, j, cookie } where cookie is the session cookie the reply set, if any.
async function call(S, url, body, headers = {}) {
  const r = await fetch(S.base + url, { method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const cookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]).find(c => c.startsWith('vs='));
  return { ok: r.ok, status: r.status, j: await r.json().catch(() => ({})), cookie };
}

// Every new board waits for the operator before anyone can use it. This does what the operator does: signs in as the master account of the original ward
// (making that account first if the test has not), finds the board by its address and presses Approve. `as` is the master account's email (the app's
// MASTER_ACCOUNT); `extra` is sent with the sign-up when the site asks for an access code. Returns the answer to the Approve call.
async function approveBoard(S, slug, { as = 'sam@example.com', password = 'correct-horse-9', extra = {} } = {}) {
  const signIn = async () => {
    let r = await call(S, '/api/auth/login', { email: as, password });
    if (!r.cookie) {
      const before = S.mail.mails.length;
      await call(S, '/api/auth/signup', { name: 'Sam Okafor', email: as, password, ...extra });
      await until(() => S.mail.mails.length > before, 3000, 25);
      r = await call(S, '/api/auth/verify', { email: as, code: S.mail.code() });
    }
    if (!r.cookie) throw new Error('could not sign in as the master account: ' + JSON.stringify(r.j));
    return S.operatorCookie = r.cookie;
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const cookie = S.operatorCookie || await signIn();
    const list = await call(S, '/api/operator/boards', undefined, { cookie });
    if (list.status === 401) { S.operatorCookie = null; continue; }
    const row = (list.j.boards || []).find(b => b.slug === slug);
    if (!row) throw new Error('no board has the address ' + slug);
    return call(S, '/api/operator/boards/approve', { id: row.id }, { cookie });
  }
  throw new Error('could not reach the operator routes as ' + as);
}

// Takes a person out of every game they are playing, so a test can start another one (a person is in one game at a time).
async function dropGames(S, user) {
  const r = await call(S, '/api/game/mine', undefined, { cookie: user.cookie });
  for (const g of r.j.games || []) {
    const me = g.players[user.id];
    if (g.status !== 'ended' && me && !me.finishedAt && !me.done) await call(S, '/api/game/leave', { id: g.id }, { cookie: user.cookie });
  }
}

// Makes confirmed accounts. names: { sam: 'Sam Okafor', ... }. Each gets { name, email, password, id, cookie }.
async function makeUsers(S, names) {
  const users = {};
  for (const [k, name] of Object.entries(names)) {
    const email = `${k}@example.com`, password = 'correct-horse-9';
    let r = await call(S, '/api/auth/signup', { name, email, password });
    if (!r.ok) throw new Error('signup failed: ' + JSON.stringify(r.j));
    await wait(100);
    r = await call(S, '/api/auth/verify', { email, code: S.mail.code() });
    if (!r.ok) throw new Error('verify failed: ' + JSON.stringify(r.j));
    users[k] = { name, email, password, id: r.j.user && r.j.user.id, cookie: r.cookie };
  }
  return users;
}
const asUser = u => ({ cookie: u.cookie });

// The page's speech engine is replaced by a stub: the real one can freeze a page for seconds on some machines.
const SPEECH_STUB = () => {
  window.__said = []; window.__rates = []; window.__cancels = 0;
  Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, pending: false, paused: false, speak(u) { window.__said.push(u.text); window.__rates.push(u.rate); }, cancel() { window.__cancels++; }, resume() {}, getVoices() { return []; }, addEventListener() {} }, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
};

// A stand-in for push notifications: Notification.requestPermission always grants, and the service worker and
// PushManager are faked, so a test can drive the whole Settings -> Notifications flow (and check what the page sends
// the server) without a real browser push service, which a sandboxed test has no business calling. A test that needs
// the server to really deliver and encrypt a push instead uses a real subscription (see pushSubscriptionFor) posted
// to /api/push/subscribe directly, not this stub.
const PUSH_STUB = () => {
  const KEY = '__pushFakeSub';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const fakeSub = () => {
    const raw = { endpoint: 'https://push.example.test/' + Math.random().toString(36).slice(2), keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'C'.repeat(22) } };
    localStorage.setItem(KEY, JSON.stringify(raw));
    return raw;
  };
  const wrap = raw => raw && Object.assign({}, raw, {
    toJSON() { return { endpoint: raw.endpoint, keys: raw.keys }; },
    unsubscribe: async () => { localStorage.removeItem(KEY); return true; },
  });
  const reg = { pushManager: {
    subscribe: async () => wrap(load() || fakeSub()),
    getSubscription: async () => wrap(load()),
  } };
  Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => reg, ready: Promise.resolve(reg) }, configurable: true });
  window.Notification = function () {};
  window.Notification.permission = 'default';
  window.Notification.requestPermission = async () => { window.Notification.permission = 'granted'; return 'granted'; };
};

// Browsers. Chrome is the system Chrome; WebKit is Playwright's (the engine behind iPad Safari): `npx playwright-core install webkit`.
async function launch(kind = 'chrome', args = []) {
  const { chromium, webkit } = require('playwright-core');
  if (kind === 'webkit') return webkit.launch({ headless: true });
  return chromium.launch({ channel: 'chrome', headless: true, args });
}
// A signed-in page. opts: { viewport, scale, scheme, touch (a touch screen: finger and no hover), init (function run on every page before it loads) }.
// face: true serves the stand-in face model (FACE_STUB) in place of the real one, from before the page loads (the camera can start as the app opens).
// gestures / head: the face-gesture settings ('vgestures') and head pointer settings ('vhead…') to start with, set once before the first load.
async function openAs(browser, S, user, { viewport = { width: 430, height: 900 }, scale = 2, scheme = 'light', init, path: startPath = '/', face = false, gestures, head, touch = false, push = false } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, colorScheme: scheme, permissions: ['camera'], hasTouch: touch });
  if (user && user.cookie) await ctx.addCookies([{ name: 'vs', value: user.cookie.slice(3), url: S.base }]);
  await ctx.addInitScript(SPEECH_STUB);
  if (push) await ctx.addInitScript(PUSH_STUB);
  if (init) await ctx.addInitScript(init);
  if (face) await ctx.route('**/vendor/mediapipe/vision_bundle.mjs', r => r.fulfill({ contentType: 'text/javascript', body: FACE_STUB }));
  if (gestures || head) await ctx.addInitScript(([g, hd]) => {
    if (sessionStorage.getItem('__setup')) return;   // once, so a test can change them and reload
    sessionStorage.setItem('__setup', '1');
    if (g) localStorage.setItem('vgestures', JSON.stringify(g));
    for (const [k, v] of Object.entries(hd || {})) localStorage.setItem('vhead' + k, String(v));
  }, [gestures || null, head || null]);
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', e => page.errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource|^INFO:/.test(m.text())) page.errs.push(m.text()); });
  page.ctx = ctx;
  await page.goto(S.base + startPath);
  await wait(900);
  return page;
}

// A stand-in for the vendored face model (route it over /vendor/mediapipe/vision_bundle.mjs) that returns landmarks for a made-up head
// from window.__face, so head movement in a test is exact and repeatable. u and v are where the nose tip sits from the middle of the two sides of
// the face, as a share of the face's width (u > 0 is toward the right of the unmirrored picture, which is the person's left; v > 0 is down).
// roll tilts the head, size is how near the person sits, jaw opens the mouth (it moves the chin and lips, not the nose); blink, brow, pucker,
// smile and frown are those gestures' scores.
// foreshorten stands in for the bit a pure 2D rotation cannot capture: on a real face, tilting the head also shifts the nose sideways a
// little in the camera's own (unrotated) frame, because the nose is not on the neck's rotation axis. It is a share of the face's width, added
// to the nose's x position *after* the rotation that roll applies to everything else, so it survives headPose's roll-correction instead of
// being rotated away with it, standing in for that real foreshortening rather than an idealised tilt with none.
// It also records every frame it is given (window.__frames, the video's currentTime) and can be made slow (window.__slow, in ms) to stand in
// for a device where the model takes most of a frame.
const FACE_STUB = `
export const FilesetResolver = { forVisionTasks: async () => ({}) };
export const FaceLandmarker = { createFromOptions: async () => ({ close() {}, detectForVideo(video) {
  (window.__frames ||= []).push(video.currentTime);
  if (window.__slow) { const end = performance.now() + window.__slow; while (performance.now() < end) {} }
  const f = window.__face; if (!f) return {};
  const W = video.videoWidth || 640, H = video.videoHeight || 480, fw = 160 * (f.size || 1), fh = 200 * (f.size || 1), a = (f.roll || 0) * Math.PI / 180, jaw = (f.jaw || 0) * fh * 0.25;
  const at = (dx, dy) => ({ x: (W / 2 + dx * Math.cos(a) - dy * Math.sin(a)) / W, y: (H / 2 + dx * Math.sin(a) + dy * Math.cos(a)) / H, z: 0 });
  const lm = Array.from({ length: 478 }, () => at(0, fh * 0.3));
  lm[234] = at(-fw / 2, 0); lm[454] = at(fw / 2, 0); lm[10] = at(0, -fh / 2); lm[152] = at(0, fh * 0.6 + jaw); lm[14] = at(0, fh * 0.35 + jaw);
  const nose = at(f.u * fw, f.v * fw); if (f.foreshorten) nose.x += (f.foreshorten * fw) / W; lm[1] = nose;
  const cat = (categoryName, score) => ({ categoryName, score });
  return { faceLandmarks: [lm], faceBlendshapes: [{ categories: [cat('eyeBlinkLeft', f.blink || 0), cat('eyeBlinkRight', f.blink || 0), cat('jawOpen', f.jaw || 0), cat('browInnerUp', f.brow || 0), cat('mouthPucker', f.pucker || 0), cat('mouthSmileLeft', f.smile || 0), cat('mouthSmileRight', f.smile || 0), cat('browDownLeft', f.frown || 0), cat('browDownRight', f.frown || 0)] }] };
} }) };
`;

// Writes a picture file (a PNG, made here so a test needs no image files). `pixel(x, y, w, h)` gives [r, g, b] for each point; the default is a soft gradient.
function makePng(file, w = 640, h = 400, pixel = (x, y) => [Math.round(255 * x / w), Math.round(255 * y / h), 160]) {
  const zlib = require('zlib');
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xFFFFFFFF; for (const b of buf) c = table[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { const o = y * (w * 3 + 1); for (let x = 0; x < w; x++) { const [r, g, b] = pixel(x, y, w, h); raw[o + 1 + x * 3] = r; raw[o + 2 + x * 3] = g; raw[o + 3 + x * 3] = b; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

// The New game sheet has no game chooser of its own: it makes the game picked on the Play page, in the row of games above the league table.
// openNewGame() picks that game (opening the League part of the Play page first, which the Play tab must already be showing) and opens the sheet.
// The sheet must not be open already: it makes the rest of the page inert. To change game, Cancel the sheet and call this again.
async function openNewGame(page, game = 'Word game') {
  await page.evaluate(() => { const b = [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('League')); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); });
  await wait(400);
  await page.evaluate(l => [...document.querySelectorAll('.kind-seg button')].find(x => x.textContent === l).click(), game);
  await wait(300);
  await page.evaluate(() => [...document.querySelectorAll('button')].find(x => /^New .*game/.test(x.textContent.trim())).click());
  await page.waitForSelector('.sheet .jn-form'); await wait(300);
}
// When a game ends the winner's cup (or the place a player came) zooms out and covers the screen until Continue is pressed. A test that carries on playing after a
// round has ended presses it first. Returns true if it was there. (A round nobody won shows nothing, so this waits only `ms` for it.)
async function closeCup(page, ms = 3000) {
  const btn = page.locator('.cup-scrim .cup-go');
  try { await btn.waitFor({ state: 'visible', timeout: ms }); } catch { return false; }
  await wait(900);   // the button fades in with the cup; a press in its first moments is fine, but let the picture settle
  await btn.click({ timeout: 4000 });
  await page.locator('.cup-scrim').waitFor({ state: 'detached', timeout: 4000 }).catch(() => {});
  return true;
}
const cancelSheet = async page => { await page.evaluate(() => [...document.querySelectorAll('.sheet button')].find(x => x.textContent.trim() === 'Cancel').click()); await wait(300); };

module.exports = { openNewGame, cancelSheet, closeCup, tenantKey, tenantDir, tenantDbFile, readTenantDb, sessionValue, FACE_STUB, PUSH_STUB, ROOT, wait, until, suite, stubServer, startApp, call, dropGames, makeUsers, approveBoard, asUser, launch, openAs, SPEECH_STUB, freePort, pushSubscriptionFor, decryptPush, pushStub, makePng };
