'use strict';
// Settings -> Gestures: every slider keeps one size and one place while it is dragged, however long or short its value text becomes
// (for example "Any speed, no matter how slow" against "50%/s"). Before this, the row could wrap differently or the slider could grow and shrink as the
// text changed, which made the sliders very hard to use on an iPhone or iPad. Checked in Chrome and WebKit, on a phone and a wide screen.
// The camera is not needed: the settings are shown whether or not it is on.
const { suite, startApp, makeUsers, launch, openAs, wait } = require('./helpers');

// Head pointer on, in "Nudge on nod" with Dwell click on, so most of the sliders (Minimum movement, Vigour, Dead time, Dwell time and distance)
// are on screen. "Follows your head" and "Look to steer" are checked as well, by changing the mode on the page.
const HEAD = { point: 'on', mode: 'nudge', dwell: 'on' };

// the box of every slider row, by its label: { label, row, slider, text } rectangles (rounded, so a half pixel of rounding is not a fail)
const boxes = p => p.evaluate(() => {
  const r = e => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
  const out = {};
  for (const row of document.querySelectorAll('.gx-card .tk-set')) {
    const rg = row.querySelector('.tk-range');
    if (rg) out[row.querySelector('label').textContent] = { label: r(row.querySelector('label')), range: r(rg), slider: r(rg.querySelector('input')), text: r(rg.querySelector('output')), row: r(row) };
  }
  for (const g of document.querySelectorAll('.gx-card .tk-gest')) {
    const rg = g.querySelector('.tk-range');
    out['gesture ' + g.querySelector('b').textContent] = { label: r(g.querySelector('b')), range: r(rg), slider: r(rg.querySelector('input')), text: r(rg.querySelector('output')), row: r(g) };
  }
  return out;
});
const setSlider = (p, aria, v) => p.evaluate(([aria, v]) => { const e = document.querySelector(`input[aria-label="${aria}"]`); e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); return e.parentNode.querySelector('output').textContent; }, [aria, v]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function check(t, browser, S, user, name, opts) {
  const p = await openAs(browser, S, user, { path: '/settings/gestures', head: HEAD, ...opts });
  try {
    await p.waitForSelector('.gx-card .tk-range');
    const modes = [['nudge', ['Minimum movement', 'Vigour', 'Dead time', 'Dwell time', 'Dwell distance']], ['follow', ['Sensitivity', 'Flick']], ['steer', ['Speed', 'Still zone']]];
    for (const [mode, labels] of modes) {
      if (mode !== 'nudge') { await p.evaluate(m => { localStorage.setItem('vheadmode', m); }, mode); await p.reload(); await p.waitForSelector('.gx-card .tk-range'); await wait(500); }
      const before = await boxes(p);
      t.ok(labels.every(l => before[l]), `${name}, ${mode}: the sliders are there (${labels.join(', ')})`);
      const sliders = await p.$$eval('.gx-card .tk-range input', els => els.map(e => ({ aria: e.getAttribute('aria-label'), min: +e.min, max: +e.max })));
      const texts = new Set();
      let moved = [];
      for (const s of sliders) {
        for (const v of [s.min, Math.round((s.min + s.max) / 2), s.max, s.min]) {
          texts.add(await setSlider(p, s.aria, v));
          await wait(30);
          const now = await boxes(p);
          if (!same(now, before)) moved.push(`${s.aria} at ${v}: ${Object.keys(now).filter(k => !same(now[k], before[k])).join(', ')}`);
        }
      }
      t.ok(moved.length === 0, `${name}, ${mode}: no label, slider or text box changes size or place at any value of any slider (${texts.size} different texts tried)` + (moved.length ? ': ' + moved.slice(0, 3).join(' | ') : ''));
      // every slider has the same width as the others in its group, and so does every text box
      const sl = Object.entries(before).filter(([k]) => !k.startsWith('gesture ')), gs = Object.entries(before).filter(([k]) => k.startsWith('gesture '));
      t.ok(new Set(sl.map(([, b]) => b.slider[2])).size === 1 && new Set(sl.map(([, b]) => b.text[2])).size === 1 && new Set(sl.map(([, b]) => b.label[2])).size === 1, `${name}, ${mode}: the label, slider and text of every setting have one width (${[...new Set(sl.map(([, b]) => b.label[2] + '/' + b.slider[2] + '/' + b.text[2]))].join(', ')})`);
      t.ok(gs.length > 0 && new Set(gs.map(([, b]) => b.slider[2])).size === 1 && new Set(gs.map(([, b]) => b.text[2])).size === 1, `${name}, ${mode}: each gesture's threshold slider and text have one width too`);
      const overflow = await p.evaluate(() => [...document.querySelectorAll('.gx-card .tk-range output')].filter(o => o.scrollHeight > o.clientHeight + 1 || o.scrollWidth > o.clientWidth + 1).map(o => o.textContent));
      t.ok(overflow.length === 0, `${name}, ${mode}: no value text is cut off in its box` + (overflow.length ? ': ' + overflow.join(' | ') : ''));
      const sideways = await p.evaluate(() => { const c = document.querySelector('.gx-card'); return c.scrollWidth > c.clientWidth + 1; });
      t.ok(!sideways, `${name}, ${mode}: the card does not scroll sideways`);
    }
    t.ok(p.errs.length === 0, `${name}: no page errors ` + p.errs.join(' | '));
  } finally { await p.ctx.close(); }
}

(async () => {
  const t = suite('Gesture settings sliders keep their size');
  const S = await startApp({ accounts: true });
  const chrome = await launch('chrome');
  let wk = null;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    await check(t, chrome, S, users.sam, 'Chrome phone', { viewport: { width: 430, height: 900 }, scale: 1, touch: true });
    await check(t, chrome, S, users.sam, 'Chrome small phone', { viewport: { width: 375, height: 700 }, scale: 1, touch: true });
    await check(t, chrome, S, users.sam, 'Chrome iPad', { viewport: { width: 1180, height: 820 }, scale: 1, touch: true });
    await check(t, chrome, S, users.sam, 'Chrome dark', { viewport: { width: 430, height: 900 }, scale: 1, scheme: 'dark' });
    try { wk = await launch('webkit'); } catch (e) { console.log('WebKit is not installed, skipping it: ' + e.message.split('\n')[0]); }
    if (wk) {
      await check(t, wk, S, users.sam, 'WebKit phone', { viewport: { width: 430, height: 900 }, scale: 1, touch: true });
      await check(t, wk, S, users.sam, 'WebKit iPad', { viewport: { width: 1180, height: 820 }, scale: 1, touch: true });
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { if (wk) await wk.close(); await chrome.close(); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
