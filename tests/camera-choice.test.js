'use strict';
// Choosing the camera for face gestures and the head pointer. A computer or a bedside terminal can have several cameras (a built-in one, an infrared
// one, a document camera). Settings lists them when there is more than one, remembers the choice on the device, and with no choice the app prefers the
// front-facing one: when the browser hands over an infrared or a rear camera, a camera whose name says it faces the user is used instead.
// Chrome's fake cameras stand in (three of them), and in the second part their names are replaced in the page to look like a real machine's.
const { suite, startApp, makeUsers, launch, openAs, wait, until } = require('./helpers');

(async () => {
  const t = suite('Choosing the camera');
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome', ['--use-fake-device-for-media-stream=device-count=3', '--use-fake-ui-for-media-stream']);
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    // names the three fake cameras like the cameras of a real machine (set by the list below), and records every stream the page was given
    // (built from text, because a function given to the page is sent as text and cannot see this file's variables)
    const names = list => Function(`
      window.__names = ${JSON.stringify(list)}; window.__tracks = []; window.__asked = [];
      const md = navigator.mediaDevices, realList = md.enumerateDevices.bind(md), realGet = md.getUserMedia.bind(md);
      md.enumerateDevices = async () => { let i = 0; return (await realList()).map(d => d.kind === 'videoinput' ? { deviceId: d.deviceId, kind: d.kind, groupId: d.groupId, label: window.__names[i++] || '' } : d); };
      md.getUserMedia = async c => { window.__asked.push(JSON.stringify(c.video)); const s = await realGet(c); window.__tracks.push(s.getVideoTracks()[0]); return s; };
    `);
    const open = (list, extra) => openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1, face: true, path: '/settings/gestures', init: names(list), ...extra });
    const select = p => p.locator('.gx-card select[aria-label="Which camera to use for face gestures and the head pointer"]');
    const live = p => p.evaluate(() => { const tr = window.__tracks[window.__tracks.length - 1]; return tr && tr.readyState === 'live' ? tr.getSettings().deviceId : ''; });
    const camOn = p => p.evaluate(() => [...document.querySelectorAll('.gx-card .tk-set')].find(r => r.querySelector('label').textContent === 'Camera on this device').querySelectorAll('.seg button')[0].click());

    // ---------- a choice, kept on the device
    let p = await open(['Integrated Webcam', 'USB Camera', 'Document Camera']);
    await p.waitForSelector('.gx-card');
    t.ok(await until(async () => await select(p).count() === 1, 6000), 'with three cameras, Settings has a Camera choice');
    const opts = await select(p).evaluate(e => [...e.options].map(o => o.textContent));
    t.ok(opts.join('|') === 'Automatic (the front camera)|Integrated Webcam|USB Camera|Document Camera' && await select(p).inputValue() === '', `it lists Automatic first and chosen, then each camera by name (${opts.join(', ')})`);
    const ids = await select(p).evaluate(e => [...e.options].map(o => o.value));
    await select(p).selectOption(ids[2]); await wait(300);
    t.ok((await p.evaluate(() => JSON.parse(localStorage.getItem('vgestures')))).cam === ids[2], 'choosing one saves it on this device');
    await camOn(p);
    t.ok(await until(async () => await live(p) === ids[2], 20000), 'and turning the camera on uses that camera');
    t.ok(await until(() => p.$eval('.gx-card', e => /Using: USB Camera/.test(e.innerText)), 5000), 'the page says which camera is in use');
    await select(p).selectOption(ids[3]);
    t.ok(await until(async () => await live(p) === ids[3], 20000), 'choosing another while the camera is on switches to it');
    t.ok(await p.evaluate(() => window.__tracks.filter(x => x.readyState === 'live').length) === 1, 'and lets the first one go');
    await p.reload(); await p.waitForSelector('.gx-card');
    t.ok(await until(async () => await select(p).count() === 1 && await select(p).inputValue() === ids[3], 8000), 'the choice is still there after the page is reloaded');
    await select(p).selectOption('');
    t.ok((await p.evaluate(() => JSON.parse(localStorage.getItem('vgestures')))).cam === '', 'Automatic can be chosen again');
    await p.ctx.close();

    // ---------- one camera: nothing to choose
    const one = await openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1, face: true, path: '/settings/gestures',
      init: () => { const md = navigator.mediaDevices, real = md.enumerateDevices.bind(md); md.enumerateDevices = async () => (await real()).filter((d, i, a) => d.kind !== 'videoinput' || a.findIndex(x => x.kind === 'videoinput') === i); } });
    await one.waitForSelector('.gx-card'); await wait(800);
    t.ok(await select(one).count() === 0, 'with only one camera there is no Camera choice to show');
    await one.ctx.close();

    // ---------- Automatic: an infrared camera that the browser offers first is passed over for the front camera
    p = await open(['Integrated IR Camera', 'Integrated Webcam', 'Document Camera'], { gestures: { on: true } });
    await p.waitForSelector('.gx-card');
    t.ok(await until(async () => (await p.evaluate(() => window.__tracks.length)) >= 1, 25000), 'the camera starts by itself (it was left on)');
    t.ok(await until(async () => await select(p).count() === 1, 6000), 'and the Camera choice is there');
    const ids2 = await select(p).evaluate(e => [...e.options].map(o => o.value));
    t.ok(await until(async () => await live(p) === ids2[2], 20000), `Automatic ends up on the camera named Integrated Webcam, not the infrared one the browser offered first (${await live(p) === ids2[2]})`);
    t.ok(await p.evaluate(() => window.__tracks.filter(x => x.readyState === 'live').length) === 1 && await p.evaluate(() => window.__tracks.length) === 2, 'the infrared one was let go, so only one camera is open');
    t.ok(await until(() => p.$eval('.gx-card', e => /Using: Integrated Webcam/.test(e.innerText)), 5000), 'and the page says so');
    await p.ctx.close();

    // ---------- Automatic: names that give no reason to swap leave the browser's pick alone (one camera opened, once)
    p = await open(['Integrated Webcam', 'USB Camera', 'Document Camera'], { gestures: { on: true } });
    await p.waitForSelector('.gx-card');
    t.ok(await until(async () => (await p.evaluate(() => window.__tracks.length)) >= 1, 25000), 'the camera starts');
    await wait(1500);
    t.ok(await p.evaluate(() => window.__tracks.length) === 1 && /facingMode/.test(await p.evaluate(() => window.__asked[0])), 'when the first camera is already the front one it is not changed, and it is asked for as the camera facing the user');
    await p.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); }
  t.done();
})();
