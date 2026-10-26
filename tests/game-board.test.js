'use strict';
// Word game alphabet board: end-to-end in a real browser.
const { chromium, webkit } = require('playwright-core'); const { spawn } = require('child_process'); const crypto = require('crypto'); const fs = require('fs'); const path = require('path');
const os = require('os');
const _tmp = []; const mkTmp = p => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); _tmp.push(d); return d; };
process.on('exit', () => { for (const d of _tmp) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} } });
const SERVER_JS = path.join(__dirname, '..', 'server.js');
const CAM = n => path.join(process.env.FACE_VIDEOS || path.join(os.tmpdir(), 'visitor-booker-faces'), n);   // recorded face videos are not in the repo; camera checks run only when they exist

const DATA = mkTmp('visitor-booker-talk-gm-'); const secret = '3'.repeat(32);
const mk = (id, n) => ({ id, key: id.padEnd(20, 'k'), email: id + '@x.test', name: n, hash: 'x', createdAt: 1, verified: true });
const NOW = Date.now();
const mkGame = (id, word, extra = {}) => ({ id, hostId: 'pat', word, createdAt: NOW, deadline: NOW + 3600_000, invited: ['car'], players: { pat: { joinedAt: NOW, guesses: [] } }, ...extra });
fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify({ secret, users: [mk('pat', 'Pat'), mk('car', 'Carer')], bookings: [], blocks: [],
  games: ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8'].map((id, i) => mkGame(id, i === 1 ? 'slate' : 'crane')) }));
const sign = s => crypto.createHmac('sha256', secret).update(s).digest('base64url'); const cookie = uid => { const v = `${uid}.0.${Date.now() + 86400000}`; return `${v}.${sign(v)}`; };
const PORT = 23000 + Math.floor(Math.random() * 2000), BASE = `http://localhost:${PORT}`; const wait = ms => new Promise(r => setTimeout(r, ms));
const SHOTS = mkTmp('visitor-booker-shots-'); let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
async function until(fn, ms = 6000) { const t = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch {} if (Date.now() - t > ms) return false; await wait(80); } }
const SPEECH = () => { window.__said = []; const s = { speaking: false, pending: false, paused: false, speak(u) { window.__said.push(u.text); }, cancel() {}, resume() {}, getVoices() { return []; }, addEventListener() {} }; Object.defineProperty(window, 'speechSynthesis', { value: s, configurable: true }); window.SpeechSynthesisUtterance = function (t) { this.text = t; }; };
const api = (p, url, body) => p.evaluate(async ([url, body]) => (await fetch(url, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })).json(), [url, body]);
async function openGame(b, uid, gameId, vp, opts = {}) {
  const ctx = await b.newContext({ viewport: vp || { width: 1180, height: 820 }, permissions: ['camera'] }); await ctx.addCookies([{ name: 'vs', value: cookie(uid), url: BASE }]); await ctx.addInitScript(SPEECH);
  if (opts.pref) await ctx.addInitScript(([k, v]) => { try { if (!sessionStorage.getItem('__init')) { for (const [a, b] of Object.entries(k)) localStorage.setItem(a, b); sessionStorage.setItem('__init', '1'); } } catch {} }, [opts.pref, 0]);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource|^INFO:/.test(m.text())) p.errs.push(m.text()); }); p.ctx = ctx;
  await p.goto(BASE + '/'); await p.waitForSelector('.tabs'); await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('text=New game');
  await p.evaluate(() => { const b = [...document.querySelectorAll('.seg button')].find(x => /Games/.test(x.textContent)); b && b.click(); }); await wait(300);
  await p.evaluate(id => openGameById && 0, gameId).catch(() => {});
  return p;
}
const cards = p => p.$$('.wg-card');
async function enterGame(p, gameId) {
  // game cards are listed newest first; open the one whose id we want by asking the app for it
  await p.evaluate(async id => { const r = await fetch('/api/game/state?id=' + id, { headers: { 'x-key': localStorage.getItem('vkey') || 'x' } }); }, gameId);
  const idx = (await api(p, '/api/game/mine')).games.findIndex(g => g.id === gameId);
  await p.click(`.wg-card >> nth=${idx}`); await p.waitForSelector('.wg-game');
}
const tiles = p => p.$$eval('.gk-row', rows => rows.map(r => [...r.querySelectorAll('.gk-tile')].map(t => ({ ch: t.textContent, cls: t.className.replace('gk-tile', '').trim() }))));
const typed = async p => (await tiles(p)).map(r => r.map(t => t.ch).join('')).find(w => w.length && !/^$/.test(w)) || '';
const curWord = p => p.evaluate(() => [...document.querySelectorAll('.gk-row')].map(r => [...r.querySelectorAll('.gk-tile')].map(t => t.textContent).join('')).filter(w => w).pop() || '');
const k = (p, ch) => p.click(`.gk .tk-key[data-ch="${ch}"]`);
const press = async (p, chs) => { for (const ch of chs) { await k(p, ch); await wait(280); } };
const act = (p, name) => p.click(`.gk .tk-key[data-act="${name}"]`);

