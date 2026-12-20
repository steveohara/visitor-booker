'use strict';
// The Photos tab's gallery (the pictures an admin has added) can be grouped by month, as it always was, or shown as one run of pictures with no
// grouping. The choice is kept on the device. Server data first (the pictures and their dates), then the screen in Chrome and WebKit.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { suite, startApp, call, launch, openAs, wait, until, makePng, tenantDir } = require('./helpers');

const t = suite('Gallery grouping');

(async () => {
  const S = await startApp();
  const browsers = [];
  try {
    const file = path.join(os.tmpdir(), 'gallery-group-test.png');
    makePng(file, 120, 90);
    const PNG = 'data:image/png;base64,' + fs.readFileSync(file).toString('base64');
    fs.rmSync(file, { force: true });
    const names = [];
    for (let i = 0; i < 4; i++) { const r = await call(S, '/api/admin/pictures/add', { photo: PNG }, S.adminHeaders); if (!r.ok) throw new Error('could not add a picture: ' + JSON.stringify(r.j)); names.push(r.j.name); }
    // two in one month, one in the month before, and one in another year, so there are three groups when grouped
    const dates = ['2026-12-10T12:00:00Z', '2026-12-02T12:00:00Z', '2026-10-15T12:00:00Z', '2025-03-05T12:00:00Z'];
    names.forEach((n, i) => { const d = new Date(dates[i]); fs.utimesSync(path.join(tenantDir(S.DATA), 'pictures', n), d, d); });
    const api = (await call(S, '/api/pictures', undefined, S.adminHeaders)).j;
    t.ok(JSON.stringify(api.pictures) === JSON.stringify(names), 'the server lists the four pictures newest first');

    const b = await launch('chrome'); browsers.push(b);
    const wk = await launch('webkit').catch(() => null); if (wk) browsers.push(wk);
    const where = page => page.evaluate(() => ({
      heads: [...document.querySelectorAll('.month-head')].map(e => e.firstChild.textContent.trim()),
      counts: [...document.querySelectorAll('.month-head small')].map(e => e.textContent.trim()),
      mosaics: [...document.querySelectorAll('.mosaic')].map(m => [...m.querySelectorAll('img')].map(i => decodeURIComponent(i.getAttribute('src')).split('/').pop())),
      pressed: [...document.querySelectorAll('.gal-seg button')].map(x => x.textContent + '=' + x.getAttribute('aria-pressed')),
      stored: localStorage.getItem('vgalgroup'),
    }));
    const isOpen = page => page.waitForSelector('.mosaic button', { timeout: 10000 });

    for (const [label, browser] of [['Chrome', b], ['WebKit', wk]]) {
      if (!browser) { console.log('skip WebKit: not installed'); continue; }
      const L = s => `${label}: ${s}`;
      const page = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1, path: '/photos' });
      await isOpen(page);
      let w = await where(page);
      t.ok(w.heads.join('|') === 'December 2026|October 2026|March 2025', L('by default the gallery is grouped by month: ' + w.heads.join(', ')));
      t.ok(w.counts.join('|') === '2 photos|1 photo|1 photo', L('each group says how many pictures it holds: ' + w.counts.join(', ')));
      t.ok(w.pressed.join('|') === 'By month=true|No grouping=false', L('the By month choice is the one pressed (and says so to a screen reader): ' + w.pressed.join(', ')));
      t.ok(w.mosaics.length === 3 && w.mosaics.flat().join() === names.join(), L('with the pictures in order, newest first'));
      await page.screenshot({ path: path.join(os.tmpdir(), `gallery-month-${label}.png`) });

      // ---- no grouping: one run of pictures, no headings, the same order
      await page.click('.gal-none'); await wait(500);
      w = await where(page);
      t.ok(w.heads.length === 0, L('with no grouping there are no month headings'));
      t.ok(w.mosaics.length === 1 && w.mosaics[0].join() === names.join(), L('and one run of all four pictures, still newest first'));
      t.ok(w.pressed.join('|') === 'By month=false|No grouping=true', L('No grouping is now the one pressed'));
      t.ok(w.stored === 'none', L('the choice is kept on the device'));
      await page.screenshot({ path: path.join(os.tmpdir(), `gallery-none-${label}.png`) });
      // a picture still opens, and the viewer still browses all of them
      await page.click('.mosaic button >> nth=1'); await page.waitForSelector('.lb-count', { timeout: 5000 });
      t.ok(/^2 \/ 4$/.test(await page.innerText('.lb-count')), L('a picture opens in the viewer, which still browses all four: ' + await page.innerText('.lb-count')));
      await page.keyboard.press('Escape'); await wait(500);

      // ---- it is still there after a reload, and can be switched back
      await page.reload(); await isOpen(page);
      w = await where(page);
      t.ok(w.heads.length === 0 && w.pressed[1] === 'No grouping=true', L('after a reload the gallery is still not grouped'));
      await page.click('.gal-month'); await wait(500);
      w = await where(page);
      t.ok(w.heads.length === 3 && w.stored === 'month', L('By month puts the headings back'));

      // ---- dark mode, and the control reads well
      const dark = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1, scheme: 'dark', path: '/photos', init: () => localStorage.setItem('vgalgroup', 'none') });
      await isOpen(dark);
      t.ok((await where(dark)).heads.length === 0, L('a device that chose no grouping starts that way, in dark mode too'));
      await dark.screenshot({ path: path.join(os.tmpdir(), `gallery-none-dark-${label}.png`) });
      t.ok(page.errs.length === 0 && dark.errs.length === 0, L('no page errors' + (page.errs.concat(dark.errs).length ? ': ' + page.errs.concat(dark.errs).join(' | ') : '')));
      await dark.ctx.close(); await page.ctx.close();
    }

    // ---- nothing to group: with one picture there is no switch
    for (const n of names.slice(1)) await call(S, '/api/admin/pictures/remove', { name: n }, S.adminHeaders);
    const one = await openAs(b, S, null, { viewport: { width: 430, height: 900 }, scale: 1, path: '/photos' });
    await isOpen(one);
    t.ok(await one.$('.gal-seg') === null, 'with only one picture there is nothing to group, so no switch is shown');
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
