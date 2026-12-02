'use strict';
// Takes the Help screenshots for filling the timetable from a photo: admin-timetable-photo-button, admin-timetable-photo, admin-timetable-photo-camera, admin-timetable-photo-check, operator-ai
//   node tests/screenshots/timetable-photo.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/timetable-photo.js     writes somewhere else, to look at them first
//   SCHEME=dark                                                  takes them in dark mode (look at them; the Help uses light)
// Everything is made up, in a throwaway copy of the app. The AI service is the stand-in in tests/fake-ai.js, which answers with the timetable below.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, makeUsers, call, launch, openAs, wait } = require('../helpers');
const { startFakeAi } = require('../fake-ai');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const scheme = process.env.SCHEME || 'light';
const KEY = 'demo-key-0123456789';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUAAScy0lUAAAAASUVORK5CYII=', 'base64');
const SHEET = {
  readable: true, dayNames: 'assumed', problems: ['A note under Friday afternoon is cut off at the edge of the photo.'],
  entries: [
    { days: ['Mon', 'Wed', 'Fri'], start: '09:30', end: '10:30', title: 'Physiotherapy', note: 'Gym, ground floor' },
    { days: ['Tue', 'Thu'], start: '10:00', end: '11:00', title: 'Occupational therapy', note: 'Kitchen skills room' },
    { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], start: '12:30', end: '13:30', title: 'Lunch and rest' },
    { days: ['Mon', 'Wed'], start: '14:00', end: '14:45', title: 'Speech therapy' },
    { days: ['Thu'], start: '15:00', end: '15:30', title: 'Hearing test', note: 'Audiology', handwritten: true },
  ],
};

// The camera on a computer, for admin-timetable-photo-camera: a made-up printed timetable drawn on a canvas, slightly turned, on a grey desk.
const SHEET_CAMERA = () => {
  navigator.mediaDevices.getUserMedia = async () => {
    const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720;
    const g = cv.getContext('2d');
    g.fillStyle = '#8a8f98'; g.fillRect(0, 0, 1280, 720);
    g.save(); g.translate(640, 360); g.rotate(-0.03); g.translate(-470, -330);
    g.fillStyle = '#fdfdfb'; g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 18; g.fillRect(0, 0, 940, 660); g.shadowBlur = 0;
    const cols = 6, x0 = 40, y0 = 70, cw = 145, rh = 64, times = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'];
    g.fillStyle = '#222'; g.font = 'bold 26px Arial'; g.fillText('Weekly therapy timetable', x0, 45);
    g.strokeStyle = '#555'; g.lineWidth = 1.5;
    for (let c = 0; c <= cols; c++) { g.beginPath(); g.moveTo(x0 + (c ? 120 + (c - 1) * cw : 0), y0); g.lineTo(x0 + (c ? 120 + (c - 1) * cw : 0), y0 + rh * times.length); g.stroke(); }
    for (let rr = 0; rr <= times.length; rr++) { g.beginPath(); g.moveTo(x0, y0 + rr * rh); g.lineTo(x0 + 120 + 5 * cw, y0 + rr * rh); g.stroke(); }
    g.font = '19px Arial'; times.forEach((t, i) => g.fillText(t, x0 + 12, y0 + i * rh + 38));
    const cell = (c, r, n, text, fill) => { const x = x0 + 120 + c * cw, y = y0 + r * rh; g.fillStyle = fill; g.fillRect(x + 1, y + 1, cw - 2, rh * n - 2); g.fillStyle = '#111'; g.font = '17px Arial'; text.split('|').forEach((l, k) => g.fillText(l, x + 8, y + 26 + k * 21)); };
    for (const c of [0, 2, 4]) cell(c, 0, 2, 'Physiotherapy|Gym', '#e6f0fb');
    for (const c of [1, 3]) cell(c, 1, 1, 'OT|Kitchen', '#eaf6ec');
    for (let c = 0; c < 5; c++) cell(c, 3, 2, 'Lunch and rest', '#fbf1e2');
    for (const c of [0, 2]) cell(c, 5, 1, 'Speech therapy', '#f1ebfb');
    g.fillStyle = '#1d3f9a'; g.font = 'italic 22px "Comic Sans MS", cursive'; g.fillText('Hearing test 3pm', x0 + 120 + 3 * cw + 4, y0 + 6 * rh + 36);
    g.restore();
    return cv.captureStream(10);
  };
};

