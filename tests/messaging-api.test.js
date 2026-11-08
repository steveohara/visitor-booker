'use strict';
// The admin's "send a test email / text" checks, on the server. Resend, Vonage and Twilio are stand-ins started here, so nothing real is sent.
const fs = require('fs');
const path = require('path');
const { suite, stubServer, startApp, call, until } = require('./helpers');

const KEYS = { resend: 'resend-key-AAAA1111', vonageKey: 'vkey-1234abcd', vonageSecret: 'vsecret-5678efgh', twilioSid: 'ACtest0000000000000000000000000000', twilioToken: 'twilio-token-9999zzzz' };
const OK_VONAGE = { body: { messages: [{ status: '0' }] } };
const ADMIN = { 'x-admin': 'test-admin' };
// With email set up, the site needs a signed-in person as well as the admin password. The confirmation code is read from the mail the
// stand-in for Resend was given.
async function signIn(S, mailStub, name, email) {
  const before = mailStub.seen.length;
  await call(S, '/api/auth/signup', { name, email, password: 'correct-horse-9' });
  await until(async () => mailStub.seen.length > before);
  const m = mailStub.seen[mailStub.seen.length - 1].json, code = ((m.html || '') + (m.text || '')).match(/\b(\d{6})\b/)[1];
  const r = await call(S, '/api/auth/verify', { email, code });
  return { cookie: r.cookie };
}

