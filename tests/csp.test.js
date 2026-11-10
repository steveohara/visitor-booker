'use strict';
// The app page's content security policy (docs/multi-tenant-plan.md, section 5, point 8) in real browsers: the page still runs under it, in Chrome and
// in WebKit (iPad Safari), and a script that someone managed to inject is refused.
const { suite, startApp, launch } = require('./helpers');

const t = suite('Content security policy in the browser');

(async () => {
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    for (const kind of ['chrome', 'webkit']) {
      let b; try { b = await launch(kind); } catch (e) { t.ok(false, `${kind} starts: ${e.message}`); continue; }
      browsers.push(b);
      const ctx = await b.newContext(), p = await ctx.newPage();
      const problems = [];
      p.on('console', m => { if (m.type() === 'error') problems.push(m.text().slice(0, 200)); });
      p.on('pageerror', e => problems.push(String(e).slice(0, 200)));
      await p.goto(S.base + '/');
      const shown = await p.waitForSelector('text=Sign in', { timeout: 10000 }).then(() => true, () => false);
      t.ok(shown, `${kind}: the page runs under the policy and shows its sign-in screen`);
      t.ok(problems.length === 0, `${kind}: with nothing refused or broken in the console` + (problems.length ? ': ' + problems.join(' | ') : ''));
      // An injected inline script, an injected handler, and a script from another site must all be refused.
      const ran = await p.evaluate(() => new Promise(done => {
        window.__injected = 0;
        const s = document.createElement('script'); s.textContent = 'window.__injected = 1'; document.body.appendChild(s);
        const i = document.createElement('img'); i.setAttribute('onerror', 'window.__injected = 2'); i.src = 'data:,'; document.body.appendChild(i);
        const x = document.createElement('script'); x.src = 'https://example.invalid/x.js'; document.body.appendChild(x);
        setTimeout(() => done(window.__injected), 600);
      }));
      t.ok(ran === 0, `${kind}: an injected script, an injected event handler and a script from another site do not run`);
      await ctx.close();
    }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
