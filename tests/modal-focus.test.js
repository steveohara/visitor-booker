'use strict';
// A sheet (the New game form, a confirmation, a message box) makes the page behind it inert while it is open, so Tab, a switch's scan and a screen reader
// cannot reach it; sheets stacked on each other, or closed in any order, give the page back only when the last one has gone; and focus returns to the
// button that opened the sheet. Chrome for the keyboard behaviour; Chrome and WebKit for the inert bookkeeping.
const { suite, startApp, makeUsers, launch, openAs, wait } = require('./helpers');

// Which direct children of <body> are inert right now, by a short name.
const INERT = `[...document.body.children].filter(e => e.inert).map(e => e.id ? '#' + e.id : e.className ? '.' + String(e.className).split(' ')[0] : e.tagName.toLowerCase())`;

async function bookkeeping(t, p, label) {
  const inert = () => p.evaluate(INERT);
  // two real sheets, one on top of the other: the admin's Schedule Settings sheet, then "Reset all bookings" opened from inside it
  await p.goto(new URL('/admin', p.url()).href); await wait(900);
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  t.ok((await inert()).length === 0, `${label}: nothing is inert before a sheet opens`);
  await p.click('button:has-text("Schedule settings")'); await p.waitForSelector('.sheet h3:has-text("Schedule Settings")');
  let now = await inert();
  t.ok(now.includes('#app') && !now.includes('.scrim'), `${label}: one sheet makes the page inert, but not itself: ${now.join(' ')}`);
  await p.click('.danger-zone button'); await p.waitForSelector('.sheet h3:has-text("Reset all bookings")'); await wait(300);
  now = await inert();
  t.ok(await p.$$eval('.scrim', e => e.length) === 2 && now.includes('#app') && now.filter(x => x === '.scrim').length === 1, `${label}: a second sheet on top makes the first inert as well, and is not inert itself: ${now.join(' ')}`);
  t.ok(await p.evaluate(() => { const [a, b] = document.querySelectorAll('.scrim'); return a.inert && !b.inert; }), `${label}: it is the lower sheet that is inert`);
  await p.evaluate(() => [...[...document.querySelectorAll('.sheet')].pop().querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel').click()); await wait(700);
  now = await inert();
  t.ok(await p.$$eval('.scrim', e => e.length) === 1 && now.includes('#app') && !now.includes('.scrim'), `${label}: closing the top sheet frees the one under it, and the page stays inert behind that: ${now.join(' ')}`);
  await p.click('.sheet button:has-text("Cancel")'); await wait(700);
  t.ok((await inert()).length === 0 && await p.$$eval('.scrim', e => e.length) === 0, `${label}: closing the last sheet gives the page back`);
  // Escape closes every open sheet, the lower one first: the page must still come back once, and not stay stuck
  await p.click('button:has-text("Schedule settings")'); await p.waitForSelector('.sheet h3:has-text("Schedule Settings")');
  await p.click('.danger-zone button'); await p.waitForSelector('.sheet h3:has-text("Reset all bookings")'); await wait(300);
  await p.keyboard.press('Escape'); await wait(800);
  t.ok(await p.$$eval('.scrim', e => e.length) === 0 && (await inert()).length === 0, `${label}: Escape closes both (the lower one first) and the page is given back, not left stuck`);
  t.ok(await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Schedule settings/.test(x.textContent)); b.click(); return true; }), `${label}: and the page responds to a click again`);
  await p.waitForSelector('.sheet h3:has-text("Schedule Settings")');
  await p.keyboard.press('Escape'); await wait(700);
}

(async () => {
  const t = suite('Sheets keep focus');
  const S = await startApp({ accounts: true });
  let chrome, webkit;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    chrome = await launch('chrome');
    const p = await openAs(chrome, S, users.sam);

    // ---- the real thing: open New game from the keyboard, then Tab around
    await p.click('.tabs button[aria-label="Play"]'); await wait(900);
    await p.evaluate(() => [...document.querySelectorAll('.seg button')].find(x => x.textContent.includes('Games')).click()); await wait(500);
    await p.evaluate(() => { window.opener_ = [...document.querySelectorAll('button')].find(x => /New game/.test(x.textContent)); window.opener_.focus(); });
    await p.keyboard.press('Enter'); await wait(700);
    t.ok(await p.$('.sheet') !== null, 'pressing Enter on New game opens the sheet');
    t.ok((await p.evaluate(INERT)).includes('#app'), 'and the page behind it is inert');
    let strayed = 0, inside = 0;
    for (let i = 0; i < 30; i++) {
      await p.keyboard.press('Tab');
      const where = await p.evaluate(() => { const a = document.activeElement; return a.closest('.sheet') ? 'sheet' : a.closest('#app') ? 'app' : 'other'; });
      if (where === 'app') strayed++; else if (where === 'sheet') inside++;
    }
    t.ok(strayed === 0 && inside > 5, `30 presses of Tab never reach the page behind the sheet (${inside} landed in the sheet, ${strayed} behind it)`);
    await p.keyboard.press('Escape'); await wait(700);
    t.ok((await p.evaluate(INERT)).length === 0 && await p.$('.sheet') === null, 'Escape closes the sheet and the page is live again');
    t.ok(await p.evaluate(() => document.activeElement === window.opener_), 'and focus is back on the New game button that opened it');
    t.ok(await p.evaluate(() => { window.opener_.click(); return true; }), 'the page behind responds to a click again');
    await wait(500);
    t.ok(await p.$('.sheet') !== null, 'which opens the sheet again');
    await p.evaluate(() => [...document.querySelectorAll('.sheet button')].find(x => x.textContent === 'Cancel').click()); await wait(700);
    t.ok((await p.evaluate(INERT)).length === 0, 'closing with Cancel gives the page back too');

    // a confirmation opened over another sheet (as "are you sure?" is over a picture)
    await bookkeeping(t, p, 'Chrome');
    t.ok(p.errs.length === 0, 'Chrome: no page errors ' + p.errs.join(' | '));
    await p.ctx.close();

    // ---- WebKit (the iPad's engine): the same bookkeeping
    webkit = await launch('webkit');
    const w = await openAs(webkit, S, users.sam);
    await bookkeeping(t, w, 'WebKit');
    t.ok(w.errs.length === 0, 'WebKit: no page errors ' + w.errs.join(' | '));
    await w.ctx.close();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { if (chrome) await chrome.close(); if (webkit) await webkit.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
