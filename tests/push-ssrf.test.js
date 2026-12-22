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
      // Ways of writing the same private address that a simple text check misses.
      ['IPv4-mapped IPv6, hex form (what the URL parser makes of ::ffff:127.0.0.1)', 'https://[::ffff:127.0.0.1]/push/x'],
      ['IPv4-mapped IPv6, written in hex', 'https://[::ffff:7f00:1]/push/x'],
      ['IPv4-mapped cloud metadata address', 'https://[::ffff:a9fe:a9fe]/latest/meta-data/'],
      ['IPv4-compatible IPv6', 'https://[::7f00:1]/push/x'],
      ['NAT64 form of 127.0.0.1', 'https://[64:ff9b::7f00:1]/push/x'],
      ['6to4 form of 10.0.0.1', 'https://[2002:0a00:0001::]/push/x'],
      ['IPv6 multicast', 'https://[ff02::1]/push/x'],
      ['a name with a dot on the end (localhost.)', 'https://localhost./push/x'],
      ['a name under localhost with a dot on the end', 'https://printer.localhost./push/x'],
      ['a .local name with a dot on the end', 'https://printer.local./push/x'],
      ['decimal form of 127.0.0.1', 'https://2130706433/push/x'],
      ['hex form of 127.0.0.1', 'https://0x7f000001/push/x'],
      ['octal form of 127.0.0.1', 'https://0177.0.0.1/push/x'],
      ['short form of 127.0.0.1', 'https://127.1/push/x'],
      ['credentials in front of a private host', 'https://fcm.googleapis.com@127.0.0.1/push/x'],
      ['IETF protocol assignments 192.0.0.0/24', 'https://192.0.0.8/push/x'],
      ['benchmarking range 198.18.0.0/15', 'https://198.19.0.1/push/x'],
      ['multicast 224.0.0.1', 'https://224.0.0.1/push/x'],
      ['reserved 240.0.0.1', 'https://240.0.0.1/push/x'],
      ['broadcast', 'https://255.255.255.255/push/x'],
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

    // ---------- a name that pointed somewhere public when it was added, and points inside by the time a notification is sent (DNS rebinding)
    // The subscription is written straight into the data, as if "localhost." had resolved to a public address when it was added. Sending must not connect.
    const net = require('net');
    let connections = 0;
    const listener = net.createServer(sock => { connections++; sock.destroy(); });
    await new Promise(ok => listener.listen(0, '127.0.0.1', ok));
    const port = listener.address().port, bait = subFor(`https://localhost.:${port}/push/rebind`);
    await S.patchDb(d => { const u = d.users.find(x => x.id === sam.id); u.pushSubs.push({ ...bait, addedAt: Date.now() }); });
    r = await call(S, '/api/push/test', { endpoint: bait.endpoint }, as);
    await new Promise(ok => setTimeout(ok, 400));
    t.ok(r.status === 502 && connections === 0, `a push to a name that points at the server's own network is not sent: answer ${r.status}, connections made to the local port: ${connections}`);
    listener.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
