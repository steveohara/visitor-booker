'use strict';
// The head pointer: a ring moved by the head, in place of the iPad's own Head Tracking (which would take the front camera).
// The face model is replaced by a stand-in (FACE_STUB in helpers.js, routed over the vendored module) that returns landmarks for a made-up head,
// so the movement is exact and repeatable, and nothing needs the real model files or a real face. Chrome's fake camera supplies the video.
// The landmark numbers used (nose tip 1, the sides of the face 234 and 454) were checked once against the real model on a still portrait.
// What this cannot say is how well the real model's landmarks behave while a real head moves, on a real iPad.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until, FACE_STUB } = require('./helpers');

const W = 1180, H = 820;
const U0 = 0.02, V0 = 0.15;          // where the made-up nose sits at rest (not quite central, as in real life)
const RU = 0.12, RV = 0.10;          // a full turn / nod in the page's terms (HEAD_REACH)
// a face looking a share (ox, oy) of a full turn: ox > 0 is to the person's right, oy > 0 is down
const look = (ox = 0, oy = 0, extra = {}) => ({ u: U0 - ox * RU, v: V0 + oy * RV, ...extra });

async function openBoard(browser, S, user, tab) {
  const p = await openAs(browser, S, user, { viewport: { width: W, height: H }, scale: 1 });
  await p.ctx.route('**/vendor/mediapipe/vision_bundle.mjs', r => r.fulfill({ contentType: 'text/javascript', body: FACE_STUB }));
  await p.evaluate(() => { window.__face = null; });
  if (tab === 'talk') {
    await p.click('.tabs button[aria-label="Talk"]'); await wait(900);
    await p.evaluate(() => document.querySelector('.wg-card').click());
    await p.waitForSelector('.tk .tk-key');
  } else {
    await p.click('.tabs button[aria-label="Play"]'); await wait(900);
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    await p.evaluate(() => document.querySelector('.wg-card').click());
    await p.waitForSelector('.gk .tk-key');
  }
  const root = tab === 'talk' ? '.tk' : '.gk';
  const x = {
    p, root,
    face: f => p.evaluate(f => { window.__face = f; }, f),
    ring: () => p.evaluate(() => { const e = document.querySelector('.hp-cursor'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), cls: e.className, hidden: e.hidden }; }),
    hot: () => p.evaluate(() => { const e = document.querySelector('.hp-hot'); return e ? e.textContent.trim().toLowerCase() : null; }),
    menuText: () => p.$eval(root + ' .tk-menu', e => e.innerText).catch(() => ''),
    seg: (label, i) => p.evaluate(([root, label, i]) => [...document.querySelectorAll(root + ' .tk-menu .tk-set')].find(r => r.querySelector('label').textContent === label).querySelectorAll('.seg button')[i].click(), [root, label, i]),
    pressed: (label, i) => p.evaluate(([root, label]) => { const r = [...document.querySelectorAll(root + ' .tk-menu .tk-set')].find(r => r.querySelector('label').textContent === label); return r ? [...r.querySelectorAll('.seg button')].map(b => b.getAttribute('aria-pressed')) : null; }, [root, label, i]),
    slider: (aria, v) => p.evaluate(([aria, v]) => { const e = document.querySelector(`input[aria-label="${aria}"]`); e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }, [aria, v]),
    toMenu: async () => { await p.click(root + ' >> text=Menu'); await p.waitForSelector(root + ' .tk-menu'); },
    fromMenu: async () => { await p.click(root + ' .tk-menu >> text=Back to the board'); await wait(300); },
    solid: () => until(async () => { const r = await x.ring(); return !!r && !/wait/.test(r.cls); }, 6000),
    near: async (tx, ty, tol = 16) => { const r = await x.ring(); return !!r && Math.abs(r.x - tx) <= tol && Math.abs(r.y - ty) <= tol; },
    settle: (tx, ty, ms = 4000) => until(() => x.near(tx, ty), ms),
    // the centre of an element, and the face that points there in "Follows your head" at 100%
    centre: sel => p.evaluate(sel => { const e = typeof sel === 'string' ? document.querySelector(sel) : null; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel),
    aim: (pt, extra) => look((pt.x - W / 2) / (W / 2), (pt.y - H / 2) / (H / 2), extra),
    blink: async pt => { await x.face(x.aim(pt, { blink: 1 })); await wait(900); await x.face(x.aim(pt)); await wait(500); },
    // hold a gesture (blink, brow or jaw) for long enough, then relax, without moving the head
    hold: async (g, f) => { await x.face({ ...f, [g]: 1 }); await wait(900); await x.face(f); await wait(500); },
    chip: () => p.$$eval(root + ' .tk-chips .tk-chip', e => e.map(x => x.textContent.trim()).join(' | ')).catch(() => ''),
    pick: (label, v) => p.selectOption(`${root} .tk-menu select[aria-label="${label} does"]`, v),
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
    await call(S, '/api/game/create', { invited: [], minutes: 30 }, asUser(users.sam));
    const b = await openBoard(browser, S, users.sam, 'game');
    const { p } = b;

    // ---------- off by default; the menu explains it
    t.ok(await b.ring() === null, 'there is no ring until the head pointer is turned on');
    await b.toMenu();
    const m0 = await b.menuText();
    t.ok(/Head pointer/.test(m0) && /in place of the iPad’s own Head Tracking/.test(m0) && /only one thing can use the camera/.test(m0), 'the menu offers a head pointer, in place of the iPad\'s own Head Tracking, and says to turn that off');
    t.ok(!/How it moves/.test(m0), 'its settings are only shown once it is on');

    // ---------- turning it on starts the camera, learns the middle, and shows the ring there
    await b.face(look());
    await b.seg('Head pointer', 0);
    t.ok(await until(async () => (await p.evaluate(() => !!document.querySelector('video.tk-cam'))) && !!(await b.ring()), 25000), 'turning the head pointer on also turns the camera on, and a ring appears');
    t.ok(await b.solid(), 'the ring is dashed while it learns where the middle is, then solid');
    t.ok(await b.near(W / 2, H / 2), 'it starts in the middle of the screen, wherever the head happened to be (' + JSON.stringify(await b.ring()) + ')');
    t.ok(await p.evaluate(() => localStorage.getItem('vheadpoint')) === 'on', 'the choice is kept on this device');
    t.ok(await p.evaluate(() => getComputedStyle(document.querySelector('.hp-cursor')).pointerEvents) === 'none', 'the ring never gets in the way of a tap or a click');
    const m1 = await b.menuText();
    t.ok(/How it moves/.test(m1) && /Speed/.test(m1) && /Still zone/.test(m1) && /Set the middle now/.test(m1), 'once on, the menu has how it moves, speed, the still zone and the middle');
    t.ok(JSON.stringify(await b.pressed('How it moves')) === '["true","false"]', '"Look to steer" is the way it moves to begin with');
    t.ok(await p.$eval('input[aria-label="How fast the ring travels"]', e => [e.min, e.max, e.value].join()) === '1,20,8' && /Speed\s*8 of 20/.test(await b.menuText()), 'its speed is a level from 1 to 20, starting at 8');
    await b.slider('How fast the ring travels', 20);   // the movement checks below use the fastest level, so each one is quick
    t.ok(await until(async () => /Following the face \d+ times a second, about \d+ ms each time/.test(await b.menuText()), 5000), 'the menu says how often the face is followed and how long each look takes');

    // ---------- the model is only given new camera frames
    const fr = await p.evaluate(() => { const f = window.__frames || []; return { n: f.length, dup: f.length - new Set(f).size }; });
    t.ok(fr.n > 10 && fr.dup === 0, `the face model is only given new camera frames, never the same one twice (${fr.n} frames, ${fr.dup} repeats)`);

    // ---------- Look to steer: look away and it travels that way; look ahead and it stops
    await b.face(look(0.6, 0)); await wait(300);
    const r1 = await travel(b, 600);
    t.ok(r1.dx > 40 && Math.abs(r1.dy) < 4, 'looking to your right sends the ring right, and it keeps going (' + JSON.stringify(r1) + ')');
    await b.face(look()); await wait(400);
    const r2 = await travel(b, 800);
    t.ok(r2.dx === 0 && r2.dy === 0, 'looking straight ahead again stops it where it is (' + JSON.stringify(r2) + ')');
    t.ok((await b.ring()).x > W / 2 + 30, 'and it stays there, rather than going back to the middle');
    await b.face(look(-0.6, 0)); await wait(300);
    t.ok((await travel(b, 600)).dx < -40, 'looking left sends it left');
    await b.face(look(0, 0.6)); await wait(300);
    t.ok((await travel(b, 600)).dy > 40, 'looking down sends it down');
    await b.face(look(0, -0.6)); await wait(300);
    t.ok((await travel(b, 600)).dy < -40, 'looking up sends it up');
    await b.face(look(0.5, 0.5)); await wait(300);
    const r3 = await travel(b, 600);
    t.ok(r3.dx > 20 && r3.dy > 20, 'looking down and to the right sends it that way (' + JSON.stringify(r3) + ')');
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

    // ---------- the settings change it
    await b.face(look(-0.5, 0)); await wait(300);
    const at20 = -(await travel(b, 600)).dx;
    await b.slider('How fast the ring travels', 16);
    await wait(200);
    const at16 = -(await travel(b, 600)).dx;
    t.ok(at16 > 0 && at16 * 1.6 < at20, `a lower speed level travels slower (${at20} pixels in 0.6 s at 20, ${at16} at 16)`);
    await b.face(look()); await wait(300);
    await b.slider('How fast the ring travels', 1);
    t.ok(/Speed\s*1 of 20, very slow/.test(await b.menuText()), 'the slowest level says it is very slow');
    await b.face(look(1, 0)); await wait(300);
    const crawl = (await travel(b, 1000)).dx;
    t.ok(crawl > 3 && crawl < 25, `at level 1, even looking a long way, it creeps (${crawl} pixels in a second)`);
    await b.face(look(-0.5, 0)); await wait(300);
    const crawlHalf = -(await travel(b, 1000)).dx;
    t.ok(crawlHalf >= 0 && crawlHalf < 6, `and looking half as far it barely moves (${crawlHalf} pixels in a second), for very fine aiming`);
    await b.slider('How fast the ring travels', 20);
    await b.face(look(-0.5, 0)); await wait(300);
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
    await b.face(look(0, 0, { jaw: 1 })); await wait(400);
    t.ok(JSON.stringify(await travel(b, 700)) === '{"dx":0,"dy":0}', 'nor does opening the mouth wide (which is a gesture of its own)');
    await b.face(look());

    // ---------- Follows your head: the ring goes where the head points
    await b.seg('How it moves', 1);
    t.ok(await until(async () => /The ring goes to where your head points/.test(await b.menuText()), 3000), 'the other way, "Follows your head", can be chosen and is explained');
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

    // ---------- pressing: whatever is under the ring, anywhere on the page, with the gesture set to Select
    await b.fromMenu();
    await p.evaluate(() => { window.__pressed = []; window.__keyLog ||= (document.addEventListener('click', e => { const k = e.target.closest && e.target.closest('.gk .tk-key'); if (k) window.__pressed.push(k.textContent.trim().toLowerCase()); }, true), 1); });
    const kKey = await p.evaluate(() => { const k = [...document.querySelectorAll('.gk .tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === 'k'), r = k.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await b.face(b.aim(kKey));
    t.ok(await until(async () => (await b.hot()) === 'k', 4000), 'the key under the ring is marked (' + (await b.hot()) + ')');
    t.ok(await p.evaluate(() => getComputedStyle(document.querySelector('.hp-hot')).outlineStyle) === 'solid', 'with a thick outline, not only a colour');
    await wait(800);
    t.ok((await p.evaluate(() => window.__pressed.length)) === 0, 'resting on a key does not press it');
    await b.blink(kKey);
    t.ok(JSON.stringify(await p.evaluate(() => window.__pressed)) === '["k"]', 'a held blink (set to Select) presses the key under the ring');
    await b.blink(kKey);
    t.ok((await p.evaluate(() => window.__pressed.length)) === 2, 'and presses again after the face has relaxed');
    const menuBtn = await b.centre('.gk .tk-top .tk-btn');
    const menuName = await p.evaluate(() => document.querySelector('.gk .tk-top .tk-btn').textContent.trim().toLowerCase());
    await b.face(b.aim(menuBtn));
    t.ok(await until(async () => (await b.hot()) === menuName, 4000), `it is not only keys: the ring marks the board's ${menuName} button too`);
    await b.blink(menuBtn);
    t.ok(await until(() => p.evaluate(() => !!document.querySelector('.gk .tk-menu')), 3000), 'and a blink there opens the menu');
    const segBtn = await p.evaluate(() => { const r = [...document.querySelectorAll('.gk .tk-menu .tk-set')].find(r => r.querySelector('label').textContent === 'How it moves').querySelectorAll('.seg button')[0]; r.scrollIntoView({ block: 'center' }); const q = r.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; });
    await b.face(b.aim(segBtn));
    const segHot = await until(async () => /look to steer/.test((await b.hot()) || ''), 4000);
    await p.evaluate(() => { window.__clicks = []; document.addEventListener('click', e => window.__clicks.push((e.target.closest('button') || e.target).textContent.trim().slice(0, 30)), true); });
    await b.blink(segBtn);
    const segOk = segHot && await until(async () => JSON.stringify(await b.pressed('How it moves')) === '["true","false"]', 3000);
    const segDiag = segOk ? '' : JSON.stringify({ segHot, segBtn, ring: await b.ring(), hot: await b.hot(), clicks: await p.evaluate(() => window.__clicks), pressed: await b.pressed('How it moves'), stat: await p.evaluate(() => (document.querySelector('.hp-stat') || {}).textContent), chip: await p.evaluate(() => [...document.querySelectorAll('.gk .tk-chip')].map(e => e.textContent).join('|')) });
    t.ok(segOk, 'in the menu, the ring can change a setting (it switched back to "Look to steer") ' + segDiag);
    const back = await b.centre('.gk .tk-menu .btn.primary');
    await b.face(look());
    // steer to the Back button: look toward it until the ring is on it, then look ahead (it stops there) and blink
    const steerTo = async pt => {
      for (let i = 0; i < 80; i++) {
        const r = await b.ring(), dx = pt.x - r.x, dy = pt.y - r.y, d = Math.hypot(dx, dy);
        if (d < 12) break;
        const s = d > 150 ? 0.9 : d > 40 ? 0.55 : 0.35;
        await b.face(look(dx / d * s, dy / d * s)); await wait(100);
      }
      await b.face(look()); await wait(500);
    };
    await steerTo(back);
    t.ok(await until(async () => (await b.hot()) === 'back to the board', 2000), 'looking toward a button steers the ring onto it, and looking ahead leaves it there (' + (await b.hot()) + ')');
    await b.face(look(0, 0, { blink: 1 })); await wait(900); await b.face(look()); await wait(400);
    t.ok(await until(() => p.evaluate(() => !document.querySelector('.gk .tk-menu')), 3000), 'a blink presses it, and the board is back');

    // ---------- parking: a gesture keeps the ring still while the head moves freely
    await b.toMenu();
    t.ok(/To park the ring/.test(await b.menuText()), 'the menu says how to park the ring when no gesture does that yet');
    t.ok(await p.evaluate(() => [...document.querySelector('.gk .tk-menu select[aria-label="Mouth open does"]').options].some(o => o.value === 'park' && /Park or move the head pointer/.test(o.textContent))), 'each gesture can be set to "Park or move the head pointer"');
    await b.pick('Mouth open', 'park');
    await b.seg('Head pointer', 1); await wait(300); await b.seg('Head pointer', 0);
    await until(async () => !!(await b.ring()), 25000); await b.solid();
    t.ok(/Mouth open parks the ring/.test(await b.menuText()), 'and once one does, the menu names it');
    await b.fromMenu();
    await b.face(look()); await wait(400);
    await b.hold('jaw', look());
    t.ok(await until(async () => /parked/.test((await b.ring() || {}).cls || ''), 2000), 'an open mouth (set to park) parks the ring: it shows a pause sign');
    t.ok(await until(async () => /pointer parked/.test(await b.chip()), 2000), 'and the board says so in words: "' + await b.chip() + '"');
    const parkedAt = await b.ring();
    await b.face(look(0.8, 0.6)); await wait(300);
    t.ok(JSON.stringify(await travel(b, 800)) === '{"dx":0,"dy":0}' && (await b.hot()) === null, 'parked, looking away does not move it, and nothing is outlined');
    await p.evaluate(() => { window.__pressed = []; window.__any = 0; document.addEventListener('click', () => window.__any++, true); });
    await b.face(look(0.8, 0.6, { blink: 1 })); await wait(900);
    const whyChip = await b.chip();
    await b.face(look(0.8, 0.6)); await wait(500);
    t.ok((await p.evaluate(() => window.__any)) === 0, 'and a blink presses nothing');
    t.ok(/Pointer parked, so nothing is pressed/.test(whyChip), 'the board says why nothing was pressed: "' + whyChip + '"');
    await b.face(look()); await wait(300);
    await b.hold('jaw', look());
    t.ok(await until(async () => { const r = await b.ring(); return r && !/parked/.test(r.cls); }, 2000), 'the same gesture again lets it move');
    const unparked = await b.ring();
    t.ok(Math.abs(unparked.x - parkedAt.x) < 3 && Math.abs(unparked.y - parkedAt.y) < 3, 'from where it was parked');
    await b.face(look(0.6, 0)); await wait(300);
    t.ok((await travel(b, 600)).dx > 40, 'and looking away moves it again');
    await b.face(look()); await wait(300);

    // ---------- Tap: a click on whatever the ring is over
    await b.toMenu();
    t.ok(await p.evaluate(() => [...document.querySelector('.gk .tk-menu select[aria-label="Eyebrows up does"]').options].some(o => o.value === 'tap' && /Tap \(click whatever the pointer is over\)/.test(o.textContent))), 'each gesture can be set to "Tap"');
    await b.pick('Eyebrows up', 'tap');
    await b.pick('Blink (both eyes)', 'none');
    await b.seg('Head pointer', 1); await wait(300); await b.seg('Head pointer', 0);
    await until(async () => !!(await b.ring()), 25000); await b.solid();
    t.ok(!/No gesture is set to Tap or Select/.test(await b.menuText()), 'with Tap chosen (and nothing on Select) the menu does not warn that nothing can press');
    await b.seg('How it moves', 1); await b.solid();
    await b.fromMenu();
    await p.evaluate(() => { window.__pressed = []; window.__keyLog ||= (document.addEventListener('click', e => { const k = e.target.closest && e.target.closest('.gk .tk-key'); if (k) window.__pressed.push(k.textContent.trim().toLowerCase()); }, true), 1); });
    const tKey = await p.evaluate(() => { const k = [...document.querySelectorAll('.gk .tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === 't'), r = k.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await b.face(b.aim(tKey));
    t.ok(await until(async () => (await b.hot()) === 't' && await b.near(tKey.x, tKey.y, 6), 15000), 'the ring settles on T (it may be slow on a busy computer)');   // on it, not passing over it
    await wait(300);
    await b.hold('brow', b.aim(tKey));
    t.ok(JSON.stringify(await p.evaluate(() => window.__pressed)) === '["t"]', 'raised eyebrows (set to Tap) click the key under the ring ' + JSON.stringify({ pressed: await p.evaluate(() => window.__pressed), hot: await b.hot(), ring: await b.ring(), tKey, chip: await b.chip() }));
    const mb = await b.centre('.gk .tk-top .tk-btn');
    await b.face(b.aim(mb));
    await until(async () => (await b.hot()) === 'menu', 4000);
    await b.hold('brow', b.aim(mb));
    t.ok(await until(() => p.evaluate(() => !!document.querySelector('.gk .tk-menu')), 3000), 'and click any button, here Menu');
    await b.pick('Blink (both eyes)', 'select');
    await b.seg('How it moves', 0); await b.solid();
    await b.fromMenu();
    await b.face(look()); await wait(300);

    // ---------- the face goes away, and comes back
    await b.face(null);
    t.ok(await until(async () => /lost/.test((await b.ring() || {}).cls || '') && (await b.hot()) === null, 4000), 'when the face is not seen the ring fades and nothing is marked, so nothing can be pressed');
    const before = await b.ring();
    await wait(4300);
    await b.face(look(-0.5, 0));   // back after a few seconds, now sitting differently
    t.ok(await until(async () => /wait/.test((await b.ring() || {}).cls || ''), 3000) && await b.solid(), 'back after a while, it learns the middle again');
    t.ok(JSON.stringify(await travel(b, 600)) === '{"dx":0,"dy":0}' && Math.abs((await b.ring()).x - before.x) < 3, 'from the new resting place, which does not move the ring');
    await b.face(look());

    // ---------- the menu warns when nothing is set to Select
    await b.toMenu();
    await b.pick('Blink (both eyes)', 'none'); await b.pick('Eyebrows up', 'none');
    await b.seg('Head pointer', 1); await wait(300); await b.seg('Head pointer', 0);
    t.ok(await until(async () => /No gesture is set to Tap or Select/.test(await b.menuText()), 25000), 'if no gesture is set to Tap or Select, the menu says the ring cannot press anything');
    await b.pick('Blink (both eyes)', 'select'); await b.pick('Eyebrows up', 'tap');
    await b.seg('Head pointer', 1); await wait(300); await b.seg('Head pointer', 0);
    t.ok(await until(async () => !/No gesture is set to Tap or Select/.test(await b.menuText()), 25000), 'and stops saying so once one is');

    // ---------- a slow device: the model is given every second frame, and the ring still moves
    await b.solid();
    await p.evaluate(() => { window.__slow = 22; });
    t.ok(await until(async () => /every second picture/.test(await b.menuText()), 8000), 'when the face model takes most of a frame, only every second picture is looked at, and the menu says so');
    await b.fromMenu();
    await b.face(look(0.6, 0)); await wait(300);
    t.ok((await travel(b, 600)).dx > 30, 'the ring still moves smoothly');
    await b.face(look());
    await p.evaluate(() => { window.__slow = 0; });

    // ---------- scanning: the scan drives the board, so the ring is hidden
    await b.toMenu();
    await b.seg('Choosing a key', 1); await wait(500);
    await b.fromMenu();
    t.ok(await until(async () => { const r = await b.ring(); return !r || r.hidden; }, 4000), 'a board that scans by itself does not show the ring');
    await b.toMenu();
    await b.seg('Choosing a key', 0); await wait(500);
    await b.fromMenu();
    t.ok(await until(async () => { const r = await b.ring(); return r && !r.hidden; }, 4000), 'and it comes back with the grid');

    // ---------- the camera switched off, the head pointer switched off, the board closed
    await b.toMenu();
    await p.evaluate(() => [...document.querySelectorAll('.gk .tk-menu .tk-set')].find(r => r.querySelector('label').textContent === 'Camera on this device').querySelectorAll('.seg button')[1].click());
    t.ok(await until(async () => (await b.ring()) === null, 3000), 'switching the camera off takes the ring away too');
    t.ok(await p.evaluate(() => localStorage.getItem('vheadpoint')) === 'on', 'but the head pointer stays chosen for when the camera is on again');
    await p.evaluate(() => [...document.querySelectorAll('.gk .tk-menu .tk-set')].find(r => r.querySelector('label').textContent === 'Camera on this device').querySelectorAll('.seg button')[0].click());
    t.ok(await until(async () => !!(await b.ring()), 25000), 'and it comes back with the camera');
    await b.seg('Head pointer', 1);
    t.ok(await until(async () => (await b.ring()) === null && (await b.hot()) === null, 3000) && await p.evaluate(() => localStorage.getItem('vheadpoint')) === 'off', 'turning the head pointer off removes the ring and keeps that choice');
    await b.fromMenu();
    await p.evaluate(() => { window.__pressed = []; window.__keyLog ||= (document.addEventListener('click', e => { const k = e.target.closest && e.target.closest('.gk .tk-key'); if (k) window.__pressed.push(k.textContent.trim().toLowerCase()); }, true), 1); });
    const qKey = await b.centre('.gk .tk-key.letter');
    await p.mouse.move(qKey.x, qKey.y); await wait(200);
    const qName = await p.evaluate(() => document.querySelector('.gk .tk-key.letter').textContent.trim().toLowerCase());
    await b.hold('brow', look());
    t.ok(JSON.stringify(await p.evaluate(() => window.__pressed)) === JSON.stringify([qName]), 'with the head pointer off, Tap clicks what the device\'s own pointer is over (' + qName + ')');
    await p.mouse.move(mb.x, mb.y); await wait(200);
    await b.hold('brow', look());
    t.ok(await until(() => p.evaluate(() => !!document.querySelector('.gk .tk-menu')), 3000), 'including a button that is not a key (Menu)');
    await b.seg('Head pointer', 0);
    await until(async () => !!(await b.ring()), 25000);
    await b.fromMenu();
    await p.click('.gk .tk-btn:has-text("Close board")'); await wait(900); await p.click('.gk .tk-btn.armed'); await wait(900);
    t.ok(await b.ring() === null && await p.evaluate(() => !document.querySelector('.hp-hot')), 'closing the board removes the ring');
    t.ok(p.errs.length === 0, 'no page errors ' + p.errs.join(' | '));
    await p.ctx.close();

    // ---------- the Talk board: the same pointer; it presses keys, but never a red (danger) button
    const tb = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    const set1 = (await call(S, '/api/talk/settings', { id: tb.id, settings: { gestures: { map: { mouth: 'park', brow: 'tap' } } } }, asUser(users.sam))).j;
    t.ok(set1.settings.gestures.map.mouth === 'park' && set1.settings.gestures.map.brow === 'tap', 'a Talk board can save Park and Tap as gesture actions');
    const set2 = (await call(S, '/api/talk/settings', { id: tb.id, settings: { gestures: { map: { mouth: 'explode' } } } }, asUser(users.sam))).j;
    t.ok(set2.settings.gestures.map.mouth === 'park', 'and an action it does not know is refused (the old one is kept)');
    await call(S, '/api/talk/settings', { id: tb.id, settings: { gestures: { map: { mouth: 'none', brow: 'accept' } } } }, asUser(users.sam));
    const q = await openBoard(browser, S, users.sam, 'talk');
    await q.p.evaluate(() => localStorage.setItem('vheadspeed', '20'));
    await q.face(look());
    await q.toMenu();
    await q.seg('Head pointer', 0);
    t.ok(await until(async () => !!(await q.ring()), 25000) && await q.solid(), 'on the Talk board turning it on shows the ring too');
    await q.seg('How it moves', 1); await q.solid();
    const del = await q.p.evaluate(() => { const e = document.querySelector('.tk-menu .btn.danger'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await wait(300);
    await q.face(q.aim(del)); await wait(1200);
    t.ok(await q.hot() === null, 'the ring does not mark the red "Delete this board" button, so a blink cannot start deleting the board');
    await q.face(look()); await wait(400);
    await q.fromMenu();
    await q.p.evaluate(() => { window.__pressed = []; window.__keyLog ||= (document.addEventListener('click', e => { const k = e.target.closest && e.target.closest('.tk-key'); if (k) window.__pressed.push(k.textContent.trim().toLowerCase()); }, true), 1); });
    const mKey = await q.p.evaluate(() => { const k = [...document.querySelectorAll('.tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === 'm'), r = k.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await q.face(q.aim(mKey));
    const mHot = await until(async () => (await q.hot()) === 'm' && await q.near(mKey.x, mKey.y, 6), 6000);
    t.ok(mHot, 'the key under the ring is marked on the Talk board' + (mHot ? '' : ' ' + JSON.stringify({ mKey, ring: await q.ring(), hot: await q.hot(), chip: await q.chip(), under: await q.p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e && (e.className + ' ' + e.textContent.slice(0, 20)); }, [mKey.x, mKey.y]) })));
    await wait(300);
    await q.blink(mKey);
    t.ok(JSON.stringify(await q.p.evaluate(() => window.__pressed)) === '["m"]', 'and a blink presses it');
    t.ok(await until(() => q.p.evaluate(() => /m/i.test(document.querySelector('.tk').innerText.split('\n').slice(0, 8).join(' '))), 3000), 'and the letter is spelled');
    t.ok(q.p.errs.length === 0, 'no page errors on the Talk board ' + q.p.errs.join(' | '));
    await q.p.ctx.close();

    // ---------- WebKit (the engine behind iPad Safari): requestVideoFrameCallback, the steering and a blink press
    // WebKit has no fake camera, so a moving canvas stands in for it (canvas.captureStream gives a real video stream with new frames).
    const wk = await launch('webkit');
    try {
      const ctx = await wk.newContext({ viewport: { width: W, height: H } });
      await ctx.addCookies([{ name: 'vs', value: users.sam.cookie.slice(3), url: S.base }]);
      await ctx.addInitScript(() => {
        window.__face = null;
        Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
          const c = document.createElement('canvas'); c.width = 640; c.height = 480;
          const g = c.getContext('2d'); let n = 0;
          setInterval(() => { g.fillStyle = `hsl(${(n++ * 7) % 360},50%,50%)`; g.fillRect(0, 0, 640, 480); }, 33);
          return c.captureStream(30);
        } });
      });
      await ctx.route('**/vendor/mediapipe/vision_bundle.mjs', r => r.fulfill({ contentType: 'text/javascript', body: FACE_STUB }));
      const w = await ctx.newPage(); const werrs = [];
      w.on('pageerror', e => werrs.push(e.message));
      await w.goto(S.base); await wait(900);
      t.ok(await w.evaluate(() => 'requestVideoFrameCallback' in HTMLVideoElement.prototype), 'WebKit has requestVideoFrameCallback, so each camera frame is looked at once');
      await w.click('.tabs button[aria-label="Play"]'); await wait(900);
      await w.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
      await w.evaluate(() => document.querySelector('.wg-card').click());
      await w.waitForSelector('.gk .tk-key');
      await w.evaluate(f => { window.__face = f; }, look());
      await w.click('.gk >> text=Menu'); await w.waitForSelector('.gk .tk-menu');
      await w.evaluate(() => { localStorage.setItem('vheadmode', 'steer'); localStorage.setItem('vheadspeed', '20'); });
      await w.locator('.gk .tk-menu .tk-set', { hasText: 'Head pointer' }).locator('.seg button').first().click();   // a real tap: WebKit only plays the video after one
      const wring = () => w.evaluate(() => { const e = document.querySelector('.hp-cursor'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), cls: e.className }; });
      t.ok(await until(async () => { const r = await wring(); return !!r && !/wait/.test(r.cls); }, 25000), 'in WebKit the ring appears and learns the middle');
      await wait(1000);
      const fr = await w.evaluate(() => { const f = window.__frames || []; return { n: f.length, dup: f.length - new Set(f).size }; });
      t.ok(fr.n > 10 && fr.dup === 0, `and the model is only given new frames there too (${fr.n} frames, ${fr.dup} repeats)`);
      await w.click('.gk .tk-menu >> text=Back to the board'); await wait(300);
      await w.evaluate(f => { window.__face = f; }, look(0.6, 0)); await wait(300);
      const a = await wring(); await wait(600); const c = await wring();
      t.ok(c.x - a.x > 40, `looking right steers it right in WebKit (${c.x - a.x} pixels in 0.6 s)`);
      await w.evaluate(f => { window.__face = f; }, look()); await wait(500);
      const d = await wring(); await wait(600); const e = await wring();
      t.ok(d.x === e.x, 'and looking ahead stops it');
      await w.evaluate(() => { window.__pressed = []; window.__keyLog ||= (document.addEventListener('click', e => { const k = e.target.closest && e.target.closest('.gk .tk-key'); if (k) window.__pressed.push(k.textContent.trim().toLowerCase()); }, true), 1); });
      // "Follows your head" puts the ring on a chosen key, so the press is exact
      await w.evaluate(() => localStorage.setItem('vheadmode', 'follow'));
      const kk = await w.evaluate(() => { const k = [...document.querySelectorAll('.gk .tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === 'k'), r = k.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      const aimW = extra => look((kk.x - W / 2) / (W / 2), (kk.y - H / 2) / (H / 2), extra);
      await w.evaluate(f => { window.__face = f; }, aimW());
      const hotName = await until(() => w.evaluate(() => { const e = document.querySelector('.hp-hot'); return e && e.textContent.trim().toLowerCase() === 'k' ? 'k' : null; }), 4000);
      await w.evaluate(f => { window.__face = f; }, aimW({ blink: 1 })); await wait(900);
      await w.evaluate(f => { window.__face = f; }, aimW()); await wait(400);
      t.ok(hotName === 'k' && JSON.stringify(await w.evaluate(() => window.__pressed)) === '["k"]', 'and a blink presses the key under the ring, in WebKit');
      t.ok(werrs.length === 0, 'no page errors in WebKit ' + werrs.join(' | '));
      await ctx.close();
    } finally { await wk.close(); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
