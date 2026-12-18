'use strict';
// The Play page has three parts: League, Live Games and Past Games. Live Games lists the games being played and the ones that can be joined;
// Past Games lists the finished ones. Each part has its own address (/play, /play/games, /play/past), and closing a game goes back to the list it came from.
const { suite, startApp, call, makeUsers, asUser, launch, openAs, until, wait, dropGames } = require('./helpers');

(async () => {
  const t = suite('Play: Live Games and Past Games');
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome');
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    const as = asUser(users.sam);
    await dropGames(S, users.sam);
    const view = { width: 430, height: 900 };
    const segs = p => p.$$eval('.nav .seg button', b => b.map(x => x.textContent.trim() + (x.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('|'));
    const cards = p => p.$$eval('.wg-card', c => c.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
    const tab = (p, name) => p.evaluate(n => [...document.querySelectorAll('.nav .seg button')].find(x => x.textContent.includes(n)).click(), name).then(() => wait(500));

    // ---- nothing yet
    let p = await openAs(browser, S, users.sam, { viewport: view, scale: 1, path: '/play/games' });
    await p.waitForSelector('.nav .seg');
    t.ok(await segs(p) === 'League|Live Games*|Past Games', `the Play page has League, Live Games and Past Games (${await segs(p)})`);
    t.ok(/No games yet/.test(await p.innerText('.view')), 'Live Games with no games at all says so');
    await tab(p, 'Past Games');
    t.ok(p.url().endsWith('/play/past') && await segs(p) === 'League|Live Games|Past Games*' && /No past games yet/.test(await p.innerText('.view')), 'Past Games has its own address and says there are none yet');
    t.ok(/games you can join/i.test(await (async () => { await tab(p, 'Live Games'); return p.innerText('.view'); })()), 'Live Games has the games you can join');
    await p.ctx.close();

    // ---- one live game and one finished game
    const old = (await call(S, '/api/game/create', { invited: [], minutes: 30 }, as)).j;   // a game, then made to run out, so it is finished
    await S.patchDb(d => { const g = d.games.find(x => x.id === old.id); g.deadline = Date.now() - 5000; g.createdAt = Date.now() - 400000; });
    const live = (await call(S, '/api/game/create', { type: 'wordz', invited: [users.priya.id], minutes: 30 }, as)).j;
    t.ok(!!live.id, 'a live game can be started once the other has finished');
    p = await openAs(browser, S, users.sam, { viewport: view, scale: 1, path: '/play/games' });
    await p.waitForSelector('.wg-card');
    let c = await cards(p);
    t.ok(c.length === 1 && /Wordz/i.test(c[0]) && !/Finished/i.test(c[0]), `Live Games lists only the live game (${c.join(' / ')})`);
    t.ok(!/Recent games/.test(await p.innerText('.view')), 'and has no Recent games heading any more');
    await tab(p, 'Past Games');
    c = await cards(p);
    t.ok(c.length === 1 && /Finished/i.test(c[0]) && !/Wordz/i.test(c[0]), `Past Games lists only the finished game (${c.join(' / ')})`);

    // ---- opening a finished game and closing it comes back to Past Games
    await p.click('.wg-card >> nth=0'); await p.waitForSelector('.wg-game');
    t.ok(/\/play\/game\//.test(p.url()), 'a finished game opens at its own address');
    await p.evaluate(() => [...document.querySelectorAll('button')].find(x => /All games/.test(x.textContent)).click()); await wait(900);
    t.ok(p.url().endsWith('/play/past') && await segs(p) === 'League|Live Games|Past Games*', `closing it goes back to Past Games (${p.url()})`);
    // ---- the address works after a reload, and Back goes where it should
    await p.reload(); await p.waitForSelector('.nav .seg');
    t.ok(await segs(p) === 'League|Live Games|Past Games*' && (await cards(p)).length === 1, 'reloading /play/past stays on Past Games');
    await tab(p, 'League');
    t.ok(p.url().endsWith('/play') && /league/i.test(await p.innerText('.view')), 'League is /play');
    await p.goBack(); await wait(600);
    t.ok(await segs(p) === 'League|Live Games|Past Games*', `Back returns to Past Games (${await segs(p)})`);
    t.ok(p.errs.length === 0, 'no page errors ' + p.errs.join(' | '));
    await p.ctx.close();

    // ---- someone else's view: a game they are in, and one they can join
    p = await openAs(browser, S, users.priya, { viewport: view, scale: 1, path: '/play/games' });
    await p.waitForSelector('.nav .seg'); await wait(800);
    t.ok((await cards(p)).length >= 1 && !(await cards(p)).some(x => /Finished/i.test(x)), 'a player sees their live games under Live Games and no finished ones');
    await p.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await browser.close(); await S.close(); }
  t.done();
})();
