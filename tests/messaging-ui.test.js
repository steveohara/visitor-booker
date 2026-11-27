'use strict';
// The admin's "Check email and text settings" sheet in a real browser. The email goes to the test app's mail stand-in and the text to a
// Vonage stand-in, so nothing real is sent.
const { suite, stubServer, startApp, makeUsers, launch, openAs, wait, until } = require('./helpers');

const OK = { body: { messages: [{ status: '0' }] } };

async function run(t, S, users, vonage, browser, label) {
  const p = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  await p.click('.seg button:has-text("Board")'); await p.waitForSelector('button:has-text("Check email and text settings")');
  t.ok(await p.$('button:has-text("Check email and text settings")') !== null && await p.$('.sheet') === null, `${label}: the Board tab has a Check email and text settings button (and Schedule Settings no longer does)`);
  await p.click('button:has-text("Check email and text settings")'); await p.waitForSelector('.sheet h3:has-text("Check email and text settings")');
  const sheets = await p.$$eval('.sheet', e => e.length);
  const txt = () => p.evaluate(() => [...document.querySelectorAll('.sheet')].pop().innerText);
  let text = await txt();
  t.ok(/Email is on\. Messages are sent from Visits <visits@example\.org>/.test(text), `${label}: it says email is on and who it is sent from`);
  t.ok(/Text messages are on, using Vonage\. They are sent from VisitBooker, to UK mobiles only/.test(text), `${label}: and that text messages are on, through Vonage`);
  t.ok(!/test-admin|vkey|vsecret|fake/.test(text), `${label}: with no keys on the screen`);
  t.ok(await p.$eval('.ms-sec input[type=email]', e => e.value) === users.sam.email, `${label}: the email box starts with the signed-in person's address`);

  // an email
  const mails = S.mail.mails.length;
  await p.fill('.ms-sec input[type=email]', 'friend@example.net');
  await p.click('button:has-text("Send test email")');
  t.ok(await until(async () => /Sent to friend@example\.net/.test(await p.$eval('.ms-sec:nth-of-type(1) .ms-result', e => e.innerText)), 8000), `${label}: a test email says it was sent, and to whom`);
  const mail = S.mail.mails[S.mail.mails.length - 1];
  t.ok(S.mail.mails.length === mails + 1 && mail.to[0] === 'friend@example.net' && /^Test email from /.test(mail.subject), `${label}: and the email really went to that address`);
  t.ok(await p.$eval('.ms-sec:nth-of-type(1) .ms-result', e => e.classList.contains('ms-good')), `${label}: the result is styled as good, and it also says "Sent" in words`);

  // a text that is accepted
  await p.fill('.ms-sec input[type=tel]', '07700 900123');
  await p.click('button:has-text("Send test text")');
  t.ok(await until(async () => /Handed to Vonage to send to \+447700900123/.test(await p.$eval('.ms-sec:nth-of-type(2) .ms-result', e => e.innerText)), 8000), `${label}: a test text says it was handed to Vonage`);
  t.ok(vonage.seen.length > 0 && vonage.seen[vonage.seen.length - 1].form.to === '447700900123', `${label}: and the text really went to that number`);
  t.ok(/accepted, not that it arrived/.test(await txt()), `${label}: and the screen is honest that arrival is not confirmed`);

  // a text that is refused
  vonage.reply(() => ({ body: { messages: [{ status: '4', 'error-text': 'Invalid credentials' }] } }));
  await p.click('button:has-text("Send test text")');
  t.ok(await until(async () => /Not sent\. Vonage did not accept the keys/.test(await p.$eval('.ms-sec:nth-of-type(2) .ms-result', e => e.innerText)), 8000), `${label}: a refused text says "Not sent" and why`);
  t.ok(/The service said: Invalid credentials/.test(await p.$eval('.ms-sec:nth-of-type(2) .ms-result', e => e.innerText)) && await p.$eval('.ms-sec:nth-of-type(2) .ms-result', e => e.classList.contains('ms-bad')), `${label}: with the service's own words, styled as a problem`);
  vonage.reply(() => OK);

  // a number that is not a UK mobile
  await p.fill('.ms-sec input[type=tel]', '01632 960000');
  await p.click('button:has-text("Send test text")');
  t.ok(await until(async () => /Not sent\. Enter a UK mobile number/.test(await p.$eval('.ms-sec:nth-of-type(2) .ms-result', e => e.innerText)), 8000), `${label}: a landline is turned away with a plain message`);

  // the button cannot be pressed twice at once
  vonage.reply(() => { const until = Date.now() + 700; while (Date.now() < until) {} return OK; });
  await p.fill('.ms-sec input[type=tel]', '07700 900124');
  const seenBefore = vonage.seen.length;
  await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet button')].find(x => x.textContent === 'Send test text'); b.click(); b.click(); b.click(); });
  await wait(1500);
  t.ok(vonage.seen.length === seenBefore + 1, `${label}: pressing Send three times quickly sends one text, not three (${vonage.seen.length - seenBefore})`);
  vonage.reply(() => OK);

  // closes with the button and with Escape
  await p.click('.sheet button:has-text("Close")'); await wait(600);
  t.ok(await p.$$eval('.sheet', e => e.length) === sheets - 1, `${label}: Close returns to the Board tab`);
  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();
}

