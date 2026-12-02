'use strict';
// Take photo in a real browser. A computer's browser ignores the "capture" hint on a file input and only opens its file picker, so on a computer Take photo opens
// the camera in the page (cameraSheet): a live picture, Take photo and Cancel. Checked here with the Timetable's photo screen (which sends the picture to the
// stand-in AI service, tests/fake-ai.js) and a visit's Add a picture, in Chrome with a camera that draws a made-up page: the picture is taken and used, at the
// camera's size; Cancel, Escape and taking the photo all switch the camera off; Escape closes only the camera, not the Timetable under it; a camera that is
// refused, missing or busy is explained in words with Choose a picture instead. On a touch screen (Chrome and WebKit, as on an iPad) Take photo still uses the
// device's own camera screen (the file input with capture).
const { suite, startApp, makeUsers, call, launch, openAs, wait, until } = require('./helpers');
const { startFakeAi } = require('./fake-ai');

const KEY = 'test-ai-key-0123456789';
// A camera for the page: a canvas with a printed-looking grid, as a stream, at 1280 x 720. Every stream handed out is kept (window.__streams) so a test can
// see that its tracks were stopped. window.__camFail makes the next request fail with that error name.
const FAKE_CAMERA = () => {
  window.__streams = []; window.__camAsks = [];
  const real = navigator.mediaDevices && navigator.mediaDevices.getUserMedia && navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  if (!navigator.mediaDevices) return;
  navigator.mediaDevices.getUserMedia = async c => {
    window.__camAsks.push(JSON.stringify(c));
    if (window.__camFail) { const n = window.__camFail; window.__camFail = null; throw new DOMException('refused for the test', n); }
    if (!c || !c.video || c.video.facingMode !== 'environment') return real(c);   // anything else (face tracking) is left alone
    const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720;
    const g = cv.getContext('2d');
    const paint = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, 1280, 720); g.strokeStyle = '#333'; for (let x = 80; x <= 1200; x += 224) { g.beginPath(); g.moveTo(x, 60); g.lineTo(x, 660); g.stroke(); } for (let y = 60; y <= 660; y += 60) { g.beginPath(); g.moveTo(80, y); g.lineTo(1200, y); g.stroke(); } g.fillStyle = '#000'; g.font = '28px sans-serif'; g.fillText('Physiotherapy', 100, 160); };
    paint(); const iv = setInterval(paint, 100);
    const s = cv.captureStream(15); s.getTracks()[0].addEventListener('ended', () => clearInterval(iv));
    window.__streams.push(s);
    return s;
  };
};
const live = p => p.evaluate(() => window.__streams.filter(s => s.getTracks().some(t => t.readyState === 'live')).length);

