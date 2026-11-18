'use strict';
// Addresses and the browser's history: each screen has its own address, Back and Forward move between them, a reload or a bookmark opens the
// same screen, and Back never does what a deliberate press would not (it closes a sheet first, takes two presses to close a board, and asks
// before leaving a game you are playing).
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('./helpers');

(async () => {
  const t = suite('Addresses and history');
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  let N = null;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });

    // ---------- the server sends the app for its own addresses, and nothing else
    for (const p of ['/', '/visits', '/photos', '/settings', '/settings/sounds', '/settings/gestures', '/play', '/play/games', '/play/game/abcdefGHIJ12', '/talk', '/talk/abcdefGHIJ12', '/admin', '/admin/users']) {
      const r = await fetch(S.base + p);
      t.ok(r.status === 200 && /text\/html/.test(r.headers.get('content-type')), `${p} opens the app (${r.status})`);
    }
    for (const p of ['/nope', '/play/game/../../etc', '/talk/a/b', '/admin/secret']) {
      const r = await fetch(S.base + p);
      t.ok(r.status === 404 || r.status === 401, `${p} is not an address of the app (${r.status})`);
    }

    const p = await openAs(browser, S, users.sam, { init: () => localStorage.setItem('vgameboard', 'off') });
    const path = () => new URL(p.url()).pathname;
    const selected = () => p.evaluate(() => (document.querySelector('.tabs [aria-selected="true"]') || {}).getAttribute?.('aria-label'));
    const tabTo = async label => { await p.click(`.tabs button[aria-label="${label}"]`); await until(async () => (await selected()) === label, 5000); await wait(300); };
    const back = async () => { await p.goBack(); await wait(700); };
    const fwd = async () => { await p.goForward(); await wait(700); };

    // ---------- moving between tabs writes the address, and Back and Forward follow
    t.ok(path() === '/' && (await selected()) === 'Book a visit', 'the app opens on / with Book a visit');
    // Within one tab (a week arrow here), the content is swapped without fading out and back in
    await wait(1200);
    const dipped = await p.evaluate(async () => {
      [...document.querySelectorAll('.view .nav button')].pop().click();
      let min = 1;
      for (let i = 0; i < 10; i++) { await new Promise(r => requestAnimationFrame(r)); min = Math.min(min, +getComputedStyle(document.querySelector('#app > .view')).opacity); }
      return min;
    });
    t.ok(dipped === 1, 'a week change inside a tab does not fade the content out and in (lowest opacity ' + dipped + ')');
    await tabTo('Photos'); t.ok(path() === '/photos', 'Photos is /photos');
    await tabTo('Play'); t.ok(path() === '/play', 'Play is /play');
    t.ok(/^Play: /.test(await p.title()), 'and the page title says where you are, for bookmarks: "' + await p.title() + '"');
    // Moving between tabs redraws the view only. The sidebar (header and tabs) must not fade in again, or every click looks like a page reload.
    await p.evaluate(() => { window.__noReload = 1; });
    await p.click('.tabs button[aria-label="Settings"]');
    await until(async () => (await selected()) === 'Settings', 5000);
    const sideAnims = await p.evaluate(() => [...document.querySelectorAll('.side, .side *')].flatMap(e => e.getAnimations().map(a => a.animationName)));
    t.ok(sideAnims.length === 0, 'changing tab does not replay the sidebar entrance animation (' + sideAnims.join(',') + ')');
    t.ok(await p.evaluate(() => window.__noReload === 1), 'and the page itself is not reloaded');
    await wait(300);
    t.ok(path() === '/settings', 'Settings is /settings');
    await p.evaluate(() => [...document.querySelectorAll('.view .seg button')].find(b => /Sounds/.test(b.textContent)).click()); await wait(400);
    t.ok(path() === '/settings/sounds', 'its Sounds section is /settings/sounds');
    await p.evaluate(() => [...document.querySelectorAll('.view .seg button')].find(b => /Gestures/.test(b.textContent)).click()); await wait(400);
    t.ok(path() === '/settings/gestures' && !!(await p.$('.gx-card')), 'and Gestures is /settings/gestures');
    await back(); t.ok(path() === '/settings/sounds' && !!(await p.$('.view input[type=checkbox]')), 'Back goes to Sounds');
    await back(); t.ok(path() === '/settings' && !!(await p.$('.view input[name="name"]')), 'and Back again to Account (plain /settings)');
    await back(); t.ok(path() === '/play' && (await selected()) === 'Play', 'Back goes to Play');
    await back(); t.ok(path() === '/photos' && (await selected()) === 'Photos', 'Back again goes to Photos');
    await fwd(); t.ok(path() === '/play' && (await selected()) === 'Play', 'Forward goes to Play again');
    const pressed = label => p.evaluate(l => !!document.querySelector(`.seg button[aria-pressed="true"]`) && [...document.querySelectorAll('.seg button[aria-pressed="true"]')].some(b => b.textContent.includes(l)), label);
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    t.ok(path() === '/play/games' && await pressed('Games'), 'the Games list in Play is /play/games');
    await back(); t.ok(path() === '/play' && await pressed('League'), 'Back goes to the league');
    const len = await p.evaluate(() => history.length);
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('League')).click()); await wait(400);
    t.ok(await p.evaluate(() => history.length) === len && path() === '/play', 'pressing what is already showing adds nothing to the history');

    // ---------- a reload, and opening an address directly (a bookmark), shows that screen
    await tabTo('My visits'); t.ok(path() === '/visits', 'My visits is /visits');
    await p.reload(); await wait(1200);
    t.ok(path() === '/visits' && (await selected()) === 'My visits', 'a reload stays on My visits');
    await p.goto(S.base + '/play/games'); await wait(1500);
    t.ok((await selected()) === 'Play' && await pressed('Games'), 'opening /play/games directly shows the Games list');
    await p.goto(S.base + '/book'); await wait(1200);
    t.ok(path() === '/' && (await selected()) === 'Book a visit', '/book is tidied to /');
    await p.goto(S.base + '/play/'); await wait(1200);
    t.ok(path() === '/play' && (await selected()) === 'Play', 'a trailing slash is tidied away');

    // ---------- Back closes an open sheet first, and stays on the screen
    await tabTo('Play');
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    await p.click('button:has-text("New game")'); await p.waitForSelector('.sheet');
    await back();
    t.ok(await until(() => p.evaluate(() => !document.querySelector('.scrim')), 2000) && path() === '/play/games', 'with a sheet open, Back closes the sheet and stays on the screen');
    await back();
    t.ok(path() === '/play' && await pressed('League'), 'and the next Back leaves the screen (' + path() + ')');

    // ---------- a game you are playing: its own address; Back asks before leaving it
    const g = (await call(S, '/api/game/create', { invited: [users.priya.id], minutes: 30 }, asUser(users.sam))).j;
    await p.goto(S.base + '/play/games'); await wait(1500);
    await p.evaluate(id => { const c = [...document.querySelectorAll('.wg-card')].find(x => x.onclick || x.tagName === 'BUTTON'); c && c.click(); }, g.id);
    t.ok(await until(() => p.evaluate(() => !!document.querySelector('button') && [...document.querySelectorAll('button')].some(b => /All games/.test(b.textContent))), 5000) && path() === `/play/game/${g.id}`, 'opening a game gives it its own address: ' + path());
    t.ok(/^Word game: /.test(await p.title()), 'titled with the kind of game');
    await back();
    t.ok(await until(() => p.evaluate(() => /Leave this game\?/.test(document.body.innerText)), 3000), 'Back from a game you are playing asks before leaving it');
    t.ok(path() === `/play/game/${g.id}`, 'and the address stays on the game while it asks');
    await p.click('button:has-text("Stay in the game")'); await wait(500);
    t.ok(path() === `/play/game/${g.id}` && await p.evaluate(() => [...document.querySelectorAll('button')].some(b => /All games/.test(b.textContent))), '"Stay in the game" keeps you in it');
    await p.reload(); await wait(1800);
    t.ok(path() === `/play/game/${g.id}` && await p.evaluate(() => [...document.querySelectorAll('button')].some(b => /All games/.test(b.textContent))), 'a reload opens the same game again');
    await p.goto(S.base + '/play/game/zzzzzzzzzzzz'); await wait(1800);
    t.ok(path() === '/play/games' && /That game is not available/.test(await p.evaluate(() => document.body.innerText)), 'a game that does not exist (or is not yours to see) says so and shows the Games list');
    await p.ctx.close();

    // ---------- the alphabet board: Back is a press of its Close button, so it takes two
    const g2 = (await call(S, '/api/game/create', { invited: [], minutes: 30 }, asUser(users.priya))).j;
    const q = await openAs(browser, S, users.priya, { viewport: { width: 1180, height: 820 }, scale: 1, path: '/play/game/' + g2.id });
    const qpath = () => new URL(q.url()).pathname;
    t.ok(await until(() => q.evaluate(() => !!document.querySelector('.gk')), 6000) && qpath() === '/play/game/' + g2.id, 'a game opened from its address shows its alphabet board');
    t.ok(await q.evaluate(() => history.length) >= 2, 'the Games list is put underneath it in the history, so Back stays in the app');
    await q.goBack(); await wait(400);
    t.ok(await q.evaluate(() => !!document.querySelector('.gk') && /Tap again to close/.test(document.querySelector('.gk .tk-close').textContent)), 'the first Back does not close the board: it says "Tap again to close"');
    t.ok(qpath() === '/play/game/' + g2.id, 'and the address stays the same');
    await wait(800);
    await q.goBack(); await wait(700);
    t.ok(await q.evaluate(() => !document.querySelector('.gk')) && qpath() === '/play/game/' + g2.id, 'a second, separate Back closes the board, leaving the game screen');
    await q.goBack(); await wait(700);
    t.ok(await until(() => q.evaluate(() => /Leave this game\?/.test(document.body.innerText)), 3000), 'and the next Back asks before leaving the game');
    await q.click('button:has-text("Stay in the game")'); await wait(300);
    // two Backs in quick succession (a double press) count as one
    await q.click('button:has-text("Open the alphabet board"), button:has-text("Open the board")').catch(() => {});
    if (await until(() => q.evaluate(() => !!document.querySelector('.gk')), 3000)) {
      await q.evaluate(() => { history.back(); setTimeout(() => history.back(), 150); }); await wait(1200);
      t.ok(await q.evaluate(() => !!document.querySelector('.gk')), 'two Backs in quick succession (a double press) do not close the board');
    } else t.ok(false, 'could not reopen the board to test a double press');
    await q.ctx.close();

    // ---------- the Talk board: its own address, the same two-press Back, and Back closes its menu first
    const board = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    const k = await openAs(browser, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1, path: '/talk' });
    const kpath = () => new URL(k.url()).pathname;
    await k.evaluate(() => document.querySelector('.wg-card').click());
    t.ok(await until(() => k.evaluate(() => !!document.querySelector('.tk .tk-key')), 6000) && kpath() === '/talk/' + board.id, 'opening a Talk board gives it its own address: ' + kpath());
    t.ok(/^Talk board: /.test(await k.title()), 'titled "Talk board"');
    await k.click('.tk >> text=Menu'); await k.waitForSelector('.tk .tk-menu');
    await k.goBack(); await wait(500);
    t.ok(await k.evaluate(() => !document.querySelector('.tk-menu') && !!document.querySelector('.tk .tk-key')) && kpath() === '/talk/' + board.id, 'with the menu open, Back closes the menu and leaves the board open');
    await k.goBack(); await wait(400);
    t.ok(await k.evaluate(() => !!document.querySelector('.tk') && /Tap again to close/.test(document.querySelector('.tk .tk-close').textContent)), 'the first Back on the board arms its Close button');
    await wait(800);
    await k.goBack(); await wait(900);
    t.ok(await k.evaluate(() => !document.querySelector('.tk')) && kpath() === '/talk', 'the second closes the board and shows the list of boards (/talk)');
    await k.goForward(); await wait(1200);
    t.ok(await until(() => k.evaluate(() => !!document.querySelector('.tk .tk-key')), 5000) && kpath() === '/talk/' + board.id, 'Forward opens the board again');
    await k.reload(); await wait(1800);
    t.ok(await until(() => k.evaluate(() => !!document.querySelector('.tk .tk-key')), 5000), 'a reload (or a bookmark) opens the board straight away');
    // a board opened from a bookmark, in a fresh tab: Back still takes two presses and lands on the list of boards, not off the site
    const kb = await k.ctx.newPage(); kb.errs = []; kb.on('pageerror', e => kb.errs.push(e.message));
    await kb.goto(S.base + '/talk/' + board.id);
    t.ok(await until(() => kb.evaluate(() => !!document.querySelector('.tk .tk-key')), 6000), 'a bookmarked board opens in a fresh tab');
    await kb.goBack(); await wait(500);
    t.ok(new URL(kb.url()).pathname === '/talk/' + board.id && await kb.evaluate(() => !!document.querySelector('.tk') && /Tap again to close/.test(document.querySelector('.tk .tk-close').textContent)), 'its first Back arms Close instead of leaving the site');
    await wait(800); await kb.goBack(); await wait(1000);
    t.ok(new URL(kb.url()).pathname === '/talk' && await kb.evaluate(() => !document.querySelector('.tk') && !!document.querySelector('.tabs')), 'the second shows the list of boards');
    t.ok(kb.errs.length === 0, 'no page errors in the bookmarked tab ' + kb.errs.join(' | '));
    await kb.close();
    t.ok(k.errs.length === 0, 'no page errors ' + k.errs.join(' | '));
    await k.ctx.close();
    // someone not on the board
    const z = await openAs(browser, S, users.priya, { path: '/talk/' + board.id });
    await wait(1500);
    t.ok(new URL(z.url()).pathname === '/talk' && await z.evaluate(() => !document.querySelector('.tk')) && /That board is not available to you/.test(await z.evaluate(() => document.body.innerText)), 'someone who is not on that board gets "not available", and the list of their own boards');
    await z.ctx.close();

    // ---------- signed out: the address is kept, so signing in lands on it
    const o = await openAs(browser, S, null, { path: '/play/games' });
    t.ok(await until(() => o.evaluate(() => !!document.querySelector('.auth-screen')), 4000) && new URL(o.url()).pathname === '/play/games', 'signed out, /play/games shows the sign-in screen and keeps the address');
    await o.fill('input[name=email]', users.sam.email); await o.fill('input[name=password]', users.sam.password);
    await o.click('.auth-screen button[type=submit]');
    t.ok(await until(() => o.evaluate(() => !document.querySelector('.auth-screen') && !!document.querySelector('.tabs [aria-selected="true"][aria-label="Play"]')), 6000), 'after signing in it opens on Play');
    t.ok(await until(() => o.evaluate(() => [...document.querySelectorAll('.seg button[aria-pressed="true"]')].some(b => b.textContent.includes('Games'))), 3000), 'on the Games list');
    await o.ctx.close();

    // ---------- the admin: /admin and its sections
    const a = await openAs(browser, S, users.sam, { path: '/admin/users' });
    await a.fill('input[placeholder="Admin password"]', 'test-admin'); await a.keyboard.press('Enter');
    t.ok(await until(() => a.evaluate(() => [...document.querySelectorAll('.seg button[aria-pressed="true"]')].some(b => b.textContent.includes('Users'))), 6000) && new URL(a.url()).pathname === '/admin/users', '/admin/users opens the admin Users list after the password');
    await a.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Insights')).click()); await wait(900);
    t.ok(new URL(a.url()).pathname === '/admin/insights', 'Insights is /admin/insights');
    await a.goBack(); await wait(1200);
    t.ok(new URL(a.url()).pathname === '/admin/users' && await a.evaluate(() => [...document.querySelectorAll('.seg button[aria-pressed="true"]')].some(b => b.textContent.includes('Users'))), 'Back goes to Users');
    t.ok(a.errs.length === 0, 'no page errors in the admin ' + a.errs.join(' | '));
    await a.ctx.close();

    // ---------- WebKit (iPad Safari): Back and Forward between tabs, and a reload
    const wk = await launch('webkit');
    try {
      const w = await openAs(wk, S, users.sam, {});
      const wpath = () => new URL(w.url()).pathname;
      const wsel = () => w.evaluate(() => (document.querySelector('.tabs [aria-selected="true"]') || {}).getAttribute?.('aria-label'));
      await w.click('.tabs button[aria-label="Photos"]'); await wait(900);
      await w.click('.tabs button[aria-label="Talk"]'); await wait(900);
      t.ok(wpath() === '/talk', 'WebKit: Talk is /talk');
      await w.goBack(); await wait(900);
      t.ok(wpath() === '/photos' && (await wsel()) === 'Photos', 'WebKit: Back goes to Photos');
      await w.goForward(); await wait(900);
      t.ok(wpath() === '/talk' && (await wsel()) === 'Talk', 'WebKit: Forward goes to Talk');
      await w.reload(); await wait(1500);
      t.ok((await wsel()) === 'Talk', 'WebKit: a reload stays on Talk');
      t.ok(w.errs.length === 0, 'WebKit: no page errors ' + w.errs.join(' | '));
      await w.ctx.close();
    } finally { await wk.close(); }

    // ---------- without accounts there is no Play or Talk, so those addresses go to the start
    N = await startApp({});
    const n = await openAs(browser, N, null, { path: '/talk/abcdefGHIJ12' });
    await wait(1200);
    t.ok(new URL(n.url()).pathname === '/' && await n.evaluate(() => (document.querySelector('.tabs [aria-selected="true"]') || {}).getAttribute?.('aria-label')) === 'Book a visit', 'without accounts, a Talk address opens Book a visit at /');
    await n.goto(N.base + '/settings'); await wait(1200);
    t.ok(await n.evaluate(() => { const b = [...document.querySelectorAll('.view .seg button')].map(x => x.textContent); return b.join() === 'Sounds,Gestures' && !!document.querySelector('.view input[type=checkbox]'); }), 'without accounts, Settings has only Sounds and Gestures, and /settings opens Sounds');
    await n.goto(N.base + '/settings/account'); await wait(1200);
    t.ok(new URL(n.url()).pathname === '/settings', 'and /settings/account is tidied to /settings');
    await n.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); if (N) await N.close(); }
  process.exit(t.done() ? 1 : 0);
})();