(async () => {
  const t = suite('Messaging API');
  const resend = await stubServer(), vonage = await stubServer(() => OK_VONAGE), twilio = await stubServer(() => ({ status: 201, body: { sid: 'SM1' } }));
  const apps = [];
  const start = async opts => { const S = await startApp(opts); apps.push(S); return S; };
  const mailEnv = { RESEND_API_KEY: KEYS.resend, RESEND_API_URL: resend.base + '/emails', MAIL_FROM: 'Visit Margaret <visits@example.org>', PUBLIC_URL: 'https://visits.example.org' };
  const vonageEnv = { VONAGE_API_KEY: KEYS.vonageKey, VONAGE_API_SECRET: KEYS.vonageSecret, VONAGE_SMS_URL: vonage.base + '/sms/json', VONAGE_SMS_FROM: 'VisitBooker' };
  const twilioEnv = { TWILIO_ACCOUNT_SID: KEYS.twilioSid, TWILIO_AUTH_TOKEN: KEYS.twilioToken, TWILIO_FROM_NUMBER: '+441632960000', TWILIO_API_URL: twilio.base };
  const noKeysIn = (text, label) => t.ok(!Object.values(KEYS).some(k => text.includes(k)), `${label} never contains a key or secret`);
  try {
    // ---------- nothing set up
    const bare = await start();
    let r = await call(bare, '/api/admin/messaging', undefined, ADMIN);
    t.ok(r.ok && r.j.email.on === false && r.j.sms.on === false && r.j.sms.provider === null, 'with nothing set up, the status says email and text are both off');
    r = await call(bare, '/api/admin/messaging/test-email', { to: 'a@example.com' }, ADMIN);
    t.ok(r.status === 400 && /not set up/.test(r.j.error), 'a test email says plainly that email is not set up: ' + r.j.error);
    r = await call(bare, '/api/admin/messaging/test-sms', { to: '07700 900123' }, ADMIN);
    t.ok(r.status === 400 && /not set up/.test(r.j.error), 'a test text says plainly that text messages are not set up: ' + r.j.error);

    // ---------- email and Vonage, both working
    const S = await start({ env: { ...mailEnv, ...vonageEnv } });
    const me = await signIn(S, resend, 'Dev Shah', 'dev@example.com'), A = { ...ADMIN, ...me };
    const tests = () => resend.seen.filter(x => x.json && /^Test email from /.test(x.json.subject));
    t.ok((await call(S, '/api/admin/messaging', undefined, me)).status === 403 && (await call(S, '/api/admin/messaging', undefined, { ...me, 'x-admin': 'wrong' })).status === 403, 'the status needs the admin password');
    t.ok((await call(S, '/api/admin/messaging/test-email', { to: 'dev@example.com' }, me)).status === 403 && (await call(S, '/api/admin/messaging/test-sms', { to: '07700 900123' }, me)).status === 403, 'so does sending a test email or text');
    t.ok(tests().length === 0 && vonage.seen.length === 0, 'and nothing was sent without it');
    r = await call(S, '/api/admin/messaging', undefined, A);
    t.ok(r.j.email.on && r.j.email.from === 'Visit Margaret <visits@example.org>' && r.j.email.fromOk && !r.j.email.testSender && r.j.email.siteLink, 'the status shows email is on, and who it is sent from');
    t.ok(r.j.sms.on && r.j.sms.provider === 'Vonage' && r.j.sms.from === 'VisitBooker', 'and that texts go through Vonage, from VisitBooker');
    noKeysIn(JSON.stringify(r.j), 'the status');

    r = await call(S, '/api/admin/messaging/test-email', { to: 'friend@example.net' }, A);
    const mail = tests()[0] && tests()[0].json;
    t.ok(r.ok && r.j.ok === true && r.j.to === 'friend@example.net', 'a test email is sent');
    t.ok(mail && mail.to.join() === 'friend@example.net' && mail.from === 'Visit Margaret <visits@example.org>' && /^Test email from /.test(mail.subject), 'to the address typed, from the configured sender, with a clear subject: ' + (mail && mail.subject));
    t.ok(mail && tests()[0].headers.authorization === 'Bearer ' + KEYS.resend, 'using the configured API key');
    t.ok(mail && /test email/i.test(mail.text) && /Visit Margaret <visits@example.org>/.test(mail.text) && mail.html.includes('https://visits.example.org'), 'saying what it is, who it came from and linking back to the site');
    noKeysIn(mail ? mail.html + mail.text : '', 'the email');

    const before = tests().length;
    for (const bad of ['', 'nope', 'a@b', 'a@b.com, c@d.com', 'x@y.com\nBcc: z@y.com', 'a b@example.com', '<a@b.com>', undefined, 42]) {
      r = await call(S, '/api/admin/messaging/test-email', { to: bad }, A);
      if (r.status !== 400) t.ok(false, `${JSON.stringify(bad)} should be refused, got ${r.status}`);
    }
    t.ok(tests().length === before, 'addresses that are not one plain email address are refused and nothing is sent');

    r = await call(S, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A);
    const sms = vonage.seen[0] && vonage.seen[0].form;
    t.ok(r.ok && r.j.ok === true && r.j.to === '+447700900123', 'a test text is sent');
    t.ok(sms && sms.to === '447700900123' && sms.from === 'VisitBooker' && sms.api_key === KEYS.vonageKey && /test text/.test(sms.text) && sms.text.length <= 160, 'to the number typed, from the configured sender, short enough for one text: ' + (sms && sms.text));
    await call(S, '/api/admin/messaging/test-sms', { to: '+44 7700 900124' }, A);
    await call(S, '/api/admin/messaging/test-sms', { to: '447700900125' }, A);
    t.ok(vonage.seen.slice(1).map(x => x.form.to).join() === '447700900124,447700900125', 'a number may be typed with +44, 44 or a leading 0, with or without spaces');
    const sentBefore = vonage.seen.length;
    for (const bad of ['', '01632 960000', '020 7946 0000', '+1 202 555 0123', '07700 90012', 'abc', undefined, 7700900123456]) {
      r = await call(S, '/api/admin/messaging/test-sms', { to: bad }, A);
      if (r.status !== 400) t.ok(false, `${JSON.stringify(bad)} should be refused, got ${r.status}`);
    }
    t.ok(vonage.seen.length === sentBefore, 'landlines, other countries and things that are not a UK mobile are refused and nothing is sent');

    // nothing about the test is kept
    await S.patchDb(() => {});                       // stops the app (it saves), then starts it again
    const saved = fs.readFileSync(require('./helpers').tenantDbFile(S.DATA), 'utf8');
    t.ok(!/friend@example\.net|447700900123|07700 900123/.test(saved), 'the address and number used for a test are not stored');

    // ---------- email and Vonage, both refusing: said in plain words, with the service's own message, and no keys
    const S2 = await start({ env: { ...mailEnv, ...vonageEnv } });
    const A2 = { ...ADMIN, ...(await signIn(S2, resend, 'Dev Shah', 'dev@example.com')) };
    const mailReply = (status, body) => resend.reply(() => ({ status, body }));
    mailReply(403, { statusCode: 403, message: 'You can only send testing emails to your own email address (me@example.com).', name: 'validation_error' });
    r = await call(S2, '/api/admin/messaging/test-email', { to: 'dev@example.com' }, A2);
    t.ok(r.status === 200 && r.j.ok === false && /refused/.test(r.j.problem) && /MAIL_FROM/.test(r.j.problem) && /only send testing emails/.test(r.j.detail), 'Resend refusing the sender: not sent, with the reason in plain words and Resend\'s own message');
    mailReply(401, { statusCode: 401, message: 'API key is invalid', name: 'validation_error' });
    r = await call(S2, '/api/admin/messaging/test-email', { to: 'dev@example.com' }, A2);
    t.ok(r.j.ok === false && /API key/.test(r.j.problem) && /RESEND_API_KEY/.test(r.j.problem), 'a wrong API key says so, and which setting to check');
    mailReply(401, { message: `Invalid key ${KEYS.resend} given` });
    r = await call(S2, '/api/admin/messaging/test-email', { to: 'dev@example.com' }, A2);
    t.ok(r.j.ok === false && /Invalid key/.test(r.j.detail), 'the service\'s message is passed on...');
    noKeysIn(JSON.stringify(r.j), '...but what the admin is shown');
    resend.reply(() => ({}));

    const vonageReply = text => vonage.reply(() => ({ body: { messages: [{ status: '4', 'error-text': text }] } }));
    vonageReply('Invalid credentials');
    r = await call(S2, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A2);
    t.ok(r.status === 200 && r.j.ok === false && /did not accept the keys/.test(r.j.problem) && /VONAGE_API_KEY/.test(r.j.problem) && r.j.detail === 'Invalid credentials', 'Vonage rejecting the keys: not sent, with the reason and the settings to check');
    vonageReply('Non White-listed Destination - rejected');
    r = await call(S2, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A2);
    t.ok(r.j.ok === false && /trial/.test(r.j.problem), 'a trial account that may only text verified numbers says so');
    vonageReply('Illegal Sender Address - rejected');
    r = await call(S2, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A2);
    t.ok(r.j.ok === false && /sender \(VisitBooker\)/.test(r.j.problem) && /VONAGE_SMS_FROM/.test(r.j.problem), 'a refused sender name points at the sender setting');
    vonageReply(`Bad login ${KEYS.vonageSecret}`);
    r = await call(S2, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A2);
    noKeysIn(JSON.stringify(r.j), 'a refusal that repeats the secret back');
    noKeysIn(S2.log, 'the server\'s own log');
    vonage.reply(() => OK_VONAGE);

    // ---------- Twilio, and a mail service that cannot be reached
    const S3 = await start({ env: { ...mailEnv, ...twilioEnv } });
    const A3 = { ...ADMIN, ...(await signIn(S3, resend, 'Dev Shah', 'dev@example.com')) };
    r = await call(S3, '/api/admin/messaging', undefined, A3);
    t.ok(r.j.sms.on && r.j.sms.provider === 'Twilio' && r.j.sms.from === '+441632960000', 'the status shows Twilio and its number when that is what is set up');
    noKeysIn(JSON.stringify(r.j), 'the Twilio status');
    let sent = 0;
    r = await call(S3, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A3); sent++;
    const tw = twilio.seen[0];
    t.ok(r.j.ok === true && tw && tw.url === `/2010-04-01/Accounts/${KEYS.twilioSid}/Messages.json` && tw.headers.authorization === 'Basic ' + Buffer.from(`${KEYS.twilioSid}:${KEYS.twilioToken}`).toString('base64'), 'a test text goes to Twilio with the account\'s keys');
    t.ok(tw && tw.form.To === '+447700900123' && tw.form.From === '+441632960000' && /test text/.test(tw.form.Body), 'to the number typed, from the Twilio number');
    twilio.reply(() => ({ status: 400, body: { code: 21608, message: 'The number +447700900123 is unverified. Trial accounts cannot send messages to unverified numbers.' } }));
    r = await call(S3, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A3); sent++;
    t.ok(r.j.ok === false && /trial/.test(r.j.problem) && /21608/.test(r.j.detail), 'Twilio refusing a number on a trial account: said in plain words, with its own message and code');
    twilio.reply(() => ({ status: 401, body: { code: 20003, message: 'Authenticate' } }));
    r = await call(S3, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A3); sent++;
    t.ok(r.j.ok === false && /did not accept the keys/.test(r.j.problem) && /TWILIO_AUTH_TOKEN/.test(r.j.problem), 'Twilio rejecting the keys points at the Twilio settings');
    twilio.reply(() => ({ status: 201, body: {} }));
    resend.reply(() => ({ drop: true }));
    r = await call(S3, '/api/admin/messaging/test-email', { to: 'dev@example.com' }, A3); sent++;
    t.ok(r.status === 200 && r.j.ok === false && /could not reach/.test(r.j.problem), 'an email service that cannot be reached says so: ' + r.j.problem);

    resend.reply(() => ({}));
    // ---------- a limit, because texts cost money and email can reach anyone
    while (sent < 10) { r = await call(S3, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A3); sent++; if (r.status === 429) break; }
    t.ok(sent === 10 && r.status === 200, 'ten test messages in a few minutes are allowed');
    r = await call(S3, '/api/admin/messaging/test-sms', { to: '07700 900123' }, A3);
    const textsBefore = twilio.seen.length;
    t.ok(r.status === 429 && /wait/i.test(r.j.error), 'the eleventh is held back with a plain message: ' + r.j.error);
    r = await call(S3, '/api/admin/messaging/test-email', { to: 'dev@example.com' }, A3);
    t.ok(r.status === 429 && twilio.seen.length === textsBefore, 'for emails too, and nothing more is sent');
    t.ok((await call(S3, '/api/admin/messaging', undefined, A3)).ok, 'while the status can still be read');

    // ---------- the admin writes to one person (Admin → Users)
    const SM = await start({ env: { ...mailEnv, ...vonageEnv } });
    const AM = { ...ADMIN, ...(await signIn(SM, resend, 'Dev Shah', 'dev@example.com')) };
    const lee = await signIn(SM, resend, 'Lee Carter', 'lee@example.com'), kim = await signIn(SM, resend, 'Kim Osei', 'kim@example.com'), ann = await signIn(SM, resend, 'Ann Poole', 'ann@example.com');
    await SM.patchDb(d => {
      const key = e => d.users.find(u => u.email === e).key;
      d.bookings.push({ id: 'b1', key: key('lee@example.com'), date: '2099-01-01', start: '15:00', contact: '07700 900123', createdAt: '2026-01-01T10:00:00.000Z' },
        { id: 'b2', key: key('lee@example.com'), date: '2099-01-02', start: '15:00', contact: '07700 900555', createdAt: '2026-02-01T10:00:00.000Z' },   // the later booking's number is the one used
        { id: 'b3', key: key('kim@example.com'), date: '2099-01-03', start: '15:00', contact: '01632 960000', createdAt: '2026-01-01T10:00:00.000Z' });          // a landline cannot be texted
    });
    const idOf = async e => (await call(SM, '/api/admin/users', undefined, AM)).j.users.find(u => u.email === e);
    const L = await idOf('lee@example.com'), K = await idOf('kim@example.com'), N = await idOf('ann@example.com');
    const send = (u, body, h = AM) => call(SM, '/api/admin/users/message', { id: u.id, ...body }, h);
    t.ok(L.phone === '07700 900555' && L.canText === true && K.canText === false && N.phone === '' && N.canText === false, 'the Users list says who has a number a text can go to (the latest booking\'s, and it must be a UK mobile)');
    t.ok((await send(L, { via: 'email', message: 'Hello' }, ADMIN)).status === 401, 'sending needs the admin password and a signed-in account');
    t.ok((await call(SM, '/api/admin/users/message', { id: 'nope', via: 'email', message: 'Hi' }, AM)).status === 404, 'an account that does not exist is turned away');
    t.ok((await send(L, { via: 'fax', message: 'Hi' })).status === 400 && (await send(L, { via: 'email', message: '   ' })).status === 400 && (await send(L, { via: 'sms', message: 'x'.repeat(301) })).status === 400 && (await send(L, { via: 'email', message: 'x'.repeat(3001) })).status === 400, 'a way of sending, a message, and a sensible length are needed');
    const mailsBefore = resend.seen.length;
    r = await send(L, { via: 'email', message: 'Your visit on Friday is moved.\n\nSee you then <b>soon</b>.', subject: 'Visit moved', to: 'evil@example.net' });
    const em = resend.seen[resend.seen.length - 1] && resend.seen[resend.seen.length - 1].json;
    t.ok(r.ok && r.j.ok === true && resend.seen.length === mailsBefore + 1, 'an email is sent');
    t.ok(em && em.to.join() === 'lee@example.com' && em.subject === 'Visit moved' && em.from === 'Visit Margaret <visits@example.org>', 'to the address on the account (an address in the request is ignored), with the subject written, from the site sender');
    t.ok(em && /Your visit on Friday is moved/.test(em.text) && /Hi Lee Carter/.test(em.text) && em.html.includes('&lt;b&gt;soon&lt;/b&gt;') && !em.html.includes('<b>soon</b>'), 'greeting the person by name, with what was written, and any HTML in it shown as plain text');
    r = await send(L, { via: 'email', message: 'Hi again' });
    t.ok(/^A message from /.test(resend.seen[resend.seen.length - 1].json.subject), 'with no subject it gets a plain one');
    const smsBefore = vonage.seen.length;
    r = await send(L, { via: 'sms', message: 'Visit moved to Friday. Reply to the ward if that is a problem.', to: '07999 999999' });
    const tx = vonage.seen[vonage.seen.length - 1] && vonage.seen[vonage.seen.length - 1].form;
    t.ok(r.ok && r.j.ok === true && vonage.seen.length === smsBefore + 1 && tx && tx.to === '447700900555' && /Visit moved to Friday/.test(tx.text) && tx.text.startsWith('Book a visit: '), 'a text goes to the UK mobile from their latest booking (a number in the request is ignored), starting with the site name');
    r = await send(K, { via: 'sms', message: 'Hello' });
    t.ok(r.status === 400 && /no UK mobile/.test(r.j.error), 'a landline is not texted: ' + r.j.error);
    r = await send(N, { via: 'sms', message: 'Hello' });
    t.ok(r.status === 400 && /no UK mobile/.test(r.j.error) && vonage.seen.length === smsBefore + 1, 'nor someone with no number, and nothing was sent');
    vonage.reply(() => ({ body: { messages: [{ status: '4', 'error-text': `Invalid credentials ${KEYS.vonageSecret}` }] } }));
    r = await send(L, { via: 'sms', message: 'Hello' });
    t.ok(r.status === 200 && r.j.ok === false && /did not accept the keys/.test(r.j.problem), 'a refusal by the text service is reported in plain words');
    noKeysIn(JSON.stringify(r.j) + SM.log, 'and neither the reply nor the server log');
    vonage.reply(() => OK_VONAGE);
    resend.reply(() => ({ status: 403, body: { message: 'Domain not verified' } }));
    r = await send(L, { via: 'email', message: 'Hello' });
    t.ok(r.status === 200 && r.j.ok === false && /refused/.test(r.j.problem) && /Domain not verified/.test(r.j.detail), 'and so is a refusal by the email service');
    resend.reply(() => ({}));
    await SM.patchDb(() => {});
    const kept = fs.readFileSync(require('./helpers').tenantDbFile(SM.DATA), 'utf8');
    t.ok(!/Your visit on Friday|Visit moved to Friday|evil@example\.net|07999 999999/.test(kept), 'nothing that was written is kept');
    // ---------- the admin messages a visit directly (Admin → Schedule), using only what the visitor themselves gave for that visit
    const SB = await start({ env: { ...mailEnv, ...vonageEnv } });
    const AB = { ...ADMIN, ...(await signIn(SB, resend, 'Dev Shah', 'dev@example.com')) };
    await SB.patchDb(d => {
      d.bookings.push(
        { id: 'v1', key: 'guest-1', name: 'Pat Gentle', date: '2099-02-01', start: '15:00', contact: '07700 900777', email: 'pat@example.com', smsPhone: '+447700900777', createdAt: '2026-01-01T10:00:00.000Z' },
        { id: 'v2', key: 'guest-2', name: 'Robin Shaw', date: '2099-02-02', start: '15:00', contact: '01632 960000', email: 'robin@example.com', createdAt: '2026-01-01T10:00:00.000Z' },    // a landline: no smsPhone, so no text
        { id: 'v3', key: 'guest-3', name: 'Jo Finch', date: '2099-02-03', start: '15:00', contact: '07700 900888', createdAt: '2026-01-01T10:00:00.000Z' });   // no email given; never ticked the reminder box, but still a valid UK mobile
    });
    const sendB = (bookingId, body, h = AB) => call(SB, '/api/admin/bookings/message', { bookingId, ...body }, h);
    t.ok((await sendB('v1', { via: 'email', message: 'Hello' }, ADMIN)).status === 401, 'sending to a visit needs a signed-in account too, same as every admin route once accounts are on');
    t.ok((await sendB('nope', { via: 'email', message: 'Hi' })).status === 404, 'a booking that does not exist is turned away');
    t.ok((await sendB('v1', { via: 'fax', message: 'Hi' })).status === 400 && (await sendB('v1', { via: 'email', message: '   ' })).status === 400 && (await sendB('v1', { via: 'sms', message: 'x'.repeat(301) })).status === 400 && (await sendB('v1', { via: 'email', message: 'x'.repeat(3001) })).status === 400, 'a way of sending, a message, and a sensible length are needed');
    const mailsBefore2 = resend.seen.length;
    r = await sendB('v1', { via: 'email', message: 'Your visit on Friday is confirmed.', subject: 'Visit confirmed', to: 'evil@example.net' });
    const em2 = resend.seen[resend.seen.length - 1] && resend.seen[resend.seen.length - 1].json;
    t.ok(r.ok && r.j.ok === true && resend.seen.length === mailsBefore2 + 1, 'an email is sent for the visit');
    t.ok(em2 && em2.to.join() === 'pat@example.com' && em2.subject === 'Visit confirmed', 'to the email the visitor gave when booking that visit (an address in the request is ignored), with the subject written');
    t.ok(em2 && /Hi Pat Gentle/.test(em2.text), 'greeting the visitor by the name on the booking');
    const smsBefore2 = vonage.seen.length;
    r = await sendB('v1', { via: 'sms', message: 'See you Friday at 3pm.', to: '07999 999999' });
    const tx2 = vonage.seen[vonage.seen.length - 1] && vonage.seen[vonage.seen.length - 1].form;
    t.ok(r.ok && r.j.ok === true && vonage.seen.length === smsBefore2 + 1 && tx2 && tx2.to === '447700900777', 'a text goes to the UK mobile the visitor opted in with for that visit (a number in the request is ignored)');
    r = await sendB('v2', { via: 'sms', message: 'Hello' });
    t.ok(r.status === 400 && /no UK mobile/.test(r.j.error) && vonage.seen.length === smsBefore2 + 1, 'a visit with only a landline is not texted, and nothing is sent: ' + r.j.error);
    r = await sendB('v3', { via: 'email', message: 'Hello' });
    t.ok(r.status === 400 && /no email address/.test(r.j.error), 'a visit with no email given is turned away for email too: ' + r.j.error);
    r = await sendB('v3', { via: 'sms', message: 'Hello' });
    t.ok(r.ok && r.j.ok === true, 'but a text still goes through: a valid UK mobile is enough, whether or not that visitor ticked the reminder box: ' + JSON.stringify(r.j));
    // v4: an ordinary booking by a signed-in account, exactly as /api/book leaves one -- no email of its own on the
    // row at all (only a guest booking an admin typed an email for has that). It must still use the account's email.
    await signIn(SB, resend, 'Priya Patel', 'priya4@example.com');
    await SB.patchDb(d => {
      const acctKey = d.users.find(u => u.email === 'priya4@example.com').key;
      d.bookings.push({ id: 'v4', key: acctKey, name: 'Priya Patel', date: '2099-02-04', start: '15:00', contact: '07700 900444', createdAt: '2026-01-01T10:00:00.000Z' });
    });
    const mailsBefore3 = resend.seen.length;
    r = await sendB('v4', { via: 'email', message: 'Your visit is confirmed.' });
    const em4 = resend.seen[resend.seen.length - 1] && resend.seen[resend.seen.length - 1].json;
    t.ok(r.ok && r.j.ok === true && resend.seen.length === mailsBefore3 + 1, 'an ordinary booking by a signed-in account, with no guest email typed for it, can still be emailed');
    t.ok(em4 && em4.to.join() === 'priya4@example.com', 'it goes to the email on that account, since the booking itself never stored one: ' + JSON.stringify(em4 && em4.to));
    vonage.reply(() => ({ body: { messages: [{ status: '4', 'error-text': `Invalid credentials ${KEYS.vonageSecret}` }] } }));
    r = await sendB('v1', { via: 'sms', message: 'Hello' });
    t.ok(r.status === 200 && r.j.ok === false && /did not accept the keys/.test(r.j.problem), 'a refusal by the text service is reported the same way as for Admin → Users');
    noKeysIn(JSON.stringify(r.j) + SB.log, 'and neither the reply nor the server log');
    vonage.reply(() => OK_VONAGE);
    resend.reply(() => ({ status: 403, body: { message: 'Domain not verified' } }));
    r = await sendB('v1', { via: 'email', message: 'Hello' });
    t.ok(r.status === 200 && r.j.ok === false && /refused/.test(r.j.problem) && /Domain not verified/.test(r.j.detail), 'and so is a refusal by the email service');
    resend.reply(() => ({}));
    await SB.patchDb(() => {});
    const keptB = fs.readFileSync(require('./helpers').tenantDbFile(SB.DATA), 'utf8');
    t.ok(!/Your visit on Friday is confirmed|See you Friday at 3pm|evil@example\.net|07999 999999/.test(keptB), 'nothing that was written is kept');

    // a site with email but no text service
    const SE = await start({ env: mailEnv });
    const AE = { ...ADMIN, ...(await signIn(SE, resend, 'Dev Shah', 'dev@example.com')) };
    await signIn(SE, resend, 'Lee Carter', 'lee@example.com');
    await SE.patchDb(d => { d.bookings.push({ id: 'b1', key: d.users.find(u => u.email === 'lee@example.com').key, date: '2099-01-01', start: '15:00', contact: '07700 900123', createdAt: '2026-01-01T10:00:00.000Z' }); });
    const LE = (await call(SE, '/api/admin/users', undefined, AE)).j.users.find(u => u.email === 'lee@example.com');
    r = await call(SE, '/api/admin/users/message', { id: LE.id, via: 'sms', message: 'Hello' }, AE);
    t.ok(r.status === 400 && /not set up/.test(r.j.error), 'with no text service set up, a text is refused: ' + r.j.error);
    t.ok((await call(SE, '/api/admin/users/message', { id: LE.id, via: 'email', message: 'Hello' }, AE)).ok, 'while email still works');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const S of apps) await S.close(); resend.close(); vonage.close(); twilio.close(); }
  process.exit(t.done() ? 1 : 0);
})();
