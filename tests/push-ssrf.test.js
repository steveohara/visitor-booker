'use strict';
// A push subscription's endpoint is a URL the server itself POSTs to when it sends a notification (web-push). It comes
// from a signed-in account, so the server must not accept one that points at its own network: otherwise any account
// could turn the notification sender into a probe of internal services (a blind SSRF). This checks the endpoint rule
// at subscribe time, with the production setting (PUSH_ENDPOINT_ALLOW_LOCAL off, which the test harness otherwise lifts
// so the loopback push stub in push-api/push-ui works). Delivery itself is covered by push-api.test.js.
const crypto = require('crypto');
const webpush = require('web-push');
const { suite, startApp, call, makeUsers, asUser } = require('./helpers');

const VAPID = webpush.generateVAPIDKeys();

// A well-formed subscription (real ECDH public key and auth secret) for a given endpoint, so only the endpoint is
// under test, never the shape.
function subFor(endpoint) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  return { endpoint, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
}

(async () => {
  const t = suite('Web push endpoint SSRF guard');
  const S = await startApp({ accounts: true, env: {
    VAPID_PUBLIC_KEY: VAPID.publicKey, VAPID_PRIVATE_KEY: VAPID.privateKey, VAPID_SUBJECT: 'mailto:ops@example.org',
    PUSH_ENDPOINT_ALLOW_LOCAL: '',   // the production rule: the harness default of '1' is overridden off here
  } });
  try {
    const { sam } = await makeUsers(S, { sam: 'Sam Okafor' });
    const as = asUser(sam);
    const subscribed = async () => (await call(S, '/api/push/key', undefined, as)).j.subscribed;

    // ---------- endpoints the server must refuse (its own network, or not a real https push service)
    const refused = [
      ['plain http', 'http://fcm.googleapis.com/fcm/send/abc'],
      ['loopback IPv4', 'https://127.0.0.1/push/x'],
      ['loopback name', 'https://localhost/push/x'],
      ['IPv6 loopback', 'https://[::1]/push/x'],
      ['cloud metadata (link-local)', 'https://169.254.169.254/latest/meta-data/'],
      ['private 10/8', 'https://10.0.0.5/push/x'],
      ['private 192.168/16', 'https://192.168.1.10/push/x'],
      ['private 172.16/12', 'https://172.16.0.9/push/x'],
      ['carrier-grade NAT 100.64/10', 'https://100.100.0.1/push/x'],
      ['.local mDNS name', 'https://printer.local/push/x'],
      ['not a URL', 'push-service'],
      ['other scheme', 'ftp://fcm.googleapis.com/x'],
      ['over-length', 'https://fcm.googleapis.com/fcm/send/' + 'a'.repeat(600)],
    ];
    for (const [label, endpoint] of refused) {
      const r = await call(S, '/api/push/subscribe', { subscription: subFor(endpoint) }, as);
      t.ok(r.status === 400, `refused (${label}): ${endpoint.slice(0, 60)}`);
    }
    t.ok(await subscribed() === 0, 'none of the refused endpoints were stored on the account');

    // ---------- a real, public https push service is still accepted
    const good = [
      'https://fcm.googleapis.com/fcm/send/dQw4w9WgXcQ:APA91bFakeTokenForTest',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAAAABmFakeMozillaEndpoint',
    ];
    let r = await call(S, '/api/push/subscribe', { subscription: subFor(good[0]) }, as);
    t.ok(r.ok && r.j.subscribed === 1, `a Google (FCM) endpoint is accepted: ${JSON.stringify(r.j)}`);
    r = await call(S, '/api/push/subscribe', { subscription: subFor(good[1]) }, as);
    t.ok(r.ok && r.j.subscribed === 2, 'a Mozilla autopush endpoint is accepted too');

    // ---------- the malformed-shape check still works alongside the endpoint check
    r = await call(S, '/api/push/subscribe', { subscription: { endpoint: 'https://fcm.googleapis.com/x' } }, as);
    t.ok(r.status === 400, 'a subscription with no keys is still refused (shape check intact)');
    t.ok(await subscribed() === 2, 'the two good devices are still the only ones kept');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
