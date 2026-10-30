'use strict';
// The head pointer: a ring moved by the head, in place of the iPad's own Head Tracking (which would take the front camera). It is set up in
// Settings and works on every screen while the camera is on.
// The face model is replaced by a stand-in (FACE_STUB in helpers.js, routed over the vendored module) that returns landmarks for a made-up head,
// so the movement is exact and repeatable, and nothing needs the real model files or a real face. Chrome's fake camera supplies the video.
// The landmark numbers used (nose tip 1, the sides of the face 234 and 454) were checked once against the real model on a still portrait.
// What this cannot say is how well the real model's landmarks behave while a real head moves, on a real iPad.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until, FACE_STUB } = require('./helpers');

const W = 1180, H = 820;
const U0 = 0.02, V0 = 0.15;          // where the made-up nose sits at rest (not quite central, as in real life)
const RU = 0.12, RV = 0.10;          // a full turn / nod in the page's terms (HEAD_REACH)
// A face looking a share (ox, oy) of a full turn: ox > 0 is to the person's right, oy > 0 is down. At rest the gesture scores are not zero
// (raised brows often rest at 0.3 to 0.4 on a real face): that is what stopped gestures working after the first one, so it is kept here.
const REST = { brow: 0.38, blink: 0.12 };
const look = (ox = 0, oy = 0, extra = {}) => ({ u: U0 - ox * RU, v: V0 + oy * RV, ...REST, ...extra });
const MAP = { blink: 'tap', brow: 'tap', smile: 'none', pucker: 'none', frown: 'none', mouth: 'park' };

