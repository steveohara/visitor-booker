'use strict';
// The Operator screen and the text service. With no text service set up (no VONAGE_* or TWILIO_* keys) it says "Not set up" and offers no text
// budget, no Pause all texts button and no per-board texts button; with one it says Running, and which service, and shows them.
const { suite, startApp, call, makeUsers, launch, openAs, wait } = require('./helpers');

const t = suite('Operator: text service');

(async () => {
  const none = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', ALLOW_NEW_BOARDS: '1' } });
  const vonage = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', ALLOW_NEW_BOARDS: '1', VONAGE_API_KEY: 'k', VONAGE_API_SECRET: 's', VONAGE_SMS_URL: 'http://127.0.0.1:9/none' } });
  const twilio = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_FROM_NUMBER: '+447700900000', TWILIO_API_URL: 'http://127.0.0.1:9' } });
  const browsers = [];
  try {
    const un = await makeUsers(none, { sam: 'Sam Okafor' }), uv = await makeUsers(vonage, { sam: 'Sam Okafor' }), ut = await makeUsers(twilio, { sam: 'Sam Okafor' });
    const summary = async (S, u) => (await call(S, '/api/operator/summary', undefined, { cookie: u.sam.cookie })).j.sms;
    let s = await summary(none, un);
    t.ok(s.provider === false && s.via === null, 'with no keys the summary says there is no text service: ' + JSON.stringify(s));
    s = await summary(vonage, uv);
    t.ok(s.provider === true && s.via === 'Vonage', 'with Vonage keys it says Vonage');
    s = await summary(twilio, ut);
    t.ok(s.provider === true && s.via === 'Twilio', 'with Twilio keys it says Twilio');

    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);

      // no text service
      let p = await openAs(b, none, un.sam, { path: '/admin/operator', scale: 1 });
      await p.waitForSelector('text=The site', { timeout: 15000 }); await wait(500);
      let body = await p.locator('body').innerText();
      t.ok(/Text service:\s*Not set up/.test(body) && !/Running/.test(body), `${kind}: with no text service the Operator screen says Not set up, not Running`);
      t.ok(/This server has no text service key/.test(body) && /VONAGE_API_KEY/.test(body) && /TWILIO_ACCOUNT_SID/.test(body), `${kind}: and says what to add`);
      t.ok(!/Monthly text budget|Stop all texts|Pause all texts|Texts this month/.test(body) && await p.locator('input[aria-label^="Monthly text budget"]').count() === 0 && await p.getByRole('button', { name: 'Pause all texts' }).count() === 0, `${kind}: and offers no text budget, no Pause all texts and no count of texts`);
      t.ok(!/·\s*texts (off|\d)/.test(body), `${kind}: and the board rows do not say texts are off`);
      t.ok(/Theme for new boards/.test(body) && /Boards nobody uses/.test(body), `${kind}: the rest of the site card is still there`);
      t.ok(p.errs.length === 0, `${kind}: nothing broken in the console` + p.errs.slice(0, 3).join(' | '));
      await p.ctx.close();

      // a text service
      p = await openAs(b, vonage, uv.sam, { path: '/admin/operator', scale: 1 });
      await p.waitForSelector('text=The site', { timeout: 15000 }); await wait(500);
      body = await p.locator('body').innerText();
      t.ok(/Text service:\s*Running \(Vonage\)/.test(body) && /Texts this month/.test(body), `${kind}: with Vonage keys it says Running (Vonage) and counts texts`);
      t.ok(await p.locator('input[aria-label^="Monthly text budget"]').count() === 1 && await p.getByRole('button', { name: 'Pause all texts' }).count() === 1, `${kind}: and offers the budget and Pause all texts`);
      t.ok(/·\s*texts (off|\d)/.test(body), `${kind}: and the board rows show their texts`);
      await p.ctx.close();
    }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await none.close(); await vonage.close(); await twilio.close(); }
  process.exit(t.done() ? 1 : 0);
})();
