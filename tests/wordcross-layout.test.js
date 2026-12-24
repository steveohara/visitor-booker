'use strict';
// Wordcross layout at different window sizes: the board must never be cut off with no way to reach the rest of it. Wherever the
// board is taller than the room it has, it scrolls inside its own frame (and stays inside the window), and the rack and buttons beside
// or under it stay reachable too.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, until, wait } = require('./helpers');

(async () => {
  const t = suite('Wordcross layout');
  const S = await startApp({ accounts: true });
  let browser;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = k => asUser(users[k]);
    browser = await launch('chrome');
    const g = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id] }, as('sam'))).j;
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    await call(S, '/api/game/wordcross/start', { id: g.id }, as('sam'));

    const sizes = [[1101, 609], [1180, 820], [1280, 600], [1000, 520], [900, 700], [1440, 900], [820, 1100], [600, 700], [430, 900], [844, 390], [932, 430], [667, 375], [740, 360]];
    for (const [w, h] of sizes) {
      const p = await openAs(browser, S, users.sam, { viewport: { width: w, height: h }, scale: 1 });
      await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('.wg-card, .wg-league, .kind-seg'); await wait(400);
      await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(300);
      await p.click('.wg-card >> nth=0'); await wait(400);
      await p.waitForSelector('.gk .wc-cell', { timeout: 8000 });
      await wait(300);
      const m = await p.evaluate(() => {
        const grid = document.querySelector('.gk-grid.wc'), r = grid.getBoundingClientRect(), last = document.querySelector('.wc-row:last-child .wc-cell').getBoundingClientRect();
        const cs = getComputedStyle(grid);
        const before = grid.scrollTop; grid.scrollTop = 99999; const moved = grid.scrollTop > before; grid.scrollTop = before;
        return { top: r.top, bottom: r.bottom, h: innerHeight, right: r.right, w: innerWidth, scrolls: grid.scrollHeight > grid.clientHeight + 1, moved, overflowY: cs.overflowY, lastBottom: last.bottom };
      });
      const inside = m.bottom <= m.h + 1 && m.right <= m.w + 1;
      // either the whole board is on screen, or its frame is inside the window and can be scrolled to the last row
      const reachable = m.scrolls ? m.moved : m.lastBottom <= m.h + 1;
      t.ok(inside, `${w} x ${h}: the board's frame stays inside the window (bottom ${Math.round(m.bottom)} of ${m.h}, right ${Math.round(m.right)} of ${m.w})`);
      t.ok(m.bottom - m.top >= Math.min(250, m.h * 0.6), `${w} x ${h}: the board's frame is tall enough to play on, not a thin strip (${Math.round(m.bottom - m.top)} px)`);
      t.ok(reachable, `${w} x ${h}: every row of the board can be reached (${m.scrolls ? 'it scrolls' : 'it all fits'})`);
      // the rack and buttons: the last key is on screen, or the board column scrolls to it
      const keys = await p.evaluate(() => {
        const lastKey = [...document.querySelectorAll('.gk .tk-keys .tk-row:last-child .tk-key, .gk .tk-keys .tk-row:last-child button')].pop();
        if (!lastKey) return { none: true };
        const kb = lastKey.getBoundingClientRect(); let el = lastKey, scroller = false;
        while (el && el !== document.body) { const o = getComputedStyle(el).overflowY; if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1) scroller = true; el = el.parentElement; }
        return { bottom: kb.bottom, h: innerHeight, scroller };
      });
      t.ok(keys.none || keys.bottom <= keys.h + 1 || keys.scroller, `${w} x ${h}: the last row of buttons is on screen or can be scrolled to`);
      await p.screenshot({ path: `/tmp/wc-layout-${w}x${h}.png` }).catch(() => {});
      t.ok(p.errs.length === 0, `${w} x ${h}: no page errors: ` + p.errs.join(' | '));
      await p.ctx.close();
    }

    // ---- a phone held upright (an iPhone 14 is 390 wide): the board gets most of the height and is not cut off at the side. Four players and a
    // word just played, so the standings and the banner are as long as they get.
    const more = await makeUsers(S, { caity: 'Caity Nair', kelle: 'Kelle Jones' });
    await S.patchDb(d => { d.games = d.games.filter(x => x.id !== g.id); });
    const g4 = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id, more.caity.id, more.kelle.id], turnSeconds: 120 }, as('sam'))).j;
    for (const u of [users.priya, more.caity, more.kelle]) await call(S, '/api/game/join', { id: g4.id }, asUser(u));
    await call(S, '/api/game/wordcross/start', { id: g4.id }, as('sam'));
    await S.patchDb(d => { const game = d.games.find(x => x.id === g4.id); game.turnId = users.sam.id; game.lastPlace = { by: users.priya.id, byName: 'Priya Nair', words: ['OI', 'OI'], cells: [] }; });
    for (const [w, h] of [[390, 664], [390, 750], [375, 667], [430, 740]]) {
      const p = await openAs(browser, S, users.sam, { viewport: { width: w, height: h }, scale: 2 });
      await p.click('.tabs button[aria-label="Play"]'); await p.waitForSelector('.wg-card, .wg-league, .kind-seg'); await wait(400);
      await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(300);
      await p.click('.wg-card >> nth=0'); await wait(400);
      await p.waitForSelector('.gk .wc-cell', { timeout: 8000 }); await wait(300);
      const m = await p.evaluate(() => {
        const grid = document.querySelector('.gk-grid.wc'), box = e => e.getBoundingClientRect(), play = document.querySelector('[data-act=playword] small');
        const sub = document.querySelector('.gk-msg .wc-msg-sub');
        return { gridH: box(grid).height, scrollW: grid.scrollWidth, clientW: grid.clientWidth, h: innerHeight,
          rack: box(document.querySelector('.wc-rack .tk-key, .wc-rack .wc-tile')).height, pad: box(document.querySelector('.wc-pad .tk-key')).height, dip: box(document.querySelector('.wc-dip .tk-key')).height,
          playLines: Math.round(box(play).height / parseFloat(getComputedStyle(play).lineHeight)), subText: sub ? sub.textContent : '', subBox: sub ? box(sub).width : 0, lastCol: box(document.querySelector('.wc-row .wc-cell:last-child')).right, w: innerWidth };
      });
      t.ok(m.gridH >= m.h * (w >= 390 ? 0.36 : 0.3), `${w} x ${h} (phone): the board gets a good share of the height (a third on an iPhone 14, 30 percent on a narrower phone whose title bar wraps) (${Math.round(m.gridH)} of ${m.h})`);
      t.ok(m.scrollW <= m.clientW + 1 && m.lastCol <= m.w, `${w} x ${h} (phone): the board is not cut off at the side`);
      t.ok(m.rack >= 44 && m.pad >= 44 && m.dip >= 44, `${w} x ${h} (phone): the rack and buttons are still at least 44 px tall (${Math.round(m.rack)}, ${Math.round(m.pad)}, ${Math.round(m.dip)})`);
      t.ok(m.playLines === 1, `${w} x ${h} (phone): the Play word label stays on one line`);
      t.ok(/Priya Nair played OI and OI/.test(m.subText) && m.subBox <= 2, `${w} x ${h} (phone): the "just played" line is kept for a screen reader but takes no room on screen`);
      await p.ctx.close();
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { if (browser) await browser.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
