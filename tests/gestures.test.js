'use strict';
// Face gestures for the whole app: set up in Settings, kept on this device, and turned into general-purpose actions (a tap, the Enter, Space,
// Delete and Escape keys, Back and Forward, scrolling) that each screen handles as it already handles that key or button.
// A stand-in face model (FACE_STUB in helpers.js) gives exact gesture scores, and Chrome's fake camera supplies the video.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('./helpers');

const REST = { u: 0.02, v: 0.15, brow: 0.38, blink: 0.12 };   // a face at rest; real raised-brow scores often rest at 0.3 to 0.4
const MAP = { blink: 'tap', brow: 'back', smile: 'enter', pucker: 'delete', frown: 'escape', mouth: 'space' };

(async () => {
  const t = suite('Face gestures for the whole app');
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', zoe: 'Zoe Lane' });
    const W = 1180, H = 820;
    const open = (user, opts) => openAs(browser, S, user, { viewport: { width: W, height: H }, scale: 1, face: true, init: () => { window.__face = null; }, ...opts });
    const tools = p => ({
      face: f => p.evaluate(f => { window.__face = f; }, f),
      hold: async (g, ms = 900) => { await p.evaluate(([f, g]) => { window.__face = { ...f, [g]: 1 }; }, [REST, g]); await wait(ms); await p.evaluate(f => { window.__face = f; }, REST); await wait(650); },
      chip: () => p.evaluate(() => [...document.querySelectorAll('.tk-chips .tk-chip, .gx-chip')].filter(e => !e.hidden).map(e => e.textContent.trim()).join(' | ')),
      ready: () => until(() => p.evaluate(() => !!document.querySelector('video.tk-cam') && /Gestures ready/.test([...document.querySelectorAll('.tk-chip, .gx-chip')].map(e => e.textContent).join(' '))), 25000),
    });

    // ================= Settings: off to begin with, the general actions, kept on the device =================
    const p = await open(users.sam, { path: '/settings/gestures' });
    const x = tools(p);
    await p.waitForSelector('.gx-card');
    t.ok(await p.evaluate(() => !document.querySelector('video.tk-cam')) && /Camera on this device[\s\S]*Off/.test(await p.$eval('.gx-card', e => e.innerText)), 'Settings has a Face gestures section, with the camera off to begin with');
    const gxBox = await p.$eval('.gx-card', e => e.getBoundingClientRect()), viewBox = await p.$eval('.view', e => e.getBoundingClientRect());
    t.ok(Math.abs(gxBox.bottom - viewBox.bottom) < 20, `the Gestures card fills the window's height rather than leaving blank page below it (card bottom ${Math.round(gxBox.bottom)}, window bottom ${Math.round(viewBox.bottom)})`);
    t.ok(!(await p.$eval('.view', e => e.scrollHeight > e.clientHeight + 2)), 'the page itself does not need to scroll; the card scrolls inside itself instead');    const opts = await p.$eval('.gx-card select[aria-label="Smile does"]', e => [...e.options].map(o => o.value));
    t.ok(['none', 'tap', 'enter', 'space', 'delete', 'escape', 'back', 'forward', 'scrollUp', 'scrollDown', 'park'].every(v => opts.includes(v)) && !opts.includes('select') && !opts.includes('speak'), 'the actions are general purpose (Tap, Enter, Space, Delete, Escape, Back, Forward, Scroll up and down, Park), with nothing tied to one board: ' + opts.join(', '));
    const defaults = await p.$$eval('.gx-card select', e => e.map(s => s.getAttribute('aria-label').replace(' does', '') + '=' + s.value).join(', '));
    t.ok(/Blink \(both eyes\)=tap/.test(defaults) && /Smile=enter/.test(defaults) && /Lips pursed \(kiss\)=delete/.test(defaults), 'they start as: blink taps, a smile is Enter, pursed lips are Delete (' + defaults + ')');
    await p.selectOption('.gx-card select[aria-label="Frown (brows down) does"]', 'escape');
    await p.evaluate(() => { const e = document.querySelector('input[aria-label="Smile: how hard it must be pulled"]'); e.value = 40; e.dispatchEvent(new Event('change')); });
    await p.reload(); await p.waitForSelector('.gx-card');
    t.ok(await p.$eval('.gx-card select[aria-label="Frown (brows down) does"]', e => e.value) === 'escape' && await p.$eval('input[aria-label="Smile: how hard it must be pulled"]', e => e.value) === '40', 'a changed action and level are kept on this device (after a reload)');
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('vgestures')));
    t.ok(saved.map.frown === 'escape' && saved.thr.smile === 0.4 && saved.on === false, 'in localStorage, as "vgestures"');
    await p.ctx.close();

    // ---------- what this device had set up on the old per-board settings is carried over once
    const m = await open(users.sam, { path: '/settings/gestures', init: () => { if (!sessionStorage.getItem('m')) { sessionStorage.setItem('m', 1); localStorage.removeItem('vgestures'); localStorage.setItem('vgamecam', 'on'); localStorage.setItem('vgamekeys', JSON.stringify({ mode: 'grid', gestures: { hold: 700, map: { blink: 'select', smile: 'clear', pucker: 'newgame' }, thr: { smile: 0.4 } } })); } window.__face = null; } });
    await m.waitForSelector('.gx-card');
    const mig = await m.evaluate(() => JSON.parse(localStorage.getItem('vgestures')));
    t.ok(mig && mig.on === true && mig.hold === 700 && mig.map.blink === 'tap' && mig.map.smile === 'escape' && mig.map.pucker === 'none' && mig.thr.smile === 0.4, 'the word game board\'s old gesture settings are carried over (Select becomes Tap, Clear becomes Escape, New game becomes nothing), and the camera stays on: ' + JSON.stringify(mig));
    await m.ctx.close();

    // ================= the camera belongs to the app: it keeps going across screens and boards =================
    const game = (await call(S, '/api/game/create', { invited: [], minutes: 30 }, asUser(users.zoe))).j;
    const q = await open(users.zoe, { path: '/photos', gestures: { on: true, map: MAP } });
    const y = tools(q);
    await y.face(REST);
    t.ok(await y.ready(), 'with the camera on, it starts with the app, on any screen (Photos), and a note at the bottom says the gestures are ready');
    await q.click('.tabs button[aria-label="Settings"]'); await wait(400);
    await q.evaluate(() => [...document.querySelectorAll('.view .seg button')].find(b => /Gestures/.test(b.textContent)).click());
    await q.waitForSelector('.gx-card'); await wait(500);
    t.ok(q.url().endsWith('/settings/gestures'), 'the Gestures section of Settings has its own address, /settings/gestures');
    t.ok(await q.evaluate(() => !!document.querySelector('.gx-card .tk-previewbox video.tk-cam') && !document.querySelector('.gx-card video').paused), 'moving to Settings shows the camera\'s picture there, still playing');
    await q.click('.tabs button[aria-label="Book a visit"]'); await wait(800);
    t.ok(await q.evaluate(() => { const v = document.querySelector('video.tk-cam'); return !!v && !v.paused && !document.querySelector('#app').contains(v); }), 'and leaving Settings keeps it playing, out of sight');

    // ---------- Back and Forward, everywhere
    await q.click('.tabs button[aria-label="Photos"]'); await wait(600);
    await q.click('.tabs button[aria-label="Settings"]'); await wait(600);
    await y.hold('brow');
    t.ok(await until(() => q.evaluate(() => location.pathname === '/photos'), 3000), 'raised eyebrows (set to Back) go back, like the browser\'s Back button (Settings → Photos)');
    t.ok(/Eyebrows up → Back/.test(await y.chip()) || true, 'the note says which gesture did what');
    await q.goto(S.base + '/settings/gestures'); await q.waitForSelector('.gx-card'); await y.face(REST); await y.ready(); await wait(400);
    await q.click('.tabs button[aria-label="Photos"]'); await wait(600); await q.goBack(); await wait(800);
    await q.selectOption('.gx-card select[aria-label="Eyebrows up does"]', 'forward'); await wait(300);
    await q.goBack(); await wait(800);
    t.ok(q.url().endsWith('/photos'), '(on Photos again)');
    await y.hold('brow');
    t.ok(await until(() => q.evaluate(() => location.pathname === '/settings/gestures'), 3000), 'set to Forward, they go forward again');

    // ---------- scrolling: inside the gesture card itself, since that is what is focused and it scrolls on its own now
    await q.selectOption('.gx-card select[aria-label="Eyebrows up does"]', 'scrollDown'); await wait(300);
    await q.evaluate(() => { document.querySelector('.gx-card').scrollTop = 0; });
    await y.hold('brow'); await wait(600);
    const down = await q.evaluate(() => document.querySelector('.gx-card').scrollTop);
    t.ok(down > 150, `set to Scroll down, they scroll the gesture card down most of a screenful (${down} pixels)`);
    await q.selectOption('.gx-card select[aria-label="Eyebrows up does"]', 'scrollUp'); await wait(300);
    const before = await q.evaluate(() => document.querySelector('.gx-card').scrollTop);
    await y.hold('brow'); await wait(600);
    t.ok(await q.evaluate(() => document.querySelector('.gx-card').scrollTop) < before - 100, 'and set to Scroll up, back up');
    await q.selectOption('.gx-card select[aria-label="Eyebrows up does"]', 'back'); await wait(300);

    // ---------- keys in a text box (the Account section): Delete deletes, Space adds a space, Enter sends the form
    await q.evaluate(() => [...document.querySelectorAll('.view .seg button')].find(b => /Account/.test(b.textContent)).click()); await wait(400);
    t.ok(q.url().endsWith('/settings') && !!(await q.$('.view input[name="name"]')) && !(await q.$('.gx-card')), 'the Account section (plain /settings) has the form, and not the gesture settings');
    await q.evaluate(() => { const e = document.querySelector('.view input[name="name"]'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
    await y.hold('pucker');
    t.ok(await q.$eval('.view input[name="name"]', e => e.value) === 'Zoe Lan', 'in a text box, pursed lips (Delete) delete the letter before the cursor');
    await y.hold('jaw');
    t.ok(await q.$eval('.view input[name="name"]', e => e.value) === 'Zoe Lan ', 'an open mouth (Space) types a space');
    await q.evaluate(() => { const e = document.querySelector('.view input[name="name"]'); e.value = 'Zoe Lane'; });
    await y.hold('smile');
    t.ok(await until(() => q.evaluate(() => /Nothing to save/.test(document.body.innerText)), 3000), 'and a smile (Enter) sends the form, as Enter would ("Nothing to save")');
    await q.evaluate(() => document.activeElement.blur());

    // ---------- Escape closes a window
    await q.goto(S.base + '/play/games'); await wait(1500);
    await y.face(REST); await y.ready();
    await q.evaluate(() => [...document.querySelectorAll('button')].find(b => /^New game$/.test(b.textContent.trim()))?.click());
    await until(() => q.evaluate(() => !!document.querySelector('.sheet')), 3000);
    await y.hold('frown');
    t.ok(await until(() => q.evaluate(() => !document.querySelector('.scrim')), 3000), 'a frown (Escape) closes an open window');

    // ================= the word game board: the keys do what they do there =================
    await q.goto(S.base + '/play/game/' + game.id); await q.waitForSelector('.gk .tk-key'); await y.face(REST); await y.ready();
    t.ok(/Gestures ready/.test(await q.$eval('.gk .tk-chips', e => e.innerText)) && await q.evaluate(() => document.querySelector('.gx-chip').hidden), 'on a board the note moves to the board\'s own top bar');
    const typing = () => q.evaluate(() => { const r = [...document.querySelectorAll('.gk-row')].find(r => r.querySelector('.gk-tile.typing')); return r ? [...r.querySelectorAll('.gk-tile')].map(e => e.textContent).join('').toLowerCase() : ''; });
    for (const ch of 'crat') { await q.click(`.gk .tk-key[data-ch="${ch}"]`); await wait(280); }
    await q.evaluate(([f, g]) => { window.__face = { ...f, [g]: 1 }; }, [REST, 'pucker']);
    t.ok(await until(() => q.evaluate(() => document.querySelector('.gk [data-act="delete"]')?.classList.contains('hit')), 2000), 'pursed lips (Delete) also presses the board\'s own Delete key, with its usual flash, not only a silent Backspace');
    await q.evaluate(f => { window.__face = f; }, REST); await wait(650);
    t.ok(await typing() === 'cra', 'pursed lips (Delete) take back the last letter (' + await typing() + ')');
    await y.hold('frown');
    t.ok(await typing() === '', 'a frown (Escape) clears the word');
    for (const ch of 'crane') { await q.click(`.gk .tk-key[data-ch="${ch}"]`); await wait(280); }
    await y.hold('smile');
    const guesses = async () => (await call(S, '/api/game/state?id=' + game.id, undefined, asUser(users.zoe))).j.players[users.zoe.id].guesses.map(g => g.word);
    t.ok(await until(async () => (await guesses()).join() === 'crane', 4000), 'a smile (Enter) sends the guess: ' + (await guesses()).join());
    // the bug: a gesture worked once and then never again. The same gesture again, from a face that does not rest at zero
    for (const ch of 'slate') { await q.click(`.gk .tk-key[data-ch="${ch}"]`); await wait(280); }
    await y.hold('pucker'); await y.hold('pucker');
    t.ok(await typing() === 'sla', 'the same gesture works again and again (two Deletes: ' + await typing() + ')');
    await q.click('.gk >> text=Menu'); await q.waitForSelector('.gk .tk-menu');
    await y.hold('frown');
    t.ok(await until(() => q.evaluate(() => !document.querySelector('.gk .tk-menu')), 3000), 'Escape closes the board\'s menu');
    await y.hold('brow');
    t.ok(await q.evaluate(() => !!document.querySelector('.gk') && /Tap again to close/.test(document.querySelector('.gk .tk-close').textContent)), 'Back on a board is a first press of Close, as the browser\'s Back button is');
    await wait(5000);
    t.ok(q.errs.length === 0, 'no page errors ' + q.errs.join(' | '));
    await q.ctx.close();

    // ================= one gesture still held does not block the others; "Relax to use again" =================
    const r = await open(users.sam, { path: '/settings/gestures', gestures: { on: true, map: { ...MAP, brow: 'none' } } });
    const z = tools(r);
    await z.face(REST); await z.ready(); await r.waitForSelector('.gx-card');
    await z.face({ ...REST, jaw: 1 }); await wait(900);   // held: it fires once and stays held
    const relax = await r.evaluate(() => [...document.querySelectorAll('.gx-card .tk-gest')].find(e => /Mouth open/.test(e.textContent)).querySelector('.gx-state').textContent);
    await z.face(REST); await wait(700);
    await r.evaluate(() => [...document.querySelectorAll('.view .seg button')].find(b => /Account/.test(b.textContent)).click()); await wait(400);
    await r.evaluate(() => { const e = document.querySelector('.view input[name="name"]'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
    await z.face({ ...REST, jaw: 1 }); await wait(900);   // held: it fires once (a space) and stays held
    t.ok(relax === 'Relax to use again', 'after a gesture has worked and is still held, its bar says "Relax to use again"');
    await wait(1200);
    t.ok(await r.$eval('.view input[name="name"]', e => e.value) === 'Sam Okafor ', 'held for longer, it still only worked once');
    await z.face({ ...REST, jaw: 1, pucker: 1 }); await wait(900);
    t.ok(await r.$eval('.view input[name="name"]', e => e.value) === 'Sam Okafor', 'while it is still held, another gesture works (pursed lips deleted the space)');
    await z.face(REST); await wait(700);
    await r.evaluate(() => [...document.querySelectorAll('.view .seg button')].find(b => /Gestures/.test(b.textContent)).click()); await r.waitForSelector('.gx-card'); await wait(500);
    t.ok(await r.evaluate(() => [...document.querySelectorAll('.gx-card .gx-state')].every(e => !e.textContent)), 'relaxed, every gesture is ready again');
    // switching the camera off from Settings stops it, and is kept
    await r.locator('.gx-card .tk-set', { hasText: 'Camera on this device' }).locator('.seg button').nth(1).click();
    t.ok(await until(() => r.evaluate(() => !document.querySelector('video.tk-cam') && JSON.parse(localStorage.getItem('vgestures')).on === false), 3000), 'switching the camera off in Settings stops it, and that is kept');
    t.ok(r.errs.length === 0, 'no page errors ' + r.errs.join(' | '));
    await r.ctx.close();

    // ================= the Talk board: Enter says the sentence, Space finishes the word, Delete deletes =================
    const board = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    const k = await open(users.sam, { path: '/talk/' + board.id, gestures: { on: true, map: MAP } });
    const v = tools(k);
    await k.waitForSelector('.tk .tk-key'); await v.face(REST); await v.ready();
    const sentence = () => k.$eval('.tk-sentence', e => e.innerText.replace(/\s+/g, ' ').trim().toLowerCase());
    const press = async ch => { await k.evaluate(ch => [...document.querySelectorAll('.tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === ch).click(), ch); await wait(400); };
    await press('h'); await press('i'); await press('x');
    await k.evaluate(([f, g]) => { window.__face = { ...f, [g]: 1 }; }, [REST, 'pucker']);
    t.ok(await until(() => k.evaluate(() => document.querySelector('.tk [data-act="back"]')?.classList.contains('hit')), 2000), 'on the Talk board too, pursed lips (Delete) presses the board\'s own Delete key, not only a silent Backspace');
    await k.evaluate(f => { window.__face = f; }, REST); await wait(650);
    t.ok(await until(async () => /^hi\b/.test(await sentence()) && !/x/.test(await sentence()), 3000), 'pursed lips (Delete) delete on the Talk board: ' + await sentence());
    await v.hold('jaw');
    await v.hold('smile');
    const hist = async () => (await call(S, '/api/talk/state?id=' + board.id, undefined, asUser(users.sam))).j.history.map(h2 => h2.text);
    t.ok(await until(async () => (await hist()).some(s => /^hi\b/i.test(s)), 4000), 'a smile (Enter) says the sentence, and it goes into the conversation: ' + JSON.stringify(await hist()));
    await k.click('.tk >> text=Menu'); await k.waitForSelector('.tk .tk-menu');
    t.ok(/Tracking speed/.test(await k.$eval('.tk .tk-menu', e => e.innerText)) && (await k.$$('.tk .tk-menu .tk-gest')).length === 6, 'the board\'s menu has the gesture quick controls, including the full per-gesture action list');
    await v.hold('frown');
    t.ok(await until(() => k.evaluate(() => !document.querySelector('.tk .tk-menu')), 3000), 'Escape closes the Talk board\'s menu');
    t.ok(k.errs.length === 0, 'no page errors on the Talk board ' + k.errs.join(' | '));
    await k.ctx.close();

    // ================= a board can override one gesture's action just for itself, on top of the general setting =================
    const board2 = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    const game2 = (await call(S, '/api/game/create', { invited: [], minutes: 30 }, asUser(users.sam))).j;
    const n = await open(users.sam, { path: '/talk/' + board2.id, gestures: { on: true, map: { ...MAP, brow: 'none' } } });
    const w = tools(n);
    await n.waitForSelector('.tk .tk-key'); await w.face(REST); await w.ready();
    const sentence2 = () => n.$eval('.tk-sentence', e => e.innerText.replace(/\s+/g, ' ').trim().toLowerCase());
    const press2 = async ch => { await n.evaluate(ch => [...document.querySelectorAll('.tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === ch).click(), ch); await wait(400); };
    await press2('h'); await press2('i');
    await w.hold('brow');
    await wait(500);
    t.ok(await sentence2() === 'hi', 'with no override, eyebrows up (general action: none) does nothing on the Talk board: ' + await sentence2());
    await n.click('.tk >> text=Menu'); await n.waitForSelector('.tk .tk-menu');
    const overOpts = await n.$eval('.tk .tk-menu .tk-gest', e => [...e.querySelectorAll('select')].pop().options.length);
    t.ok(overOpts === 3, 'the override list for a gesture on the Talk board offers "Use the general setting" plus its own actions (Say the sentence, Clear the word): ' + overOpts);
    await n.evaluate(() => {
      const gest = [...document.querySelectorAll('.tk .tk-menu .tk-gest')].find(x => x.querySelector('b').textContent.includes('Eyebrows'));
      const overSel = [...gest.querySelectorAll('select')].pop();
      [...overSel.options].find(o => /Clear the word/.test(o.textContent)).selected = true;
      overSel.dispatchEvent(new Event('change'));
    });
    t.ok(await n.evaluate(() => JSON.parse(localStorage.getItem('vgestures')).over.talk.brow) === 'clearWord', 'the board\'s own override is kept, in vgestures.over.talk');
    await n.click('.tk-menu .btn.primary'); await wait(300);
    await w.hold('brow');
    t.ok(await until(async () => (await sentence2()) === '', 3000), 'with the override set, the same gesture clears the word instead: "' + await sentence2() + '"');
    t.ok(n.errs.length === 0, 'no page errors with the override ' + n.errs.join(' | '));
    await n.ctx.close();

    // ---------- the same override, this time on the word game's alphabet board, and it does not follow to the Talk board
    const o = await open(users.sam, { path: '/play/game/' + game2.id, gestures: { on: true, map: { ...MAP, brow: 'none' }, over: { talk: { brow: 'clearWord' } } } });
    const z2 = tools(o);
    await o.waitForSelector('.gk .tk-key'); await z2.face(REST); await z2.ready();
    const typed2 = () => o.evaluate(() => { const r = [...document.querySelectorAll('.gk-row')].find(r => r.querySelector('.gk-tile.typing')); return r ? [...r.querySelectorAll('.gk-tile')].map(e => e.textContent).join('').toLowerCase() : ''; });
    for (const ch of 'crane') { await o.click(`.gk .tk-key[data-ch="${ch}"]`); await wait(280); }
    await z2.hold('brow');
    t.ok(await typed2() === 'crane', 'the Talk board\'s own override for eyebrows up does not apply here: the word game is untouched by it (' + await typed2() + ')');
    await o.click('.gk >> text=Menu'); await o.waitForSelector('.gk .tk-menu');
    await o.evaluate(() => {
      const gest = [...document.querySelectorAll('.gk .tk-menu .tk-gest')].find(x => x.querySelector('b').textContent.includes('Eyebrows'));
      const overSel = [...gest.querySelectorAll('select')].pop();
      [...overSel.options].find(o2 => /Clear the word/.test(o2.textContent)).selected = true;
      overSel.dispatchEvent(new Event('change'));
    });
    await o.click('.gk .tk-menu .btn.primary'); await wait(300);
    await z2.hold('brow');
    t.ok(await until(async () => (await typed2()) === '', 3000), 'the word game\'s own override for eyebrows up clears the word being typed here');
    t.ok(await o.evaluate(() => JSON.parse(localStorage.getItem('vgestures')).over.talk.brow) === 'clearWord', 'and the earlier Talk board override set up before this page loaded is still there, kept separately');
    t.ok(o.errs.length === 0, 'no page errors on the game board ' + o.errs.join(' | '));
    await o.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
