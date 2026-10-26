'use strict';
// The Numbers game in a real browser: building an answer step by step, with the result of each step carried on as the running total.
const { dropGames, suite, startApp, call, makeUsers, asUser, launch, openAs, wait, until } = require('./helpers');

// Six numbers and a target that can be reached in three steps, each using the answer so far:
//   5 x 100 = 500, 500 - 50 = 450, 450 - 25 = 425
const NUMBERS = [5, 100, 50, 20, 25, 3], TARGET = 425;

async function run(t, S, users, browser, label) {
  const as = asUser(users.sam);
  await dropGames(S, users.sam);
  const g = (await call(S, '/api/game/create', { type: 'numbers', invited: [] }, as)).j;
  await call(S, '/api/game/start', { id: g.id }, as);
  await S.patchDb(d => { const x = d.games.find(y => y.id === g.id); x.numbers = NUMBERS.slice(); x.target = TARGET; });

  const p = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1 });
  await p.click('.tabs button[aria-label="Play"]'); await wait(900);
  await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(400);
  const idx = (await call(S, '/api/game/mine', undefined, as)).j.games.findIndex(x => x.id === g.id);
  await p.click(`.wg-card >> nth=${idx}`); await p.waitForSelector('.tg-num');

  const tiles = () => p.$$eval('.tg-tile.tg-num', e => e.map(x => x.textContent));
  const picked = () => p.$$eval('.tg-tile.tg-num.sel', e => e.map(x => x.textContent).join());
  const opsOn = () => p.$$eval('.tg-op', e => e.filter(x => !x.disabled).length);
  const msg = () => p.$eval('.tg-msg', e => e.textContent);
  const steps = () => p.$$eval('.tg-steps li', e => e.map(x => x.textContent));
  const tile = async v => { await p.evaluate(v => [...document.querySelectorAll('.tg-tile.tg-num:not(:disabled)')].find(x => x.textContent === String(v)).click(), v); await wait(250); };
  const op = async sym => { await p.evaluate(s => [...document.querySelectorAll('.tg-op')].find(x => x.textContent === s).click(), sym); await wait(250); };

  t.ok(await opsOn() === 0 && /Tap a number, then/.test(await msg()), `${label}: at the start nothing is picked and the operations wait for a number`);

  // 5 x 100 = 500, and the 500 is the picked running total, first in the list
  await tile(5); await op('×'); await tile(100);
  t.ok((await steps()).join() === '5 × 100 = 500', `${label}: 5 × 100 makes 500`);
  t.ok(!/\bnull\b/.test(await p.innerText('#tg-root')), `${label}: and redrawing the screen shows no stray "null" text`);
  t.ok((await tiles())[0] === '500' && (await picked()) === '500', `${label}: the 500 comes first and is already picked as the running total`);
  t.ok(await opsOn() === 4 && /Your total is 500/.test(await msg()), `${label}: the operations are ready, and the screen says "${await msg()}"`);
  t.ok((await tiles()).join() === '500,50,20,25,3' && await p.$eval('.tg-tile.tg-num', e => /^Running total 500/.test(e.getAttribute('aria-label'))), `${label}: used numbers are gone, and a screen reader hears it is the running total`);

  // 500 - 50 = 450, straight on, without tapping the 500 again
  await op('−'); await tile(50);
  t.ok((await steps()).join() === '5 × 100 = 500,500 − 50 = 450' && (await picked()) === '450', `${label}: − then 50 carries the total on to 450, without tapping the 500 again`);
  // 450 - 25 = 425: the target
  await op('−'); await tile(25);
  t.ok((await steps()).length === 3 && (await steps())[2] === '450 − 25 = 425', `${label}: and − 25 reaches 425`);
  t.ok(await until(async () => /You have it exactly: 425/.test(await p.$eval('.tg-best', e => e.textContent)), 6000), `${label}: the game says the target is reached exactly: ${await p.$eval('.tg-best', e => e.textContent)}`);
  const mine = (await call(S, '/api/game/state?id=' + g.id, undefined, as)).j.players[users.sam.id];
  t.ok(mine.submission && mine.submission.value === 425 && mine.submission.distance === 0 && mine.submission.used === 4, `${label}: and the server agrees (425, 0 away, 4 numbers used)`);

  // Undo hands the total back
  await p.click('button:has-text("Undo")'); await wait(300);
  t.ok((await steps()).length === 2 && (await picked()) === '450' && await opsOn() === 4, `${label}: Undo goes back a step and the 450 is the picked total again`);

  // start something else on the side, then bring the two together
  await tile(3); await op('+'); await tile(20);
  t.ok((await steps())[2] === '3 + 20 = 23' && (await picked()) === '23', `${label}: a different number can be picked to build a side sum (3 + 20 = 23), which becomes the total`);
  t.ok((await tiles()).includes('450') && (await tiles()).includes('25'), `${label}: the earlier 450 is still there to use`);
  await tile(450); await op('+'); await tile(23);
  t.ok((await steps())[3] === '450 + 23 = 473', `${label}: tapping the 450 first picks it instead, and the two results can be combined (450 + 23 = 473)`);

  // mistakes keep the picked number
  await p.click('button:has-text("Undo")'); await wait(300);                 // back to 450 and 23 both free; the total picked is 23
  await op('−'); await tile(450);
  t.ok(/Subtracting must leave a positive number/.test(await msg()) && (await picked()) === '23' && await opsOn() === 4 && (await steps()).length === 3, `${label}: a step that would go below zero is refused, with the 23 still picked: "${await msg()}"`);
  await tile(450); await op('÷'); await tile(23);
  t.ok(/does not come out exactly/.test(await msg()) && (await picked()) === '450' && (await steps()).length === 3, `${label}: a division that is not exact is refused, with the 450 still picked`);
  await op('+'); await tile(450);
  t.ok(/different number/.test(await msg()) && (await steps()).length === 3, `${label}: a number cannot be added to itself: "${await msg()}"`);
  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();
}

(async () => {
  const t = suite('Numbers UI');
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, users, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, users, wk, 'WebKit'); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
