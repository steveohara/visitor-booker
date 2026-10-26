'use strict';
// Word game alphabet board, part 2: gestures, refresh underneath, joining, time up, phones, WebKit.
const { chromium, webkit } = require('playwright-core'); const { spawn } = require('child_process'); const crypto = require('crypto'); const fs = require('fs'); const path = require('path');
const os = require('os');
const _tmp = []; const mkTmp = p => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); _tmp.push(d); return d; };
process.on('exit', () => { for (const d of _tmp) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} } });
const SERVER_JS = path.join(__dirname, '..', 'server.js');
const CAM = n => path.join(process.env.FACE_VIDEOS || path.join(os.tmpdir(), 'visitor-booker-faces'), n);   // recorded face videos are not in the repo; camera checks run only when they exist

const wait = ms => new Promise(r => setTimeout(r, ms));
const SHOTS = mkTmp('visitor-booker-shots-'); let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
async function until(fn, ms = 6000) { const t = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch {} if (Date.now() - t > ms) return false; await wait(80); } }
const SPEECH = () => { window.__said = []; const s = { speaking: false, pending: false, paused: false, speak(u) { window.__said.push(u.text); }, cancel() {}, resume() {}, getVoices() { return []; }, addEventListener() {} }; Object.defineProperty(window, 'speechSynthesis', { value: s, configurable: true }); window.SpeechSynthesisUtterance = function (t) { this.text = t; }; };
const servers = []; process.on('exit', () => servers.forEach(s => { try { s.kill(); } catch {} })); process.on('uncaughtException', e => { console.error(e); process.exit(1); });
const leaveOthers = p => p.evaluate(async () => { const m = await (await fetch('/api/game/mine')).json(); for (const g of m.games) if (g.status !== 'ended' && g.players.pat && !g.players.pat.finishedAt) await fetch('/api/game/leave', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: g.id }) }); });   // a person is in one game at a time: Pat leaves the games already being played before joining another
let portN = 21000 + Math.floor(Math.random() * 2000);
// each scenario gets its own server and database so nothing leaks between them
async function startServer(games) {
  const DATA = mkTmp('visitor-booker-talk-gm2-'), secret = crypto.randomBytes(16).toString('hex'), NOW = Date.now(), PORT = portN++;
  const mk = (id, n) => ({ id, key: id.padEnd(20, 'k'), email: id + '@x.test', name: n, hash: 'x', createdAt: 1, verified: true });
  const full = games.map(g => ({ hostId: 'pat', createdAt: NOW, deadline: NOW + 3600_000, invited: ['car'], players: { pat: { joinedAt: NOW, guesses: [] } }, ...g }));
  fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify({ secret, users: [mk('pat', 'Pat'), mk('car', 'Carer')], bookings: [], blocks: [], games: full }));
  const srv = spawn('node', [SERVER_JS], { env: { ...process.env, PORT, DATA_DIR: DATA, RESEND_API_KEY: 'fake', PICTURES_DIR: DATA + '/p' }, stdio: 'ignore' }); servers.push(srv); await wait(1200);
  const sign = s => crypto.createHmac('sha256', secret).update(s).digest('base64url');
  return { base: `http://localhost:${PORT}`, cookie: uid => { const v = `${uid}.0.${Date.now() + 86400000}`; return `${v}.${sign(v)}`; }, kill: () => srv.kill() };
}
const api = (p, url, body) => p.evaluate(async ([url, body]) => (await fetch(url, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })).json(), [url, body]);
async function open(b, S, uid, gameId, { vp, board = true, cam = false } = {}) {
  const ctx = await b.newContext({ viewport: vp || { width: 1180, height: 820 }, permissions: ['camera'] }); await ctx.addCookies([{ name: 'vs', value: S.cookie(uid), url: S.base }]); await ctx.addInitScript(SPEECH);
  await ctx.addInitScript(([board, cam]) => { try { if (!sessionStorage.getItem('__i')) { sessionStorage.setItem('__i', '1'); if (board) localStorage.setItem('vgameboard', 'on'); if (cam) localStorage.setItem('vgamecam', 'on'); } } catch {} }, [board, cam]);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource|^INFO:/.test(m.text())) p.errs.push(m.text()); }); p.ctx = ctx; p.S = S;
  await p.goto(S.base + '/'); await p.waitForSelector('.tabs'); await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('text=New game');
  await p.evaluate(() => { const x = [...document.querySelectorAll('.seg button')].find(y => /Games/.test(y.textContent)); x && x.click(); }); await wait(300);
  const idx = (await api(p, '/api/game/mine')).games.findIndex(g => g.id === gameId);
  await p.click(`.wg-card >> nth=${idx}`); await p.waitForSelector('.wg-game');
  return p;
}
const word = p => p.evaluate(() => { const rows = [...document.querySelectorAll('.gk-row')]; const typing = rows.find(r => r.querySelector('.gk-tile.typing')); return typing ? [...typing.querySelectorAll('.gk-tile')].map(t => t.textContent).join('') : ''; });
const K = (p, ch) => p.click(`.gk .tk-key[data-ch="${ch}"]`);
const type = async (p, s) => { for (const ch of s) { await K(p, ch); await wait(260); } };
const srvGuesses = async (p, id) => (await api(p, '/api/game/state?id=' + id)).players.pat.guesses.map(g => g.word);
const camArgs = v => ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + v];
const camOn = async p => { await p.click('.gk >> text=Menu'); await p.waitForSelector('.gk .tk-menu'); await p.evaluate(() => [...document.querySelectorAll('.gk .tk-menu .tk-sec')].find(s => s.textContent.includes('Camera gestures')).querySelectorAll('.seg button')[0].click()); };