async function shotCheck(p) {
  await p.setInputFiles('.ttg-scan-box input[type=file]:not([capture])', { name: 'sheet.png', mimeType: 'image/png', buffer: PNG });
  await p.waitForSelector('text=Check what was found');
  await p.locator('summary:has-text("What is on it now")').click(); await wait(500);
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable-photo-check.png') }); console.log('shot admin-timetable-photo-check');
}

(async () => {
  const fake = await startFakeAi({ key: KEY });
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', DO_INFERENCE_API_KEY: KEY, DO_INFERENCE_URL: fake.base } });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' }), M = { cookie: users.sam.cookie };
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret' } }, M);
    for (const item of [
      { title: 'Physiotherapy', days: [1, 3, 5], start: '10:00', end: '11:00', note: 'Gym', color: 'red' },
      { title: 'Lunch', days: [1, 2, 3, 4, 5], start: '12:30', end: '13:30', color: 'orange' },
      { title: 'Group activity', days: [2, 4], start: '15:00', end: '16:00' },
    ]) await call(S, '/api/admin/timetable', { item }, M);
    fake.answer = SHEET;

    const p = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 430, height: 1300 }, scale: 2, scheme });
    await p.waitForSelector('.actions button');
    await p.getByRole('button', { name: 'Timetable', exact: true }).click();
    await p.waitForSelector('.ttg-scan'); await wait(900);
    const top = await p.locator('.ttg-top').boundingBox();
    await p.screenshot({ path: path.join(OUT, 'admin-timetable-photo-button.png'), clip: { x: top.x - 8, y: top.y - 8, width: top.width + 16, height: top.height + 16 } }); console.log('shot admin-timetable-photo-button');
    await p.locator('.ttg-scan').click(); await p.waitForSelector('.ttg-scan-box'); await wait(400);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable-photo.png') }); console.log('shot admin-timetable-photo');
    await p.ctx.close();
    // The camera on a computer: a wider window, as it is a computer's camera
    const w = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 1180, height: 820 }, scale: 1.5, scheme, init: SHEET_CAMERA });
    await w.waitForSelector('.actions button');
    await w.getByRole('button', { name: 'Timetable', exact: true }).click(); await w.waitForSelector('.ttg-scan');
    await w.locator('.ttg-scan').click(); await w.waitForSelector('.ttg-scan-box');
    await w.locator('.ttg-scan-box button:has-text("Take photo")').click();
    await w.waitForSelector('.pcam button.primary:not([disabled])'); await wait(900);
    await w.evaluate(() => document.activeElement && document.activeElement.blur());
    await w.locator('.sheet').last().screenshot({ path: path.join(OUT, 'admin-timetable-photo-camera.png') }); console.log('shot admin-timetable-photo-camera');
    await w.ctx.close();
    const p2 = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 430, height: 1300 }, scale: 2, scheme });
    await p2.waitForSelector('.actions button');
    await p2.getByRole('button', { name: 'Timetable', exact: true }).click(); await p2.waitForSelector('.ttg-scan');
    await p2.locator('.ttg-scan').click(); await p2.waitForSelector('.ttg-scan-box');
    await shotCheck(p2);
    await p2.ctx.close();

    const o = await openAs(browser, S, users.sam, { path: '/admin/operator', viewport: { width: 430, height: 2400 }, scale: 2, scheme });
    await o.waitForSelector('select[aria-label="The model that reads printed timetables"]', { timeout: 30000 }); await wait(800);
    await o.evaluate(() => document.activeElement && document.activeElement.blur());
    await o.locator('.help', { hasText: 'Reading printed timetables (AI)' }).screenshot({ path: path.join(OUT, 'operator-ai.png') }); console.log('shot operator-ai');
    await o.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); await fake.close(); }
})();
