'use strict';
// How hard face tracking works the device. Every look of the face model costs the page and the graphics chip about 10 to 15 ms, so the number of
// looks a second is what the CPU use goes with. Checked here: 15 a second by default, 30 when the ring follows the head or when Smoother is chosen,
// a few a second while nobody is in view, held to 15 on a slow device, and the camera asked for the same rate. Also that the decorative animations
// stand still while the camera is wanted and always on a touch screen, while the ones that tell the person something keep moving.
// The face model is a stand-in (FACE_STUB in helpers.js) that counts every look in window.__frames; Chrome's fake camera supplies the video.
// What this cannot say is the real CPU use (it was measured by hand with the real model: about 30% of a core at 30 looks a second, 18% at 15) or how
// a real blink holds up at 15 looks a second on a real iPad.
const { suite, startApp, makeUsers, launch, openAs, wait, until } = require('./helpers');

const FACE = { u: 0.02, v: 0.15 };
const MAP = { blink: 'tap', brow: 'none', smile: 'enter', pucker: 'delete', frown: 'none', mouth: 'none' };

// looks a second over the next few seconds
const looksPerSecond = async (p, ms = 3000) => {
  const n0 = await p.evaluate(() => (window.__frames || []).length); await wait(ms);
  return ((await p.evaluate(() => (window.__frames || []).length)) - n0) / (ms / 1000);
};
const camRate = p => p.evaluate(() => { const v = document.querySelector('video.tk-cam'), t = v && v.srcObject && v.srcObject.getVideoTracks()[0]; return t ? t.getSettings().frameRate : null; });
const anim = (p, sel, pseudo) => p.evaluate(([s, ps]) => { const e = document.querySelector(s); return e ? getComputedStyle(e, ps || null).animationName : null; }, [sel, pseudo]);
const stored = p => p.evaluate(() => JSON.parse(localStorage.getItem('vgestures') || 'null'));
const press = (p, label) => p.evaluate(l => { const b = [...document.querySelectorAll('.gx-card .seg button')].find(x => x.textContent.trim() === l); b.click(); }, label);