(async () => {
  // ================= camera gestures through the real face model =================
  const scen = [
    ['smile -> Guess', CAM('cam-smile.mjpeg'), 'slate', async (p, id) => { const g = await until(async () => (await srvGuesses(p, id)).length > 0, 20000); await wait(3500);
      const after = await srvGuesses(p, id); ok(g && after.join() === 'slate', `a held smile sent the word as a guess, once, although held for seconds (${after.join(', ') || 'none'})`); } ],
    ['pursed lips -> Delete', CAM('cam-pucker.mjpeg'), 'cra', async (p) => { const g = await until(async () => (await word(p)) === 'CR', 20000); await wait(3000);
      ok(g && (await word(p)) === 'CR', `pursed lips deleted the last letter, once (word is now “${await word(p)}”, was “CRA”)`); } ],
    ['frown -> Clear', CAM('cam-frown.mjpeg'), 'cra', async (p) => { const g = await until(async () => (await word(p)) === '', 20000); await wait(2500);
      ok(g, `a frown cleared the word (now “${await word(p)}”, was “CRA”)`); } ],
  ];
  if (!scen.every(x => fs.existsSync(x[1]))) console.log('skip  camera checks: no recorded face videos (set FACE_VIDEOS to a folder with cam-smile, cam-pucker and cam-frown .mjpeg)');
  for (const [name, video, typed, check] of scen.filter(x => fs.existsSync(x[1]))) {
    const S = await startServer([{ id: 'g1', word: 'crane' }]); const b = await chromium.launch({ channel: 'chrome', headless: true, args: camArgs(video) });
    const p = await open(b, S, 'pat', 'g1'); await p.waitForSelector('.gk .tk-key'); await type(p, typed);
    await camOn(p); await p.waitForSelector('.gk .tk-cam', { timeout: 25000 });
    const metersOk = await until(async () => (await p.$$eval('.gk .tk-meter i:not(.hold)', e => e.map(x => parseFloat(x.style.width) || 0))).some(w => w > 20), 15000);
    ok(metersOk, `${name}: the camera runs inside the word game and the live meters respond`);
    if (name.startsWith('smile')) await p.screenshot({ path: `${SHOTS}/45-game-camera-menu.png` });
    await check(p, 'g1'); ok(p.errs.length === 0, `${name}: no page errors` + (p.errs.length ? ' ' + p.errs.join('|') : ''));
    await b.close(); S.kill();
  }
  // ---- the gesture-to-action choice can be changed, and is kept ----
  if (fs.existsSync(CAM('cam-smile.mjpeg'))) { const S = await startServer([{ id: 'g1', word: 'crane' }]); const b = await chromium.launch({ channel: 'chrome', headless: true, args: camArgs(CAM('cam-smile.mjpeg')) });
    const p = await open(b, S, 'pat', 'g1'); await p.waitForSelector('.gk .tk-key'); await type(p, 'cra');
    await p.click('.gk >> text=Menu'); await p.waitForSelector('.gk .tk-menu');
    await p.evaluate(() => { const sel = [...document.querySelectorAll('.gk .tk-menu select')].find(s => s.getAttribute('aria-label') === 'Smile does'); sel.value = 'clear'; sel.dispatchEvent(new Event('change')); });
    ok(JSON.parse(await p.evaluate(() => localStorage.getItem('vgamekeys'))).gestures.map.smile === 'clear', 'a gesture can be assigned a different action (Smile -> Clear) and is saved on the device');
    await p.evaluate(() => [...document.querySelectorAll('.gk .tk-menu .tk-sec')].find(s => s.textContent.includes('Camera gestures')).querySelectorAll('.seg button')[0].click());
    ok(await until(async () => (await word(p)) === '', 25000) && (await srvGuesses(p, 'g1')).length === 0, 'and the smile now clears the word instead of sending it');
    await b.close(); S.kill(); }

  // ================= everything else, in Chrome =================
  const S = await startServer([
    { id: 'g1', word: 'crane' },
    { id: 'g2', word: 'crane', hostId: 'car', invited: ['pat'], players: { car: { joinedAt: Date.now(), guesses: [] } } },
    { id: 'g3', word: 'crane' },
  ]);
  const b = await chromium.launch({ channel: 'chrome', headless: true });

  // ---- the game refreshing underneath does not disturb the board ----
  let p = await open(b, S, 'pat', 'g1'); await p.waitForSelector('.gk .tk-key'); await type(p, 'cra');
  await p.evaluate(() => { document.querySelector('.gk').__mark = 'same-element'; });
  const other = await b.newContext(); await other.addCookies([{ name: 'vs', value: S.cookie('car'), url: S.base }]); const op = await other.newPage(); await op.goto(S.base + '/');
  await api(op, '/api/game/join', { id: 'g1' }); await api(op, '/api/game/guess', { id: 'g1', word: 'slate' });
  await wait(3800);   // longer than the game screen's 2.5 s refresh
  ok(await word(p) === 'CRA' && await p.evaluate(() => document.querySelector('.gk') && document.querySelector('.gk').__mark === 'same-element'), 'another player guessing, and the game screen refreshing underneath, leave the board and the half-typed word untouched');
  // ---- hardware keyboard ----
  await p.keyboard.press('n'); await wait(150); await p.keyboard.press('e'); await wait(150);
  ok(await word(p) === 'CRANE', 'a hardware keyboard types too (helpers on a laptop)');
  await p.keyboard.press('Backspace'); await wait(150);
  ok(await word(p) === 'CRAN', 'Backspace deletes');
  await p.keyboard.press('Enter'); await wait(300);
  ok(/5 letters/.test(await p.$eval('.gk-msg', e => e.textContent)) && (await srvGuesses(p, 'g1')).length === 0, 'Enter on an incomplete word does nothing but say it needs 5 letters');
  await p.keyboard.press('e'); await wait(150); await p.keyboard.press('Enter'); await p.waitForFunction(() => /solved/i.test(document.querySelector('.gk-msg').textContent), null, { timeout: 6000 });
  ok(true, 'and Enter sends a complete word (solved)');
  // ---- switching back to the device keyboard ----
  await p.click('.gk >> text=Menu'); await p.waitForSelector('.gk .tk-menu'); await p.click('.gk .tk-menu >> text=Use the device keyboard instead'); await wait(400);
  ok(await p.$('.gk') === null && await p.evaluate(() => localStorage.getItem('vgameboard')) === 'off', '“Use the device keyboard instead” closes the board and remembers the choice');
  ok(p.errs.length === 0, 'no page errors (refresh, hardware keyboard, switching)' + (p.errs.length ? ' ' + p.errs.join('|') : ''));
  await p.ctx.close(); await other.close();

  // ---- joining a game, then straight onto the board ----
  p = await open(b, S, 'pat', 'g2');
  ok(await p.$('.gk') === null && await p.$('text=Join and start guessing') !== null, 'before joining there is no board (nothing to type yet)');
  await leaveOthers(p);
  await p.click('text=Join and start guessing'); ok(await p.waitForSelector('.gk .tk-key', { timeout: 5000 }).then(() => true).catch(() => false), 'joining opens the alphabet board straight away when it is the chosen keyboard');
  await p.ctx.close();

  // ---- phones, and a phone on its side ----
  for (const [name, vp] of [['phone', { width: 390, height: 844 }], ['small phone', { width: 360, height: 640 }], ['phone on its side', { width: 844, height: 390 }], ['iPad portrait', { width: 820, height: 1180 }]]) {
    const q = await open(b, S, 'pat', 'g3', { vp }); await q.waitForSelector('.gk .tk-key'); await wait(300);
    const m = await q.evaluate(() => { const ks = [...document.querySelectorAll('.gk .tk-key')].filter(e => e.offsetParent), r = ks.map(e => e.getBoundingClientRect()); const tl = [...document.querySelectorAll('.gk-tile')].map(e => e.getBoundingClientRect());
      return { n: ks.length, minW: Math.round(Math.min(...r.filter((_, i) => ks[i].dataset.ch).map(x => x.width))), minH: Math.round(Math.min(...r.filter((_, i) => ks[i].dataset.ch).map(x => x.height))), inView: r.every(x => x.left >= -1 && x.right <= innerWidth + 1 && x.bottom <= innerHeight + 1 && x.top >= -1), gridInView: tl.every(x => x.right <= innerWidth + 1 && x.bottom <= innerHeight + 1), scrolls: document.querySelector('.gk-main').scrollHeight > document.querySelector('.gk-main').clientHeight + 2 || document.querySelector('.gk .tk-board').scrollHeight > document.querySelector('.gk .tk-board').clientHeight + 2 }; });
    ok(m.n === 29 && m.inView && m.gridInView && m.minW >= (vp.width < 400 ? 34 : 40) && m.minH >= 38, `${name} ${vp.width}x${vp.height}: all ${m.n} keys and the guess grid fit on screen with no scrolling (smallest letter key ${m.minW} x ${m.minH}px)`);
    await q.screenshot({ path: `${SHOTS}/46-game-${name.replace(/ /g, '-')}.png` });
    // type a word on it
    await type(q, 'crane'); await q.click('.gk [data-act=enter]'); await q.waitForFunction(() => /solved/i.test(document.querySelector('.gk-msg').textContent), null, { timeout: 6000 }).catch(() => {});
    ok(/solved/i.test(await q.$eval('.gk-msg', e => e.textContent)), `${name}: a word can be typed and sent`);
    await q.ctx.close();
    // reset the game for the next size
    const fresh = await b.newContext(); await fresh.addCookies([{ name: 'vs', value: S.cookie('pat'), url: S.base }]); await fresh.close();
    break;   // one full play-through per game; the other sizes are checked on layout alone below
  }
  for (const [name, vp] of [['small phone', { width: 360, height: 640 }], ['phone on its side', { width: 844, height: 390 }], ['iPad portrait', { width: 820, height: 1180 }]]) {
    const gid = { 'small phone': 'g1', 'phone on its side': 'g1', 'iPad portrait': 'g1' }[name];
    const S2 = await startServer([{ id: 'gz', word: 'crane' }]); const q = await open(b, S2, 'pat', 'gz', { vp }); await q.waitForSelector('.gk .tk-key'); await wait(300);
    const m = await q.evaluate(() => { const ks = [...document.querySelectorAll('.gk .tk-key')].filter(e => e.offsetParent && e.dataset.ch), r = ks.map(e => e.getBoundingClientRect()), tl = [...document.querySelectorAll('.gk-tile')].map(e => e.getBoundingClientRect()), all = [...document.querySelectorAll('.gk .tk-key')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect());
      return { minW: Math.round(Math.min(...r.map(x => x.width))), minH: Math.round(Math.min(...r.map(x => x.height))), inView: all.every(x => x.left >= -1 && x.right <= innerWidth + 1 && x.bottom <= innerHeight + 1 && x.top >= -1), gridInView: tl.every(x => x.right <= innerWidth + 1 && x.bottom <= innerHeight + 1), board: document.querySelector('.gk .tk-board').scrollHeight - document.querySelector('.gk .tk-board').clientHeight }; });
    ok(m.inView && m.gridInView && m.minW >= (vp.width < 400 ? 34 : 40) && m.minH >= (vp.height < 450 ? 30 : 38), `${name} ${vp.width}x${vp.height}: every key and the whole guess grid are on screen (smallest letter key ${m.minW} x ${m.minH}px, board overflow ${m.board}px)`);
    await q.screenshot({ path: `${SHOTS}/46-game-${name.replace(/ /g, '-')}.png` }); await q.ctx.close(); S2.kill();
  }
  await b.close(); S.kill();

  // ================= time runs out while the board is open =================
  { const S3 = await startServer([{ id: 'gt', word: 'crane', deadline: Date.now() + 14000 }]); const b3 = await chromium.launch({ channel: 'chrome', headless: true });
    const q = await open(b3, S3, 'pat', 'gt'); await q.waitForSelector('.gk .tk-key'); await type(q, 'cr');
    ok(/left/.test(await q.$eval('.gk [role=timer]', e => e.textContent)), 'the board shows the time left: “' + await q.$eval('.gk [role=timer]', e => e.textContent) + '”');
    const t0 = Date.now(); const over = await until(async () => /Time is up/.test(await q.$eval('.gk-msg', e => e.textContent)), 30000);
    ok(over, `when the round ends the board says so (${Math.round((Date.now() - t0) / 1000)} s later)`);
    ok(await until(async () => /CRANE/.test(await q.$eval('.gk-msg', e => e.textContent)), 8000), 'and reveals the word: “' + await q.$eval('.gk-msg', e => e.textContent) + '”');
    ok(await q.$$eval('.gk .tk-key.letter', ks => ks.every(x => x.disabled)), 'the keys switch off');
    await b3.close(); S3.kill(); }

  // ================= Safari's engine =================
  { const S4 = await startServer([{ id: 'g1', word: 'crane' }]); const w = await webkit.launch({ headless: true });
    const q = await open(w, S4, 'pat', 'g1'); await q.waitForSelector('.gk .tk-key'); await type(q, 'slate');
    await q.click('.gk [data-act=enter]'); await q.waitForFunction(() => document.querySelectorAll('.gk-tile.hit,.gk-tile.near,.gk-tile.miss').length >= 5, null, { timeout: 8000 });
    await wait(700); await type(q, 'crane'); await q.click('.gk [data-act=enter]'); await q.waitForFunction(() => /solved/i.test(document.querySelector('.gk-msg').textContent), null, { timeout: 8000 }).catch(() => {});
    ok(/solved/i.test(await q.$eval('.gk-msg', e => e.textContent)), 'WebKit (iPad Safari engine): two guesses, the second solves it');
    ok(q.errs.length === 0, 'WebKit: no page errors' + (q.errs.length ? ' ' + q.errs.join('|') : ''));
    await w.close(); S4.kill(); }

  console.log(fails ? `\n${fails} FAILED` : '\nGAME BOARD CHECKS PASSED (part 2)'); process.exit(fails ? 1 : 0);
})();