// Admin → Users: a small button beside the email address and beside a UK mobile number, each opening a box to write to that person.
async function runUsers(t, S, users, vonage, browser, label, { sms = true, scheme = 'light' } = {}) {
  const p = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1, scheme });
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Users')).click());
  await p.waitForSelector('.item .um-btn'); await wait(300);
  const btns = name => p.$$eval('.item', (cards, n) => { const c = cards.find(x => x.querySelector('b') && x.querySelector('b').textContent === n); return c ? [...c.querySelectorAll('.um-btn')].map(b => b.getAttribute('aria-label')) : null; }, name);
  t.ok((await btns('Lee Carter')).join() === (sms ? 'Email Lee Carter,Text Lee Carter' : 'Email Lee Carter'), `${label}: someone with a UK mobile number has ${sms ? 'an email button and a text button' : 'an email button only, because texts are not set up'}: ${(await btns('Lee Carter')).join(', ')}`);
  t.ok((await btns('Kim Osei')).join() === 'Email Kim Osei', `${label}: someone whose number is a landline has only the email button`);
  t.ok((await btns('Ann Poole')).join() === 'Email Ann Poole', `${label}: and someone with no number has only the email button`);
  t.ok(await p.$eval('.um-btn', e => { const r = e.getBoundingClientRect(); return r.width >= 34 && r.height >= 34; }), `${label}: the buttons are big enough to hit`);
  const lee = () => p.locator('.item', { hasText: 'Lee Carter' });
  const sheetText = () => p.evaluate(() => document.querySelector('.sheet').innerText);

  // an email
  await lee().locator('.um-btn[aria-label="Email Lee Carter"]').click(); await p.waitForSelector('.sheet h3:has-text("Email Lee Carter")');
  t.ok(/To: lee@example\.com/.test(await sheetText()) && await p.$eval('.sheet button[type=submit]', e => e.disabled), `${label}: the email box says who it goes to, and Send waits until something is written`);
  const mails = S.mail.mails.length;
  await p.fill('.sheet input[aria-label=Subject]', 'Visit moved'); await p.fill('.sheet textarea', 'Your visit is on Friday now.\n\nSee you then.');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => /Sent to lee@example\.com/.test(await p.$eval('.sheet .ms-result', e => e.innerText)), 8000), `${label}: sending says it went, and to whom`);
  const m = S.mail.mails[S.mail.mails.length - 1];
  t.ok(S.mail.mails.length === mails + 1 && m.to[0] === 'lee@example.com' && m.subject === 'Visit moved' && /Your visit is on Friday now/.test(m.text), `${label}: and the email really was sent to that account`);
  t.ok(await p.$eval('.sheet textarea', e => e.value === '') && await p.$eval('.sheet button[type=submit]', e => e.disabled), `${label}: the message box empties and Send waits again, so it cannot be sent twice by mistake`);
  await p.click('.sheet button:has-text("Close")'); await wait(500);

  if (sms) {
    // a text
    await lee().locator('.um-btn[aria-label="Text Lee Carter"]').click(); await p.waitForSelector('.sheet h3:has-text("Text Lee Carter")');
    t.ok(/To: 07700 900555/.test(await sheetText()) && /0 of 300 characters/.test(await sheetText()) && /one real text/.test(await sheetText()), `${label}: the text box shows the number it goes to, a character count and that it is a real text`);
    await p.fill('.sheet textarea', 'Visit moved to Friday.');
    t.ok(/22 of 300 characters/.test(await sheetText()), `${label}: the count follows what is typed`);
    const sent = vonage.seen.length;
    await p.click('.sheet button[type=submit]');
    t.ok(await until(async () => /Handed to the text service to send to 07700 900555/.test(await p.$eval('.sheet .ms-result', e => e.innerText)), 8000), `${label}: sending a text says it was handed to the text service`);
    const tx = vonage.seen[vonage.seen.length - 1].form;
    t.ok(vonage.seen.length === sent + 1 && tx.to === '447700900555' && /Visit moved to Friday/.test(tx.text), `${label}: and the text really went to that number`);
    vonage.reply(() => ({ body: { messages: [{ status: '29', 'error-text': 'Non White-listed Destination - rejected' }] } }));
    await p.fill('.sheet textarea', 'Second try');
    await p.click('.sheet button[type=submit]');
    t.ok(await until(async () => /Not sent\. Vonage only texts numbers you have verified/.test(await p.$eval('.sheet .ms-result', e => e.innerText)), 8000), `${label}: a refusal says "Not sent" and why`);
    vonage.reply(() => { const stop = Date.now() + 600; while (Date.now() < stop) {} return OK; });
    const count = vonage.seen.length;
    await p.evaluate(() => { const b = document.querySelector('.sheet button[type=submit]'); b.click(); b.click(); b.click(); });
    await wait(1500);
    t.ok(vonage.seen.length === count + 1, `${label}: pressing Send three times quickly sends one text, not three (${vonage.seen.length - count})`);
    vonage.reply(() => OK);
    await p.click('.sheet button:has-text("Close")'); await wait(500);
  }
  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();
}

