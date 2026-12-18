'use strict';
// Word game: the alphabet board is the default, and a finished round offers a New game straight away.
const { chromium, webkit } = require('playwright-core'); const { spawn } = require('child_process'); const crypto = require('crypto'); const fs = require('fs'); const path = require('path');
const os = require('os');
const _tmp = []; const mkTmp = p => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); _tmp.push(d); return d; };
process.on('exit', () => { for (const d of _tmp) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} } });
const SERVER_JS = path.join(__dirname, '..', 'server.js');
const CAM = n => path.join(process.env.FACE_VIDEOS || path.join(os.tmpdir(), 'visitor-booker-faces'), n);   // recorded face videos are not in the repo; camera checks run only when they exist

const wait = ms => new Promise(r => setTimeout(r, ms));
const SHOTS = mkTmp('visitor-booker-shots-'); let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
async function until(fn, ms = 8000) { const t = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch {} if (Date.now() - t > ms) return false; await wait(80); } }
const servers = []; process.on('exit', () => servers.forEach(s => { try { s.kill(); } catch {} })); process.on('uncaughtException', e => { console.error(e); process.exit(1); });
const leaveOthers = p => p.evaluate(async () => { const m = await (await fetch('/api/game/mine')).json(); for (const g of m.games) if (g.status !== 'ended' && g.players.pat && !g.players.pat.finishedAt) await fetch('/api/game/leave', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: g.id }) }); });   // a person is in one game at a time: Pat leaves the games already being played before joining another
let portN = 27000 + Math.floor(Math.random() * 2000);
async function startServer(games) {
  const DATA = mkTmp('visitor-booker-talk-ng-'), secret = crypto.randomBytes(16).toString('hex'), NOW = Date.now(), PORT = portN++;
  const mk = (id, n) => ({ id, key: id.padEnd(20, 'k'), email: id + '@x.test', name: n, hash: 'x', createdAt: 1, verified: true });
  const full = games.map(g => ({ hostId: 'pat', createdAt: NOW, deadline: NOW + 3600_000, invited: ['car'], players: { pat: { joinedAt: NOW, guesses: [] } }, ...g }));
  fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify({ secret, users: [mk('pat', 'Pat'), mk('car', 'Carer'), mk('vis', 'Visitor')], bookings: [], blocks: [], games: full }));
  const srv = spawn('node', [SERVER_JS], { env: { ...process.env, PORT, DATA_DIR: DATA, RESEND_API_KEY: 'fake', SESSION_SECRET: secret }, stdio: 'ignore' }); servers.push(srv); await wait(1200);
  const sign = s => crypto.createHmac('sha256', require('./helpers').tenantKey(DATA, secret)).update(s).digest('base64url');
  return { base: `http://localhost:${PORT}`, cookie: uid => { const v = `${uid}.0.${Date.now() + 86400000}`; return `${v}.${sign(v)}`; }, kill: () => srv.kill() };
}
const api = (p, url, body) => p.evaluate(async ([url, body]) => (await fetch(url, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })).json(), [url, body]);
const SPEECH = () => { window.__said = []; const s = { speaking: false, pending: false, paused: false, speak(u) { window.__said.push(u.text); }, cancel() {}, resume() {}, getVoices() { return []; }, addEventListener() {} }; Object.defineProperty(window, 'speechSynthesis', { value: s, configurable: true }); window.SpeechSynthesisUtterance = function (t) { this.text = t; }; };
// pref: localStorage values to start with (null = a brand-new device, nothing chosen)
async function visit(b, S, uid, { vp, pref = {}, gameId, enter = true } = {}) {
  const ctx = await b.newContext({ viewport: vp || { width: 1180, height: 820 }, permissions: ['camera'] }); await ctx.addCookies([{ name: 'vs', value: S.cookie(uid), url: S.base }]); await ctx.addInitScript(SPEECH);
  await ctx.addInitScript(p => { try { if (!sessionStorage.getItem('__i')) { sessionStorage.setItem('__i', '1'); for (const [k, v] of Object.entries(p)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } } catch {} }, pref);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource|^INFO:/.test(m.text())) p.errs.push(m.text()); }); p.ctx = ctx; p.S = S;
  await p.goto(S.base + '/'); await p.waitForSelector('.tabs'); await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('text=New game');
  const all = (await api(p, '/api/game/mine')).games, mineG = all.find(g => g.id === gameId), pastOne = !!mineG && mineG.status === 'ended';   // a finished game is listed under Past Games, a live one under Live Games
  await p.evaluate(past => { const x = [...document.querySelectorAll('.seg button')].find(y => past ? /Past Games/.test(y.textContent) : /Live Games/.test(y.textContent)); x && x.click(); }, pastOne); await wait(300);
  if (enter) { const idx = all.filter(g => (g.status === 'ended') === pastOne).findIndex(g => g.id === gameId); await p.click(`.wg-card >> nth=${idx}`); await p.waitForSelector('.wg-game'); }
  return p;
}
const myGames = async p => (await api(p, '/api/game/mine')).games;
const type = async (p, s) => { for (const ch of s) { await p.click(`.gk .tk-key[data-ch="${ch}"]`); await wait(320); } };
const guessApi = (p, id, word) => api(p, '/api/game/guess', { id, word });
const mainKeys = p => p.$$eval('.gk .tk-key[data-act]', e => e.map(x => x.dataset.act).join());
const board = p => p.waitForSelector('.gk .tk-key', { timeout: 6000 }).then(() => true).catch(() => false);

