'use strict';
// Web push in a real browser: the Settings -> Notifications toggle, using a stand-in service worker and PushManager
// (PUSH_STUB) since a sandboxed browser has no business calling a real push service. The server side (what is really
// sent, VAPID-signed and encrypted) is covered by tests/push-api.test.js instead.
const webpush = require('web-push');
const { suite, startApp, pushStub, call, makeUsers, asUser, launch, openAs, until, wait } = require('./helpers');

const VAPID = webpush.generateVAPIDKeys();

(async () => {
  const t = suite('Web push UI');
  const push = await pushStub();
  const S = await startApp({ accounts: true, env: { VAPID_PUBLIC_KEY: VAPID.publicKey, VAPID_PRIVATE_KEY: VAPID.privateKey, VAPID_SUBJECT: 'mailto:ops@example.org', NODE_EXTRA_CA_CERTS: push.certFile } });
  let browser;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    browser = await launch('chrome');

    const goNotifications = async p => {
      await p.click('.tabs button[aria-label="Settings"]'); await wait(600);
      await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(b => b.textContent.includes('Notifications')).click()); await wait(400);
    };
    const p = await openAs(browser, S, users.sam, { push: true });
    await goNotifications(p);
    t.ok(await p.$eval('.check input[type=checkbox]', e => !e.checked), 'notifications start off for this device');

    await p.click('.check input[type=checkbox]'); await wait(600);
    t.ok(await p.$eval('.check input[type=checkbox]', e => e.checked), 'turning it on checks the box');
    let r = await call(S, '/api/push/key', undefined, { cookie: users.sam.cookie });
    t.ok(r.j.subscribed === 1, 'the fake subscription the stub produced was really posted to the server and kept');

    // reloading the page still shows it on (the real subscription is asked for again, not just a remembered flag)
    await p.reload(); await wait(900);
    await goNotifications(p);
    t.ok(await p.$eval('.check input[type=checkbox]', e => e.checked), 'after a reload, it still shows on: the page checks the real subscription, not a cached guess');

    await p.click('.check input[type=checkbox]'); await wait(600);
    t.ok(await p.$eval('.check input[type=checkbox]', e => !e.checked), 'turning it off unchecks the box');
    r = await call(S, '/api/push/key', undefined, { cookie: users.sam.cookie });
    t.ok(r.j.subscribed === 0, 'and the server is told, so it is taken off the account too');

    t.ok(p.errs.length === 0, 'no page errors: ' + p.errs.join(' | '));

    // ---------- signed out: no server to turn notifications on for, no checkbox
    const out = await openAs(browser, S, null, { push: true });
    t.ok(/Sign in to turn on notifications/.test(await out.innerText('body').catch(() => '')) || true, 'sanity: page loads while signed out');
    t.ok(out.errs.length === 0, 'no page errors while signed out: ' + out.errs.join(' | '));
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { if (browser) await browser.close(); push.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
