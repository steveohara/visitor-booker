'use strict';
// Takes the Help screenshot for choosing the camera: settings-camera-choice (the top of Settings → Gestures on a machine with several cameras)
//   node tests/screenshots/camera-choice.js                  writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/camera-choice.js   writes somewhere else, to look at them first
// Made up, in a throwaway copy of the app. Chrome's fake cameras (three) are given the names of a real machine's cameras, the face model is a
// stand-in, and the picture itself (a test pattern) is hidden.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, makeUsers, launch, openAs, wait, until } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome', ['--use-fake-device-for-media-stream=device-count=3', '--use-fake-ui-for-media-stream']);
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const init = Function(`
      const names = ['Integrated Webcam', 'USB Camera', 'Document Camera'], md = navigator.mediaDevices, real = md.enumerateDevices.bind(md);
      md.enumerateDevices = async () => { let i = 0; return (await real()).map(d => d.kind === 'videoinput' ? { deviceId: d.deviceId, kind: d.kind, groupId: d.groupId, label: names[i++] || '' } : d); };
    `);
    const p = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 2, face: true, path: '/settings/gestures', init, gestures: { on: true } });
    await p.waitForSelector('.gx-card');
    await until(() => p.evaluate(() => /Using: /.test(document.querySelector('.gx-card').innerText)), 25000);
    await p.addStyleTag({ content: '.tk-previewbox{display:none!important}' }); await wait(300);
    const card = await p.locator('.gx-card').boundingBox(), sel = await p.locator('.gx-card select[aria-label^="Which camera"]').boundingBox();
    const using = await p.locator('.gx-card .tk-note[role=status]').first().boundingBox();
    await p.screenshot({ path: path.join(OUT, 'settings-camera-choice.png'), clip: { x: card.x, y: card.y, width: card.width, height: Math.max(sel.y + sel.height, using.y + using.height) - card.y + 24 } });
    console.log('shot settings-camera-choice');
    await p.ctx.close();
  } finally { await browser.close(); await S.close(); }
})().catch(e => { console.error(e); process.exit(1); });