(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });

  // ================= 1. the alphabet board is the default =================
  { const S = await startServer([{ id: 'g1', word: 'crane' }, { id: 'g2', word: 'crane', hostId: 'car', invited: ['pat'], players: { car: { joinedAt: Date.now(), guesses: [] } } }]);
    let p = await visit(b, S, 'pat', { pref: {}, gameId: 'g1' });
    ok(await board(p), 'on a brand-new device (nothing chosen) an active game opens straight onto the alphabet board');
    ok(await p.evaluate(() => localStorage.getItem('vgameboard')) === null, '…without having to choose it');
    ok(await p.$('.wg-input') === null || !(await p.$eval('.wg-input', e => e === document.activeElement)), 'and the device keyboard is not brought up');
    await p.ctx.close();
    p = await visit(b, S, 'pat', { pref: {}, gameId: 'g2' });
    ok(await p.$('.gk') === null && await p.$('text=Join and start guessing') !== null, 'a game you have not joined shows the normal screen with Join (there is nothing to type yet)');
    await leaveOthers(p);
    await p.click('text=Join and start guessing'); ok(await board(p), 'joining opens the board');
    await p.click('.gk >> text=Menu'); await p.waitForSelector('.gk .tk-menu'); await p.click('.gk .tk-menu >> text=Use the device keyboard instead'); await wait(400);
    ok(await p.$('.gk') === null && await p.evaluate(() => localStorage.getItem('vgameboard')) === 'off', 'the explicit “Use the device keyboard instead” still switches it off, and that is remembered');
    await p.ctx.close(); S.kill(); }

  // ================= 2. win -> New game, same players, same length, switched in place =================
  { const MIN7 = 7 * 60_000, N = Date.now();
    const S = await startServer([{ id: 'g1', word: 'crane', createdAt: N, deadline: N + MIN7, players: { pat: { joinedAt: N, guesses: [] }, car: { joinedAt: N, guesses: [] } } }]);   // Pat and the Carer are both in it
    const p = await visit(b, S, 'pat', { pref: {}, gameId: 'g1' }); await board(p);
    ok(await mainKeys(p) === 'delete,enter,clear', 'while playing, the main row is Delete, Guess, Clear');
    await p.evaluate(() => { document.querySelector('.gk').__mark = 'same-overlay'; });
    await type(p, 'crane'); await p.click('.gk [data-act=enter]'); await p.waitForFunction(() => /solved/i.test(document.querySelector('.gk-msg').textContent), null, { timeout: 8000 });
    ok(await mainKeys(p) === 'newgame', `when the round is won the main row becomes one New game key (${await mainKeys(p)})`);
    ok(await p.$('.gk [data-act=enter]') === null && await p.$('.gk [data-act=delete]') === null, 'Guess, Delete and Clear are gone');
    const ng = await p.$eval('.gk [data-act=newgame]', e => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), label: e.textContent.trim(), disabled: e.disabled }; });
    ok(ng.w >= 600 && ng.h >= 110 && !ng.disabled, `it is big and easy to hit (${ng.w} x ${ng.h}px, “${ng.label}”)`);
    ok(await p.$$eval('.gk .tk-key.letter.kc-hit', e => e.length) === 5, 'the letter keys are still shown, coloured, so the result can be reviewed');
    await p.screenshot({ path: `${SHOTS}/53-newgame-button.png` });
    // a press in the first moment is ignored
    const early = await p.evaluate(async () => { document.querySelector('.gk [data-act=newgame]').click(); await new Promise(r => setTimeout(r, 300)); return document.querySelector('.gk-msg').textContent; });
    ok((await myGames(p)).length === 1, 'a press in the first moment after the round ends is ignored (a gaze still resting where Guess was)');
    await wait(1700);
    await p.click('.gk [data-act=newgame]');
    ok(await until(async () => (await myGames(p)).length === 2, 6000), 'one press starts a new game');
    const games = await myGames(p), fresh = games.find(g => g.id !== 'g1');
    ok(fresh.hostId === 'pat' && fresh.invited.map(i => i.id).join() === 'car', `it has the same players (host ${fresh.hostName}, invited ${fresh.invited.map(i => i.name).join(', ')})`);
    ok(Math.round((fresh.deadline - fresh.createdAt) / 60000) === 7, `and the same length (${Math.round((fresh.deadline - fresh.createdAt) / 60000)} minutes, like the game before)`);
    ok(await until(async () => (await mainKeys(p)) === 'delete,enter,clear', 6000), 'the board goes back to Delete, Guess, Clear');
    ok(await p.evaluate(() => document.querySelector('.gk') && document.querySelector('.gk').__mark === 'same-overlay'), 'it is the same overlay (not closed and reopened), so a running camera or scan carries on');
    const t = await p.$$eval('.gk-tile', ts => ts.map(x => x.textContent).join('')); ok(t === '', 'the grid is empty for the new game');
    ok(await p.$$eval('.gk .tk-key.letter', ks => ks.every(k => !k.disabled && !/kc-/.test(k.className))), 'all keys are enabled and plain again');
    ok(/min left/.test(await p.$eval('.gk [role=timer]', e => e.textContent)), 'with its own clock: “' + await p.$eval('.gk [role=timer]', e => e.textContent) + '”');
    ok((await api(p, '/api/game/state?id=g1')).players.pat.won === true, 'the finished game is untouched');
    await type(p, 'slate'); await p.click('.gk [data-act=enter]'); await until(async () => (await api(p, '/api/game/state?id=' + fresh.id)).players.pat.guesses.length === 1, 6000);
    ok((await api(p, '/api/game/state?id=' + fresh.id)).players.pat.guesses[0].word === 'slate', 'and a guess goes to the new game');
    ok(p.errs.length === 0, 'no page errors' + (p.errs.length ? ' ' + p.errs.join('|') : '')); await p.ctx.close(); S.kill(); }

  // ================= 3. a player who is not the host starts a game for the same people =================
  { const S = await startServer([{ id: 'g2', word: 'crane', hostId: 'car', invited: ['pat', 'vis'], players: { car: { joinedAt: Date.now(), guesses: [] }, pat: { joinedAt: Date.now(), guesses: [] } } }]);
    const p = await visit(b, S, 'pat', { pref: {}, gameId: 'g2' }); await board(p);
    await type(p, 'crane'); await p.click('.gk [data-act=enter]'); await p.waitForFunction(() => /solved/i.test(document.querySelector('.gk-msg').textContent), null, { timeout: 8000 });
    await wait(1700); await p.click('.gk [data-act=newgame]');
    ok(await until(async () => (await myGames(p)).length === 2, 6000), 'a guest can start the next game too');
    const fresh = (await myGames(p)).find(g => g.id !== 'g2');
    ok(fresh.hostId === 'pat' && [...fresh.invited.map(i => i.id)].sort().join() === 'car', `it invites the people who were in the game, not themselves and not the guest who never joined (${fresh.invited.map(i => i.name).join(', ')})`);
    await p.ctx.close(); S.kill(); }

  // ================= 4. out of guesses, and time running out =================
  { const S = await startServer([{ id: 'g1', word: 'crane' }, { id: 'gt', word: 'crane', deadline: Date.now() + 13000 }]);
    let p = await visit(b, S, 'pat', { pref: {}, gameId: 'g1' }); await board(p);
    for (const w of ['about', 'slate', 'trace', 'house', 'plain']) await guessApi(p, 'g1', w);
    await p.evaluate(() => { /* let the board catch up with the server */ }); await wait(3200);
    await type(p, 'ghost'); await p.click('.gk [data-act=enter]');
    await p.waitForFunction(() => /out of guesses/i.test(document.querySelector('.gk-msg').textContent), null, { timeout: 9000 }).catch(() => {});
    ok(/out of guesses/i.test(await p.$eval('.gk-msg', e => e.textContent)) && await mainKeys(p) === 'newgame', 'after the sixth wrong guess it says so and offers New game');
    await p.ctx.close();
    p = await visit(b, S, 'pat', { pref: {}, gameId: 'gt' }); await board(p); await type(p, 'cr');
    ok(await mainKeys(p) === 'delete,enter,clear', 'before time runs out, the normal controls');
    ok(await until(async () => (await mainKeys(p)) === 'newgame', 30000), 'when time runs out the main row becomes New game');
    ok(/Time is up/.test(await p.$eval('.gk-msg', e => e.textContent)), '…with “Time is up” (' + await p.$eval('.gk-msg', e => e.textContent) + ')');
    await p.ctx.close(); S.kill(); }

  // ================= 5. the game screen (device keyboard) has the button too =================
  { const N = Date.now(); const S = await startServer([
      { id: 'gw', word: 'crane', players: { pat: { joinedAt: N, guesses: [{ word: 'crane', result: ['hit', 'hit', 'hit', 'hit', 'hit'], at: N }], finishedAt: N, won: true, points: 100 } } },
      { id: 'gx', word: 'crane', deadline: N - 1000, createdAt: N - 301000 }]);
    let p = await visit(b, S, 'pat', { pref: { vgameboard: 'off' }, gameId: 'gw' });
    ok(await p.$('.wg-input') === null && await p.$('text=Next round, same players') !== null, 'on the normal screen, once your round is finished there is a “Next round, same players” button');
    await p.click('text=Next round, same players'); await p.waitForSelector('.wg-input', { timeout: 6000 });
    ok((await myGames(p)).length === 3, 'and it starts a game and opens it (with the device keyboard, as chosen)');
    await p.screenshot({ path: `${SHOTS}/54-newgame-normal-screen.png` });
    await p.ctx.close();
    p = await visit(b, S, 'pat', { pref: { vgameboard: 'off' }, gameId: 'gx' });
    ok(await p.$('text=Next round, same players') !== null, 'and on a game that has ended');
    ok(await p.$('.wg-game >> text=Join and start guessing') === null, '(no leftover Join button)'); await p.ctx.close(); S.kill(); }

  // ================= 6. scan mode: one switch starts the next game =================
  { const S = await startServer([{ id: 'g1', word: 'crane' }]);
    const p = await visit(b, S, 'pat', { pref: { vgamekeys: { mode: 'scan', layout: 'abc', scanMs: 400 } }, gameId: 'g1' }); await board(p);
    await guessApi(p, 'g1', 'crane'); await until(async () => (await mainKeys(p)) === 'newgame', 8000);
    await wait(1700);
    const pressWhen = async (lit, test) => { const got = await until(() => p.evaluate(([lit, test]) => { const el = document.querySelector(lit); if (!el || !(new Function('e', 'return ' + test))(el)) return false; document.querySelector('.gk .tk-select').click(); return true; }, [lit, test]), 15000); await wait(380); return got; };
    ok(await pressWhen('.gk .scan-row', "!!e.querySelector('[data-act=newgame]')"), 'scan: the New game row is the first thing the highlight reaches, and it is picked');
    ok(await pressWhen('.gk .scan-item', "e.dataset.act === 'newgame'"), 'scan: …then the New game key, and it is picked');
    ok(await until(async () => (await myGames(p)).length === 2, 6000), 'scan: a new game was started with a single switch');
    ok(await until(async () => (await mainKeys(p)) === 'delete,enter,clear', 6000), 'scan: and the board is back to playing, still scanning');
    await p.ctx.close(); S.kill(); }

  // ================= 7. the camera stays on across games, and a gesture can start one =================
  if (!fs.existsSync(CAM('cam-pucker.mjpeg'))) console.log('skip  camera check: no recorded face video (set FACE_VIDEOS to a folder with cam-pucker.mjpeg)');
  else { const S = await startServer([{ id: 'g1', word: 'crane' }]);
    const b2 = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + CAM('cam-pucker.mjpeg')] });
    const gk = { mode: 'grid', layout: 'abc', scanMs: 1200, gestures: { hold: 450, map: { blink: 'none', brow: 'none', smile: 'none', pucker: 'newgame', frown: 'none', mouth: 'none' }, thr: { blink: 0.6, brow: 0.5, smile: 0.6, pucker: 0.6, frown: 0.3, mouth: 0.5 } } };
    const p = await visit(b2, S, 'pat', { pref: { vgamekeys: gk }, gameId: 'g1' }); await board(p);
    await guessApi(p, 'g1', 'crane'); await until(async () => (await mainKeys(p)) === 'newgame', 8000);   // the round is already over before the camera starts
    await wait(1800);   // past the settle guard, so the first pucker is not swallowed by it
    await p.click('.gk >> text=Menu'); await p.waitForSelector('.gk .tk-menu'); await p.evaluate(() => [...document.querySelectorAll('.gk .tk-menu .tk-sec')].find(s => s.textContent.includes('Camera gestures')).querySelectorAll('.seg button')[0].click());
    await p.waitForSelector('.gk .tk-cam', { timeout: 25000 });
    ok(await p.$$eval('.gk .tk-menu select', ss => ss.some(s => [...s.options].some(o => o.value === 'newgame'))), 'gestures can be assigned “New game (only when the round is over)”');
    await p.click('.gk .tk-menu >> text=Back to the board');
    ok(await until(async () => (await myGames(p)).length === 2, 25000), 'a held gesture mapped to New game starts the next game (pursed lips, real face model)');
    await wait(1500);
    ok(await p.$('.gk .tk-cam') !== null && await p.evaluate(() => localStorage.getItem('vgamecam')) === 'on', 'the camera is still on in the new game (the overlay was not closed and reopened)');
    ok((await myGames(p)).length === 2, 'and the gesture, still held, did not start a third game');
    await b2.close(); S.kill(); }

  // ================= 8. phones and Safari's engine =================
  for (const [name, vp] of [['phone', { width: 390, height: 844 }], ['phone on its side', { width: 844, height: 390 }]]) { const S = await startServer([{ id: 'g1', word: 'crane' }]);
      const p = await visit(b, S, 'pat', { pref: {}, gameId: 'g1', vp }); await board(p);
      await guessApi(p, 'g1', 'crane'); await until(async () => (await mainKeys(p)) === 'newgame', 8000);
      const m = await p.evaluate(() => { const e = document.querySelector('.gk [data-act=newgame]'); if (!e) return null; const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inView: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; });
      ok(m && m.inView && m.h >= 40 && m.w >= 200, `${name}: the New game key is on screen and easy to hit (${m && m.w} x ${m && m.h}px)`);
      await p.screenshot({ path: `${SHOTS}/55-newgame-${name.replace(/ /g, '-')}.png` }); await p.ctx.close(); S.kill(); }
  { const S = await startServer([{ id: 'g1', word: 'crane' }]); const w = await webkit.launch({ headless: true });
    const p = await visit(w, S, 'pat', { pref: {}, gameId: 'g1' }); await board(p); await type(p, 'crane'); await p.click('.gk [data-act=enter]');
    await p.waitForFunction(() => /solved/i.test(document.querySelector('.gk-msg').textContent), null, { timeout: 9000 }); await wait(1700); await p.click('.gk [data-act=newgame]');
    ok(await until(async () => (await myGames(p)).length === 2, 8000) && await until(async () => (await mainKeys(p)) === 'delete,enter,clear', 6000), 'WebKit (iPad Safari engine): default board, solve, New game, back to playing');
    ok(p.errs.length === 0, 'WebKit: no page errors' + (p.errs.length ? ' ' + p.errs.join('|') : '')); await w.close(); S.kill(); }

  await b.close();
  console.log(fails ? `\n${fails} FAILED` : '\nNEW GAME CHECKS PASSED'); process.exit(fails ? 1 : 0);
})();
