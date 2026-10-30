'use strict';
// Opening a Talk board: it must appear straight away and keep up to date even when its live connection (Server-Sent Events) is held up.
// A browser keeps only six connections open to one site over plain http, shared by all its tabs, and a browser extension or security
// software can hold a streamed reply back too. Either way the live connection never opens and, before this was fixed, a board opened from the
// list stayed blank ("Connecting…") until the page was reloaded, and then said "Reconnecting…" for ever.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('./helpers');

(async () => {
  const t = suite('Opening a Talk board');
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const board = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    await call(S, '/api/talk/invite', { id: board.id, userId: users.priya.id, role: 'edit' }, asUser(users.sam));
    const W = { viewport: { width: 1180, height: 820 }, scale: 1 };
    const state = p => p.evaluate(() => ({ keys: document.querySelectorAll('.tk .tk-key').length, chip: ((document.querySelector('.tk-chips .tk-chip') || {}).textContent || ''), sentence: ((document.querySelector('.tk-sentence') || {}).innerText || '').trim() }));
    const fromList = async p => { await p.click('.tabs button[aria-label="Talk"]'); await p.waitForSelector('.wg-card'); await p.evaluate(() => document.querySelector('.wg-card').click()); };
    const watchers = async () => (await call(S, '/api/talk/state?id=' + board.id, undefined, asUser(users.priya))).j.watching || [];
    const letter = ch => call(S, '/api/talk/act', { id: board.id, a: 'letter', ch }, asUser(users.priya));

    // ---------- the usual case
    const a = await openAs(browser, S, users.sam, W);
    await fromList(a);
    t.ok(await until(async () => (await state(a)).keys > 20, 3000), 'a board opened from the list appears at once');
    t.ok(await until(async () => (await state(a)).chip === 'Live', 3000), 'and its note says Live');
    // "Say last again" (it once sent an action the server did not know, and the error was hidden behind the board)
    const tap = sel => a.evaluate(sel => document.querySelector(sel).click(), sel);
    for (const ch of 'hi') { await tap(`.tk .tk-key[data-ch="${ch}"]`); await wait(320); }
    await tap('.tk .tk-key[data-act="speak"]');
    t.ok(await until(() => a.evaluate(() => window.__said.some(x => /^hi\b/i.test(x))), 4000), 'saying a sentence speaks it: ' + JSON.stringify(await a.evaluate(() => window.__said)));
    const saidBefore = await a.evaluate(() => window.__said.length);
    await wait(400); await tap('.tk .tk-key[data-act="again"]');
    t.ok(await until(() => a.evaluate(n => window.__said.length > n && /^hi\b/i.test(window.__said[window.__said.length - 1]), saidBefore), 4000), '"Say last again" says it again: ' + JSON.stringify(await a.evaluate(() => window.__said)));
    t.ok(!/Unknown action/.test(await a.evaluate(() => document.body.innerText)), 'with no error');
    const hist = (await call(S, '/api/talk/state?id=' + board.id, undefined, asUser(users.sam))).j.history;
    t.ok(hist.length === 1, 'and it does not add the sentence to the conversation a second time');
    await a.ctx.close();

    // ---------- the live connection held up: it never answers
    const b = await openAs(browser, S, users.sam, W);
    await b.route('**/api/talk/stream*', () => {});   // never answered, like a stream an extension or a full connection pool holds back
    await fromList(b);
    t.ok(await until(async () => (await state(b)).keys > 20, 3000), 'with the live connection held up, the board still appears at once (it is fetched like any other page of data)');
    t.ok(await until(async () => (await state(b)).chip === 'Updating every few seconds', 9000), 'after a few seconds the note says it is updating every few seconds, not "Reconnecting…": "' + (await state(b)).chip + '"');
    await letter('h'); await letter('i');
    t.ok(await until(async () => /^hi/i.test((await state(b)).sentence), 6000), 'what someone else types still turns up, within a few seconds: "' + (await state(b)).sentence + '"');
    const before = (await state(b)).sentence;
    await b.click('.tk .tk-key.letter >> nth=0'); await wait(300);
    t.ok(await until(async () => (await state(b)).sentence.length > before.length, 3000), 'and typing on the board still works: "' + (await state(b)).sentence + '"');
    t.ok(b.errs.length === 0, 'no page errors ' + b.errs.join(' | '));
    await b.reload(); await wait(1500);
    t.ok((await state(b)).keys > 20, 'a reload shows the board too');
    await b.ctx.close();

    // ---------- six other tabs already holding live connections (the browser's limit for one site)
    const c = await openAs(browser, S, users.sam, W);
    const others = [];
    for (let i = 0; i < 6; i++) { const o = await c.ctx.newPage(); o.errs = []; o.on('pageerror', e => o.errs.push(e.message)); await o.goto(S.base + '/talk/' + board.id); await o.waitForSelector('.tk .tk-key'); others.push(o); }
    t.ok(await until(async () => (await watchers()).length >= 1, 3000), 'six tabs have the board open, each with a live connection');
    // they go into the background (another tab is in front): after a while each lets its connection go
    for (const o of others) await o.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    t.ok(await until(async () => (await watchers()).length === 0, 22000), 'a tab that has been in the background for a while lets its live connection go');
    await fromList(c);
    t.ok(await until(async () => (await state(c)).keys > 20 && (await state(c)).chip === 'Live', 6000), 'so a seventh tab opens the board, live: "' + (await state(c)).chip + '"');
    const o1 = others[0];
    await o1.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await letter('x');
    t.ok(await until(async () => /x/i.test((await state(o1)).sentence), 5000), 'and a background tab brought to the front catches up at once');
    t.ok(await until(async () => (await state(o1)).chip === 'Live', 6000), 'and goes live again');
    t.ok(c.errs.length === 0 && others.every(o => o.errs.length === 0), 'no page errors in any tab');
    await c.ctx.close();

    // ---------- the board's menu: the Voice row has a Try button beside it, and changing the voice tests it at once
    const voiceInit = () => {
      window.__said = [];
      const voices = [{ voiceURI: 'v1', name: 'Daniel', lang: 'en-GB' }, { voiceURI: 'v2', name: 'Martha', lang: 'en-GB' }];
      Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, pending: false, paused: false,
        speak(u) { window.__said.push(u.text); }, cancel() {}, resume() {}, getVoices() { return voices; }, addEventListener() {} }, configurable: true });
      window.SpeechSynthesisUtterance = function (t2) { this.text = t2; };
    };
    const d = await openAs(browser, S, users.sam, { ...W, init: voiceInit });
    await fromList(d);
    await d.click('.tk >> text=Menu'); await d.waitForSelector('.tk .tk-menu');
    t.ok(await d.evaluate(() => {
      const sel = document.querySelector('.tk-menu select[aria-label="Voice"]'), btn = document.querySelector('.tk-menu button[aria-label="Try the voice"]');
      return !!sel && !!btn && sel.parentElement === btn.parentElement;
    }), 'the Voice dropdown has a Try button right beside it');
    await d.click('.tk-menu button[aria-label="Try the voice"]'); await wait(300);
    t.ok(await d.evaluate(() => window.__said.some(s => /how the board will sound/.test(s))), 'Try speaks the test sentence');
    const saidBeforeChange = await d.evaluate(() => window.__said.length);
    await d.evaluate(() => { const s = document.querySelector('.tk-menu select[aria-label="Voice"]'); s.value = 'v2'; s.dispatchEvent(new Event('change')); });
    await wait(300);
    t.ok(await d.evaluate(n => window.__said.length > n, saidBeforeChange), 'choosing a different voice says the test sentence automatically, without pressing Try');
    t.ok(await d.evaluate(() => localStorage.getItem('vtalkvoice')) === 'v2', 'and the new voice is kept');
    t.ok(d.errs.length === 0, 'no page errors ' + d.errs.join(' | '));
    await d.ctx.close();

    // ---------- WebKit (iPad Safari)
    const wk = await launch('webkit');
    try {
      const w = await openAs(wk, S, users.sam, W);
      await fromList(w);
      t.ok(await until(async () => (await state(w)).keys > 20 && (await state(w)).chip === 'Live', 4000), 'WebKit: a board opened from the list appears at once, live');
      await w.ctx.close();
    } finally { await wk.close(); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
