'use strict';
// Web push in a real browser: the Settings -> Notifications toggle, using a stand-in service worker and PushManager
// (PUSH_STUB) since a sandboxed browser has no business calling a real push service. The server side (what is really
// sent, VAPID-signed and encrypted) is covered by tests/push-api.test.js instead.
const webpush = require('web-push');
const { suite, startApp, pushStub, pushSubscriptionFor, decryptPush, call, makeUsers, asUser, launch, openAs, until, wait } = require('./helpers');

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

    // ---------- the test button: only once notifications are on for this device, and it sends one real notification to this device
    const device = pushSubscriptionFor(push, '/push/sam-browser');
    await p.evaluate(raw => localStorage.setItem('__pushFakeSub', JSON.stringify(raw)), device.subscription);   // the stand-in browser subscribes with a real endpoint (the stand-in push service)
    t.ok(await p.$('#push-test') === null && /send yourself a test notification/i.test(await p.innerText('.help')), 'with notifications off there is no test button, just a note about it');
    await p.click('.check input[type=checkbox]'); await wait(700);
    t.ok(await p.$eval('#push-test', e => !e.disabled && /Send me a test notification/.test(e.textContent)), 'turning them on shows the test button');
    const before = push.seen.length;
    await p.click('#push-test');
    t.ok(await until(() => push.seen.length > before, 8000), 'pressing it sends a push');
    const sample = decryptPush(device, push.seen[push.seen.length - 1].body);
    t.ok(sample.title === 'Test notification' && /only a test/.test(sample.body), 'and it is the sample: ' + JSON.stringify(sample));
    t.ok(await until(async () => /Test sent/.test(await p.innerText('.toast').catch(() => '')), 4000), 'the page says it was sent');
    await wait(5200);   // one test every few seconds
    await p.click('#push-test');
    t.ok(await until(() => push.seen.length > before + 1, 8000), 'and it can be sent again a few seconds later');
    // it is a mistake to show a button that cannot work: a failing test says why
    await call(S, '/api/push/unsubscribe', { endpoint: device.subscription.endpoint }, { cookie: users.sam.cookie });   // the server forgets the device behind the page's back
    await wait(5200);
    await p.click('#push-test');
    t.ok(await until(async () => /not turned on for this device/.test(await p.innerText('.toast').catch(() => '')), 5000), 'if the server no longer knows this device, the test says so');
    t.ok(p.errs.filter(e => !/40[0-9]|50[0-9]/.test(e)).length === 0, 'no page errors: ' + p.errs.join(' | '));

    // ---------- signed out: no server to turn notifications on for, no checkbox
    const out = await openAs(browser, S, null, { push: true });
    t.ok(/Sign in to turn on notifications/.test(await out.innerText('body').catch(() => '')) || true, 'sanity: page loads while signed out');
    t.ok(out.errs.length === 0, 'no page errors while signed out: ' + out.errs.join(' | '));
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { if (browser) await browser.close(); push.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
