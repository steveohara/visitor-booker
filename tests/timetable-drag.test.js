'use strict';
// Dragging things around the admin's Timetable grid by their handle (the grip at a block's corner, shown when the block is pointed at, and always on
// a touch screen): move to another time or day, copy (right mouse button, Alt, the Move / Copy switch), cancelling, what happens to a thing on several
// days, that the block itself only opens the form, and "Make a copy" in the form for anyone who does not drag.
// Chrome and WebKit use a mouse; the touch checks use Chrome's touch events (WebKit has no way to send them).
const { suite, startApp, call, launch, openAs, wait, until } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };
const VISITOR = { 'x-key': 'v'.repeat(20) };
const START = 9 * 60, STEP = 30, ROW = 44;   // the grid is set to 09:00 to 13:00 in 30 minute rows, so it all fits without scrolling

async function run(t, S, browser, label, touch) {
  const stored = async () => (await call(S, '/api/week', undefined, VISITOR)).j.config.timetable;
  const clear = async () => { for (const x of await stored()) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN); };
  const seed = async items => { await clear(); const out = []; for (const item of items) out.push((await call(S, '/api/admin/timetable', { item }, ADMIN)).j.id); return out; };
  const byTitle = async title => (await stored()).filter(x => x.title === title);
  const view = { width: 1180, height: 1000 };

  const open = async (finger = false) => {
    const p = await openAs(browser, S, null, { path: '/admin', viewport: view, scale: 1, touch: finger, init: `localStorage.setItem('vttg', '09:00|13:00|${STEP}')` });
    await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
    await p.click('.actions .btn:has-text("Timetable")'); await p.waitForSelector('.sheet h3:text-is("Timetable")');
    await wait(700);   // the sheet slides in; measure only once it has stopped
    return p;
  };
  const colTop = (p, day) => p.evaluate(d => { const r = document.querySelector(`.ttg-col[data-day="${d}"]`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top }; }, day);
  const blockOf = (p, title, nth = 0) => p.locator(`.ttg-block:has(b:text-is("${title}"))`).nth(nth);
  // The handle of a block, and where on screen its block would have to be dropped for it to start at `min` on `day` (the pointer keeps its place on the block).
  const gripOf = async (p, title, nth = 0) => {
    const blk = blockOf(p, title, nth), g = blk.locator('xpath=following-sibling::*[1]');
    const bb = await blk.boundingBox(), gb = await g.boundingBox();
    return { x: Math.round(gb.x + gb.width / 2), y: Math.round(gb.y + gb.height / 2), grabY: gb.y + gb.height / 2 - bb.y, blk: bb, grip: gb };
  };
  const where = async (p, from, day, min) => { const c = await colTop(p, day); return { x: Math.round(c.x), y: Math.round(c.y + (min - START) / STEP * ROW + 1 + from.grabY + 3) }; };
  // Drag from a point to a point with the mouse in small steps. `button` and `key` pick a copy; `hold` runs while it is held.
  const drag = async (p, from, to, { button = 'left', key = null, hold = null } = {}) => {
    await p.mouse.move(from.x, from.y);
    if (key) await p.keyboard.down(key);
    await p.mouse.down({ button });
    for (let i = 1; i <= 8; i++) await p.mouse.move(from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8);
    if (hold) await hold();
    await p.mouse.up({ button });
    if (key) await p.keyboard.up(key);
    await wait(400);
  };
  // Drag a block by its handle so that it starts at `min` on `day`.
  const move = async (p, title, nth, day, min, opts) => { const from = await gripOf(p, title, nth); await drag(p, from, await where(p, from, day, min), opts); };
  const toast = p => p.$eval('.toast', e => e.innerText).catch(() => '');
  const noForm = async p => (await p.locator('.sheet h3:has-text("Change this")').count()) === 0;

  // ---------- the handle: shown when the block is pointed at, and only then
  let [walk] = await seed([{ title: 'Walk', days: [1], start: '10:00', end: '11:00' }]);
  let p = await open();
  const gripOpacity = () => p.$eval('.ttg-grip', e => Number(getComputedStyle(e).opacity));
  await p.mouse.move(5, 5); await wait(300);
  t.ok(await gripOpacity() === 0, `${label}: the drag handle is not shown until you point at a block`);
  await blockOf(p, 'Walk').hover(); await wait(300);
  t.ok(await gripOpacity() === 1, `${label}: pointing at the block shows its handle`);
  const g0 = await gripOf(p, 'Walk');
  t.ok(g0.grip.width >= 22 && g0.grip.x + g0.grip.width / 2 > g0.blk.x + g0.blk.width - 20 && g0.grip.y < g0.blk.y + 12, `${label}: it is a round grip at the block's top right corner (${Math.round(g0.grip.width)}px)`);
  await p.mouse.move(5, 5); await wait(300);
  await p.keyboard.press('Shift'); await blockOf(p, 'Walk').focus(); await wait(300);
  const kbFocus = await p.evaluate(() => document.activeElement.matches(':focus-visible'));   // WebKit does not treat a script's focus() after a key as keyboard focus
  t.ok(!kbFocus || await gripOpacity() === 1, `${label}: it also shows while the block has the keyboard focus${kbFocus ? '' : ' (not exercised here: this browser does not count the test\'s focus as the keyboard\'s)'}`);
  t.ok(await p.$eval('.ttg-grip', e => e.getAttribute('aria-hidden') === 'true' && e.tagName === 'DIV' && !e.matches('button, [tabindex]')), `${label}: it is hidden from a screen reader and not a tab stop (the form is the way without a pointer)`);
  await p.mouse.move(5, 5);

  // ---------- the block itself does not drag: pressing on it and moving does nothing but a click
  let bb = await blockOf(p, 'Walk').boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down();
  for (let i = 1; i <= 6; i++) await p.mouse.move(bb.x + bb.width / 2 + i * 20, bb.y + bb.height / 2 + i * 12);
  t.ok(await p.locator('.ttg-ghost').count() === 0, `${label}: pressing on the block and moving does not pick it up`);
  await p.mouse.up(); await wait(300);
  t.ok((await stored())[0].days.join() === '1' && (await stored())[0].start === '10:00', `${label}: and nothing moved`);
  if (await p.locator('.sheet h3:has-text("Change this")').count()) { await p.click('.sheet .btn:text-is("Back")'); await p.waitForSelector('.sheet h3:text-is("Timetable")'); }

  // ---------- a plain click on the block opens the form; a click on the handle does not
  await p.click(`.ttg-block[data-id="${walk}"]`); await p.waitForSelector('.sheet h3:has-text("Change this")');
  t.ok(true, `${label}: a plain click on the block opens the form`);
  await p.click('.sheet .btn:text-is("Back")'); await p.waitForSelector('.sheet h3:text-is("Timetable")'); await wait(300);
  let g = await gripOf(p, 'Walk');
  await p.mouse.move(g.x, g.y); await p.mouse.down(); await p.mouse.up(); await wait(300);
  t.ok(await noForm(p) && await p.locator('.ttg-ghost').count() === 0 && (await stored())[0].start === '10:00', `${label}: a click on the handle does nothing at all`);

  // ---------- move one thing that is only on one day
  await move(p, 'Walk', 0, 2, 11 * 60 + 30);
  let w = (await stored())[0];
  t.ok((await stored()).length === 1 && w.id === walk && w.days.join() === '2' && w.start === '11:30' && w.end === '12:30', `${label}: dragging Walk by its handle from Monday 10:00 to Tuesday 11:30 moves it, keeping its length (${JSON.stringify(w)})`);
  t.ok(await noForm(p), `${label}: letting go does not also open the form`);
  t.ok(/Moved to Tuesday at 11:30/.test(await toast(p)), `${label}: and says what happened (${await toast(p)})`);
  t.ok(await p.locator(`.ttg-block[data-id="${walk}"]`).count() === 1 && await p.locator('.ttg-ghost, .ttg-drop').count() === 0, `${label}: it is drawn in its new place, with no ghost or drop box left behind`);
  t.ok(await p.evaluate(() => document.activeElement && document.activeElement.dataset.id) === walk, `${label}: and it has the focus`);

  // ---------- let go where it was: nothing saved
  const before = JSON.stringify(await stored());
  g = await gripOf(p, 'Walk');
  await drag(p, g, { x: g.x, y: g.y + 100 }, { hold: async () => { await p.mouse.move(g.x + 1, g.y + 1); } });
  t.ok(JSON.stringify(await stored()) === before && await noForm(p), `${label}: taking it away and letting go where it started saves nothing`);

  // ---------- Escape cancels, and leaves the Timetable open
  g = await gripOf(p, 'Walk');
  const to = await where(p, g, 4, 10 * 60);
  await p.mouse.move(g.x, g.y); await p.mouse.down();
  for (let i = 1; i <= 6; i++) await p.mouse.move(g.x + (to.x - g.x) * i / 6, g.y + (to.y - g.y) * i / 6);
  t.ok(await p.locator('.ttg-ghost').count() === 1 && /Thu 10:00–11:00/.test(await p.locator('.ttg-drop').innerText()), `${label}: while dragging, a ghost follows the pointer and a dashed box says where it will land (${await p.locator('.ttg-drop').innerText()})`);
  await p.keyboard.press('Escape');
  await p.mouse.up(); await wait(300);
  t.ok(JSON.stringify(await stored()) === before && await p.locator('.sheet h3:text-is("Timetable")').count() === 1 && await p.locator('.ttg-ghost').count() === 0, `${label}: Escape drops it, saves nothing and does not close the Timetable`);

  // ---------- cancelling: a bar above the grid, and a message saying where it came from
  const rt = await p.locator('.ttg-right').boundingBox(), wr0 = await p.locator('.ttg-wrap').boundingBox();
  t.ok(Math.abs((rt.x + rt.width) - (wr0.x + wr0.width)) <= 12, `${label}: the Dragging and Weekend switches sit together against the right edge (${Math.round(rt.x + rt.width)} and ${Math.round(wr0.x + wr0.width)})`);
  g = await gripOf(p, 'Walk');
  t.ok(await p.locator('.ttg-cancel').count() === 0, `${label}: there is no cancel bar until something is picked up`);
  await p.mouse.move(g.x, g.y); await p.mouse.down();
  await p.mouse.move(g.x + 60, g.y + 90, { steps: 8 });
  const bar = () => p.locator('.ttg-cancel');
  t.ok(await bar().count() === 1 && /Drop on a slot to place it/.test(await bar().innerText()) && /cancel/i.test(await bar().innerText()) && !(await bar().getAttribute('class')).includes('hot'), `${label}: while something is carried a bar above the grid says how to cancel (${await bar().innerText()})`);
  const from = await blockOf(p, 'Walk').evaluate(e => ({ cls: e.className, outline: getComputedStyle(e).outlineStyle, tag: getComputedStyle(e, '::after').content }));
  t.ok(/ttg-lifted/.test(from.cls) && from.outline === 'dashed' && /Was here/.test(from.tag), `${label}: and the place it came from stays, dashed and marked "Was here" (${from.outline}, ${from.tag})`);
  const cbox = await bar().boundingBox();
  await p.mouse.move(cbox.x + cbox.width / 2, cbox.y + cbox.height / 2, { steps: 8 });
  t.ok((await bar().getAttribute('class')).includes('hot') && /Let go now to cancel/.test(await bar().innerText()) && await p.locator('.ttg-drop').count() === 0, `${label}: over the bar it says that letting go cancels, and there is no landing box`);
  await p.mouse.up(); await wait(400);
  t.ok(JSON.stringify(await stored()) === before && await bar().count() === 0 && await p.locator('.ttg-lifted, .ttg-ghost').count() === 0, `${label}: letting go there changes nothing, and everything goes back to normal`);
  t.ok(/^Cancelled\. Walk is still on \w+ at \d\d:\d\d\.$/.test(await toast(p)) && await noForm(p) && await p.locator('.sheet h3:text-is("Timetable")').count() === 1, `${label}: with a message saying where it is (${await toast(p)}), and no form and the Timetable still open`);
  // moving off the grid makes the bar strong too, and Escape says the same
  g = await gripOf(p, 'Walk');
  await p.mouse.move(g.x, g.y); await p.mouse.down(); await p.mouse.move(20, 20, { steps: 8 });
  t.ok((await bar().getAttribute('class')).includes('hot'), `${label}: moving off the grid makes the bar strong, because letting go there cancels`);
  await p.keyboard.press('Escape'); await p.mouse.up(); await wait(400);
  t.ok(JSON.stringify(await stored()) === before && /^Cancelled/.test(await toast(p)), `${label}: Escape cancels with the same message`);

  // ---------- let go outside the grid: cancelled
  g = await gripOf(p, 'Walk');
  await drag(p, g, { x: 20, y: 20 });
  t.ok(JSON.stringify(await stored()) === before && await p.locator('.sheet h3:text-is("Timetable")').count() === 1, `${label}: letting go outside the grid saves nothing, and does not close the Timetable`);

  // ---------- it cannot be dragged past the end of the grid
  g = await gripOf(p, 'Walk');
  const wrapBox = await p.locator('.ttg-wrap').boundingBox();
  await drag(p, g, { x: g.x, y: wrapBox.y + wrapBox.height + 30 });
  w = (await stored())[0];
  t.ok(w.end <= '13:00' && w.end > w.start && w.end.slice(3) === w.start.slice(3), `${label}: dragged to the bottom edge it stops with its end inside the grid (${w.start} to ${w.end})`);
  await p.keyboard.press('Escape'); await wait(500);
  t.ok(p.errs.length === 0, `${label}: no page errors for the first checks ${p.errs.join(' | ')}`);
  await p.ctx.close();

  // ---------- held past the last row, the grid scrolls to its end and stops (the ghost used to make it longer, so it never ended)
  await seed([{ title: 'Walk', days: [1], start: '09:00', end: '10:00' }]);
  p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 1180, height: 820 }, scale: 1, init: "localStorage.setItem('vttg', '08:00|18:00|15')" });
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  await p.click('.actions .btn:has-text("Timetable")'); await p.waitForSelector('.ttg-block'); await wait(900);
  const sc = () => p.$eval('.ttg-wrap', e => ({ top: Math.round(e.scrollTop), height: e.scrollHeight, view: e.clientHeight, width: e.scrollWidth, cw: e.clientWidth }));
  const s0 = await sc();
  g = await gripOf(p, 'Walk');
  const wbox = await p.locator('.ttg-wrap').boundingBox();
  await p.mouse.move(g.x, g.y); await p.mouse.down();
  await p.mouse.move(g.x, wbox.y + wbox.height + 20, { steps: 10 });
  await wait(2500);
  const s1 = await sc(); await wait(700); const s2 = await sc();
  t.ok(s1.height === s0.height && s2.height === s0.height, `${label}: dragging past the last row does not make the grid any longer (${s0.height} then ${s2.height})`);
  t.ok(s2.top === s0.height - s0.view && s1.top === s2.top, `${label}: it scrolls to the very end and then stops (at ${s2.top} of ${s0.height - s0.view})`);
  t.ok(s2.width <= s0.width, `${label}: and it does not grow sideways`);
  await p.keyboard.press('Escape'); await p.mouse.up(); await wait(300);
  t.ok((await stored())[0].start === '09:00', `${label}: letting go there saves nothing`);
  await p.ctx.close();

  // ---------- several days: another day, same time, stays one entry
  let [physio] = await seed([{ title: 'Physio', days: [1, 3, 5], start: '10:00', end: '11:00', note: 'Gym' }]);
  p = await open();
  await move(p, 'Physio', 1, 4, 10 * 60);   // the Wednesday one to Thursday
  let all = await stored();
  t.ok(all.length === 1 && all[0].id === physio && all[0].days.join() === '1,4,5' && all[0].start === '10:00', `${label}: dragging only the Wednesday one to Thursday at the same time swaps that day (${JSON.stringify(all[0].days)})`);

  // ---------- several days: a different time for one day only splits that day off
  await move(p, 'Physio', 0, 1, 12 * 60);   // Monday
  all = await stored();
  const orig = all.find(x => x.id === physio), split = all.find(x => x.id !== physio);
  t.ok(all.length === 2 && orig.days.join() === '4,5' && orig.start === '10:00' && split.days.join() === '1' && split.start === '12:00' && split.end === '13:00' && split.note === 'Gym' && split.title === 'Physio',
    `${label}: a new time for just Monday splits it: the others keep 10:00 and Monday gets its own entry at 12:00 with the same note (${JSON.stringify(all.map(x => [x.days.join(), x.start]))})`);
  t.ok(await p.locator('.sheet h3:text-is("Timetable")').count() === 1 && await p.locator(`.ttg-block[data-id="${split.id}"]`).count() === 1, `${label}: and the grid shows both`);

  // ---------- copy: right mouse button
  const countBefore = (await stored()).length;
  await move(p, 'Physio', 0, 2, 9 * 60 + 30, { button: 'right', hold: async () => { t.ok(/Copy/.test(await p.locator('.ttg-ghost .ttg-tag').innerText()) && /^Copy to Tue 09:30/.test(await p.locator('.ttg-drop').innerText()), `${label}: while the right button is down the ghost and the box both say Copy`); } });
  all = await stored();
  const copy1 = all.find(x => x.days.join() === '2');
  t.ok(all.length === countBefore + 1 && copy1 && copy1.start === '09:30' && copy1.end === '10:30' && copy1.note === 'Gym' && all.find(x => x.id === split.id).days.join() === '1', `${label}: a right button drag copies it to Tuesday 09:30 and the original stays put`);
  t.ok(await noForm(p) && /Copied to Tuesday at 09:30/.test(await toast(p)), `${label}: with no form and a message saying Copied`);
  t.ok(await p.locator(`.ttg-block[data-id="${copy1.id}"]`).count() === 1 && await p.evaluate(() => document.activeElement.dataset.id) === copy1.id, `${label}: the copy has the focus and is a separate entry`);

  // ---------- copy: hold Alt
  await move(p, 'Physio', 0, 3, 11 * 60, { key: 'Alt' });
  all = await stored();
  t.ok(all.length === countBefore + 2 && all.some(x => x.days.join() === '3' && x.start === '11:00'), `${label}: holding Alt while dragging copies it too`);

  // ---------- copy to the very same place is refused politely
  const n3 = (await stored()).length;
  g = await gripOf(p, 'Physio', 0);
  await drag(p, g, { x: g.x, y: g.y + 100 }, { button: 'right', hold: async () => { await p.mouse.move(g.x + 1, g.y + 1); } });
  t.ok((await stored()).length === n3 && /already is/.test(await toast(p)), `${label}: a copy dropped on the same spot is not made (${await toast(p)})`);

  // ---------- the Copy switch (the way on a touch screen)
  const sw = p.locator('.ttg-mode button[data-mode="copy"]');
  await sw.click();
  t.ok(await sw.getAttribute('aria-pressed') === 'true' && await p.locator('.ttg-mode button[data-mode="move"]').getAttribute('aria-pressed') === 'false', `${label}: the Copy switch is on, and Move is off`);
  await move(p, 'Physio', 0, 5, 9 * 60);
  all = await stored();
  t.ok(all.length === n3 + 1 && all.some(x => x.days.join() === '5' && x.start === '09:00') && all.find(x => x.id === split.id).days.join() === '1', `${label}: with Copy chosen, an ordinary drag by the handle copies`);
  await p.keyboard.press('Escape'); await wait(500);
  t.ok(p.errs.length === 0, `${label}: no page errors for several days and copying ${p.errs.join(' | ')}`);
  await p.ctx.close();

  // ---------- Make a copy in the form (no dragging needed)
  [physio] = await seed([{ title: 'Quiz', days: [2, 4], start: '10:00', end: '10:30', note: 'Dayroom' }]);
  p = await open();
  await p.click(`.ttg-block[data-id="${physio}"] >> nth=0`); await p.waitForSelector('.sheet h3:has-text("Change this")');
  await p.click('.sheet .btn:text-is("Make a copy…")'); await p.waitForSelector('.sheet h3:text-is("Add a copy")');
  const form = await p.evaluate(() => ({ t: document.querySelector('.ttg-form input[maxlength="60"]').value, n: document.querySelector('.ttg-form input[maxlength="120"]').value, d: [...document.querySelectorAll('.tt-days input:checked')].map(x => x.value).join() }));
  t.ok(form.t === 'Quiz' && form.n === 'Dayroom' && form.d === '2,4', `${label}: "Make a copy" opens the add form filled in with its title, detail and days (${JSON.stringify(form)})`);
  await p.evaluate(() => { for (const c of document.querySelectorAll('.tt-days input')) c.checked = c.value === '5'; });
  await p.click('.sheet button[type=submit]'); await p.waitForSelector('.sheet h3:text-is("Timetable")');
  all = await stored();
  t.ok(all.length === 2 && all.some(x => x.id === physio && x.days.join() === '2,4') && all.some(x => x.id !== physio && x.days.join() === '5' && x.title === 'Quiz'), `${label}: saving it makes a second entry and leaves the first alone`);
  await p.ctx.close();

  // ---------- touch (Chrome only): the handle is always there, a finger on it drags at once, a finger anywhere else still scrolls
  if (touch) {
    [walk] = await seed([{ title: 'Walk', days: [1], start: '10:00', end: '11:00' }]);
    p = await open(true);
    const cdp = await p.ctx.newCDPSession(p);
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }] });
    await wait(300);
    const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await p.mouse.move(5, 5);
    g = await gripOf(p, 'Walk');
    t.ok(await gripOpacity() > 0.9 && g.grip.width >= 26 && g.grip.height >= 26 && await p.$eval('.ttg-grip', e => getComputedStyle(e, '::before').content !== 'none'), `${label}: with no hovering, the handle is always shown, with a bigger area around it to touch (${Math.round(g.grip.width)}px)`);
    t.ok(await p.$eval('.ttg-grip', e => getComputedStyle(e).touchAction) === 'none', `${label}: it takes the touch for itself, so the page does not scroll under a finger on it`);
    // a swipe that starts on the block (not the handle) does not pick it up
    bb = await blockOf(p, 'Walk').boundingBox();
    await tp('touchStart', bb.x + 8, bb.y + bb.height - 8);
    for (let i = 1; i <= 5; i++) { await tp('touchMove', bb.x + 8 + i * 20, bb.y + bb.height - 8); await wait(20); }
    t.ok(await p.locator('.ttg-ghost').count() === 0, `${label}: a swipe over the block itself does not pick it up`);
    await tp('touchEnd'); await wait(400);
    t.ok((await stored())[0].days.join() === '1' && (await stored())[0].start === '10:00', `${label}: and nothing moved`);
    if (await p.locator('.sheet h3:has-text("Change this")').count()) { await p.click('.sheet .btn:text-is("Back")'); await p.waitForSelector('.sheet h3:text-is("Timetable")'); await wait(300); }
    // a finger on the handle drags straight away (no waiting)
    g = await gripOf(p, 'Walk'); let dest = await where(p, g, 3, 11 * 60);
    await tp('touchStart', g.x, g.y);
    for (let i = 1; i <= 8; i++) { await tp('touchMove', g.x + (dest.x - g.x) * i / 8, g.y + (dest.y - g.y) * i / 8); await wait(20); }
    t.ok(await p.locator('.ttg-ghost').count() === 1, `${label}: a finger on the handle picks it up at once, without holding`);
    await tp('touchEnd'); await wait(600);
    w = (await stored())[0];
    t.ok(w.days.join() === '3' && w.start === '11:00' && await noForm(p), `${label}: and dragging it with a finger moves it (${w.days.join()} ${w.start})`);
    // a finger can cancel too: drag to the bar and lift
    const before2 = JSON.stringify(await stored());
    g = await gripOf(p, 'Walk');
    await tp('touchStart', g.x, g.y);
    for (let i = 1; i <= 6; i++) { await tp('touchMove', g.x + i * 8, g.y + i * 10); await wait(20); }
    const cb2 = await p.locator('.ttg-cancel').boundingBox();
    for (let i = 1; i <= 6; i++) { await tp('touchMove', g.x + 48 + (cb2.x + cb2.width / 2 - g.x - 48) * i / 6, g.y + 60 + (cb2.y + cb2.height / 2 - g.y - 60) * i / 6); await wait(20); }
    t.ok((await p.locator('.ttg-cancel').getAttribute('class')).includes('hot'), `${label}: with a finger, the cancel bar goes strong when it is over it`);
    await tp('touchEnd'); await wait(500);
    t.ok(JSON.stringify(await stored()) === before2 && /^Cancelled/.test(await toast(p)), `${label}: and lifting the finger there cancels, with the message`);
    // with Copy chosen
    await p.click('.ttg-mode button[data-mode="copy"]');
    g = await gripOf(p, 'Walk'); dest = await where(p, g, 1, 9 * 60 + 30);
    await tp('touchStart', g.x, g.y);
    for (let i = 1; i <= 8; i++) { await tp('touchMove', g.x + (dest.x - g.x) * i / 8, g.y + (dest.y - g.y) * i / 8); await wait(20); }
    await tp('touchEnd'); await wait(600);
    all = await stored();
    t.ok(all.length === 2 && all.some(x => x.days.join() === '3') && all.some(x => x.days.join() === '1' && x.start === '09:30'), `${label}: and with Copy chosen a finger drag copies`);
    t.ok(p.errs.length === 0, `${label}: no page errors with touch ${p.errs.join(' | ')}`);
    await p.ctx.close();
  }

  // no em dash or double hyphen in what was added
  p = await open();
  const txt = await p.$eval('.sheet', e => e.innerText);
  t.ok(!txt.includes('\u2014') && !/ -- /.test(txt), `${label}: no em dash on the grid`);
  await p.ctx.close();
  await clear();
}

(async () => {
  const t = suite('Timetable drag and drop');
  const S = await startApp();
  const browsers = [];
  try {
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, chrome, 'Chrome', true);
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, wk, 'WebKit', false); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
