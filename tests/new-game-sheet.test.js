'use strict';
// The New game sheet, with enough registered visitors to invite that the list can't fit the screen: the sheet must
// not become scrollable past its own content. Before the fix, a long invite list made the whole sheet's scrollable
// range run far past where the title and the Cancel/Create buttons actually are, so scrolling down landed on a
// blank sheet with nothing on screen and no way to tell where the real content went.
const { suite, startApp, makeUsers, launch, openAs, wait } = require('./helpers');

(async () => {
  const t = suite('New game sheet: nothing scrolls out of view');
  const S = await startApp({ accounts: true });
  const browsers = [];
  try {
    const users = await makeUsers(S, { host: 'Host Person' });
    // Clone the confirmed account into many more invitable people, well past the signup rate limit, so the
    // invite list is long enough to force the sheet's layout to shrink and (before the fix) overflow.
    await S.patchDb(d => {
      const base = d.users.find(u => u.email === 'host@example.com');
      for (let i = 0; i < 30; i++) d.users.push({ ...base, id: 'extra' + i, name: 'Extra Person ' + String(i).padStart(2, '0'), email: 'extra' + i + '@example.com' });
    });

    for (const height of [900, 600, 450]) {
      const b = await launch('chrome'); browsers.push(b);
      const page = await openAs(b, S, users.host, { viewport: { width: 390, height }, scale: 1, path: '/play' });
      await page.waitForSelector('text=New game');
      await page.click('text=New game');
      await page.waitForSelector('.jn-form');
      await wait(300);

      const metrics = await page.evaluate(() => {
        const s = document.querySelector('.sheet');
        return { scrollHeight: s.scrollHeight, clientHeight: s.clientHeight };
      });
      // A little genuine overflow is fine on a very short screen (the sheet then has to scroll as a whole, same
      // as any tall form would); what must never happen is the list's full, uncapped height leaking into it.
      t.ok(metrics.scrollHeight - metrics.clientHeight < 250, `at ${height}px tall, the sheet's scroll range (${metrics.scrollHeight - metrics.clientHeight}px) stays close to its real content, not the list's full height`);

      // However far the sheet can scroll, scrolling all the way down must land on the Cancel/Create buttons, not blank space.
      await page.evaluate(() => { document.querySelector('.sheet').scrollTop = 999999; });
      await wait(150);
      const landed = await page.evaluate(() => {
        const cancel = [...document.querySelectorAll('.actions button')].find(b => b.textContent.trim() === 'Cancel');
        if (!cancel) return false;
        const r = cancel.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight + 2;
      });
      t.ok(landed, `at ${height}px tall, scrolling the sheet all the way down still shows the Cancel button`);

      // The invite list keeps its own working scroll, independent of the sheet: everyone on the long list can still be reached.
      await page.evaluate(() => { document.querySelector('.jn-list').scrollTop = 999999; });
      await wait(100);
      t.ok(await page.evaluate(() => document.body.innerText.includes('Extra Person 29')), `at ${height}px tall, the last invited person is still reachable by scrolling the list itself`);
    }
  } finally {
    for (const b of browsers) await b.close();
    await S.close();
  }
  t.done();
})();
