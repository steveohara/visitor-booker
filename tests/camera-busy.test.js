'use strict';
// Face gestures when something else takes the camera. Only one thing can use the iPad's front camera at a time, and the iPad's own Head Tracking
// and Eye Tracking use it too. The page cannot share it, so what it must do is say why the gestures have stopped, keep the choice to have them on,
// and start them again by itself as soon as the camera is free. Chrome's fake camera stands in for the real one, and "something else took it"
// is simulated in the page (the camera stream ending, being muted, going quiet, or refusing to start).
const fs = require('fs');
const path = require('path');
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until, ROOT } = require('./helpers');

(async () => {
  const t = suite('Camera taken by something else');
  if (!fs.existsSync(path.join(ROOT, 'public', 'vendor', 'mediapipe', 'vision_bundle.mjs'))) {
    console.log('skip  the face-tracking files are not installed here (run: npm run vendor)');
    process.exit(0);
  }
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const g = (await call(S, '/api/game/create', { invited: [], minutes: 30 }, asUser(users.sam))).j;
    const p = await openAs(browser, S, users.sam, {
      viewport: { width: 1180, height: 820 }, scale: 1,
      // watches the camera: how many times it was asked for, every stream it gave, and a switch that makes it refuse ("something else has it")
      init: () => {
        window.__busy = false; window.__tries = 0; window.__tracks = [];
        const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async c => {
          window.__tries++;
          if (window.__busy) throw new DOMException('Could not start video source', 'NotReadableError');
          const s = await real(c); window.__tracks.push(s.getVideoTracks()[0]); return s;
        };
      },
    });
    await p.click('.tabs button[aria-label="Play"]'); await wait(900);
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    await p.evaluate(() => document.querySelector('.wg-card').click());
    await p.waitForSelector('.gk .tk-key');

    const chip = () => p.$$eval('.gk .tk-chips .tk-chip', e => e.map(x => x.textContent.trim()).join(' | ')).catch(() => '');   // the clock chip and the camera chip
    const menu = () => p.$eval('.gk .tk-menu', e => e.innerText).catch(() => '');
    const tracks = () => p.evaluate(() => window.__tracks.length);
    const tries = () => p.evaluate(() => window.__tries);
    const saved = () => p.evaluate(() => (JSON.parse(localStorage.getItem('vgestures') || '{}').on ? 'on' : 'off'));   // the app-wide choice
    const hasVideo = () => p.evaluate(() => !!document.querySelector('video.tk-cam') && !document.querySelector('video.tk-cam').paused);
    const setBusy = v => p.evaluate(v => { window.__busy = v; }, v);
    const camSeg = i => p.evaluate(i => [...document.querySelectorAll('.gk .tk-menu .tk-sec')].find(s => s.textContent.includes('Face gestures and head pointer')).querySelectorAll('.seg button')[i].click(), i);
    const steal = () => p.evaluate(() => { const tr = window.__tracks[window.__tracks.length - 1]; tr.stop(); tr.dispatchEvent(new Event('ended')); });
    const inUse = async () => /in use elsewhere/i.test(await chip());

    await p.click('.gk >> text=Menu'); await p.waitForSelector('.gk .tk-menu');
    await camSeg(0);
    t.ok(await until(async () => (await tracks()) === 1 && await hasVideo(), 25000), 'the camera starts and its picture is showing');
    t.ok(!(await inUse()) && await saved() === 'on', 'and says nothing is wrong');

    // ---------- the camera is taken (the stream ends)
    await setBusy(true); await steal();
    t.ok(await until(inUse, 3000), 'when something takes the camera, the board says so: "' + await chip() + '"');
    t.ok(/Head Tracking/.test(await menu()) && /Eye Tracking/.test(await menu()) && /start again by themselves/.test(await menu()), 'and the menu says why in plain words, and that gestures will start again by themselves');
    t.ok(await saved() === 'on' && !(await hasVideo()), 'the choice to have the camera on is kept (it used to be switched off), and the picture is gone');
    const before = await tries();
    t.ok(await until(async () => (await tries()) >= before + 2, 9000), 'while it is taken the page keeps asking for it every few seconds (' + ((await tries()) - before) + ' tries)');
    t.ok(await inUse() && (await tracks()) === 1, 'and keeps saying so, without starting anything');

    // ---------- the camera is free again (Head Tracking turned off)
    await setBusy(false);
    t.ok(await until(async () => (await tracks()) === 2 && await hasVideo(), 8000), 'as soon as it is free, the camera starts again by itself');
    t.ok(await until(async () => !(await inUse()) && !/being used by something else/.test(await menu()), 3000), 'and the message goes: "' + await chip() + '"');   // the video can be playing a moment before the board has said so   // the menu mentions Head Tracking elsewhere too (the head pointer), so the busy note itself is looked for

    // ---------- a short mute (a notification, a brief interruption) is ignored; a long one is treated as the camera being taken
    await p.evaluate(() => { const tr = window.__tracks[window.__tracks.length - 1]; tr.dispatchEvent(new Event('mute')); setTimeout(() => tr.dispatchEvent(new Event('unmute')), 700); });
    await wait(4000);
    t.ok((await tracks()) === 2 && !(await inUse()), 'a short mute that ends by itself does not restart anything');
    await setBusy(true);
    await p.evaluate(() => { window.__tracks[window.__tracks.length - 1].dispatchEvent(new Event('mute')); });
    t.ok(await until(inUse, 6000), 'a mute that carries on is treated as the camera being taken');
    await setBusy(false);
    t.ok(await until(async () => (await tracks()) === 3 && await hasVideo() && !(await inUse()), 9000), 'and the camera comes back when it is free');

    // ---------- pictures that simply stop arriving
    await p.evaluate(() => document.querySelector('video.tk-cam').pause());
    const paused = Date.now();
    const back = await until(async () => (await tracks()) === 4 && await hasVideo(), 12000);
    t.ok(back, `if the pictures stop arriving for a few seconds, the camera is restarted (${((Date.now() - paused) / 1000).toFixed(1)} s, tracks ${await tracks()})`);

    // ---------- the camera is already taken when it is switched on
    await camSeg(1); await wait(500);
    t.ok(await saved() === 'off' && !(await hasVideo()), 'switching the camera off does switch it off');
    await setBusy(true);
    await camSeg(0);
    t.ok(await until(inUse, 4000) && await saved() === 'on', 'switching it on while something else has it says so, rather than just failing: "' + await chip() + '"');
    await setBusy(false);
    t.ok(await until(async () => (await tracks()) === 5 && await hasVideo() && !(await inUse()), 8000), 'and it starts when that is let go');

    // ---------- switching it off, or closing the board, ends the trying
    await setBusy(true); await steal();
    await until(inUse, 3000);
    await camSeg(1); await wait(300);
    const stopped = await tries(); await setBusy(false); await wait(7000);
    t.ok((await tries()) === stopped && (await tracks()) === 5 && !(await inUse()), 'switching the camera off stops it trying again, and clears the message');
    await camSeg(0);
    await until(async () => (await tracks()) === 6, 8000);
    await setBusy(true); await steal(); await until(inUse, 3000);
    await p.click('.gk .tk-menu >> text=Back to the board'); await wait(300);
    await p.click('.gk .tk-btn:has-text("Close board")'); await wait(900); await p.click('.gk .tk-btn.armed'); await wait(700);
    // the camera belongs to the app, not the board: closing the board keeps the choice, and it starts by itself when it is free
    const appChip = () => p.evaluate(() => { const c = document.querySelector('.gx-chip'); return c && !c.hidden ? c.textContent : ''; });
    t.ok(await saved() === 'on' && /in use elsewhere/i.test(await appChip()), 'closing the board keeps the camera on for the rest of the app, and the note at the bottom says it is in use elsewhere: "' + await appChip() + '"');
    await setBusy(false);
    t.ok(await until(async () => (await tracks()) === 7 && /Gestures ready|Face not seen|Looking/.test(await appChip()), 9000), 'and it starts by itself once it is free, outside the board too ("' + await appChip() + '")');
    await p.evaluate(() => { const c = JSON.parse(localStorage.getItem('vgestures')); c.on = false; localStorage.setItem('vgestures', JSON.stringify(c)); });
    t.ok(p.errs.length === 0, 'no page errors ' + p.errs.join(' | '));
    await p.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