(async () => {
  const t = suite('Camera load');
  const S = await startApp({ accounts: true });
  // Chrome's fake camera sends 20 pictures a second unless told otherwise, which would cap the 30 a second asked for below
  const browser = await launch('chrome', ['--use-fake-device-for-media-stream=fps=30', '--use-fake-ui-for-media-stream']);
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const open = (extra = {}) => openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1, face: true, path: '/settings/gestures',
      gestures: { on: true, map: MAP }, init: () => { window.__face = { u: 0.02, v: 0.15 }; }, ...extra });

    // ================= how often the face is looked at =================
    const p = await open({ head: { point: 'on', mode: 'steer' } });
    await p.waitForSelector('.gx-card');
    t.ok(await until(() => p.evaluate(() => (window.__frames || []).length > 8), 20000), 'the face model starts looking once the camera is on');
    await wait(1500);
    const auto = await looksPerSecond(p, 4000);
    t.ok(auto >= 11 && auto <= 19, `Automatic, steering with the head: about 15 looks a second (${auto.toFixed(1)})`);
    const r15 = await camRate(p);
    t.ok(r15 && r15 <= 20, `and the camera is asked for 15 pictures a second, not 30 (${r15})`);
    t.ok(await p.evaluate(() => /Automatic/.test(document.querySelector('.gx-card').innerText) && /15 times a second, or 30 when the ring follows your head/.test(document.querySelector('.gx-card').innerText)), 'Settings says what Automatic does');
    t.ok(await until(() => p.evaluate(() => /Following the face 1\d times a second/.test(document.querySelector('.gx-card').innerText)), 6000), 'and reports the rate it is really following the face at');

    await press(p, 'Follows your head'); await wait(2500);
    const follow = await looksPerSecond(p, 4000);
    t.ok(follow >= 23 && follow <= 36, `Automatic, ring follows the head: about 30 a second (${follow.toFixed(1)})`);
    t.ok(await until(async () => (await camRate(p)) >= 25, 6000), `and the camera is asked for 30 a second again (${await camRate(p)})`);

    await press(p, 'Lighter'); await wait(2500);
    const light = await looksPerSecond(p, 4000);
    t.ok(light >= 11 && light <= 19, `Lighter keeps 15 even when the ring follows the head (${light.toFixed(1)})`);
    t.ok((await stored(p)).speed === 'light', 'the choice is kept on this device (vgestures.speed)');

    await press(p, 'Look to steer'); await wait(1500);
    await press(p, 'Smoother'); await wait(2500);
    const smooth = await looksPerSecond(p, 4000);
    t.ok(smooth >= 23 && smooth <= 36, `Smoother gives 30 a second even when steering (${smooth.toFixed(1)})`);
    t.ok(/30 times a second/.test(await p.evaluate(() => document.querySelector('.gx-card').innerText)), 'and Settings says so');

    await p.reload(); await p.waitForSelector('.gx-card'); await wait(500);
    t.ok(await p.evaluate(() => [...document.querySelectorAll('.gx-card .seg button')].find(b => b.textContent.trim() === 'Smoother').getAttribute('aria-pressed')) === 'true', 'after a reload Smoother is still chosen');
    await press(p, 'Automatic'); await wait(2500);

    // ---- a slow device: held to 15 whatever was asked for
    await press(p, 'Smoother'); await wait(1000);
    await p.evaluate(() => { window.__slow = 22; });
    t.ok(await until(() => p.evaluate(() => /held to 15/.test(document.querySelector('.gx-card').innerText)), 12000), 'on a slow device Smoother is held to 15 and Settings says why');
    const slow = await looksPerSecond(p, 4000);
    t.ok(slow <= 19, `and the looks really are held back (${slow.toFixed(1)} a second)`);
    await p.evaluate(() => { window.__slow = 0; });
    await press(p, 'Automatic');

    // ---- nobody in view: a few looks a second, and back to normal as soon as a face arrives
    await wait(1500);
    await p.evaluate(() => { window.__face = null; });
    await wait(3000);   // 1.5 s without a face, then the slow rate
    const none = await looksPerSecond(p, 4000);
    t.ok(none <= 6.5 && none >= 2, `with no face in view it looks only a few times a second (${none.toFixed(1)})`);
    t.ok(await until(() => p.evaluate(() => /slowly, while no face is in view/.test(document.querySelector('.gx-card').innerText)), 5000), 'and Settings says it is resting');
    await p.evaluate(f => { window.__face = f; }, FACE);
    t.ok(await until(() => p.evaluate(() => /Gestures ready/.test((document.querySelector('.gx-chip') || {}).textContent || '')), 3000), 'a face arriving is noticed within moments');
    await wait(1500);
    const back = await looksPerSecond(p, 3000);
    t.ok(back >= 11 && back <= 19, `and the rate is back to 15 (${back.toFixed(1)})`);
    t.ok(p.errs.length === 0, 'no page errors ' + p.errs.join(' | '));
    await p.ctx.close();

    // ---- the head still follows well at 15 looks a second: the smoothing lasts the same time as before
    const q = await open({ path: '/', head: { point: 'on', mode: 'steer', speed: 20 }, init: () => { window.__face = { u: 0.02, v: 0.15 }; } });
    await until(() => q.evaluate(() => { const e = document.querySelector('.hp-cursor'); return !!e && !/wait/.test(e.className); }), 25000);
    const x0 = await q.evaluate(() => document.querySelector('.hp-cursor').getBoundingClientRect().x);
    await q.evaluate(() => { window.__face = { u: 0.02 - 0.12, v: 0.15 }; });   // a full turn to the person's right
    await wait(1000);
    const x1 = await q.evaluate(() => document.querySelector('.hp-cursor').getBoundingClientRect().x);
    t.ok(x1 - x0 > 150, `at 15 looks a second a full turn still sends the ring across the screen (${Math.round(x1 - x0)} pixels in 1 s)`);
    await q.ctx.close();

    // ---- a camera that sends 20 pictures a second (many webcams do): still 15 looks, not 10 (looks are scheduled by time, not by counting frames)
    const b20 = await launch('chrome', ['--use-fake-device-for-media-stream=fps=20', '--use-fake-ui-for-media-stream']);
    try {
      const c20 = await openAs(b20, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1, face: true, path: '/settings/gestures',
        gestures: { on: true, map: MAP }, head: { point: 'on', mode: 'steer' }, init: () => { window.__face = { u: 0.02, v: 0.15 }; } });
      await until(() => c20.evaluate(() => (window.__frames || []).length > 8), 20000); await wait(1500);
      const r20 = await looksPerSecond(c20, 4000);
      t.ok(r20 >= 12 && r20 <= 18, `a camera sending 20 pictures a second still gets about 15 looks (${r20.toFixed(1)})`);
      await c20.ctx.close();
    } finally { await b20.close(); }

    // ================= stored settings =================
    const bad = await open({ gestures: { on: true, map: MAP, speed: 'turbo' } });
    await bad.waitForSelector('.gx-card');
    t.ok(await bad.evaluate(() => [...document.querySelectorAll('.gx-card .seg button')].find(b => b.textContent.trim() === 'Automatic').getAttribute('aria-pressed')) === 'true', 'an unknown stored speed is treated as Automatic');
    await bad.ctx.close();

    // ================= animations =================
    // The camera off, a mouse: the backdrop drifts as before.
    const off = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, path: '/', face: true, init: () => { window.__face = { u: 0.02, v: 0.15 }; } });
    await off.waitForSelector('.hero');
    t.ok(await anim(off, 'body', '::before') === 'drift1' && await anim(off, '.hero', '::before') === 'drift1', 'with the camera off and a mouse, the backdrop and the header glow still drift');
    const ping = await off.evaluate(() => { const e = document.querySelector('.free .pill:not(.taken):not(.mine)'); return e ? getComputedStyle(e, '::before').animationName : 'no free slot'; });
    t.ok(ping === 'ping' || ping === 'no free slot', `and the free-slot dot still pulses (${ping})`);
    // the camera on (from Settings, as a person would): they stop at once, and come back when it is switched off
    await off.goto(S.base + '/settings/gestures'); await off.waitForSelector('.gx-card');
    await press(off, 'On'); await until(() => off.evaluate(() => document.documentElement.classList.contains('gx-still')), 8000);
    t.ok(await anim(off, 'body', '::before') === 'none' && await anim(off, 'body', '::after') === 'none', 'turning the camera on stops the backdrop drifting');
    await off.goto(S.base + '/'); await off.waitForSelector('.hero');
    t.ok(await anim(off, '.hero', '::before') === 'none' && await anim(off, '.hero', '::after') === 'none', 'and the header glow, on the booking page too');
    const ping2 = await off.evaluate(() => { const e = document.querySelector('.free .pill:not(.taken):not(.mine)'); return e ? getComputedStyle(e, '::before').animationName : 'no free slot'; });
    t.ok(ping2 === 'none' || ping2 === 'no free slot', `and the free-slot dot (${ping2})`);
    // what tells the person something keeps moving, even then
    const keep = await off.evaluate(() => {
      const mk = c => { const e = document.createElement('div'); e.className = c; document.body.append(e); const n = getComputedStyle(e).animationName; e.remove(); return n; };
      return { spin: mk('lb-spinner'), skel: mk('skel'), pulse: mk('loading-pulse'), mic: mk('wg-mic on') };
    });
    t.ok(keep.spin === 'spin' && keep.skel === 'shimmer' && keep.pulse === 'fade' && keep.mic === 'ping', 'the spinner, the loading shimmer and the listening pulse keep moving: ' + JSON.stringify(keep));
    await off.goto(S.base + '/settings/gestures'); await off.waitForSelector('.gx-card');
    await press(off, 'Off'); await until(() => off.evaluate(() => !document.documentElement.classList.contains('gx-still')), 5000);
    t.ok(await anim(off, 'body', '::before') === 'drift1', 'turning the camera off lets the backdrop drift again');
    await off.ctx.close();

    // On a touch screen, always: even with the camera off, nothing decorative moves.
    const touch = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, path: '/', touch: true });
    await touch.waitForSelector('.hero');
    t.ok(!(await touch.evaluate(() => document.documentElement.classList.contains('gx-still'))), 'on a touch screen with the camera off ...');
    t.ok(await anim(touch, 'body', '::before') === 'none' && await anim(touch, 'body', '::after') === 'none' && await anim(touch, '.hero', '::before') === 'none' && await anim(touch, '.hero', '::after') === 'none', '... the backdrop and the header glow stand still');
    const ping3 = await touch.evaluate(() => { const e = document.querySelector('.free .pill:not(.taken):not(.mine)'); return e ? getComputedStyle(e, '::before').animationName : 'no free slot'; });
    t.ok(ping3 === 'none' || ping3 === 'no free slot', `... and so does the free-slot dot (${ping3})`);
    const keepT = await touch.evaluate(() => { const e = document.createElement('div'); e.className = 'lb-spinner'; document.body.append(e); const n = getComputedStyle(e).animationName; e.remove(); return n; });
    t.ok(keepT === 'spin', 'but a spinner still spins on a touch screen');
    t.ok(touch.errs.length === 0, 'no page errors on the touch screen ' + touch.errs.join(' | '));
    await touch.ctx.close();

    // ================= WebKit (the engine behind iPad Safari) =================
    const wk = await launch('webkit');
    try {
      const ctx = await wk.newContext({ viewport: { width: 430, height: 900 }, hasTouch: true });
      await ctx.addCookies([{ name: 'vs', value: users.sam.cookie.slice(3), url: S.base }]);
      const w = await ctx.newPage(); const werrs = [];
      w.on('pageerror', e => werrs.push(e.message));
      await w.goto(S.base + '/'); await w.waitForSelector('.hero');
      const names = await w.evaluate(() => [getComputedStyle(document.body, '::before').animationName, getComputedStyle(document.querySelector('.hero'), '::before').animationName]);
      t.ok(names.join() === 'none,none', 'in WebKit on a touch screen the backdrop and the header glow stand still: ' + names.join());
      t.ok(werrs.length === 0, 'no page errors in WebKit ' + werrs.join(' | '));
      await ctx.close();
    } finally { await wk.close(); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