// Admin → Schedule: the slot sheet offers the same small button beside a visit's phone number and email, going straight to the
// contact details that visitor themselves gave for that visit (no account needed).
async function runSchedule(t, S, users, vonage, browser, label, { sms = true, scheme = 'light' } = {}) {
  const p = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1, scheme });
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  await p.waitForSelector('.slot'); await wait(300);
  const sheetText = () => p.evaluate(() => [...document.querySelectorAll('.sheet')].pop().innerText);
  const btns = () => p.$$eval('.sheet .item .um-btn', es => es.map(e => e.getAttribute('aria-label')));

  // the main list itself (not just the slot sheet): the phone and email are the button's tooltip, not visible text,
  // and never a stray "null" where a button is withheld
  const patSlot = () => p.locator('.slot', { hasText: 'Pat Gentle' });
  const patText = await patSlot().innerText();
  t.ok(!/07700 900777|pat@example\.com/.test(patText) && !/null/.test(patText), `${label}: the list itself does not show Pat Gentle's phone or email as text, and no stray "null": "${patText.replace(/\s+/g, ' ')}"`);
  const patBtnInfo = await patSlot().locator('.um-btn').evaluateAll(es => es.map(e => ({ aria: e.getAttribute('aria-label'), title: e.getAttribute('title') })));
  t.ok((sms ? patBtnInfo.length === 2 : patBtnInfo.length === 1), `${label}: and the same buttons as the sheet, right there in the list: ${patBtnInfo.map(b => b.aria).join(', ')}`);
  if (sms) t.ok(patBtnInfo[0].aria === 'Text Pat Gentle' && patBtnInfo[0].title === '07700 900777' && patBtnInfo[1].aria === 'Email Pat Gentle' && patBtnInfo[1].title === 'pat@example.com', `${label}: each button's tooltip is the actual number or address: ${JSON.stringify(patBtnInfo)}`);
  else t.ok(patBtnInfo[0].aria === 'Email Pat Gentle' && patBtnInfo[0].title === 'pat@example.com', `${label}: the email button's tooltip is the actual address: ${JSON.stringify(patBtnInfo)}`);
  const robinBtns = await p.locator('.slot', { hasText: 'Robin Shaw' }).locator('.um-btn').evaluateAll(es => es.map(e => e.getAttribute('aria-label')));
  t.ok(robinBtns.join() === 'Email Robin Shaw', `${label}: Robin Shaw (a landline, never opted in to text) gets an email button only, in the list too`);
  const joBtns = await p.locator('.slot', { hasText: 'Jo Finch' }).locator('.um-btn').evaluateAll(es => es.map(e => e.getAttribute('aria-label')));
  t.ok(joBtns.join() === (sms ? 'Text Jo Finch' : ''), `${label}: Jo Finch (a valid UK mobile, but never ticked the reminder box) still gets a text button${sms ? '' : ' only once text messages are set up'}: ${joBtns.join(', ') || '(none)'}`);

  // Lee Carter's visit here is an ordinary booking by a signed-in account, exactly as /api/book leaves one: no email
  // of its own on the row at all. The email button must still appear, using the email on the account.
  const leeBtnInfo = await p.locator('.slot', { hasText: 'Lee Carter' }).locator('.um-btn').evaluateAll(es => es.map(e => ({ aria: e.getAttribute('aria-label'), title: e.getAttribute('title') })));
  const leeEmailBtn = leeBtnInfo.find(b => b.aria === 'Email Lee Carter');
  t.ok(leeEmailBtn && leeEmailBtn.title === 'lee@example.com', `${label}: an ordinary account booking with no email typed on the booking itself still gets an email button, using the account's email: ${JSON.stringify(leeBtnInfo)}`);
  await p.locator('.slot', { hasText: 'Lee Carter' }).locator('.um-btn[aria-label="Email Lee Carter"]').click();
  await p.waitForSelector('.sheet h3:has-text("Email Lee Carter")');
  t.ok(/To: lee@example\.com/.test(await sheetText()), `${label}: and it actually opens the message box addressed to the account's email`);
  const leeMails = S.mail.mails.length;
  await p.fill('.sheet textarea', 'Hello Lee, see you soon.');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => /Sent to lee@example\.com/.test(await p.$eval('.sheet .ms-result', e => e.innerText)), 8000), `${label}: and sending it really works`);
  t.ok(S.mail.mails.length === leeMails + 1 && S.mail.mails[S.mail.mails.length - 1].to[0] === 'lee@example.com', `${label}: the email really reaches the account's address`);
  await p.click('.sheet button:has-text("Close")'); await wait(400);
  if (sms) {
    // pressing the list's own button opens the message box directly, without also opening the slot sheet underneath
    await patSlot().locator('.um-btn[aria-label="Text Pat Gentle"]').click();
    await p.waitForSelector('.sheet h3:has-text("Text Pat Gentle")');
    t.ok(await p.$$eval('.sheet', e => e.length) === 1, `${label}: pressing the list's own Text button opens only the message box, not the slot sheet underneath it too`);
    await p.click('.sheet button:has-text("Close")'); await wait(400);
  }

  // Pat Gentle: a phone number the visitor opted in to being texted on, and an email -- both get a message button
  await p.locator('.slot', { hasText: 'Pat Gentle' }).click(); await p.waitForSelector('.sheet h3');
  t.ok((await btns()).join() === (sms ? 'Text Pat Gentle,Email Pat Gentle' : 'Email Pat Gentle'), `${label}: a visit with a phone they opted in to being texted on gets ${sms ? 'a text button and an email button' : 'an email button only, because texts are not set up'}: ${(await btns()).join(', ')}`);
  t.ok(await p.locator('.sheet .um-btn').first().evaluate(e => { const r = e.getBoundingClientRect(); return r.width >= 34 && r.height >= 34; }), `${label}: the buttons are big enough to hit`);
  t.ok(!/07700 900777|pat@example\.com/.test(await sheetText()), `${label}: and the sheet does not show the number or address as separate text either, only on the buttons' tooltips`);
  if (sms) t.ok(await p.$eval('.sheet .um-btn[aria-label="Text Pat Gentle"]', e => e.getAttribute('title')) === '07700 900777', `${label}: the text button's tooltip is the actual number`);
  t.ok(await p.$eval('.sheet .um-btn[aria-label="Email Pat Gentle"]', e => e.getAttribute('title')) === 'pat@example.com', `${label}: the email button's tooltip is the actual address`);

  // an email, straight to the address given for this visit
  await p.locator('.sheet .um-btn[aria-label="Email Pat Gentle"]').click();
  await p.waitForSelector('.sheet h3:has-text("Email Pat Gentle")');
  t.ok(/To: pat@example\.com/.test(await sheetText()), `${label}: the email box says who it goes to`);
  const mails = S.mail.mails.length;
  await p.fill('.sheet input[aria-label=Subject]', 'Visit confirmed'); await p.fill('.sheet textarea', 'See you tomorrow at 3.');
  await p.click('.sheet button[type=submit]');
  t.ok(await until(async () => /Sent to pat@example\.com/.test(await p.$eval('.sheet .ms-result', e => e.innerText)), 8000), `${label}: sending says it went, and to whom`);
  const m = S.mail.mails[S.mail.mails.length - 1];
  t.ok(S.mail.mails.length === mails + 1 && m.to[0] === 'pat@example.com' && m.subject === 'Visit confirmed' && /See you tomorrow at 3/.test(m.text), `${label}: and the email really went to the address given for this visit`);
  await p.click('.sheet button:has-text("Close")'); await wait(500);

  if (sms) {
    // a text, straight to the number given for this visit
    await p.locator('.sheet .um-btn[aria-label="Text Pat Gentle"]').click();
    await p.waitForSelector('.sheet h3:has-text("Text Pat Gentle")');
    t.ok(/To: 07700 900777/.test(await sheetText()), `${label}: the text box shows the number it goes to`);
    const sent = vonage.seen.length;
    await p.fill('.sheet textarea', 'See you tomorrow.');
    await p.click('.sheet button[type=submit]');
    t.ok(await until(async () => /Handed to the text service to send to 07700 900777/.test(await p.$eval('.sheet .ms-result', e => e.innerText)), 8000), `${label}: sending a text says it was handed to the text service`);
    const tx = vonage.seen[vonage.seen.length - 1].form;
    t.ok(vonage.seen.length === sent + 1 && tx.to === '447700900777', `${label}: and the text really went to the number given for this visit`);
    await p.click('.sheet button:has-text("Close")'); await wait(500);
  }
  await p.keyboard.press('Escape'); await wait(400);   // closes the slot sheet underneath

  // Robin Shaw: a landline, never opted in to text -- an email button only
  await p.locator('.slot', { hasText: 'Robin Shaw' }).click(); await p.waitForSelector('.sheet h3');
  t.ok((await btns()).join() === 'Email Robin Shaw', `${label}: a visit with only a landline, who never opted in to text, gets an email button only`);
  await p.keyboard.press('Escape'); await wait(400);

  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();
}

