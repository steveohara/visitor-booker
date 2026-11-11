'use strict';
// Someone asks to join a game that is running. The people already in it must be able to answer (Let them in, or Not now) even while they are on
// the full-screen board, which covers the game screen where the answer used to be. Before, the board showed only a note, "N asking to join", with
// nothing to press, so the request could not be refused or dismissed without first closing the board.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('./helpers');

(async () => {
  const t = suite('Answering a request to join from the board');
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  const ctxs = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', adam: 'Adam Brown', zoe: 'Zoe Lane' });
    const as = k => asUser(users[k]);
    const names = async (k, id) => { const g = (await call(S, '/api/game/mine', undefined, as(k))).j.games.find(x => x.id === id); return g ? Object.values(g.players).map(p => p.name).sort().join(',') : ''; };
    const asking = async (k, id) => { const g = (await call(S, '/api/game/mine', undefined, as(k))).j.games.find(x => x.id === id); return ((g && g.requests) || []).length; };

    for (const [label, body, board, vp] of [
      ['Boggle, wide', { type: 'boggle', invited: [users.adam.id], minutes: 30 }, '.gk .tk-key.bogtile', { width: 1180, height: 820 }],
      ['Word game, phone', { invited: [users.adam.id], minutes: 30 }, '.gk .tk-key.letter', { width: 430, height: 900 }],
    ]) {
      await S.patchDb(d => { d.games = []; });
      const g = (await call(S, '/api/game/create', body, as('sam'))).j;
      await call(S, '/api/game/join', { id: g.id }, as('adam'));
      const host = await openAs(browser, S, users.sam, { viewport: vp, scale: 1, touch: vp.width < 600, path: '/play/game/' + g.id });
      ctxs.push(host.ctx);
      t.ok(await until(() => host.$(board), 10000), `${label}: the host is on the board`);
      t.ok(await host.evaluate(() => { const c = document.querySelector('.tk-ask'); return !c || c.hidden; }), `${label}: nothing is asking yet, so there is no note`);

      await call(S, '/api/game/request', { id: g.id }, as('zoe'));
      t.ok(await until(() => host.evaluate(() => { const c = document.querySelector('.tk-ask'); return c && !c.hidden && /1 asking to join/.test(c.textContent); }), 9000), `${label}: the board shows that one person is asking`);
      t.ok(await host.evaluate(() => document.querySelector('.tk-ask').tagName === 'BUTTON' && document.querySelector('.tk-ask').getBoundingClientRect().height >= 36), `${label}: and the note is a real button with a big enough target`);

      // refuse
      await host.click('.tk-ask');
      await host.waitForSelector('.sheet .jn-request');
      t.ok(await host.evaluate(() => { const s = document.querySelector('.scrim'), b = document.querySelector('.tk'); return !!b && +getComputedStyle(s).zIndex > +getComputedStyle(b).zIndex; }), `${label}: the answer opens above the board`);
      const sheetText = await host.innerText('.sheet');
      t.ok(/Zoe Lane would like to join/i.test(sheetText) && /Let them in/.test(sheetText) && /Not now/.test(sheetText), `${label}: it says who and offers Let them in and Not now: ${sheetText.replace(/\n+/g, ' / ')}`);
      await host.click('.sheet button:has-text("Not now")');
      t.ok(await until(async () => !(await host.$('.sheet')), 4000), `${label}: Not now closes the box`);
      t.ok(await until(async () => (await asking('sam', g.id)) === 0, 4000), `${label}: and the request is gone on the server`);
      t.ok(await host.evaluate(() => { const c = document.querySelector('.tk-ask'); return !c || c.hidden; }), `${label}: and the note on the board goes`);
      t.ok(!(await names('sam', g.id)).includes('Zoe'), `${label}: Zoe was not let in`);
      t.ok(!!(await host.$(board)), `${label}: the host is still on the board, with nothing lost`);

      // she asks again; this time let her in
      await call(S, '/api/game/request', { id: g.id }, as('zoe'));
      t.ok(await until(() => host.evaluate(() => { const c = document.querySelector('.tk-ask'); return c && !c.hidden; }), 9000), `${label}: she can ask again and the note comes back`);
      await host.click('.tk-ask'); await host.waitForSelector('.sheet .jn-request');
      // a sheet can also just be put away, leaving the request to answer later
      await host.click('.sheet button:has-text("Close")');
      t.ok(await until(async () => !(await host.$('.sheet')), 4000) && (await asking('sam', g.id)) === 1, `${label}: Close puts the box away and leaves the request to answer later`);
      await host.click('.tk-ask'); await host.waitForSelector('.sheet .jn-request');
      await host.click('.sheet button:has-text("Let them in")');
      t.ok(await until(async () => (await names('sam', g.id)) === 'Adam Brown,Sam Okafor,Zoe Lane', 5000), `${label}: Let them in puts her in the game`);
      t.ok(await until(async () => !(await host.$('.sheet')), 4000), `${label}: and the box closes`);
      t.ok(host.errs.length === 0, `${label}: no page errors ` + host.errs.join(' | '));
      await host.ctx.close();
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const c of ctxs) await c.close().catch(() => {}); await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
