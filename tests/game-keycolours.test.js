'use strict';
// Word game keyboard: key colours reflect the letters' results.
const { chromium, webkit } = require('playwright-core'); const { spawn } = require('child_process'); const crypto = require('crypto'); const fs = require('fs'); const path = require('path');
const os = require('os');
const _tmp = []; const mkTmp = p => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); _tmp.push(d); return d; };
process.on('exit', () => { for (const d of _tmp) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} } });
const SERVER_JS = path.join(__dirname, '..', 'server.js');
const CAM = n => path.join(process.env.FACE_VIDEOS || path.join(os.tmpdir(), 'visitor-booker-faces'), n);   // recorded face videos are not in the repo; camera checks run only when they exist

const wait = ms => new Promise(r => setTimeout(r, ms));
const SHOTS = mkTmp('visitor-booker-shots-'); let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const servers = []; process.on('exit', () => servers.forEach(s => { try { s.kill(); } catch {} })); process.on('uncaughtException', e => { console.error(e); process.exit(1); });
let portN = 25000 + Math.floor(Math.random() * 2000);
async function startServer(games) {
  const DATA = mkTmp('visitor-booker-talk-kc-'), secret = crypto.randomBytes(16).toString('hex'), NOW = Date.now(), PORT = portN++;
  const mk = (id, n) => ({ id, key: id.padEnd(20, 'k'), email: id + '@x.test', name: n, hash: 'x', createdAt: 1, verified: true });
  fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify({ secret, users: [mk('pat', 'Pat')], bookings: [], blocks: [], games: games.map(g => ({ hostId: 'pat', createdAt: NOW, deadline: NOW + 3600_000, invited: [], players: { pat: { joinedAt: NOW, guesses: [] } }, ...g })) }));
  const srv = spawn('node', [SERVER_JS], { env: { ...process.env, PORT, DATA_DIR: DATA, RESEND_API_KEY: 'fake', PICTURES_DIR: DATA + '/p' }, stdio: 'ignore' }); servers.push(srv); await wait(1200);
  const sign = s => crypto.createHmac('sha256', secret).update(s).digest('base64url');
  return { base: `http://localhost:${PORT}`, cookie: () => { const v = `pat.0.${Date.now() + 86400000}`; return `${v}.${sign(v)}`; }, kill: () => srv.kill() };
}
const api = (p, url, body) => p.evaluate(async ([url, body]) => (await fetch(url, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })).json(), [url, body]);
async function open(b, S, gameId, vp) {
  const ctx = await b.newContext({ viewport: vp || { width: 1180, height: 820 } }); await ctx.addCookies([{ name: 'vs', value: S.cookie(), url: S.base }]); await ctx.addInitScript(() => { Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, pending: false, paused: false, speak() {}, cancel() {}, resume() {}, getVoices() { return []; }, addEventListener() {} }, configurable: true }); window.SpeechSynthesisUtterance = function (t) { this.text = t; }; });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('__i')) { sessionStorage.setItem('__i', '1'); localStorage.setItem('vgameboard', 'on'); } } catch {} });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.ctx = ctx;
  await p.goto(S.base + '/'); await p.waitForSelector('.tabs'); await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('text=New game');
  await p.evaluate(() => { const x = [...document.querySelectorAll('.seg button')].find(y => /Games/.test(y.textContent)); x && x.click(); }); await wait(300);
  const idx = (await api(p, '/api/game/mine')).games.findIndex(g => g.id === gameId); await p.click(`.wg-card >> nth=${idx}`); await p.waitForSelector('.gk .tk-key');
  return p;
}
const keyState = p => p.$$eval('.gk .tk-key.letter', ks => Object.fromEntries(ks.map(k => [k.dataset.ch, k.classList.contains('kc-hit') ? 'hit' : k.classList.contains('kc-near') ? 'near' : k.classList.contains('kc-miss') ? 'miss' : ''])));
// a real press of the same key twice takes longer than the board's 250 ms double-press guard, so pace the keys like a person
const guess = async (p, w) => { for (const ch of w) { await p.click(`.gk .tk-key[data-ch="${ch}"]`); await wait(320); } const rows = (await p.$$('.gk-tile.hit,.gk-tile.near,.gk-tile.miss')).length / 5; await p.click('.gk [data-act=enter]'); await p.waitForFunction(n => document.querySelectorAll('.gk-tile.hit,.gk-tile.near,.gk-tile.miss').length >= n * 5, rows + 1, { timeout: 8000 }); await wait(500); };
// the rule, written independently from the page: best result per letter across every guess
const expected = guesses => { const rank = { miss: 1, near: 2, hit: 3 }, best = {}; for (const g of guesses) [...g.word].forEach((c, i) => { if (!best[c] || rank[g.result[i]] > rank[best[c]]) best[c] = g.result[i]; }); return best; };
const diff = (got, want) => Object.keys(got).filter(c => got[c] !== (want[c] || '')).map(c => `${c}: page ${got[c] || 'none'} / expected ${want[c] || 'none'}`);

