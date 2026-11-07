'use strict';
// Takes the Help screenshots for face gestures and the head pointer:
//   settings-gestures (the section in Settings), talk-head-pointer, talk-head-pointer-parked, game-board-menu
//   node tests/screenshots/gestures.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/gestures.js     writes somewhere else, to look at them first
//   SCHEME=dark OUT=/tmp/shots node tests/screenshots/gestures.js   the same in dark mode, to check it (the Help uses light)
// Everything is made up, in a throwaway copy of the app. The face model is replaced by a stand-in (FACE_STUB) that places a made-up head,
// and Chrome's fake camera supplies the video, which is hidden in the pictures (it is only a test pattern).
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const scheme = process.env.SCHEME || 'light';
const MAP = { blink: 'tap', brow: 'none', smile: 'enter', pucker: 'delete', frown: 'escape', mouth: 'park' };
const REST = { u: 0.02, v: 0.15 };
const NOPREVIEW = '.tk-previewbox{display:none!important}';

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const board = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    const game = (await call(S, '/api/game/create', { invited: [], minutes: 30 }, asUser(users.sam))).j;

    // ---- Settings on a phone: the top of the section (the card now fills the window and scrolls for the rest, so a
    // realistic phone height is used rather than an oversized one that would just stretch the card to match it)
    const s = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2, scheme, face: true, path: '/settings/gestures',
      gestures: { on: true, map: MAP }, head: { point: 'on' }, init: () => { window.__face = { u: 0.02, v: 0.15 }; window.__slow = 8; } });   // slowed to about what a real model takes
    await s.addStyleTag({ content: NOPREVIEW + '.hp-cursor,.gx-chip{display:none!important}' });
    await s.waitForSelector('.gx-card');
    await until(() => s.evaluate(() => /Following the face \d+ times/.test(document.querySelector('.gx-card').innerText)), 25000);
    await wait(1200);
    await s.evaluate(() => document.activeElement && document.activeElement.blur());
    await s.locator('.gx-card').screenshot({ path: path.join(OUT, 'settings-gestures.png') }); console.log('shot settings-gestures');
    await s.ctx.close();

    // ---- the Talk board on a tablet: the ring over a key, then parked
    const W = 1180, H = 820;
    const p = await openAs(browser, S, users.sam, { viewport: { width: W, height: H }, scale: 1.5, scheme, face: true, path: '/talk/' + board.id,
      gestures: { on: true, map: MAP }, head: { point: 'on', mode: 'follow' }, init: () => { window.__face = { u: 0.02, v: 0.15 }; } });
    await p.addStyleTag({ content: NOPREVIEW });
    await p.waitForSelector('.tk .tk-key');
    await until(() => p.evaluate(() => !!document.querySelector('.hp-cursor') && !/wait/.test(document.querySelector('.hp-cursor').className)), 25000);
    const k = await p.evaluate(() => { const e = [...document.querySelectorAll('.tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === 'f'), r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const aim = { u: REST.u - (k.x - W / 2) / (W / 2) * 0.12, v: REST.v + (k.y - H / 2) / (H / 2) * 0.10 };
    await p.evaluate(f => { window.__face = f; }, aim);
    await until(() => p.evaluate(() => ((document.querySelector('.hp-hot') || {}).textContent || '').trim().toLowerCase() === 'f'), 6000);
    await wait(800);
    await p.screenshot({ path: path.join(OUT, 'talk-head-pointer.png') }); console.log('shot talk-head-pointer');
    await p.evaluate(f => { window.__face = { ...f, jaw: 1 }; }, aim); await wait(900);   // an open mouth, held, then relaxed
    await p.evaluate(f => { window.__face = f; }, aim);
    await until(() => p.evaluate(() => document.querySelector('.hp-cursor.parked') && /pointer parked/.test(document.querySelector('.tk-chips').textContent)), 5000);
    await wait(1600);   // the "Mouth open → pointer parked" note fades back to the steady one
    await p.screenshot({ path: path.join(OUT, 'talk-head-pointer-parked.png') }); console.log('shot talk-head-pointer-parked');
    await p.ctx.close();

    // ---- the word game's alphabet board menu (camera off, as most people will see it)
    const g = await openAs(browser, S, users.sam, { viewport: { width: W, height: 600 }, scale: 1.5, scheme, path: '/play/game/' + game.id, init: () => { try { localStorage.setItem('vgameboard', 'on'); } catch {} } });
    await g.waitForSelector('.gk .tk-key');
    await g.click('.gk >> text=Menu'); await g.waitForSelector('.gk .tk-menu'); await wait(600);
    await g.evaluate(() => { document.activeElement && document.activeElement.blur(); [...document.querySelectorAll('.gk .tk-menu .tk-sec')].find(e => /Face gestures/.test(e.textContent)).scrollIntoView({ block: 'end' }); });
    await wait(400);
    await g.screenshot({ path: path.join(OUT, 'game-board-menu.png') }); console.log('shot game-board-menu');
    await g.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
  process.exit(process.exitCode || 0);
})();
