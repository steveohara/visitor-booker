'use strict';
// A stranger at the site's own address (no session, nothing remembered) may be there to make a board of their own, so they get a plain sign-in screen and
// are shown nothing of the original ward: not its name, person, photo or colours. A device that has signed in to a board before remembers it (vboard in
// localStorage) and is shown that board, as is anyone on a board's own address or with a link made for them. In real browsers (Chrome, and WebKit for iPad).
const { suite, startApp, makeUsers, call, asUser, launch, wait } = require('./helpers');

const t = suite('Sign-in screen for a stranger');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' } });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const as = asUser(users.sam), adm = { ...S.adminHeaders, cookie: users.sam.cookie };
    await call(S, '/api/admin/config', { config: { title: 'Visit Margaret', personName: 'Margaret', personPhotoUrl: PNG, theme: 'rose' } }, adm);
    const slug = (await call(S, '/api/auth/me', undefined, as)).j.slug;
    const inviteLink = (await call(S, '/api/admin/board/invite-link', { email: 'new@example.com' }, adm)).j.link;
    const invQs = new URL(inviteLink).search;

    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      const problems = [];
      // A new browser profile each time (nothing stored, no cookie), optionally with a board remembered, a session cookie, or a start address.
      const open = async ({ remember, cookie } = {}) => {
        const ctx = await b.newContext({ viewport: { width: 430, height: 900 } });
        if (remember !== undefined) await ctx.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('vboard', v); sessionStorage.setItem('seeded', '1'); } }, remember);
        if (cookie) await ctx.addCookies([{ name: cookie.split('=')[0], value: cookie.split('=').slice(1).join('='), url: S.base }]);
        const page = await ctx.newPage(), requests = [];
        page.on('request', r => requests.push(new URL(r.url()).pathname + new URL(r.url()).search));
        page.on('pageerror', e => problems.push(String(e).slice(0, 160)));
        return { ctx, page, requests };
      };
      const shown = async (page, path = '/signin') => {   // the sign-in screen has its own address; the front page is at /
        await page.goto(S.base + path);
        await page.waitForSelector('.auth-screen .auth-head h1', { timeout: 15000 });
        await wait(300);
        return page.evaluate(() => ({ head: document.querySelector('.auth-head h1').textContent, sub: document.querySelector('.auth-head p').textContent, photo: !!document.querySelector('.auth-photo'),
          theme: document.documentElement.getAttribute('data-theme'), board: (document.querySelector('input[name=board]') || {}).value, text: document.body.innerText, title: document.title,
          remembered: localStorage.getItem('vboard') || '' }));
      };
      const tag = s => `${kind}: ${s}`;

      // ---------- a stranger ----------
      let o = await open();
      let v = await shown(o.page);
      t.ok(v.head === 'Book a visit' && v.sub === 'Sign in to book a visit.' && v.title === 'Book a visit', tag(`a first-time visitor gets the plain sign-in screen: "${v.head}" / "${v.sub}"`));
      t.ok(!v.photo && v.theme === null && !/Margaret/.test(v.text), tag('with no photo, the default colours and no mention of the ward'));
      t.ok(v.board === '' && await o.page.getByRole('button', { name: 'Make a new board' }).isVisible(), tag('the Board box is empty, and a new board can be made from here'));
      t.ok(!o.requests.some(r => /config-image|themes\//.test(r)), tag('nothing of the ward\'s photo or picture is even fetched: ' + o.requests.filter(r => /config-image|themes/.test(r)).join(' ')));
      await o.page.getByRole('button', { name: 'Create an account' }).click(); await wait(300);
      t.ok(/Type the address or join code/.test(await o.page.locator('.auth-err').first().innerText()) && !(await o.page.getByText('Create your account').count()), tag('Create an account with no board named asks which board, and does not offer the ward\'s sign-up form'));
      await o.page.locator('input[name=board]').fill(slug);
      await o.page.getByRole('button', { name: 'Create an account' }).click();
      await o.page.waitForURL(new RegExp(`/b/${slug}/`), { timeout: 10000 });
      await o.page.waitForSelector('.auth-screen .auth-head h1', { timeout: 10000 }); await wait(300);
      t.ok(await o.page.locator('.auth-head h1').innerText() === 'Margaret' && await o.page.evaluate(() => !!document.querySelector('.auth-photo')), tag('naming the board takes them to that board, to sign in or create an account there'));
      await o.ctx.close();

      // ---------- a device that remembers a board ----------
      o = await open({ remember: slug });
      v = await shown(o.page);
      t.ok(v.head === 'Margaret' && /Visit Margaret/.test(v.sub) && v.photo && v.theme === 'rose' && v.board === slug && v.title === 'Visit Margaret', tag(`a device that has signed in to a board before is shown that board: "${v.head}", photo ${v.photo}, theme ${v.theme}`));
      await o.ctx.close();

      // ---------- a remembered board that has gone ----------
      o = await open({ remember: 'zzzzzzzzzz' });
      v = await shown(o.page);
      t.ok(v.head === 'Book a visit' && !v.photo && v.theme === null && v.board === '' && v.remembered === '', tag('a remembered board that no longer exists is forgotten and the plain screen is shown'));
      await o.ctx.close();
      o = await open({ remember: 'not a slug!' });
      v = await shown(o.page);
      t.ok(v.head === 'Book a visit' && !/Margaret/.test(v.text), tag('a made-up remembered value is ignored'));
      await o.ctx.close();

      // ---------- a board's own address, and a link made for one person ----------
      o = await open();
      v = await shown(o.page, `/b/${slug}/`);
      t.ok(v.head === 'Margaret' && v.photo && v.theme === 'rose', tag('a board\'s own address shows that board'));
      await o.ctx.close();
      o = await open();
      v = await shown(o.page, '/' + invQs);
      t.ok(/Margaret/.test(v.head + v.sub + v.text) && v.photo && /invited/i.test(v.text), tag('a link made for one person shows the board they are invited to'));
      await o.ctx.close();
      o = await open();
      v = await shown(o.page, '/?i=junk&e=new@example.com');
      t.ok(v.head === 'Book a visit' && !/Margaret/.test(v.text), tag('a link that does not check out shows nothing'));
      await o.ctx.close();

      // ---------- someone already signed in at the site's own address ----------
      o = await open({ cookie: users.sam.cookie });
      await o.page.goto(S.base + '/');
      await o.page.waitForSelector('.tabs button, nav button', { timeout: 15000 });
      t.ok(!(await o.page.locator('.auth-screen').count()), tag('a signed-in person goes straight into the app, as before'));
      t.ok(await o.page.evaluate(() => localStorage.getItem('vboard')) === slug, tag('and their device remembers the board for next time'));
      await o.ctx.clearCookies();   // the session ends
      v = await shown(o.page);
      t.ok(v.head === 'Margaret' && v.photo && v.theme === 'rose', tag('so after the session ends that device is shown the board it was on'));
      await o.ctx.close();

      t.ok(problems.length === 0, tag('no page errors: ' + problems.join(' | ')));
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
