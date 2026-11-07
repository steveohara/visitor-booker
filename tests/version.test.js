'use strict';
// The build version deploy.sh writes (VERSION), so an admin can tell a restart on the live site really picked up new
// code. server.js reads it at startup (APP_VERSION, overridable for tests via VERSION_FILE), exposes it on /healthz
// and /api/admin/check, and the app shows it discreetly on every Admin tab, never to an ordinary visitor.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { suite, startApp, call, launch, openAs, wait } = require('./helpers');

(async () => {
  const t = suite('Deploy version');
  const browsers = [];
  let noFile = null, withFile = null;
  try {
    // ---------- no VERSION file at all (a plain dev checkout: nobody deploys from one)
    noFile = await startApp({ env: { VERSION_FILE: path.join(os.tmpdir(), 'vb-no-such-version-' + Date.now()) } });
    let r = await call(noFile, '/healthz');
    t.ok(r.ok && r.j.version === 'dev', 'with no VERSION file, /healthz reports "dev", not an error: ' + JSON.stringify(r.j));

    // ---------- a real VERSION file, as deploy.sh would leave one
    const vf = path.join(os.tmpdir(), 'vb-version-' + Date.now());
    fs.writeFileSync(vf, '20261107-124409-f7afec8+dirty\n');   // a trailing newline, as `date ... > VERSION` leaves
    withFile = await startApp({ env: { VERSION_FILE: vf, ADMIN_PASSWORD: 'test-admin' } });
    r = await call(withFile, '/healthz');
    t.ok(r.ok && r.j.version === '20261107-124409-f7afec8+dirty', '/healthz reports the file\'s contents, trimmed of the newline: "' + r.j.version + '"');
    r = await call(withFile, '/api/admin/check', undefined, { 'x-admin': 'test-admin' });
    t.ok(r.ok && r.j.version === '20261107-124409-f7afec8+dirty', 'and so does /api/admin/check, which is what the app itself reads');
    r = await call(withFile, '/api/admin/check', undefined, { 'x-admin': 'wrong' });
    t.ok(r.status === 403 && r.j.version === undefined, 'but only once the admin password is right, same as the rest of that reply');

    // ---------- in the browser
    const browser = await launch('chrome'); browsers.push(browser);
    const p = await openAs(browser, withFile, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
    await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
    t.ok(/Build 20261107-124409-f7afec8\+dirty/.test(await p.evaluate(() => document.body.innerText)), 'Admin → Schedule shows the build line somewhere on the page');
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(b => b.textContent.includes('Insights')).click()); await wait(500);
    t.ok(/Build 20261107-124409-f7afec8\+dirty/.test(await p.evaluate(() => document.body.innerText)), 'Admin → Insights shows it too');
    const discreet = await p.evaluate(() => { const el = [...document.querySelectorAll('p')].find(x => /Build 20261107/.test(x.textContent)); return el && el.classList.contains('muted') && parseFloat(getComputedStyle(el).fontSize) < 13; });
    t.ok(discreet, 'it is small and muted, not ordinary body text, so it stays out of the way');
    t.ok(p.errs.length === 0, 'no page errors ' + p.errs.join(' | '));
    await p.ctx.close();

    // an ordinary visitor (the booking page, signed out, no admin password) never sees it anywhere
    const v = await openAs(browser, withFile, null, { path: '/', viewport: { width: 430, height: 900 }, scale: 1 });
    await wait(800);
    t.ok(!/Build 20261107/.test(await v.evaluate(() => document.body.innerText)), 'the booking page says nothing about it to a visitor who is not an admin');
    t.ok(v.errs.length === 0, 'no page errors on the booking page ' + v.errs.join(' | '));
    await v.ctx.close();
    fs.rmSync(vf, { force: true });
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); if (noFile) await noFile.close(); if (withFile) await withFile.close(); }
  process.exit(t.done() ? 1 : 0);
})();
