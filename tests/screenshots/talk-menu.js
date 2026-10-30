'use strict';
// Takes the Help screenshot of the Talk board's menu: talk-menu
//   node tests/screenshots/talk-menu.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/talk-menu.js     writes somewhere else, to look at them first
// Everything is made up, in a throwaway copy of the app. The browser's own text-to-speech voice list is stood in for
// (English voices are not installed on every machine that builds the Help), so the Voice row always has something to show.
const fs = require('fs');
const path = require('path');
const { ROOT, startApp, call, makeUsers, asUser, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

const VOICE_STUB = () => {
  const voices = [{ voiceURI: 'v1', name: 'Daniel', lang: 'en-GB' }, { voiceURI: 'v2', name: 'Martha', lang: 'en-GB' }];
  Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, pending: false, paused: false,
    speak() {}, cancel() {}, resume() {}, getVoices() { return voices; }, addEventListener() {} }, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
};

(async () => {
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const board = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    const p = await openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1.5, path: '/talk/' + board.id, init: VOICE_STUB });
    await p.waitForSelector('.tk .tk-key');
    await p.click('.tk >> text=Menu'); await p.waitForSelector('.tk .tk-menu'); await wait(600);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.screenshot({ path: path.join(OUT, 'talk-menu.png') }); console.log('shot talk-menu');
    await p.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); await S.close(); }
  process.exit(process.exitCode || 0);
})();
