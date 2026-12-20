'use strict';
// Takes the Help screenshots for the Settings tab: account-settings (the Account section), settings-sounds,
// settings-notifications (the Notifications section, switched on), settings-voice (Your voice, in the Sounds section).
//   node tests/screenshots/settings.js                    writes into help/src/assets/screenshots/
//   OUT=/tmp/shots node tests/screenshots/settings.js     writes somewhere else, to look at them first
// (The Gestures section is taken by tests/screenshots/gestures.js.) Everything is made up, in a throwaway copy of the app.
const fs = require('fs');
const path = require('path');
const webpush = require('web-push');
const { ROOT, startApp, pushStub, call, makeUsers, asUser, launch, openAs, wait } = require('../helpers');

const OUT = process.env.OUT || path.join(ROOT, 'help', 'src', 'assets', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const push = await pushStub();
  const VAPID = webpush.generateVAPIDKeys();
  const S = await startApp({ accounts: true, env: { VAPID_PUBLIC_KEY: VAPID.publicKey, VAPID_PRIVATE_KEY: VAPID.privateKey, VAPID_SUBJECT: 'mailto:ops@example.org', NODE_EXTRA_CA_CERTS: push.certFile } });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', location: "Rowan Ward, St Helen's Hospital" } }, { ...S.adminHeaders, ...asUser(users.sam) });
    // a device that lists a few voices, so the picture shows the choice (the headless browser has none of its own)
    const voices = () => { const v = [{ voiceURI: 'daniel', name: 'Daniel', lang: 'en-GB' }, { voiceURI: 'samantha', name: 'Samantha', lang: 'en-US' }, { voiceURI: 'moira', name: 'Moira', lang: 'en-IE' }]; window.speechSynthesis.getVoices = () => v; };
    for (const [name, where, height] of [['account-settings', '/settings', 900], ['settings-sounds', '/settings/sounds', 800]]) {
      const p = await openAs(browser, S, users.sam, { viewport: { width: 430, height }, scale: 2, scheme: process.env.SCHEME || 'light', path: where, init: voices });
      await p.waitForSelector('.view .seg'); await wait(1200);
      await p.evaluate(() => document.activeElement && document.activeElement.blur());
      await p.screenshot({ path: path.join(OUT, name + '.png') }); console.log('shot', name);
      await p.ctx.close();
    }
    // notifications, switched on (a stand-in service worker and PushManager; see PUSH_STUB in tests/helpers.js)
    const np = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 560 }, scale: 2, scheme: process.env.SCHEME || 'light', path: '/settings/notifications', push: true });
    await np.waitForSelector('.view .seg'); await wait(900);
    await np.click('.check input[type=checkbox]'); await wait(700);
    await np.evaluate(() => document.activeElement && document.activeElement.blur());
    await np.screenshot({ path: path.join(OUT, 'settings-notifications.png') }); console.log('shot settings-notifications');
    await np.ctx.close();
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); push.close(); await S.close(); }
  process.exit(process.exitCode || 0);
})();