async function desktop(t, S, fake, users, browser) {
  const p = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 1180, height: 820 }, scale: 1, init: FAKE_CAMERA });
  await p.waitForSelector('.actions button');
  await p.getByRole('button', { name: 'Timetable', exact: true }).click(); await p.waitForSelector('.ttg-scan');
  await p.locator('.ttg-scan').click(); await p.waitForSelector('.ttg-scan-box');
  let chooser = false; p.on('filechooser', () => { chooser = true; });

  // ---------- Cancel
  await p.locator('.ttg-scan-box button:has-text("Take photo")').click();
  await p.waitForSelector('.pcam');
  await until(async () => !(await p.locator('.pcam button:has-text("Take photo")').isDisabled()), 6000, 100);
  t.ok(!chooser, 'chrome desktop: Take photo does not open the file picker');
  t.ok(await p.evaluate(() => { const v = document.querySelector('.pcam-video'); return v.videoWidth === 1280 && v.videoHeight === 720 && !v.paused; }), 'it shows the live camera at its full size');
  t.ok(await p.evaluate(() => getComputedStyle(document.querySelector('.pcam-video')).transform === 'none'), 'not mirrored, so writing reads the right way round');
  t.ok(JSON.parse((await p.evaluate(() => window.__camAsks))[0]).video.facingMode === 'environment', 'it asks for the camera that faces away, where there is one');
  t.ok(/Hold the page flat/.test(await p.locator('.pcam-status').innerText()), 'and says what to do');
  await wait(200);
  t.ok((await p.evaluate(() => document.activeElement.textContent)).includes('Take photo'), 'Take photo has the focus');
  t.ok(await live(p) === 1, 'the camera is on');
  await p.locator('.pcam button:has-text("Cancel")').click();
  await until(async () => (await p.locator('.pcam').count()) === 0, 3000, 50);
  t.ok(await live(p) === 0 && await p.locator('.ttg-scan-box').count() === 1, 'Cancel switches the camera off and goes back to the photo screen');

  // ---------- Escape closes only the camera
  await p.locator('.ttg-scan-box button:has-text("Take photo")').click();
  await p.waitForSelector('.pcam'); await until(async () => (await live(p)) === 1, 6000, 100);
  await p.keyboard.press('Escape');
  await until(async () => (await p.locator('.pcam').count()) === 0, 3000, 50);
  t.ok(await live(p) === 0, 'Escape switches the camera off');
  t.ok(await p.locator('.ttg-scan-box').count() === 1 && await p.locator('.ttg-sheet').count() === 1, 'and closes only the camera, not the Timetable under it');

  // ---------- taking the photo
  fake.reset(); fake.answer = { dayNames: 'named', entries: [{ days: ['Mon'], start: '10:00', end: '11:00', title: 'Physiotherapy' }] };
  await p.locator('.ttg-scan-box button:has-text("Take photo")').click();
  await p.waitForSelector('.pcam'); await until(async () => !(await p.locator('.pcam button:has-text("Take photo")').isDisabled()), 6000, 100);
  await p.locator('.pcam button:has-text("Take photo")').dblclick();
  await p.waitForSelector('text=Check what was found', { timeout: 15000 });
  t.ok(await live(p) === 0, 'taking the photo switches the camera off');
  t.ok(fake.requests.length === 1, 'a double press takes one photo, not two: ' + fake.requests.length);
  const img = fake.requests[0] && fake.requests[0].images[0];
  t.ok(/^data:image\/jpeg;base64,/.test(img || ''), 'the photo is sent on to be read, as a JPEG');
  const size = await p.evaluate(src => new Promise(r => { const i = new Image(); i.onload = () => r([i.width, i.height]); i.src = src; }), img);
  t.ok(size[0] === 1280 && size[1] === 720, 'at the camera\'s size (it is under the 2000 pixels the Timetable asks for): ' + size);
  t.ok(/Physiotherapy/.test(await p.locator('.ttg-box').innerText()), 'and what was read is shown');

  // ---------- a camera that cannot be used
  await p.locator('button:has-text("Try another photo")').click(); await p.waitForSelector('.ttg-scan-box');
  for (const [name, want] of [['NotAllowedError', /not allowed.*browser\u2019s settings/], ['NotFoundError', /No camera was found/], ['NotReadableError', /used by another app/]]) {
    await p.evaluate(n => { window.__camFail = n; }, name);
    await p.locator('.ttg-scan-box button:has-text("Take photo")').click();
    await p.waitForSelector('.pcam-problem', { timeout: 4000 });
    const msg = await p.locator('.pcam-status').innerText();
    t.ok(want.test(msg) && (await p.locator('.pcam-status').getAttribute('role')) === 'alert', `${name} is explained in words: ${msg}`);
    t.ok(await p.locator('.pcam button:has-text("Take photo")').isHidden() && await p.locator('.pcam button:has-text("Choose a picture instead")').isVisible(), 'and Choose a picture instead is offered in place of Take photo');
    if (name === 'NotAllowedError') {
      chooser = false;
      await p.locator('.pcam button:has-text("Choose a picture instead")').click();
      await until(() => chooser, 3000, 50).catch(() => {});
      await until(async () => (await p.locator('.pcam').count()) === 0, 3000, 50).catch(() => {});
      t.ok(chooser && await p.locator('.pcam').count() === 0, 'which closes the camera window and opens the file picker');
    } else { await p.locator('.pcam button:has-text("Cancel")').click(); await until(async () => (await p.locator('.pcam').count()) === 0, 3000, 50); }
  }
  t.ok(p.errs.length === 0, 'no errors in the page: ' + p.errs.join(' | '));
  await p.ctx.close();

  // ---------- a visit's Add a picture uses the same camera
  const day = (await call(S, '/api/week?days=14', undefined, { cookie: users.sam.cookie })).j.days.find(d => d.slots.some(s => !s.past && !s.full && !s.block));
  const slot = day.slots.find(s => !s.past && !s.full && !s.block);
  const bk = await call(S, '/api/book', { name: 'Sam', date: day.date, start: slot.start, partySize: 1 }, { cookie: users.sam.cookie });
  const v = await openAs(browser, S, users.sam, { path: '/', viewport: { width: 430, height: 900 }, scale: 1, init: FAKE_CAMERA });
  await v.waitForSelector('.pill.addpic', { timeout: 10000 });
  await v.locator('.pill.addpic').first().click();
  await v.waitForSelector('.sheet button:has-text("Take photo")');
  await v.locator('.sheet button:has-text("Take photo")').last().click();
  await v.waitForSelector('.pcam'); await until(async () => !(await v.locator('.pcam button:has-text("Take photo")').isDisabled()), 6000, 100);
  await v.locator('.pcam button:has-text("Take photo")').click();
  const photos = async () => JSON.stringify((await call(S, '/api/week?days=14', undefined, { cookie: users.sam.cookie })).j.days.find(d => d.date === day.date).slots.find(s => s.start === slot.start).bookings.find(b => b.mine).photos || []);
  await until(async () => (await photos()).includes('.jpg'), 8000, 150).catch(() => {});
  t.ok(bk.ok && (await photos()).includes('.jpg'), 'a visit picture taken with the camera on a computer is added to the visit: ' + await photos());
  t.ok(await live(v) === 0 && v.errs.length === 0, 'and the camera is off afterwards, with no errors: ' + v.errs.join(' | '));
  await v.ctx.close();
}

