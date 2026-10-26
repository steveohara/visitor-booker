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

// A throwaway app. `env` adds environment variables; `accounts: true` turns accounts on with a fake mailer.
async function startApp({ env = {}, accounts = false } = {}) {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-test-'));
  const mail = accounts ? await fakeMail() : null;
  const port = await freePort();
  // The email and text services are switched off unless a test turns them on (pointing at a stand-in), so a key in the developer's own
  // environment can never make a test send a real email or text.
  const noServices = { RESEND_API_KEY: '', RESEND_API_URL: '', VONAGE_API_KEY: '', VONAGE_API_SECRET: '', VONAGE_SMS_URL: '', TWILIO_ACCOUNT_SID: '', TWILIO_AUTH_TOKEN: '', TWILIO_FROM_NUMBER: '', TWILIO_API_URL: '' };
  const full = { ...process.env, ...noServices, PORT: String(port), DATA_DIR: DATA, PICTURES_DIR: path.join(DATA, 'pictures'), ADMIN_PASSWORD: 'test-admin', ...env };
  if (accounts) Object.assign(full, { RESEND_API_KEY: 'fake', RESEND_API_URL: mail.url, PUBLIC_URL: 'https://visits.example.org', MAIL_FROM: 'Visits <visits@example.org>' });
  const S = { base: `http://127.0.0.1:${port}`, port, DATA, mail, srv: null, log: '', adminHeaders: { 'x-admin': 'test-admin' } };
  const spawnIt = async () => {
    S.srv = spawn('node', [path.join(ROOT, 'server.js')], { cwd: ROOT, env: full, stdio: ['ignore', 'ignore', 'pipe'] });
    S.srv.stderr.on('data', d => { S.log += d; process.stderr.write(d); });   // kept so a test can check what the server wrote to its log
    await until(async () => (await fetch(S.base + '/healthz')).ok, 8000, 50);
  };
  await spawnIt();
  // Stop the server (SIGTERM saves), let a function edit db.json, start it again. For fixing what would be random (a word, a grid).
  S.patchDb = async fn => {
    await new Promise(r => { S.srv.once('exit', r); S.srv.kill('SIGTERM'); });
    const f = path.join(DATA, 'db.json'), d = JSON.parse(fs.readFileSync(f, 'utf8'));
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
// A signed-in page. opts: { viewport, scale, scheme, init (function run on every page before it loads) }.
async function openAs(browser, S, user, { viewport = { width: 430, height: 900 }, scale = 2, scheme = 'light', init, path: startPath = '/' } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, colorScheme: scheme, permissions: ['camera'] });
  if (user && user.cookie) await ctx.addCookies([{ name: 'vs', value: user.cookie.slice(3), url: S.base }]);
  await ctx.addInitScript(SPEECH_STUB);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', e => page.errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource|^INFO:/.test(m.text())) page.errs.push(m.text()); });
  page.ctx = ctx;
  await page.goto(S.base + startPath);
  await wait(900);
  return page;
}

module.exports = { ROOT, wait, until, suite, stubServer, startApp, call, dropGames, makeUsers, asUser, launch, openAs, SPEECH_STUB, freePort };