(async () => {
  const S = await startServer([{ id: 'g1', word: 'crane' }, { id: 'g2', word: 'crane' }, { id: 'g3', word: 'abide' }, { id: 'g4', word: 'crane' }]);
  const b = await chromium.launch({ channel: 'chrome', headless: true });

  // ---- 1. before any guess, every key is plain ----
  let p = await open(b, S, 'g1');
  ok(Object.values(await keyState(p)).every(v => v === ''), 'before any guess no key is coloured');
  await p.screenshot({ path: `${SHOTS}/47-keys-plain.png` });

  // ---- 2. one guess: SLATE against CRANE -> S,L,T grey; A,E green ----
  await guess(p, 'slate');
  let ks = await keyState(p);
  ok(ks.a === 'hit' && ks.e === 'hit' && ks.s === 'miss' && ks.l === 'miss' && ks.t === 'miss', `after SLATE (secret CRANE): A and E green, S L T grey (${['a', 'e', 's', 'l', 't'].map(c => c + ':' + ks[c]).join(' ')})`);
  ok(['c', 'r', 'n', 'b', 'z'].every(c => ks[c] === ''), 'letters not yet used are left plain');
  const st1 = (await api(p, '/api/game/state?id=g1')).players.pat.guesses;
  ok(diff(ks, expected(st1)).length === 0, 'and every key matches the rule applied to the server’s results');
  await p.screenshot({ path: `${SHOTS}/48-keys-one-guess.png` });

  // ---- 3. a second guess: ABOUT. A is only "in the word" here, but it was already green, so it must NOT go back to yellow ----
  await guess(p, 'about');
  ks = await keyState(p);
  const abt = (await api(p, '/api/game/state?id=g1')).players.pat.guesses[1].result;
  ok(abt[0] === 'near', `(in ABOUT, A is only “in the word”: ${abt.join(',')})`);
  ok(ks.a === 'hit', 'A stays green: a letter never goes back from green to yellow');
  ok(ks.b === 'miss' && ks.o === 'miss' && ks.u === 'miss', 'B O U go grey');
  ok(ks.s === 'miss' && ks.e === 'hit', 'earlier colours are kept (S grey, E green)');
  ok(diff(ks, expected((await api(p, '/api/game/state?id=g1')).players.pat.guesses)).length === 0, 'and all keys still match the rule');

  // ---- 4. the other order: yellow first, then green. The key must upgrade ----
  await p.ctx.close();
  p = await open(b, S, 'g2'); await guess(p, 'about'); ks = await keyState(p);
  ok(ks.a === 'near', 'ABOUT first: A is yellow (in the word, wrong place)'); await wait(700);
  await guess(p, 'slate'); ks = await keyState(p);
  ok(ks.a === 'hit', 'then SLATE: A upgrades from yellow to green');
  await p.screenshot({ path: `${SHOTS}/49-keys-two-guesses.png` });

  // ---- 5. repeated letters: ABIDE vs EERIE-like cases where one copy is right and the other wrong ----
  await p.ctx.close();
  p = await open(b, S, 'g3'); await guess(p, 'speed'); ks = await keyState(p);
  const sp = (await api(p, '/api/game/state?id=g3')).players.pat.guesses[0];
  ok(diff(ks, expected([sp])).length === 0, `repeated letters (SPEED vs ABIDE: ${sp.result.join(',')}) are coloured by the best of their copies: E ${ks.e}, D ${ks.d}, S ${ks.s}, P ${ks.p}`);
  ok(ks.e !== 'miss', 'E is not shown as absent just because its second copy scored grey');
  await wait(700); await guess(p, 'eerie'); ks = await keyState(p);
  const ee = (await api(p, '/api/game/state?id=g3')).players.pat.guesses;
  ok(diff(ks, expected(ee)).length === 0, 'and a second repeated-letter guess (EERIE) still matches the rule');

  // ---- 6. keys stay pressable, and the labels say it in words ----
  const grey = await p.$eval('.gk .tk-key[data-ch="s"]', e => ({ disabled: e.disabled, label: e.getAttribute('aria-label') }));
  ok(!grey.disabled, 'a grey key is dimmed but can still be pressed');
  const labels = await p.$$eval('.gk .tk-key.letter', ks => Object.fromEntries(ks.filter(k => ['e', 'd', 's', 'z'].includes(k.dataset.ch)).map(k => [k.dataset.ch, k.getAttribute('aria-label')])));
  ok(/not in the word/.test(labels.s) && /Letter z$/.test(labels.z) && /(right place|different place)/.test(labels.e), `screen readers are told in words, not just colour (S: “${labels.s}”, Z: “${labels.z}”)`);

  // ---- 7. the press flash is still a flash, and does not leave a key green ----
  await p.click('.gk .tk-key[data-ch="z"]'); await wait(80);
  ok(await p.$eval('.gk .tk-key[data-ch="z"]', e => e.classList.contains('hit')), 'pressing a key still shows its brief pressed flash');
  await wait(400);
  ok(await p.$eval('.gk .tk-key[data-ch="z"]', e => !e.classList.contains('hit') && !e.classList.contains('kc-hit')), 'and the flash goes away without colouring the key');
  await p.ctx.close();

  // ---- 8. colours survive a layout change, a reload, and the end of the game ----
  p = await open(b, S, 'g4'); await guess(p, 'slate'); await wait(600);
  await p.click('.gk >> text=Menu'); await p.waitForSelector('.gk .tk-menu'); await p.evaluate(() => [...document.querySelectorAll('.gk .tk-menu button')].find(x => x.textContent === 'Keyboard').click()); await wait(300);
  await p.click('.gk .tk-menu >> text=Back to the board'); await wait(300);
  ks = await keyState(p);
  ok(ks.a === 'hit' && ks.s === 'miss', 'colours are kept when the key order is changed');
  await p.reload(); await p.waitForSelector('.tabs'); await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('text=New game');
  await p.evaluate(() => { const x = [...document.querySelectorAll('.seg button')].find(y => /Games/.test(y.textContent)); x && x.click(); }); await wait(300);
  await p.click(`.wg-card >> nth=${(await api(p, '/api/game/mine')).games.findIndex(g => g.id === 'g4')}`); await p.waitForSelector('.gk .tk-key'); await wait(400);
  ks = await keyState(p);
  ok(ks.a === 'hit' && ks.s === 'miss' && ks.e === 'hit', 'and after a reload (the colours come from the saved guesses)');
  await wait(700); await guess(p, 'crane'); await p.waitForFunction(() => /solved/i.test(document.querySelector('.gk-msg').textContent), null, { timeout: 6000 });
  ks = await keyState(p);
  ok(['c', 'r', 'a', 'n', 'e'].every(c => ks[c] === 'hit'), 'after solving it C R A N E are all green');
  const dim = await p.$eval('.gk .tk-key[data-ch="c"]', e => ({ disabled: e.disabled, opacity: parseFloat(getComputedStyle(e).opacity) }));
  ok(dim.disabled && dim.opacity >= 0.7, `and at the end the keys are switched off but their colours stay readable (opacity ${dim.opacity})`);
  await p.screenshot({ path: `${SHOTS}/50-keys-solved.png` });
  ok(p.errs.length === 0, 'no page errors' + (p.errs.length ? ' ' + p.errs.join('|') : ''));
  await p.ctx.close();

  // ---- 9. scan mode: the highlight is still clearly visible over a coloured key ----
  { const S2 = await startServer([{ id: 'gs', word: 'crane' }]); const q = await open(b, S2, 'gs'); await guess(q, 'slate');
    await q.evaluate(() => { const s = JSON.parse(localStorage.getItem('vgamekeys') || '{}'); s.mode = 'scan'; s.scanMs = 400; localStorage.setItem('vgamekeys', JSON.stringify(s)); });
    await q.reload(); await q.waitForSelector('.tabs'); await q.click('.tabs button[aria-label="Play"]'); await q.waitForSelector('text=New game');
    await q.evaluate(() => { const x = [...document.querySelectorAll('.seg button')].find(y => /Games/.test(y.textContent)); x && x.click(); }); await wait(300);
    await q.click('.wg-card >> nth=0'); await q.waitForSelector('.gk .tk-key'); await wait(500);
    const lit = async () => q.evaluate(() => { const el = document.querySelector('.gk .scan-item'); return el ? { ch: el.dataset.ch, bg: getComputedStyle(el).backgroundColor } : null; });
    let hit = false; for (let i = 0; i < 80 && !hit; i++) { const row = await q.evaluate(() => { const r = document.querySelector('.gk .scan-row'); return r && !!r.querySelector('[data-ch="a"]'); }); if (row) { await q.click('.gk .tk-select'); hit = true; } await wait(60); }
    await wait(380); let l = null; for (let i = 0; i < 80; i++) { l = await lit(); if (l && l.ch === 'a') break; await wait(60); }
    ok(l && l.ch === 'a' && /255, 210, 63/.test(l.bg), `scanning over a green key (A): the highlight still shows its bright yellow (${l && l.bg})`);
    await q.screenshot({ path: `${SHOTS}/51-keys-scan.png` }); await q.ctx.close(); S2.kill(); }

  // ---- 10. phones ----
  { const S3 = await startServer([{ id: 'gp', word: 'crane' }]); const q = await open(b, S3, 'gp', { width: 390, height: 844 }); await guess(q, 'slate');
    ks = await keyState(q); ok(ks.a === 'hit' && ks.s === 'miss', 'on a phone the key colours work too'); await q.screenshot({ path: `${SHOTS}/52-keys-phone.png` }); await q.ctx.close(); S3.kill(); }

  await b.close();
  // ---- 11. Safari's engine ----
  { const S4 = await startServer([{ id: 'gw', word: 'crane' }]); const w = await webkit.launch({ headless: true }); const q = await open(w, S4, 'gw'); await guess(q, 'slate'); ks = await keyState(q);
    ok(ks.a === 'hit' && ks.e === 'hit' && ks.s === 'miss', 'WebKit (iPad Safari engine): the same colours'); ok(q.errs.length === 0, 'WebKit: no page errors'); await w.close(); S4.kill(); }

  S.kill(); console.log(fails ? `\n${fails} FAILED` : '\nKEY COLOUR CHECKS PASSED'); process.exit(fails ? 1 : 0);
})();