async function touch(t, S, users, browser, kind) {
  const p = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 820, height: 1180 }, scale: 1, touch: true, init: FAKE_CAMERA });
  await p.waitForSelector('.actions button');
  await p.getByRole('button', { name: 'Timetable', exact: true }).click(); await p.waitForSelector('.ttg-scan');
  await p.locator('.ttg-scan').click(); await p.waitForSelector('.ttg-scan-box');
  const coarse = await p.evaluate(() => matchMedia('(any-pointer:coarse)').matches);
  const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), p.locator('.ttg-scan-box button:has-text("Take photo")').click()]);
  const capture = fc ? await fc.element().evaluate(e => e.getAttribute('capture')) : null;
  t.ok(coarse && fc && capture === 'environment' && await p.locator('.pcam').count() === 0, `${kind} touch screen: Take photo uses the device's own camera screen (capture=${capture})`);
  t.ok((await p.evaluate(() => window.__camAsks.length)) === 0, `${kind} touch screen: and the page does not open the camera itself`);
  await p.ctx.close();
}

(async () => {
  const t = suite('Take photo');
  const fake = await startFakeAi({ key: KEY });
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', DO_INFERENCE_API_KEY: KEY, DO_INFERENCE_URL: fake.base } });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const chrome = await launch('chrome'); browsers.push(chrome);
    await desktop(t, S, fake, users, chrome);
    await touch(t, S, users, chrome, 'chrome');
    const webkit = await launch('webkit'); browsers.push(webkit);
    await touch(t, S, users, webkit, 'webkit');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); await fake.close(); }
  process.exit(t.done() ? 1 : 0);
})();
