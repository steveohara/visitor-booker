'use strict';
// Takes the Help screenshots for the head pointer on the Talk board:
//   talk-head-pointer, talk-head-pointer-menu, talk-head-pointer-parked
//   node tests/screenshots/head-pointer.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/head-pointer.js     writes somewhere else, to look at them first
//   SCHEME=dark OUT=/tmp/shots node tests/screenshots/head-pointer.js   the same in dark mode, to check it (the Help uses light)
// Everything is made up, in a throwaway copy of the app. The face model is replaced by a stand-in (FACE_STUB) that places a made-up head,
// and Chrome's fake camera supplies the video, which is hidden in the pictures so it does not look like a real person.
const fs = require('fs');
const path = require('path');
const { ROOT, FACE_STUB, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const board = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    await call(S, '/api/talk/settings', { id: board.id, settings: { gestures: { map: { mouth: 'park' } } } }, asUser(users.sam));   // an open mouth parks the ring
    const W = 1180, H = 820;
    const p = await openAs(browser, S, users.sam, { viewport: { width: W, height: H }, scale: 1.5, scheme: process.env.SCHEME || 'light' });
    await p.ctx.route('**/vendor/mediapipe/vision_bundle.mjs', r => r.fulfill({ contentType: 'text/javascript', body: FACE_STUB }));
    await p.click('.tabs button[aria-label="Talk"]'); await wait(900);
    await p.evaluate(() => document.querySelector('.wg-card').click());
    await p.waitForSelector('.tk .tk-key');
    // a made-up head at rest; the stand-in model is slowed to about what a real one takes, so the menu's status line looks like a real device's
    await p.evaluate(() => { window.__face = { u: 0.02, v: 0.15 }; window.__slow = 8; });
    await p.addStyleTag({ content: '.tk-previewbox{display:none!important}' });
    await p.click('.tk >> text=Menu'); await p.waitForSelector('.tk .tk-menu');
    await p.evaluate(() => [...document.querySelectorAll('.tk-menu .tk-set')].find(r => r.querySelector('label').textContent === 'Head pointer').querySelectorAll('.seg button')[0].click());
    await until(() => p.evaluate(() => !!document.querySelector('.hp-cursor') && !/wait/.test(document.querySelector('.hp-cursor').className)), 25000);
    await until(() => p.evaluate(() => /Following the face/.test(document.querySelector('.tk-menu').innerText)), 6000);
    await wait(1200);
    // the menu section, as a whole (a tall window so none of it scrolls), without the ring drawn over it
    const hide = await p.addStyleTag({ content: '.hp-cursor{display:none!important}' });
    await p.setViewportSize({ width: W, height: 3000 }); await wait(700);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.locator('.tk-menu .tk-sec', { hasText: 'Camera gestures' }).screenshot({ path: path.join(OUT, 'talk-head-pointer-menu.png') }); console.log('shot talk-head-pointer-menu');
    await p.setViewportSize({ width: W, height: H });
    await hide.evaluate(e => e.remove());
    // the board with the ring over a key ("Follows your head" puts it exactly there)
    await p.click('.tk .tk-menu >> text=Back to the board'); await wait(500);
    await p.evaluate(() => localStorage.setItem('vheadmode', 'follow'));
    const k = await p.evaluate(() => { const e = [...document.querySelectorAll('.tk-key.letter')].find(x => x.textContent.trim().toLowerCase() === 'f'), r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await p.evaluate(f => { window.__face = f; }, { u: 0.02 - (k.x - W / 2) / (W / 2) * 0.12, v: 0.15 + (k.y - H / 2) / (H / 2) * 0.10 });
    await until(() => p.evaluate(() => ((document.querySelector('.hp-hot') || {}).textContent || '').trim().toLowerCase() === 'f'), 6000);
    await wait(800);
    await p.screenshot({ path: path.join(OUT, 'talk-head-pointer.png') }); console.log('shot talk-head-pointer');
    // parked: an open mouth, held, then relaxed
    const aimF = await p.evaluate(() => window.__face);
    await p.evaluate(f => { window.__face = { ...f, jaw: 1 }; }, aimF); await wait(900);
    await p.evaluate(f => { window.__face = f; }, aimF);
    await until(() => p.evaluate(() => document.querySelector('.hp-cursor.parked') && /pointer parked/.test(document.querySelector('.tk-chips').textContent)), 5000);
    await wait(1600);   // the "Mouth open → pointer parked" note fades back to the steady one
    await p.screenshot({ path: path.join(OUT, 'talk-head-pointer-parked.png') }); console.log('shot talk-head-pointer-parked');
    await p.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
  process.exit(process.exitCode || 0);
})();
