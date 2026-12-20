'use strict';
// Web push on the server: an extra channel alongside email, never instead of it. A stand-in HTTPS server plays the
// push service; subscriptions use a real ECDH keypair, so the server really VAPID-signs and really encrypts
// (RFC 8291/8292, via the `web-push` package), and the test decrypts it itself to check the content, not just that a
// request was made.
const webpush = require('web-push');
const { suite, startApp, pushStub, pushSubscriptionFor, decryptPush, call, makeUsers, asUser, until, wait } = require('./helpers');

const VAPID = webpush.generateVAPIDKeys();

(async () => {
  const t = suite('Web push API');
  const push = await pushStub();
  const S = await startApp({ accounts: true, env: {
    MASTER_ACCOUNT: 'sam@example.com',
    VAPID_PUBLIC_KEY: VAPID.publicKey, VAPID_PRIVATE_KEY: VAPID.privateKey, VAPID_SUBJECT: 'mailto:ops@example.org',
    NODE_EXTRA_CA_CERTS: push.certFile,
  } });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]);
    const lastPush = () => push.seen[push.seen.length - 1];
    const emailCount = () => S.mail.mails.length;
    const adminResp = await call(S, '/api/admin/users/admin', { id: users.priya.id, admin: true }, as('sam'));   // Sam (master) makes Priya an admin too, so the "another admin" alert has someone to reach
    const accountAdminsOn = adminResp.ok;
    t.ok(accountAdminsOn, 'Sam (master) can make Priya an admin too: ' + JSON.stringify(adminResp.j));

    // ---------- the status and the key
    let r = await call(S, '/api/push/key', undefined, as('sam'));
    t.ok(r.ok && r.j.enabled === true && r.j.publicKey === VAPID.publicKey && r.j.subscribed === 0, 'push is enabled, the public key is sent, and Sam has no devices yet');
    r = await call(S, '/api/week', undefined, as('sam'));
    t.ok(r.j.config.pushPublicKey === VAPID.publicKey, 'the public key is also in the ordinary bootstrap config, so a signed-out page can register a subscription the moment someone signs in');

    // ---------- subscribing and unsubscribing
    r = await call(S, '/api/push/subscribe', { subscription: { endpoint: 'not-a-real-subscription' } }, as('sam'));
    t.ok(r.status === 400, 'a malformed subscription is refused');
    const samDevice1 = pushSubscriptionFor(push, '/push/sam-phone');
    r = await call(S, '/api/push/subscribe', { subscription: samDevice1.subscription }, as('sam'));
    t.ok(r.ok && r.j.subscribed === 1, 'subscribing a device works');
    r = await call(S, '/api/push/subscribe', { subscription: samDevice1.subscription }, as('sam'));
    t.ok(r.j.subscribed === 1, 'subscribing the same endpoint again replaces it, rather than adding a second one');
    const samDevice2 = pushSubscriptionFor(push, '/push/sam-tablet');
    r = await call(S, '/api/push/subscribe', { subscription: samDevice2.subscription }, as('sam'));
    t.ok(r.j.subscribed === 2, 'a second, different device adds another');
    r = await call(S, '/api/push/unsubscribe', { endpoint: samDevice2.subscription.endpoint }, as('sam'));
    t.ok(r.ok && r.j.subscribed === 1, 'unsubscribing one device leaves the other');

    // ---------- booking confirmed: push alongside email, not instead of it
    const usedSlots = new Set();
    const freeSlot = async () => {
      const list = (await call(S, '/api/week', undefined, as('sam'))).j.days.flatMap(d => d.slots.filter(s => !s.past && !s.block).map(s => ({ date: d.date, start: s.start })));
      const pick = list.find(x => !usedSlots.has(x.date + x.start));
      usedSlots.add(pick.date + pick.start);
      return pick;
    };
    const slot1 = await freeSlot();
    const before = { emails: emailCount(), pushes: push.seen.length };
    r = await call(S, '/api/book', { name: 'Sam Okafor', partySize: 1, date: slot1.date, start: slot1.start }, as('sam'));
    t.ok(r.ok, 'the booking succeeds: ' + JSON.stringify(r.j));
    await until(() => emailCount() > before.emails && push.seen.length > before.pushes);
    t.ok(emailCount() === before.emails + (accountAdminsOn ? 2 : 1), 'the confirmation email still goes out, exactly as before (plus the admin alert, now that Priya is an admin too)');
    let payload = decryptPush(samDevice1, lastPush().body);
    t.ok(/[Vv]isit confirmed/.test(payload.title) && new RegExp(slot1.start).test(payload.body) && payload.url.endsWith('/visits'), `the push is a real, decryptable notification about the booking: ${JSON.stringify(payload)}`);
    t.ok(/^vapid /.test(lastPush().headers.authorization || ''), 'the request the push service received was really VAPID-authorized');

    // ---------- cancelling: push says cancelled, not confirmed
    const theBooking = (await call(S, '/api/mine', undefined, as('sam'))).j.bookings.find(b => b.date === slot1.date && b.start === slot1.start);
    const beforeCancel = push.seen.length;
    r = await call(S, '/api/cancel', { id: theBooking.id }, as('sam'));
    t.ok(r.ok, 'cancelling succeeds');
    await until(() => push.seen.length > beforeCancel);
    payload = decryptPush(samDevice1, lastPush().body);
    t.ok(/cancelled/i.test(payload.title), `cancelling pushes its own message: ${JSON.stringify(payload)}`);

    // ---------- a dead subscription (the push service says 404/410) is dropped from the account, not retried for ever
    push.reply(() => ({ status: 410 }));
    const beforeDead = push.seen.length;
    const slot2 = await freeSlot();
    r = await call(S, '/api/book', { name: 'Sam Okafor', partySize: 1, date: slot2.date, start: slot2.start }, as('sam'));
    t.ok(r.ok, 'a booking still succeeds even though the push service will refuse the push');
    await until(() => push.seen.length > beforeDead);
    await wait(300);
    r = await call(S, '/api/push/key', undefined, as('sam'));
    t.ok(r.j.subscribed === 0, "the dead device (410 Gone) is removed from Sam's account by itself");
    push.reply(() => ({}));

    // ---------- game invitations: push-only, no email for this at all
    await call(S, '/api/push/subscribe', { subscription: samDevice1.subscription }, as('sam'));
    const priyaDevice = pushSubscriptionFor(push, '/push/priya-phone');
    await call(S, '/api/push/subscribe', { subscription: priyaDevice.subscription }, as('priya'));
    const beforeInvite = { emails: emailCount(), pushes: push.seen.length };
    r = await call(S, '/api/game/create', { type: 'wordz', invited: [users.priya.id] }, as('sam'));
    t.ok(r.ok, 'making a game with Priya invited succeeds');
    await until(() => push.seen.length > beforeInvite.pushes);
    t.ok(emailCount() === beforeInvite.emails, 'no email at all for a game invitation');
    payload = decryptPush(priyaDevice, lastPush().body);
    t.ok(/new game invitation/i.test(payload.title) && /Sam Okafor/.test(payload.body) && /Wordz/.test(payload.body) && new RegExp('/play/game/' + r.j.id + '$').test(payload.url), `Priya gets a push naming Sam and the game: ${JSON.stringify(payload)}`);
    await call(S, '/api/game/leave', { id: r.j.id }, as('sam'));
    await call(S, '/api/game/leave', { id: r.j.id }, as('priya'));

    // ---------- the admin "a visit was booked" alert: every other admin, never the person who did it
    const slot3 = await freeSlot();
    const beforeAdminAlert = { emails: emailCount(), pushes: push.seen.length };
    r = await call(S, '/api/book', { name: 'Tom Becker', partySize: 1, date: slot3.date, start: slot3.start }, as('tom'));
    t.ok(r.ok, "Tom (not an admin, and not subscribed to push at all) books a visit: " + JSON.stringify(r.j));
    await until(() => push.seen.length >= beforeAdminAlert.pushes + 2);   // one push each for Sam and Priya, the two admins
    const since = push.seen.slice(beforeAdminAlert.pushes);
    const toSam = since.find(x => x.url === new URL(samDevice1.subscription.endpoint).pathname);
    const toPriya = since.find(x => x.url === new URL(priyaDevice.subscription.endpoint).pathname);
    t.ok(toSam && toPriya, `both admins (Sam and Priya), neither of whom made the booking, are pushed: ${since.map(x => x.url).join(', ')}`);
    payload = decryptPush(samDevice1, toSam.body);
    t.ok(/visit was booked/i.test(payload.title) && /Tom Becker/.test(payload.body) && payload.url.endsWith('/admin'), `the admin alert names who booked, and opens the admin screen: ${JSON.stringify(payload)}`);

    // ---------- a Talk board invite
    const board = (await call(S, '/api/talk/create', { name: 'For Tom' }, as('sam'))).j;
    const tomDevice = pushSubscriptionFor(push, '/push/tom-phone');
    await call(S, '/api/push/subscribe', { subscription: tomDevice.subscription }, as('tom'));
    const beforeTalk = push.seen.length;
    r = await call(S, '/api/talk/invite', { id: board.id, userId: users.tom.id, role: 'edit' }, as('sam'));
    t.ok(r.ok, 'inviting Tom to the Talk board succeeds: ' + JSON.stringify(r.j));
    await until(() => push.seen.length > beforeTalk);
    payload = decryptPush(tomDevice, lastPush().body);
    t.ok(/added.*talk board/i.test(payload.title) && /Sam Okafor/.test(payload.body) && payload.url.endsWith('/talk/' + board.id), `Tom is pushed about the Talk board: ${JSON.stringify(payload)}`);

    // ---------- Settings → Notifications → "Send me a test notification": a sample, to the one device that asks
    r = await call(S, '/api/push/test', { endpoint: samDevice1.subscription.endpoint });
    t.ok(r.status === 401, 'signed out, there is no test to send (asked to sign in)');
    r = await call(S, '/api/push/test', { endpoint: 'https://push.example.test/not-mine' }, as('sam'));
    t.ok(r.status === 404 && /not turned on for this device/i.test(r.j.error), 'a device that is not on Sam\'s account is refused: ' + r.j.error);
    r = await call(S, '/api/push/test', { endpoint: tomDevice.subscription.endpoint }, as('sam'));
    t.ok(r.status === 404, "and so is someone else's device: Sam cannot send a notification to Tom's phone");
    r = await call(S, '/api/push/test', {}, as('sam'));
    t.ok(r.status === 404, 'and a request with no device named');
    const beforeSample = push.seen.length;
    r = await call(S, '/api/push/test', { endpoint: samDevice1.subscription.endpoint }, as('sam'));
    t.ok(r.ok && r.j.ok, 'Sam can send a test to his own device: ' + JSON.stringify(r.j));
    t.ok(push.seen.length === beforeSample + 1 && push.seen[beforeSample].url === new URL(samDevice1.subscription.endpoint).pathname, 'exactly one push was sent, to that device and no other');
    payload = decryptPush(samDevice1, lastPush().body);
    t.ok(payload.title === 'Test notification' && /only a test/.test(payload.body) && /nothing has been booked or changed/.test(payload.body) && payload.url.endsWith('/settings/notifications'), `it is a real, decryptable notification that says it is only a test: ${JSON.stringify(payload)}`);
    r = await call(S, '/api/push/test', { endpoint: samDevice1.subscription.endpoint }, as('sam'));
    t.ok(r.status === 429 && /wait a few seconds/i.test(r.j.error), 'a second test straight away is held back: ' + r.j.error);
    t.ok(push.seen.length === beforeSample + 1, 'and nothing more was sent');
    // a device the push service says is gone: the test says so, and the device is dropped
    const gonePhone = pushSubscriptionFor(push, '/push/tom-gone');
    await call(S, '/api/push/subscribe', { subscription: gonePhone.subscription }, as('tom'));
    push.reply(e => e.url === '/push/tom-gone' ? { status: 410 } : {});
    r = await call(S, '/api/push/test', { endpoint: gonePhone.subscription.endpoint }, as('tom'));
    t.ok(r.status === 502 && /stopped accepting notifications/i.test(r.j.error), 'a device the push service has dropped is told so: ' + r.j.error);
    t.ok((await call(S, '/api/push/key', undefined, as('tom'))).j.subscribed === 1, 'and it is removed from the account, leaving his other device');
    push.reply(() => ({}));

    // ---------- the admin's own check: the messaging status and the test-push button
    r = await call(S, '/api/admin/messaging', undefined, { ...S.adminHeaders, cookie: users.sam.cookie });
    t.ok(r.ok && r.j.push.on === true && !JSON.stringify(r.j.push).includes(VAPID.privateKey), 'the messaging status says push is on, and never sends the private key: ' + JSON.stringify(r.j.push));
    const beforeTest = push.seen.length;
    r = await call(S, '/api/admin/messaging/test-push', {}, { ...S.adminHeaders, cookie: users.sam.cookie });
    t.ok(r.ok && r.j.ok, 'sending a test push to the signed-in admin (Sam) works: ' + JSON.stringify(r.j));
    await until(() => push.seen.length > beforeTest);
    payload = decryptPush(samDevice1, lastPush().body);
    t.ok(/test/i.test(payload.title), `it really sends a real, decryptable test notification: ${JSON.stringify(payload)}`);
    r = await call(S, '/api/admin/messaging/test-push', {}, { ...S.adminHeaders, cookie: users.tom.cookie });
    t.ok(r.status === 403, "Tom isn't an admin, so even the test-push route refuses him, same as every other admin route");
    await call(S, '/api/push/unsubscribe', { endpoint: priyaDevice.subscription.endpoint }, as('priya'));
    r = await call(S, '/api/admin/messaging/test-push', {}, { ...S.adminHeaders, cookie: users.priya.cookie });
    t.ok(r.status === 400 && /turn notifications on/i.test(r.j.error), 'Priya is an admin, but with no device of her own subscribed, the test says so plainly: ' + r.j.error);

    // ---------- the admin Users list shows how many devices someone has notifications on on
    r = await call(S, '/api/admin/users', undefined, { ...S.adminHeaders, cookie: users.sam.cookie });
    const samRow = r.j.users.find(u => u.id === users.sam.id), tomRow = r.j.users.find(u => u.id === users.tom.id);
    t.ok(samRow.notifications === 1 && tomRow.notifications === 1, `the Users list counts each account's subscribed devices: Sam ${samRow.notifications}, Tom ${tomRow.notifications}`);

    // ---------- an admin message: push says there is one, never what it says
    const adm = { ...S.adminHeaders, cookie: users.sam.cookie };
    const beforeMsg = push.seen.length;
    r = await call(S, '/api/admin/users/message', { id: users.sam.id, via: 'email', subject: 'About your visit', message: 'Please bring your blue pass next time, the ward asked for it specially.' }, adm);
    t.ok(r.ok && r.j.ok, 'the admin message sends: ' + JSON.stringify(r.j));
    await until(() => push.seen.length > beforeMsg);
    payload = decryptPush(samDevice1, lastPush().body);
    t.ok(!payload.body.includes('blue pass') && !payload.title.includes('blue pass'), 'the actual message never appears in the push, which can be read off a lock screen');
    t.ok(/message/i.test(payload.title), `it still says there is one: ${JSON.stringify(payload)}`);

    // ---------- account deletion removes the device list along with everything else (purgeUser deletes the whole record)
    r = await call(S, '/api/admin/users/delete', { id: users.tom.id, confirm: 'DELETE' }, { ...S.adminHeaders, cookie: users.sam.cookie });
    t.ok(r.ok, 'deleting Tom\'s account succeeds: ' + JSON.stringify(r.j));
    r = await call(S, '/api/admin/users', undefined, { ...S.adminHeaders, cookie: users.sam.cookie });
    t.ok(!r.j.users.some(u => u.id === users.tom.id), "Tom's account, and with it his subscribed device, is gone for good");
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { push.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