(async () => {
  const t = suite('Messaging UI');
  const vonage = await stubServer(() => OK);
  const S = await startApp({ accounts: true, env: { VONAGE_API_KEY: 'vkey-1234abcd', VONAGE_API_SECRET: 'vsecret-5678efgh', VONAGE_SMS_URL: vonage.base + '/sms/json', MAIL_FROM: 'Visits <visits@example.org>' } });
  const browsers = [];
  let off = null;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', lee: 'Lee Carter', kim: 'Kim Osei', ann: 'Ann Poole' });
    // Pat Gentle and Robin Shaw are guest visits with no account, a couple of days out so they fall inside the schedule's default week.
    const addDay = (base, n) => { const d = new Date(base); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const day1 = addDay(new Date(), 2), day2 = addDay(new Date(), 3), day3 = addDay(new Date(), 4), day4 = addDay(new Date(), 5);
    const bookings = d => {
      const key = e => d.users.find(u => u.email === e).key;
      d.bookings.push({ id: 'b1', key: key('lee@example.com'), date: '2099-01-01', start: '15:00', contact: '07700 900123', createdAt: '2026-01-01T10:00:00.000Z' }, { id: 'b2', key: key('lee@example.com'), date: '2099-01-02', start: '15:00', contact: '07700 900555', createdAt: '2026-02-01T10:00:00.000Z' }, { id: 'b3', key: key('kim@example.com'), date: '2099-01-03', start: '15:00', contact: '01632 960000', createdAt: '2026-01-01T10:00:00.000Z' },
        { id: 'sv1', key: 'guest-sched-1', name: 'Pat Gentle', partySize: 1, date: day1, start: '15:00', contact: '07700 900777', email: 'pat@example.com', smsPhone: '+447700900777', createdAt: '2026-01-01T10:00:00.000Z' },
        { id: 'sv2', key: 'guest-sched-2', name: 'Robin Shaw', partySize: 1, date: day2, start: '15:00', contact: '01632 960000', email: 'robin@example.com', createdAt: '2026-01-01T10:00:00.000Z' },
        // Jo Finch: a valid UK mobile, but never ticked the reminder box (no smsPhone) -- still gets a text button, same as the Users list
        { id: 'sv3', key: 'guest-sched-3', name: 'Jo Finch', partySize: 1, date: day3, start: '15:00', contact: '07700 900999', createdAt: '2026-01-01T10:00:00.000Z' },
        // sv4: an ordinary booking by a signed-in account (Lee), exactly as /api/book leaves one -- no email of its
        // own on the row at all. Only the account has one, so it must be used.
        { id: 'sv4', key: key('lee@example.com'), name: 'Lee Carter', partySize: 1, date: day4, start: '15:00', contact: '07700 900666', createdAt: '2026-01-01T10:00:00.000Z' });
    };
    await S.patchDb(bookings);
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, users, vonage, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, users, vonage, wk, 'WebKit'); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }

    await runUsers(t, S, users, vonage, chrome, 'Chrome');
    try { await runUsers(t, S, users, vonage, browsers[1], 'WebKit'); } catch (e) { t.ok(false, 'WebKit users run failed: ' + e.message); }

    await runSchedule(t, S, users, vonage, chrome, 'Chrome');
    try { await runSchedule(t, S, users, vonage, browsers[1], 'WebKit'); } catch (e) { t.ok(false, 'WebKit schedule run failed: ' + e.message); }

    // with the text service not set up the sheet says so, and offers no text box
    off = await startApp({ accounts: true });
    const u2 = await makeUsers(off, { sam: 'Sam Okafor', lee: 'Lee Carter', kim: 'Kim Osei', ann: 'Ann Poole' });
    await off.patchDb(bookings);
    await runUsers(t, off, u2, vonage, chrome, 'Chrome (no text service, dark)', { sms: false, scheme: 'dark' });
    await runSchedule(t, off, u2, vonage, chrome, 'Chrome (no text service, dark)', { sms: false, scheme: 'dark' });
    const p = await openAs(chrome, off, u2.sam, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1, scheme: 'dark' });
    await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
    await p.click('.seg button:has-text("Board")'); await p.waitForSelector('button:has-text("Check email and text settings")'); await p.click('button:has-text("Check email and text settings")');
    await p.waitForSelector('.sheet h3:has-text("Check email and text settings")');
    const text = await p.evaluate(() => [...document.querySelectorAll('.sheet')].pop().innerText);
    t.ok(/Text messages are off, so visitors are not offered text reminders/.test(text) && await p.$('.ms-sec input[type=tel]') === null, 'Chrome (dark): with no text service, the sheet says text messages are off and offers no text box');
    t.ok(await p.$('.ms-sec input[type=email]') !== null, 'Chrome (dark): and still offers the email test');
    t.ok(p.errs.length === 0, 'Chrome (dark): no page errors ' + p.errs.join(' | '));
    await p.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); if (off) await off.close(); vonage.close(); }
  process.exit(t.done() ? 1 : 0);
})();