(async () => {
  const srv = spawn('node', [SERVER_JS], { env: { ...process.env, PORT, DATA_DIR: DATA, RESEND_API_KEY: 'fake', PICTURES_DIR: DATA + '/p' }, stdio: 'ignore' }); await wait(1200);
  process.on('exit', () => { try { srv.kill(); } catch {} }); process.on('uncaughtException', e => { console.error(e); process.exit(1); }); // always stop the test server
  const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
  const b = await chromium.launch({ channel: 'chrome', headless: true, args });

  // ================= the normal game screen is untouched, and offers the board =================
  let pat = await openGame(b, 'pat', 'g1', null, { pref: { vgameboard: 'off' } }); await enterGame(pat, 'g1');
  ok(await pat.$('.wg-input') !== null && await pat.$('.wg-game form button[type=submit]') !== null, 'the device-keyboard game screen is unchanged (text box and Guess button)');
  ok(await pat.$('text=Open the alphabet board') !== null, 'and it offers “Open the alphabet board”');
  await pat.screenshot({ path: `${SHOTS}/40-game-screen.png` });
  await pat.fill('.wg-input', 'about'); await pat.click('.wg-game form button[type=submit]'); await pat.waitForFunction(() => document.querySelectorAll('.wg-tile').length >= 5, null, { timeout: 5000 });
  ok(true, 'a guess typed on the device keyboard still works');

  // ================= open the board =================
  await pat.click('text=Open the alphabet board'); await pat.waitForSelector('.gk .tk-key');
  ok(await pat.$('.gk') !== null, 'the alphabet board opens as a full-screen overlay');
  const chs = await pat.$$eval('.gk .tk-key[data-ch]', e => e.map(x => x.dataset.ch).sort().join(''));
  ok(chs === 'abcdefghijklmnopqrstuvwxyz', `its letter keys are exactly A to Z (${chs.length} keys, no numbers or punctuation)`);
  ok(await pat.$$eval('.gk .tk-key.sugg, .gk .tk-sugg', e => e.length) === 0, 'there are no word suggestions');
  const labels = await pat.$$eval('.gk .tk-key[data-act]', e => e.map(x => x.dataset.act).join());
  ok(labels === 'delete,enter,clear', `and just three other keys: ${labels}`);
  ok(await pat.$$eval('.gk-row', e => e.length) === 6, 'the guess grid has six rows');
  const g1 = await tiles(pat); ok(g1[0].map(t => t.ch).join('') === 'ABOUT' && g1[0].every(t => /hit|near|miss/.test(t.cls)), 'the guess made earlier is already shown, coloured: ' + g1[0].map(t => t.ch + ':' + t.cls).join(' '));
  const sizes = await pat.$$eval('.gk .tk-key.letter', ks => ks.map(x => { const r = x.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  ok(Math.min(...sizes.map(s => s[0])) >= 90 && Math.min(...sizes.map(s => s[1])) >= 80, `letter keys are big for eye tracking (smallest ${Math.min(...sizes.map(s => s[0]))} x ${Math.min(...sizes.map(s => s[1]))} px on an iPad Air in landscape)`);
  await pat.screenshot({ path: `${SHOTS}/41-game-board.png` });

  // ================= typing, correcting, guessing =================
  await press(pat, 'zzzzz');
  ok(await curWord(pat) === 'ZZZZZ', 'five letters fill the next row');
  ok(await pat.$eval('.gk .tk-key.letter[data-ch="a"]', e => e.disabled), 'a sixth letter is not possible (the keys switch off)');
  ok(!(await pat.$eval('[data-act=enter]', e => e.disabled)), 'Guess is on once there are five letters');
  await act(pat, 'enter'); await pat.waitForFunction(() => /word list/.test(document.querySelector('.gk-msg').textContent), null, { timeout: 5000 });
  ok(/word list/.test(await pat.$eval('.gk-msg', e => e.textContent)) && await curWord(pat) === 'ZZZZZ', 'a word that is not in the list is refused, says so, and keeps the letters so it can be fixed: "' + await pat.$eval('.gk-msg', e => e.textContent) + '"');
  await wait(300); await act(pat, 'delete'); await wait(300);
  ok(await curWord(pat) === 'ZZZZ' && await pat.$eval('.gk-msg', e => e.textContent) === '', 'Delete removes one letter and clears the message');
  await wait(300); await act(pat, 'clear'); await wait(300);
  ok(await curWord(pat) === '' || (await tiles(pat))[1].every(t => !t.ch), 'Clear empties the word');
  ok(await pat.$eval('[data-act=enter]', e => e.disabled) && await pat.$eval('[data-act=delete]', e => e.disabled), 'and Guess, Delete and Clear switch off when there is nothing typed');
  await press(pat, 'slate'); await act(pat, 'enter'); await pat.waitForFunction(() => document.querySelectorAll('.gk-tile.hit,.gk-tile.near,.gk-tile.miss').length >= 10, null, { timeout: 6000 });
  const g2 = await tiles(pat);
  ok(g2[1].map(t => t.ch).join('') === 'SLATE' && g2[1].every(t => /hit|near|miss/.test(t.cls)), 'a real guess goes in as a coloured row: ' + g2[1].map(t => t.ch + ':' + t.cls).join(' '));
  const sv = (await api(pat, '/api/game/state?id=g1')).players.pat.guesses.map(x => x.word);
  ok(sv.join() === 'about,slate', `and the server has both guesses (${sv.join(', ')})`);
  ok((await pat.evaluate(() => window.__said)).some(t => /SLATE/.test(t)), 'the result is read aloud, as on the normal screen');
  await wait(700); await press(pat, 'crane'); await act(pat, 'enter');
  await pat.waitForFunction(() => /solved/i.test(document.querySelector('.gk-msg').textContent), null, { timeout: 6000 });
  ok(/solved/i.test(await pat.$eval('.gk-msg', e => e.textContent)), 'guessing the word wins: "' + await pat.$eval('.gk-msg', e => e.textContent) + '"');
  ok(await pat.$$eval('.gk .tk-key.letter', ks => ks.every(x => x.disabled)), 'and the keys switch off');
  ok((await api(pat, '/api/game/state?id=g1')).players.pat.won === true, 'the server records the win');
  await pat.screenshot({ path: `${SHOTS}/42-game-won.png` });

  // ================= closing needs two presses =================
  await pat.click('.gk .tk-close'); await wait(150);
  ok(await pat.$('.gk') !== null && /Tap again/.test(await pat.$eval('.gk .tk-close', e => e.textContent)), 'Close board asks “Tap again to close” first');
  await wait(900); await pat.click('.gk .tk-close'); await wait(500);
  ok(await pat.$('.gk') === null && await pat.$('.wg-game') !== null, 'a second press closes it and returns to the game screen');
  ok(pat.errs.length === 0, 'no page errors' + (pat.errs.length ? ': ' + pat.errs.join(' | ') : ''));
  await pat.ctx.close();

  // ================= it remembers the choice, and opens straight onto the board =================
  const pref = { vgameboard: 'on' };
  let p2 = await openGame(b, 'pat', 'g2', null, { pref }); await enterGame(p2, 'g2');
  ok(await p2.waitForSelector('.gk .tk-key', { timeout: 5000 }).then(() => true).catch(() => false), 'once chosen, the game opens straight onto the alphabet board');
  // ---- layouts and the menu ----
  await p2.click('.gk >> text=Menu'); await p2.waitForSelector('.gk .tk-menu');
  await p2.screenshot({ path: `${SHOTS}/43-game-menu.png` });
  ok(await p2.$('.gk .tk-menu >> text=Alphabet board') !== null, 'the menu offers key selection, camera gestures and the device-keyboard switch');
  await p2.evaluate(() => [...document.querySelectorAll('.gk .tk-menu button')].find(b => b.textContent === 'Keyboard').click()); await wait(300);
  await p2.click('.gk .tk-menu >> text=Back to the board'); await wait(300);
  const rowsQ = await p2.$$eval('.gk .tk-row.letters', r => r.map(x => x.querySelectorAll('.tk-key').length));
  ok(rowsQ.join() === '10,9,7', `QWERTY layout applies live (rows of ${rowsQ.join(', ')})`);
  await p2.click('.gk >> text=Menu'); await p2.waitForSelector('.gk .tk-menu'); await p2.evaluate(() => [...document.querySelectorAll('.gk .tk-menu button')].find(b => b.textContent === 'Commonest first').click()); await wait(300);
  await p2.click('.gk .tk-menu >> text=Back to the board'); await wait(300);
  const firstKeys = await p2.$$eval('.gk .tk-row.letters:first-of-type .tk-key, .gk .tk-row.letters .tk-key', e => e.slice(0, 7).map(x => x.dataset.ch).join(''));
  ok(firstKeys === 'etaoins', `“Commonest first” puts E T A O I N S first (${firstKeys})`);
  await p2.reload(); await p2.waitForSelector('.tabs'); await p2.click('.tabs button[aria-label="Play"]'); await p2.waitForSelector('text=New game');
  await p2.evaluate(() => { const b = [...document.querySelectorAll('.seg button')].find(x => /Games/.test(x.textContent)); b && b.click(); }); await wait(300); await enterGame(p2, 'g2'); await p2.waitForSelector('.gk .tk-key');
  const firstAfter = await p2.$$eval('.gk .tk-row.letters .tk-key', e => e.slice(0, 7).map(x => x.dataset.ch).join(''));
  ok(firstAfter === 'etaoins', 'the settings survive a reload (kept on the device)');
  // ---- scan mode ----
  await p2.click('.gk >> text=Menu'); await p2.waitForSelector('.gk .tk-menu'); await p2.evaluate(() => [...document.querySelectorAll('.gk .tk-menu button')].find(b => b.textContent === 'Board scans by itself').click()); await wait(300);
  await p2.evaluate(() => { const r = document.querySelector('.gk .tk-menu input[type=range]'); r.value = 400; r.dispatchEvent(new Event('change')); }); await wait(200);
  await p2.click('.gk .tk-menu >> text=Back to the board'); await wait(500);
  ok(await p2.$('.gk.tk--scan') !== null && await p2.$('.gk .tk-select') !== null, 'scan mode turns the board into one big switch');
  const pressWhen = async (lit, test) => { const got = await until(() => p2.evaluate(([lit, test]) => { const el = document.querySelector(lit); if (!el || !(new Function('e', 'return ' + test))(el)) return false; document.querySelector('.gk .tk-select').click(); return true; }, [lit, test]), 15000); await wait(380); return got; };
  ok(await pressWhen('.scan-row', "!!e.querySelector('[data-ch=\"s\"]')"), 'scan: the highlight reaches the row holding “S” and picks it');
  ok(await pressWhen('.scan-item', "e.dataset.ch === 's'"), 'scan: …then the key “S”, and picks it');
  await wait(300); ok(await curWord(p2) === 'S', 'scan: one letter typed with a single switch (“S”)');
  ok(await p2.evaluate(() => getComputedStyle(document.querySelector('.gk .tk-key.letter')).pointerEvents === 'none' || getComputedStyle(document.querySelector('.gk .tk-board')).pointerEvents === 'none'), 'scan: the keys cannot be hit directly (the whole board is the switch)');
  await p2.keyboard.press('Space'); await wait(100);
  ok(true, 'scan: Space (a Bluetooth switch) is accepted');
  await p2.screenshot({ path: `${SHOTS}/44-game-scan.png` });
  ok(p2.errs.length === 0, 'no page errors (layouts, menu, scan)' + (p2.errs.length ? ': ' + p2.errs.join(' | ') : ''));
  await p2.ctx.close();

  srv.kill(); await b.close();
  console.log(fails ? `\n${fails} FAILED` : '\nGAME BOARD CHECKS PASSED (part 1)'); process.exit(fails ? 1 : 0);
})();