// a page with the stand-in face model; its gesture settings start as given (the camera off unless on is set)
async function page(browser, S, user, { path = '/', gestures = { on: false, map: MAP }, head } = {}) {
  const p = await openAs(browser, S, user, { viewport: { width: W, height: H }, scale: 1, face: true, gestures, head, path, init: () => { window.__face = null; } });
  const x = {
    p,
    face: f => p.evaluate(f => { window.__face = f; }, f),
    ring: () => p.evaluate(() => { const e = document.querySelector('.hp-cursor'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), cls: e.className, hidden: e.hidden }; }),
    hot: () => p.evaluate(() => { const e = document.querySelector('.hp-hot'); return e ? e.textContent.trim().toLowerCase() : null; }),
    card: () => p.$eval('.gx-card', e => e.innerText).catch(() => ''),
    seg: (label, i) => p.evaluate(([label, i]) => [...document.querySelectorAll('.gx-card .tk-set')].find(r => r.querySelector('label').textContent === label).querySelectorAll('.seg button')[i].click(), [label, i]),
    pressed: label => p.evaluate(label => { const r = [...document.querySelectorAll('.gx-card .tk-set')].find(r => r.querySelector('label').textContent === label); return r ? [...r.querySelectorAll('.seg button')].map(b => b.getAttribute('aria-pressed')) : null; }, label),
    slider: (aria, v) => p.evaluate(([aria, v]) => { const e = document.querySelector(`input[aria-label="${aria}"]`); e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }, [aria, v]),
    pick: (label, v) => p.selectOption(`.gx-card select[aria-label="${label} does"]`, v),
    solid: (ms = 8000) => until(async () => { const r = await x.ring(); return !!r && !/wait/.test(r.cls); }, ms),
    near: async (tx, ty, tol = 16) => { const r = await x.ring(); return !!r && Math.abs(r.x - tx) <= tol && Math.abs(r.y - ty) <= tol; },
    settle: (tx, ty, ms = 4000) => until(() => x.near(tx, ty), ms),
    centre: sel => p.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel),
    keyAt: (root, ch) => p.evaluate(([root, ch]) => { const k = [...document.querySelectorAll(root + ' .tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === ch), r = k.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, [root, ch]),
    // the face that puts the ring on a point in "Follows your head" at 100%
    aim: (pt, extra) => look((pt.x - W / 2) / (W / 2), (pt.y - H / 2) / (H / 2), extra),
    // hold a gesture long enough, then relax, without moving the head
    hold: async (g, f) => { await x.face({ ...f, [g]: 1 }); await wait(900); await x.face(f); await wait(600); },
    chip: () => p.evaluate(() => [...document.querySelectorAll('.tk-chips .tk-chip, .gx-chip')].filter(e => !e.hidden).map(e => e.textContent.trim()).join(' | ')),
    // a press log: every click on a key or button, by its text
    log: () => p.evaluate(() => { window.__pressed = []; window.__keyLog ||= (document.addEventListener('click', e => { const k = e.target.closest && e.target.closest('.tk-key'); if (k) window.__pressed.push(k.textContent.trim().toLowerCase()); }, true), 1); }),
    pressedKeys: () => p.evaluate(() => window.__pressed),
  };
  return x;
}
// how far the ring travels in a given time
async function travel(b, ms) { const a = await b.ring(); await wait(ms); const c = await b.ring(); return { dx: c.x - a.x, dy: c.y - a.y }; }

(async () => {
  const t = suite('Head pointer');
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const game = (await call(S, '/api/game/create', { invited: [], minutes: 30 }, asUser(users.sam))).j;

    // ================= Settings: turning it on, and the settings =================
    const b = await page(browser, S, users.sam, { path: '/settings/gestures' });
    const { p } = b;
    await p.waitForSelector('.gx-card');
    t.ok(await b.ring() === null, 'there is no ring until the head pointer is turned on');
    const c0 = await b.card();
    t.ok(/Face gestures and head pointer/.test(c0) && /Head pointer/.test(c0) && /in place of the iPad’s own Head Tracking/.test(c0) && /only one thing can use the camera/.test(c0), 'Settings offers face gestures and a head pointer, in place of the iPad\'s own Head Tracking, and says to turn that off');
    t.ok(!/How it moves/.test(c0), 'the head pointer\'s settings are only shown once it is on');
    await b.face(look());
    await b.seg('Head pointer', 0);
    t.ok(await until(async () => (await p.evaluate(() => !!document.querySelector('video.tk-cam'))) && !!(await b.ring()), 25000), 'turning the head pointer on also turns the camera on, and a ring appears');
    t.ok(await b.solid(), 'the ring is dashed while it learns where the middle is, then solid');
    t.ok(await b.near(W / 2, H / 2), 'it starts in the middle of the screen, wherever the head happened to be (' + JSON.stringify(await b.ring()) + ')');
    t.ok(await p.evaluate(() => localStorage.getItem('vheadpoint') === 'on' && JSON.parse(localStorage.getItem('vgestures')).on === true), 'both choices are kept on this device');
    t.ok(await p.evaluate(() => !!document.querySelector('.gx-card .tk-previewbox video')), 'the camera\'s picture shows in Settings');
    t.ok(await p.evaluate(() => getComputedStyle(document.querySelector('.hp-cursor')).pointerEvents) === 'none', 'the ring never gets in the way of a tap or a click');
    const c1 = await b.card();
    t.ok(/How it moves/.test(c1) && /Speed/.test(c1) && /Still zone/.test(c1) && /Set the middle now/.test(c1), 'once on, Settings has how it moves, speed, the still zone and the middle');
    t.ok(JSON.stringify(await b.pressed('How it moves')) === '["true","false"]', '"Look to steer" is the way it moves to begin with');
    t.ok(await p.$eval('input[aria-label="How fast the ring travels"]', e => [e.min, e.max, e.value].join()) === '1,20,8' && /Speed\s*8 of 20/.test(c1), 'its speed is a level from 1 to 20, starting at 8');
    t.ok(await until(async () => /Following the face \d+ times a second, about \d+ ms each time/.test(await b.card()), 5000), 'Settings says how often the face is followed and how long each look takes');
    const fr = await p.evaluate(() => { const f = window.__frames || []; return { n: f.length, dup: f.length - new Set(f).size }; });
    t.ok(fr.n > 10 && fr.dup === 0, `the face model is only given new camera frames, never the same one twice (${fr.n} frames, ${fr.dup} repeats)`);
    t.ok(/Mouth open parks the ring/.test(c1) && !/No gesture is set to Tap/.test(c1), 'it names the gesture that parks the ring, and does not warn while one is set to Tap');

    // ---------- Look to steer: look away and it travels that way; look ahead and it stops (on the Settings page: it works on every screen)
    await b.slider('How fast the ring travels', 20);   // the movement checks use the fastest level, so each one is quick
    await b.face(look(0.6, 0)); await wait(300);
    const r1 = await travel(b, 600);
    t.ok(r1.dx > 40 && Math.abs(r1.dy) < 4, 'looking to your right sends the ring right, and it keeps going (' + JSON.stringify(r1) + ')');
    await b.face(look()); await wait(400);
    t.ok(JSON.stringify(await travel(b, 800)) === '{"dx":0,"dy":0}', 'looking straight ahead again stops it where it is');
    t.ok((await b.ring()).x > W / 2 + 30, 'and it stays there, rather than going back to the middle');
    await b.face(look(-0.6, 0)); await wait(300);
    t.ok((await travel(b, 600)).dx < -40, 'looking left sends it left');
    await b.face(look(0, 0.6)); await wait(300);
    t.ok((await travel(b, 600)).dy > 40, 'looking down sends it down');
    await b.face(look(0, -0.6)); await wait(300);
    t.ok((await travel(b, 600)).dy < -40, 'looking up sends it up');
    await b.face(look(0.1, -0.1)); await wait(400);
    t.ok(JSON.stringify(await travel(b, 700)) === '{"dx":0,"dy":0}', 'a small movement inside the still zone does not move it');
    await b.face(look(-1, 0)); await wait(1800);   // to the left edge first, so neither measurement runs into the edge
    await b.face(look(0.4, 0)); await wait(300);
    const slow = (await travel(b, 600)).dx;
    await b.face(look(1, 0)); await wait(200);
    const fast = (await travel(b, 300)).dx * 2;
    t.ok(slow > 20 && fast > slow * 3, `the further you look, the faster it goes (${slow} then ${fast} pixels in 0.6 s)`);
    await b.face(look(1, 0)); await wait(2500);
    t.ok((await b.ring()).x === W - 1, 'it stops at the edge of the screen');

    // ---------- the speed, from very slow, and the still zone
    await b.face(look(-0.5, 0)); await wait(300);
    const at20 = -(await travel(b, 600)).dx;
    await b.slider('How fast the ring travels', 16); await wait(200);
    const at16 = -(await travel(b, 600)).dx;
    t.ok(at16 > 0 && at16 * 1.6 < at20, `a lower speed level travels slower (${at20} pixels in 0.6 s at 20, ${at16} at 16)`);
    await b.face(look()); await wait(300);
    await b.slider('How fast the ring travels', 1);
    t.ok(/Speed\s*1 of 20, very slow/.test(await b.card()), 'the slowest level says it is very slow');
    await b.face(look(1, 0)); await wait(300);
    const crawl = (await travel(b, 1000)).dx;
    t.ok(crawl > 3 && crawl < 25, `at level 1, even looking a long way, it creeps (${crawl} pixels in a second)`);
    await b.face(look(-0.5, 0)); await wait(300);
    const crawlHalf = -(await travel(b, 1000)).dx;
    t.ok(crawlHalf >= 0 && crawlHalf < 6, `and looking half as far it barely moves (${crawlHalf} pixels in a second), for very fine aiming`);
    await b.slider('How fast the ring travels', 20);
    await b.slider('How far you can look away before the ring moves', 50);
    await b.face(look(-0.4, 0)); await wait(400);
    t.ok((await travel(b, 600)).dx === 0, 'with a bigger still zone, the same look leaves it where it is');
    await b.slider('How far you can look away before the ring moves', 20);
    t.ok((await travel(b, 600)).dx < -10, 'and with the still zone back to 20% it moves again');
    t.ok(await p.evaluate(() => [localStorage.getItem('vheadspeed'), localStorage.getItem('vheadstill')].join()) === '20,20', 'the settings are kept on this device');

    // ---------- tilting the head, sitting nearer or further, and opening the mouth do not move it
    await b.face(look()); await wait(500);
    await b.face(look(0, 0, { roll: 25 })); await wait(400);
    t.ok(JSON.stringify(await travel(b, 700)) === '{"dx":0,"dy":0}', 'tilting the head sideways does not move it');
    await b.face(look(0, 0, { size: 0.6 })); await wait(400);
    t.ok(JSON.stringify(await travel(b, 700)) === '{"dx":0,"dy":0}', 'nor does sitting further from the camera');
    await b.face(look(0, 0, { jaw: 0.4 })); await wait(400);   // under the park gesture's level: the mouth moving a little, as in talking
    t.ok(JSON.stringify(await travel(b, 700)) === '{"dx":0,"dy":0}', 'nor does opening the mouth');
    await b.face(look());

    // ---------- Follows your head
    await b.seg('How it moves', 1);
    t.ok(await until(async () => /The ring goes to where your head points/.test(await b.card()), 3000), 'the other way, "Follows your head", can be chosen and is explained');
    t.ok(await b.solid() && await b.settle(W / 2, H / 2), 'it learns the middle again and starts from there');
    await b.face(look(0.5, 0));
    t.ok(await b.settle(W * 3 / 4, H / 2), 'turning half way to your right puts the ring three quarters of the way across (' + JSON.stringify(await b.ring()) + ')');
    await b.face(look(0, -0.5));
    t.ok(await b.settle(W / 2, H / 4), 'looking up puts it near the top');
    await b.face(look(0, 0, { roll: 25 }));
    t.ok(await b.settle(W / 2, H / 2), 'and back to the middle with the head ahead, even tilted');
    await b.face(look(0.5, 0, { size: 0.6 }));
    t.ok(await b.settle(W * 3 / 4, H / 2), 'sitting further away, the same turn goes as far');
    await b.slider('How far the ring moves for a head movement', 200);
    await b.face(look(0.25, 0));
    t.ok(await b.settle(W * 3 / 4, H / 2), 'at 200% half the turn goes as far');
    await b.slider('How far the ring moves for a head movement', 100);
    await b.face(look());

    // ---------- the warning when nothing presses
    await b.pick('Blink (both eyes)', 'none'); await wait(300); await b.pick('Eyebrows up', 'none'); await wait(300);
    t.ok(/No gesture is set to Tap/.test(await b.card()), 'if no gesture is set to Tap, Settings says the ring cannot press anything');
    await b.pick('Blink (both eyes)', 'tap'); await wait(300); await b.pick('Eyebrows up', 'tap'); await wait(300);
    t.ok(!/No gesture is set to Tap/.test(await b.card()), 'and stops saying so once one is');

    // ---------- pressing anywhere in the app: a tab, and a text box
    const photos = await b.centre('.tabs button[aria-label="Photos"]');
    await b.solid();
    await b.face(b.aim(photos));
    t.ok(await until(async () => (await b.hot()) === 'photos', 5000), 'outside the boards too, the ring outlines what is under it (the Photos tab)');
    await wait(300);
    await b.hold('blink', b.aim(photos));
    t.ok(await until(() => p.evaluate(() => location.pathname === '/photos'), 3000), 'and a blink (set to Tap) presses it: the Photos tab opens');
    await p.click('.tabs button[aria-label="Settings"]'); await wait(400);
    await p.evaluate(() => [...document.querySelectorAll('.view .seg button')].find(b => /Account/.test(b.textContent)).click());
    await p.waitForSelector('.view input[name="name"]'); await wait(500);   // the Account section
    const nameBox = await b.centre('.view input[name="name"]');
    await b.face(b.aim(nameBox));
    await until(async () => b.near(nameBox.x, nameBox.y, 8), 5000); await wait(300);
    await b.hold('brow', b.aim(nameBox));
    t.ok(await p.evaluate(() => document.activeElement && document.activeElement.name === 'name'), 'a Tap on a text box puts the cursor in it, so the keyboard (or a Delete gesture) works there');
    await p.evaluate(() => document.activeElement.blur());
    t.ok(p.errs.length === 0, 'no page errors in Settings ' + p.errs.join(' | '));
    await p.ctx.close();

    // ================= the word game board: pressing, parking, the face going away =================
    const g = await page(browser, S, users.sam, { path: '/play/game/' + game.id, gestures: { on: true, map: MAP }, head: { point: 'on', mode: 'follow' } });
    const q = g.p;
    await q.waitForSelector('.gk .tk-key');
    await g.face(look());
    t.ok(await until(async () => !!(await g.ring()), 25000) && await g.solid(), 'with the camera and head pointer on, the ring is there as soon as the board opens (no setting on the board)');
    t.ok(/Gestures ready/.test(await g.chip()), 'the board\'s own note says the gestures are ready');
    await g.log();
    // the bug: after the first press, nothing more happened. Five presses in a row, two gestures, from a face that does not rest at zero
    let ok5 = true;
    for (const [i, ch] of [...'crane'].entries()) {
      const pt = await g.keyAt('.gk', ch);
      await g.face(g.aim(pt));
      ok5 = (await until(async () => (await g.hot()) === ch && await g.near(pt.x, pt.y, 6), 15000)) && ok5;
      await wait(300);
      await g.hold(i % 2 ? 'blink' : 'brow', g.aim(pt));
    }
    t.ok(ok5 && JSON.stringify(await g.pressedKeys()) === '["c","r","a","n","e"]', 'five presses in a row each work, with eyebrows and a blink that do not rest at zero: ' + JSON.stringify(await g.pressedKeys()));
    t.ok(await q.evaluate(() => [...document.querySelectorAll('.gk-tile.typing, .gk-row .gk-tile')].map(e => e.textContent).join('').toLowerCase().includes('crane')), 'and the word is typed on the board');
    await g.log(); await wait(1000);
    t.ok((await g.pressedKeys()).length === 0, 'resting on a key does not press it');
    const menuBtn = await g.centre('.gk .tk-top .tk-btn');
    await g.face(g.aim(menuBtn));
    t.ok(await until(async () => (await g.hot()) === 'menu', 4000), 'the ring marks the board\'s Menu button too');
    t.ok(await q.evaluate(() => !!document.querySelector('.hp-hot') && getComputedStyle(document.querySelector('.hp-hot')).outlineStyle === 'solid'), 'what is under the ring has a thick outline, not only a colour');
    await wait(300);
    await g.hold('blink', g.aim(menuBtn));
    t.ok(await until(() => q.evaluate(() => !!document.querySelector('.gk .tk-menu')), 3000), 'and a blink there opens the menu');
    const m0 = await q.$eval('.gk .tk-menu', e => e.innerText);
    t.ok(/Face gestures and head pointer/.test(m0) && /Hold a gesture for/.test(m0) && /Tracking speed/.test(m0), 'the board\'s menu has the gesture quick controls, now including the per-gesture mapping and hold duration');
    const back = await g.centre('.gk .tk-menu .btn.primary');
    await g.face(g.aim(back));
    await until(async () => (await g.hot()) === 'back to the board', 4000); await wait(300);
    await g.hold('blink', g.aim(back));
    t.ok(await until(() => q.evaluate(() => !document.querySelector('.gk .tk-menu')), 3000), 'a blink on "Back to the board" goes back');

    // ---------- parking
    await g.face(look()); await wait(500);
    await g.hold('jaw', look());
    t.ok(await until(async () => /parked/.test((await g.ring() || {}).cls || ''), 2000), 'an open mouth (set to park) parks the ring: it shows a pause sign');
    t.ok(await until(async () => /pointer parked/.test(await g.chip()), 2500), 'and the board says so in words: "' + await g.chip() + '"');
    const parkedAt = await g.ring();
    await g.face(look(0.4, 0.3)); await wait(700);
    t.ok(await g.near(parkedAt.x, parkedAt.y, 2) && (await g.hot()) === null, 'parked, turning the head does not move it, and nothing is outlined');
    await q.evaluate(() => { window.__any = 0; document.addEventListener('click', () => window.__any++, true); });
    await g.face(look(0.4, 0.3, { blink: 1 })); await wait(900);
    const whyChip = await g.chip();
    await g.face(look(0.4, 0.3)); await wait(600);
    t.ok((await q.evaluate(() => window.__any)) === 0 && /Pointer parked, so nothing is pressed/.test(whyChip), 'a blink presses nothing, and the board says why: "' + whyChip + '"');
    await g.face(look()); await wait(300);
    await g.hold('jaw', look());
    t.ok(await until(async () => { const r = await g.ring(); return r && !/parked/.test(r.cls); }, 2000), 'the same gesture again lets it move');
    await g.face(look(0.5, 0));
    t.ok(await g.settle(W * 3 / 4, H / 2), 'and it follows the head again');
    await g.face(look());

    // ---------- the face goes away, and comes back
    await g.face(null);
    t.ok(await until(async () => /lost/.test((await g.ring() || {}).cls || '') && (await g.hot()) === null, 4000), 'when the face is not seen the ring fades and nothing is marked, so nothing can be pressed');
    await wait(4300);
    await g.face(look(-0.5, 0));   // back after a few seconds, now sitting differently
    t.ok(await until(async () => /wait/.test((await g.ring() || {}).cls || ''), 3000) && await g.solid() && await g.settle(W / 2, H / 2), 'back after a while, it learns the middle again from the new resting place');
    await g.face(look());

    // ---------- a slow device: the model is given every second frame, and the ring still moves
    await q.evaluate(() => { window.__slow = 22; });
    await g.face(look(0, 0));   // the middle is now the new resting place (half a turn to the left), so this is half a turn to the right of it
    t.ok(await g.settle(W * 3 / 4, H / 2, 8000), 'when the face model is slow (every second picture is looked at), the ring still follows');
    await q.evaluate(() => { window.__slow = 0; });
    await g.face(look());

    // ---------- scanning: the scan drives the board, so the ring is hidden
    await q.evaluate(() => { const s = JSON.parse(localStorage.getItem('vgamekeys') || '{}'); s.mode = 'scan'; localStorage.setItem('vgamekeys', JSON.stringify(s)); });
    await q.reload(); await q.waitForSelector('.gk .tk-key'); await g.face(look());
    await until(async () => !!(await g.ring()), 25000);
    t.ok(await until(async () => { const r = await g.ring(); return !r || r.hidden; }, 6000), 'a board that scans by itself does not show the ring');
    await q.evaluate(() => { const s = JSON.parse(localStorage.getItem('vgamekeys') || '{}'); s.mode = 'grid'; localStorage.setItem('vgamekeys', JSON.stringify(s)); });

    // ---------- the camera off, from the board's menu
    await q.reload(); await q.waitForSelector('.gk .tk-key'); await g.face(look());
    await until(async () => !!(await g.ring()), 25000);
    await q.click('.gk >> text=Menu'); await q.waitForSelector('.gk .tk-menu');
    await q.locator('.gk .tk-menu .tk-set', { hasText: 'Camera on this device' }).locator('.seg button').nth(1).click();
    t.ok(await until(async () => (await g.ring()) === null, 3000), 'switching the camera off (here from the board\'s menu) takes the ring away too');
    t.ok(await q.evaluate(() => localStorage.getItem('vheadpoint')) === 'on' && await q.evaluate(() => JSON.parse(localStorage.getItem('vgestures')).on) === false, 'the head pointer stays chosen for when the camera is on again; the camera choice is off');
    t.ok(q.errs.length === 0, 'no page errors on the board ' + q.errs.join(' | '));
    await q.ctx.close();

    // ================= the Talk board: keys are spelled, and a red button is never marked =================
    const board = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    const k = await page(browser, S, users.sam, { path: '/talk/' + board.id, gestures: { on: true, map: MAP }, head: { point: 'on', mode: 'follow' } });
    await k.p.waitForSelector('.tk .tk-key');
    await k.face(look());
    t.ok(await until(async () => !!(await k.ring()), 25000) && await k.solid(), 'on the Talk board the ring is there too');
    for (const [i, ch] of [...'hi'].entries()) {
      const pt = await k.keyAt('.tk', ch);
      await k.face(k.aim(pt));
      await until(async () => (await k.hot()) === ch && await k.near(pt.x, pt.y, 6), 15000); await wait(300);
      await k.hold(i ? 'blink' : 'brow', k.aim(pt));
    }
    t.ok(await until(() => k.p.evaluate(() => /\bhi\b/i.test((document.querySelector('.tk-sentence, .tk-draft, .tk-line') || document.body).innerText)), 4000), 'two gestures in a row spell "hi" on the Talk board');
    await k.p.click('.tk >> text=Menu'); await k.p.waitForSelector('.tk .tk-menu');
    const del = await k.p.evaluate(() => { const e = document.querySelector('.tk-menu .btn.danger'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await wait(300);
    await k.face(k.aim(del)); await wait(1200);
    t.ok(await k.hot() === null, 'the ring does not mark the red "Delete this board" button, so a blink cannot start deleting the board');
    t.ok(k.p.errs.length === 0, 'no page errors on the Talk board ' + k.p.errs.join(' | '));
    await k.p.ctx.close();

    // ================= WebKit (the engine behind iPad Safari) =================
    // WebKit has no fake camera, so a moving canvas stands in for it (canvas.captureStream gives a real video stream with new frames).
    const wk = await launch('webkit');
    try {
      const ctx = await wk.newContext({ viewport: { width: W, height: H } });
      await ctx.addCookies([{ name: 'vs', value: users.sam.cookie.slice(3), url: S.base }]);
      await ctx.addInitScript(([map]) => {
        window.__face = null;
        if (!sessionStorage.getItem('__w')) { sessionStorage.setItem('__w', 1); localStorage.setItem('vgestures', JSON.stringify({ on: true, map })); localStorage.setItem('vheadpoint', 'on'); localStorage.setItem('vheadmode', 'steer'); localStorage.setItem('vheadspeed', '20'); }
        Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
          const c = document.createElement('canvas'); c.width = 640; c.height = 480;
          const g2 = c.getContext('2d'); let n = 0;
          setInterval(() => { g2.fillStyle = `hsl(${(n++ * 7) % 360},50%,50%)`; g2.fillRect(0, 0, 640, 480); }, 33);
          return c.captureStream(30);
        } });
      }, [MAP]);
      await ctx.route('**/vendor/mediapipe/vision_bundle.mjs', r => r.fulfill({ contentType: 'text/javascript', body: FACE_STUB }));
      const w = await ctx.newPage(); const werrs = [];
      w.on('pageerror', e => werrs.push(e.message));
      await w.goto(S.base + '/play/game/' + game.id); await w.waitForSelector('.gk .tk-key');
      await w.evaluate(f => { window.__face = f; }, look());
      t.ok(await w.evaluate(() => 'requestVideoFrameCallback' in HTMLVideoElement.prototype), 'WebKit has requestVideoFrameCallback, so each camera frame is looked at once');
      const wring = () => w.evaluate(() => { const e = document.querySelector('.hp-cursor'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), cls: e.className }; });
      t.ok(await until(async () => { const r = await wring(); return !!r && !/wait/.test(r.cls); }, 25000), 'in WebKit the camera starts with the app, and the ring appears and learns the middle');
      await wait(1000);
      const wf = await w.evaluate(() => { const f = window.__frames || []; return { n: f.length, dup: f.length - new Set(f).size }; });
      t.ok(wf.n > 10 && wf.dup === 0, `and the model is only given new frames there too (${wf.n} frames, ${wf.dup} repeats)`);
      await w.evaluate(f => { window.__face = f; }, look(0.6, 0)); await wait(300);
      const a = await wring(); await wait(600); const c = await wring();
      t.ok(c.x - a.x > 40, `looking right steers it right in WebKit (${c.x - a.x} pixels in 0.6 s)`);
      await w.evaluate(f => { window.__face = f; }, look()); await wait(500);
      const d = await wring(); await wait(600); const e = await wring();
      t.ok(d.x === e.x, 'and looking ahead stops it');
      await w.evaluate(() => { window.__pressed = []; document.addEventListener('click', e => { const k2 = e.target.closest && e.target.closest('.gk .tk-key'); if (k2) window.__pressed.push(k2.textContent.trim().toLowerCase()); }, true); localStorage.setItem('vheadmode', 'follow'); });
      for (const ch of ['k', 'o']) {
        const kk = await w.evaluate(ch => { const k2 = [...document.querySelectorAll('.gk .tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === ch), r = k2.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, ch);
        const aimW = extra => look((kk.x - W / 2) / (W / 2), (kk.y - H / 2) / (H / 2), extra);
        await w.evaluate(f => { window.__face = f; }, aimW());
        await until(() => w.evaluate(ch => { const el = document.querySelector('.hp-hot'); return !!el && el.textContent.trim().toLowerCase() === ch; }, ch), 6000); await wait(300);
        await w.evaluate(f => { window.__face = f; }, aimW({ blink: 1 })); await wait(900);
        await w.evaluate(f => { window.__face = f; }, aimW()); await wait(600);
      }
      t.ok(JSON.stringify(await w.evaluate(() => window.__pressed)) === '["k","o"]', 'and two blinks in a row press two keys, in WebKit: ' + JSON.stringify(await w.evaluate(() => window.__pressed)));
      t.ok(werrs.length === 0, 'no page errors in WebKit ' + werrs.join(' | '));
      await ctx.close();
    } finally { await wk.close(); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
