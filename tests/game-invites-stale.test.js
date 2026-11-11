'use strict';
// The game invitations tab and drawer: an invitation to a game that has since ended must not get stuck.
// The list is refreshed by a timer every 8 seconds, and a phone or iPad can pause that timer while the page is in the background, so a card for a
// game that ended can still be showing when it is pressed. The server refuses ("This game has already ended."), and the card must then go at once
// instead of staying to be pressed again; the list must also be brought up to date as the tab is opened and as the page comes back into view.
// To make the out-of-date list certain (not a race with the timer), the page's own list requests are answered from a copy taken earlier.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('./helpers');

(async () => {
  const t = suite('Stale game invitations');
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  const ctxs = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', zoe: 'Zoe Lane' });
    const endIt = id => S.patchDb(d => { d.games.find(x => x.id === id).deadline = Date.now() - 1000; });
    const tabState = p => p.evaluate(() => { const b = document.querySelector('.jn-tab'); return b ? { disabled: b.disabled, hidden: b.classList.contains('jn-hidden'), badge: (b.querySelector('.badge') || {}).textContent || '' } : null; });
    const open = async (user, copy) => {
      const p = await openAs(browser, S, user, { viewport: { width: 430, height: 900 }, scale: 1, touch: true });
      ctxs.push(p.ctx);
      p.stale = copy ? { body: copy } : null;
      await p.route('**/api/game/mine', r => p.stale ? r.fulfill({ status: 200, contentType: 'application/json', body: p.stale.body }) : r.continue());
      return p;
    };
    // a new invitation slides the drawer out by itself and it puts itself away after 6 seconds; wait for that, then open it by pressing the tab
    const openDrawer = async p => { await until(() => p.evaluate(() => !document.querySelector('.jn-drawer')), 9000); await p.click('.jn-tab'); await p.waitForSelector('.jn-drawer'); };
    const mineNow = async user => JSON.stringify((await call(S, '/api/game/mine', undefined, asUser(user))).j);

    // ================= pressing a card for a game that has ended =================
    let g = (await call(S, '/api/game/create', { invited: [users.zoe.id], minutes: 30 }, asUser(users.sam))).j;
    const copy = await mineNow(users.zoe);
    let p = await open(users.zoe, copy);
    await p.reload(); await wait(1200);                 // (the route is set after the first load, so load once more with it in place)
    t.ok(await until(async () => (await tabState(p) || {}).badge === '1', 6000), 'Zoe sees one invitation waiting');
    await endIt(g.id);
    t.ok(JSON.parse(await mineNow(users.zoe)).games[0].status === 'ended', 'the game has now ended on the server');
    // her page still holds the old list (the copy), so the card is still on screen
    await openDrawer(p);
    t.ok(await p.evaluate(() => !!document.querySelector('.jn-invite-card')), 'her page is out of date: the card for the ended game is still showing');
    p.stale = null;                                      // from here the page hears the truth
    await p.click('.jn-invite-card');
    t.ok(await until(() => p.evaluate(() => /already ended/.test((document.querySelector('.toast') || {}).textContent || '')), 3000), 'pressing it says the game has already ended');
    t.ok(await until(async () => { const s = await tabState(p); return s && s.disabled && !s.badge; }, 3000), 'and the invitation goes away at once (within 3 seconds, not on the next 8 second timer)');
    const left = await until(() => p.evaluate(() => !document.querySelector('.jn-invite-card') && !document.querySelector('.jn-drawer')), 2000);
    t.ok(left, 'no card or drawer is left on screen' + (left ? '' : ': ' + await p.evaluate(() => document.querySelector('.jn-drawer') && document.querySelector('.jn-drawer').outerHTML.slice(0, 300))));
    t.ok(p.errs.length === 0, 'no page errors ' + p.errs.join(' | '));
    await p.ctx.close();

    // ================= opening the tab brings the list up to date =================
    await dropGamesFor(S, users);
    g = (await call(S, '/api/game/create', { invited: [users.zoe.id], minutes: 30 }, asUser(users.sam))).j;
    p = await open(users.zoe, await mineNow(users.zoe));
    await p.reload(); await wait(1200);
    t.ok(await until(async () => (await tabState(p) || {}).badge === '1', 6000), 'a new invitation is shown');
    await until(() => p.evaluate(() => !document.querySelector('.jn-drawer')), 9000);
    await endIt(g.id);
    p.stale = null;
    await p.click('.jn-tab');                           // the page's list is old; opening the tab fetches the new one
    t.ok(await until(async () => { const s = await tabState(p); return s && s.disabled && !s.badge; }, 3000), 'opening the tab removes an invitation whose game has ended');
    t.ok(await p.evaluate(() => !document.querySelector('.jn-invite-card')), 'and no card is shown');
    await p.ctx.close();

    // ================= coming back to the page brings the list up to date =================
    await dropGamesFor(S, users);
    g = (await call(S, '/api/game/create', { invited: [users.zoe.id], minutes: 30 }, asUser(users.sam))).j;
    p = await open(users.zoe, await mineNow(users.zoe));
    await p.reload(); await wait(1200);
    t.ok(await until(async () => (await tabState(p) || {}).badge === '1', 6000), 'another new invitation is shown');
    await endIt(g.id);
    p.stale = null;
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    t.ok(await until(async () => { const s = await tabState(p); return s && s.disabled && !s.badge; }, 3000), 'when the page becomes visible again the ended game drops out of the list');
    await p.ctx.close();

    // ================= the server will not take the join, whatever the list says =================
    // The list keeps saying the game is live (the copy is never refreshed), but joining it is refused. The card must still go and stay gone.
    await dropGamesFor(S, users);
    g = (await call(S, '/api/game/create', { invited: [users.zoe.id], minutes: 30 }, asUser(users.sam))).j;
    p = await open(users.zoe, await mineNow(users.zoe));
    await p.reload(); await wait(1200);
    t.ok(await until(async () => (await tabState(p) || {}).badge === '1', 6000), 'an invitation is shown');
    await endIt(g.id);
    await openDrawer(p);
    await p.click('.jn-invite-card');
    t.ok(await until(() => p.evaluate(() => /already ended/.test((document.querySelector('.toast') || {}).textContent || '')), 3000), 'pressing it says the game has already ended');
    t.ok(await until(async () => { const s = await tabState(p); return s && s.disabled && !s.badge; }, 3000), 'and the invitation goes, even though the list still claims the game is live');
    await wait(9500);                                    // through a whole poll of the (still stale) list
    t.ok((await tabState(p)).disabled, 'and it does not come back on the next check');
    await p.ctx.close();

    // ================= putting an invitation away =================
    await dropGamesFor(S, users);
    g = (await call(S, '/api/game/create', { invited: [users.zoe.id], minutes: 30 }, asUser(users.sam))).j;
    p = await open(users.zoe, null);
    await p.reload(); await wait(1200);
    t.ok(await until(async () => (await tabState(p) || {}).badge === '1', 6000), 'a live invitation is shown');
    await openDrawer(p);
    const title = await p.innerText('.jn-invite-card b');
    t.ok(title === "Sam Okafor's Word game", `a word game invitation reads naturally, not "game game": ${title}`);
    t.ok(await p.evaluate(() => { const b = document.querySelector('.jn-dismiss'); const r = b.getBoundingClientRect(); return !!b && b.tagName === 'BUTTON' && r.width >= 44 && r.height >= 44 && b.textContent === 'Hide' && /Hide the invitation/.test(b.getAttribute('aria-label')); }), 'each invitation has its own button to put it away, with a big target and a clear label');
    await p.click('.jn-dismiss');
    t.ok(await until(async () => { const s = await tabState(p); return s && s.disabled && !s.badge; }, 3000), 'pressing it removes the invitation');
    t.ok(await p.evaluate(() => !document.querySelector('.jn-drawer')), 'and the drawer goes with it, as there is nothing left in it');
    t.ok(!!(await call(S, '/api/game/state?id=' + g.id, undefined, asUser(users.zoe))).ok, 'the game itself is untouched, and she can still be let in later');
    await wait(9500);                                    // a whole poll later
    t.ok((await tabState(p)).disabled, 'a poll does not bring it back');
    await dropGamesFor(S, users);
    const g2 = (await call(S, '/api/game/create', { invited: [users.zoe.id], minutes: 30 }, asUser(users.sam))).j;
    t.ok(await until(async () => (await tabState(p) || {}).badge === '1', 12000), 'but an invitation to a different game does show');
    await p.ctx.close();

    // ================= a game that has not ended is still joined as before =================
    await dropGamesFor(S, users);
    g = (await call(S, '/api/game/create', { invited: [users.zoe.id], minutes: 30 }, asUser(users.sam))).j;
    p = await open(users.zoe, null);
    await p.reload(); await wait(1200);
    t.ok(await until(async () => (await tabState(p) || {}).badge === '1', 6000), 'a live invitation is shown');
    await openDrawer(p);
    await p.click('.jn-invite-card');
    t.ok(await until(() => p.evaluate(() => /\/play\/game\//.test(location.pathname)), 4000), 'pressing it joins the game as before');
    t.ok(p.errs.length === 0, 'no page errors ' + p.errs.join(' | '));
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const c of ctxs) await c.close().catch(() => {}); await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();

// remove every game, so each part of the test starts clean
async function dropGamesFor(S, users) { await S.patchDb(d => { d.games = []; }); }
