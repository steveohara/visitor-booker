'use strict';
// Shared helpers for the tests. Every test starts its own throwaway copy of the app (its own temporary data folder, its own free
// port), so it never touches the real data or the developer's dev server on port 3000, and cleans up after itself.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000, step = 100) {
  const t = Date.now();
  for (;;) { try { const v = await fn(); if (v) return v; } catch {} if (Date.now() - t > ms) return false; await wait(step); }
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
  const noServices = { RESEND_API_KEY: '', RESEND_API_URL: '', VONAGE_API_KEY: '', VONAGE_API_SECRET: '', VONAGE_SMS_URL: '', TWILIO_ACCOUNT_SID: '', TWILIO_AUTH_TOKEN: '', TWILIO_FROM_NUMBER: '', TWILIO_API_URL: '' };
  const full = { ...process.env, ...noServices, PORT: String(port), DATA_DIR: DATA, PICTURES_DIR: path.join(DATA, 'pictures'), ADMIN_PASSWORD: 'test-admin', SESSION_SECRET: 'test-session-secret', ...env };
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
  window.__said = [];
  Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, pending: false, paused: false, speak(u) { window.__said.push(u.text); }, cancel() {}, resume() {}, getVoices() { return []; }, addEventListener() {} }, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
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
async function openAs(browser, S, user, { viewport = { width: 430, height: 900 }, scale = 2, scheme = 'light', init, path: startPath = '/', face = false, gestures, head, touch = false } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, colorScheme: scheme, permissions: ['camera'], hasTouch: touch });
  if (user && user.cookie) await ctx.addCookies([{ name: 'vs', value: user.cookie.slice(3), url: S.base }]);
  await ctx.addInitScript(SPEECH_STUB);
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

module.exports = { tenantKey, tenantDir, tenantDbFile, readTenantDb, sessionValue, FACE_STUB, ROOT, wait, until, suite, stubServer, startApp, call, dropGames, makeUsers, asUser, launch, openAs, SPEECH_STUB, freePort };
