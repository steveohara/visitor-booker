'use strict';
// Behind a reverse proxy, TRUST_PROXY=1 makes the app use X-Forwarded-For as the visitor's address. Without it every visitor
// looks like the proxy, so the shared brute-force lockout would catch everyone. The app says so once in its log when it
// sees X-Forwarded-For but TRUST_PROXY is unset, and stays quiet when it is set or when no proxy header arrives.
const { suite, startApp, wait } = require('./helpers');

const WARNING = /TRUST_PROXY is not set/;

(async () => {
  const t = suite('TRUST_PROXY misconfiguration warning');
  const hit = (S, headers = {}) => fetch(S.base + '/healthz', { headers }).then(r => r.ok);

  // ---------- no proxy header: no warning, whatever TRUST_PROXY is
  let S = await startApp({ env: { TRUST_PROXY: '' } });
  try {
    t.ok(await hit(S), 'a plain request is served');
    await wait(200);
    t.ok(!WARNING.test(S.log), 'no X-Forwarded-For, so no warning');

    // ---------- header arrives but TRUST_PROXY is unset: warn, once
    t.ok(await hit(S, { 'x-forwarded-for': '203.0.113.7' }), 'a request with X-Forwarded-For is still served');
    await wait(200);
    t.ok(WARNING.test(S.log), 'X-Forwarded-For without TRUST_PROXY logs the warning');
    await hit(S, { 'x-forwarded-for': '203.0.113.8' }); await hit(S, { 'x-forwarded-for': '203.0.113.9' });
    await wait(200);
    t.ok((S.log.match(/TRUST_PROXY is not set/g) || []).length === 1, 'and only once, however many such requests follow');
  } finally { await S.close(); }

  // ---------- TRUST_PROXY set: header is expected, so no warning
  S = await startApp({ env: { TRUST_PROXY: '1' } });
  try {
    await hit(S, { 'x-forwarded-for': '203.0.113.7' });
    await wait(200);
    t.ok(!WARNING.test(S.log), 'with TRUST_PROXY=1 the header is expected and nothing is logged');
  } finally { await S.close(); }

  process.exit(t.done() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
