'use strict';
// The read only "whole week" popup beside the Timetable On / Off switch: all seven days as columns that never scroll sideways, only the hours that
// have something in them, as little up and down scrolling as the text allows, tap a block to read all of it, and nothing in it can change the timetable.
const { suite, startApp, call, launch, openAs, wait, until } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };
const VISITOR = { 'x-key': 'v'.repeat(20) };

async function run(t, S, browser, label) {
  const stored = async () => (await call(S, '/api/week', undefined, VISITOR)).j.config.timetable;
  for (const x of await stored()) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN);
  await call(S, '/api/admin/config', { config: { personName: 'Grandma Jane' } }, ADMIN);
  const add = item => call(S, '/api/admin/timetable', { item }, ADMIN);

  // nothing on the timetable: no switch and so no button
  let v = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1 });
  await v.waitForSelector('section.day');
  t.ok(await v.locator('.tt-week').count() === 0, `${label}: with nothing on the timetable there is no week button`);
  await v.ctx.close();

  await add({ title: 'Occupational therapy', days: [1, 3], start: '09:30', end: '10:30', note: 'Kitchen skills room' });
  await add({ title: 'Physiotherapy', days: [1, 2, 3, 4, 5], start: '11:00', end: '12:00', note: 'Gym, ground floor' });
  await add({ title: 'Lunch and rest', days: [0, 1, 2, 3, 4, 5, 6], start: '12:30', end: '14:00' });
  await add({ title: 'Group activity', days: [2, 4], start: '16:00', end: '17:00' });
  await add({ title: 'Meds', days: [1], start: '10:30', end: '10:40' });
  await add({ title: 'Obs', days: [1], start: '10:40', end: '10:50' });
  const before = JSON.stringify(await stored());
  const blocksWanted = 2 + 5 + 7 + 2 + 1 + 1;

  for (const [name, vp] of [['phone', { width: 430, height: 900 }], ['small phone', { width: 360, height: 740 }], ['tablet', { width: 1180, height: 820 }]]) {
    v = await openAs(browser, S, null, { viewport: vp, scale: 1 });
    await v.waitForSelector('.tt-week');
    const box = await v.locator('.tt-week').boundingBox(), sw = await v.locator('.tt-toggle').boundingBox();
    t.ok(box.width >= 44 && box.height >= 44 && Math.abs(box.y - sw.y) < 12 && box.x > sw.x, `${label}, ${name}: the icon button is a full size target, beside the Timetable switch (${Math.round(box.width)}x${Math.round(box.height)})`);
    if (name === 'phone') {
      t.ok(await v.locator('.tt-week').getAttribute('aria-label') === 'See the whole week of the timetable at once' && !(await v.locator('.tt-week').innerText()).trim(), `${label}: it is an icon only, with a label for a screen reader`);
    }
    await v.click('.tt-week'); await v.waitForSelector('.sheet h3:text-is("Grandma Jane\'s timetable")'); await wait(800);
    t.ok(await v.$$eval('.ttv-head', e => e.map(x => x.innerText).join()) === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun', `${label}, ${name}: seven day columns, Monday first`);
    const m = await v.$eval('.ttv-wrap', e => ({ sw: e.scrollWidth, cw: e.clientWidth, sh: e.scrollHeight, ch: e.clientHeight }));
    t.ok(m.sw <= m.cw + 1, `${label}, ${name}: it never scrolls sideways (${m.sw} in ${m.cw})`);
    t.ok(name === 'tablet' ? m.sh <= m.ch + 1 : m.sh - m.ch < 200, `${label}, ${name}: ${name === 'tablet' ? 'the whole week is in view with no scrolling' : 'it needs only a little scrolling up and down'} (${m.sh} in ${m.ch})`);
    const cols = await v.$$eval('.ttv-col', e => e.map(c => c.getBoundingClientRect().width));
    t.ok(cols.length === 7 && Math.max(...cols) - Math.min(...cols) < 2, `${label}, ${name}: the columns share the width equally`);
    t.ok(await v.locator('.ttv-block').count() === blocksWanted, `${label}, ${name}: every entry is there on every one of its days (${blocksWanted})`);
    const hours = await v.$$eval('.ttv-time', e => e.map(x => x.innerText));
    t.ok(hours[0] === '09:00' && hours[hours.length - 1] === '16:00' && hours.length === 8, `${label}, ${name}: only the hours that have something in them (${hours[0]} to ${hours[hours.length - 1]})`);
    const ys = await v.$$eval('.ttv-time', e => e.map(x => Math.round(x.getBoundingClientRect().top)));
    const gaps = ys.slice(1).map((y, i) => y - ys[i]);   // 09:00 to 10:00 ... 15:00 to 16:00 (the first label sits a little lower than its line)
    t.ok(gaps[5] < gaps[1] * 0.5 && gaps[6] < gaps[1] * 0.5 && Math.abs(gaps[1] - gaps[4]) <= 1, `${label}, ${name}: the quiet hours (14:00 and 15:00) are squeezed thin (${gaps.join(', ')} pixels)`);
    // no block is drawn over another in the same column
    const overlap = await v.$$eval('.ttv-col', cols => {
      const bad = [];
      for (const c of cols) {
        const r = [...c.querySelectorAll('.ttv-block')].map(b => b.getBoundingClientRect());
        for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
          const a = r[i], b = r[j];
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(c.getAttribute('aria-label'));
        }
      }
      return bad;
    });
    t.ok(overlap.length === 0, `${label}, ${name}: nothing is drawn over anything else, even two ten minute things in a row (${overlap.join()})`);
    if (name === 'phone') {
      const xb = await v.locator('.ttv-x').boundingBox(), sh = await v.locator('.sheet').last().boundingBox();
      t.ok(await v.locator('.ttv-x').getAttribute('aria-label') === 'Close' && xb.width >= 44 && xb.height >= 44 && xb.x + xb.width > sh.x + sh.width - 60 && xb.y < sh.y + 60, `${label}: Close is a round X in the top right corner, a full size target (${Math.round(xb.width)}px)`);
      t.ok(await v.evaluate(() => document.activeElement && document.activeElement.classList.contains('ttv-x')), `${label}: focus starts on the X`);
      t.ok(await v.locator('.ttv-detail').count() === 0 && await v.locator('.sheet .actions').count() === 0 && !/Tap something/.test(await v.$eval('.sheet', e => e.innerText)), `${label}: there is no "Tap something to read all of it" panel and no Close button at the foot`);
      t.ok(await v.locator('.ttv-block').evaluateAll(e => e.every(b => b.tagName === 'DIV' && b.getAttribute('role') === 'listitem' && !b.matches('button, [tabindex], [onclick]'))), `${label}: the blocks are plain list items, nothing to press`);
      const phys = v.locator('.ttv-block:has(b:text-is("Physiotherapy"))').first();
      const tip = await phys.getAttribute('title');
      t.ok(/Physiotherapy/.test(tip) && /Weekdays, 11:00 to 12:00/.test(tip) && /Gym, ground floor/.test(tip), `${label}: pointing at a block shows all of it as a tooltip: ${JSON.stringify(tip)}`);
      t.ok(/Gym, ground floor/.test(await phys.evaluate(e => e.textContent)), `${label}: and the detail line is in the block's own text, so a screen reader reads it`);
      await phys.click(); await wait(200);
      t.ok(await v.locator('.sheet').count() === 1, `${label}: tapping a block does nothing`);
      t.ok(await v.locator('.sheet input, .sheet select, .sheet textarea, .sheet button.danger').count() === 0, `${label}: there is nothing in it to type into or delete`);
      const txt = await v.$eval('.sheet', e => e.innerText);
      t.ok(!txt.includes('\u2014') && !/ -- /.test(txt), `${label}: no em dash`);
      await v.keyboard.press('Escape'); await wait(600);
      t.ok(await v.locator('.sheet').count() === 0, `${label}: Escape closes it`);
      // it works with the Timetable switch off, and does not change that switch
      await v.click('.tt-toggle'); await wait(300);
      t.ok(await v.locator('.tt-toggle').getAttribute('aria-pressed') === 'false', `${label}: the switch is Off`);
      await v.click('.tt-week'); await v.waitForSelector('.ttv-block'); await wait(500);
      t.ok(await v.locator('.ttv-block').count() === blocksWanted, `${label}: the week popup still shows everything with the switch Off`);
      await v.click('.ttv-x'); await wait(600);
      t.ok(await v.locator('.sheet').count() === 0 && await v.locator('.tt-toggle').getAttribute('aria-pressed') === 'false', `${label}: the X closes it and leaves the switch as it was`);
    }
    t.ok(v.errs.length === 0, `${label}, ${name}: no page errors ${v.errs.join(' | ')}`);
    await v.ctx.close();
  }

  // the admin's own list has the button too
  const a = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
  await a.fill('input[placeholder="Admin password"]', 'test-admin'); await a.keyboard.press('Enter'); await wait(1200);
  t.ok(await a.locator('.tt-bar .tt-week').count() === 1, `${label}: the admin's Schedule has the button beside the switch`);
  await a.click('.tt-bar .tt-week'); await a.waitForSelector('.ttv-block');
  t.ok(await a.locator('.ttv-block').count() === blocksWanted, `${label}: and it shows the same week`);
  await a.ctx.close();

  t.ok(JSON.stringify(await stored()) === before, `${label}: and none of it changed the timetable`);

  // ---------- the Book a visit page: List / Overview and the Timetable buttons stay on one row; the Timetable switch drops its words when short of room
  const rowInfo = p => p.$eval('.view-row', e => {
    const r = s => e.querySelector(s).getBoundingClientRect(), g = r('.seg'), tg = r('.tt-toggle'), wk = r('.tt-week'), lb = r('.tt-lbl');
    return { tight: e.classList.contains('vr-tight'), oneRow: Math.abs(g.top + g.height / 2 - (tg.top + tg.height / 2)) < 12 && Math.abs(tg.top - wk.top) < 3, fits: e.scrollWidth <= e.clientWidth, w: Math.round(tg.width), h: Math.round(tg.height),
      lblW: Math.round(lb.width), text: e.querySelector('.tt-toggle').textContent, slash: getComputedStyle(e.querySelector('.tt-toggle'), '::after').content !== 'none', pressed: e.querySelector('.tt-toggle').getAttribute('aria-pressed'), wkW: Math.round(wk.width) };
  });
  const narrow = await openAs(browser, S, null, { viewport: { width: 360, height: 800 }, scale: 1 });
  await narrow.waitForSelector('.view-row .tt-toggle'); await wait(400);
  for (const w of [320, 360, 390, 430]) {
    await narrow.setViewportSize({ width: w, height: 800 }); await wait(400);
    const r = await rowInfo(narrow);
    t.ok(r.oneRow && r.fits, `${label}, ${w}px: List, Overview, the Timetable switch and the week button are on one row, nothing hanging out (${JSON.stringify(r)})`);
    t.ok(r.tight && r.w === 44 && r.h >= 44 && r.wkW === 44, `${label}, ${w}px: short of room, the Timetable switch shows only its icon, still a full size target (${r.w}x${r.h})`);
    t.ok(r.lblW <= 1 && /Timetable\s*On/.test(r.text), `${label}, ${w}px: its words are not shown but stay in the button for a screen reader`);
    t.ok(!r.slash && r.pressed === 'true', `${label}, ${w}px: On has no slash and says so with aria-pressed`);
  }
  await narrow.click('.view-row .tt-toggle'); await wait(300);
  let ri = await rowInfo(narrow);
  t.ok(ri.tight && ri.slash && ri.pressed === 'false' && /Timetable\s*Off/.test(ri.text) && ri.oneRow, `${label}: Off in the icon only form has a slash across the icon (not just a colour), aria-pressed false, and stays on the row`);
  await narrow.click('button:has-text("Overview")'); await narrow.waitForSelector('.cal-day:not(.blank)'); await wait(300);
  ri = await rowInfo(narrow);
  t.ok(ri.tight && ri.oneRow && ri.fits, `${label}: the Overview has the same one row`);
  await narrow.click('.view-row .tt-toggle'); await wait(200);
  await narrow.setViewportSize({ width: 800, height: 800 }); await wait(400);
  ri = await rowInfo(narrow);
  t.ok(!ri.tight && ri.oneRow && ri.lblW > 30 && ri.w > 100, `${label}: with room again (resized to 800px wide) the words come back (${ri.w}px wide)`);
  await narrow.setViewportSize({ width: 360, height: 800 }); await wait(400);
  t.ok((await rowInfo(narrow)).tight, `${label}: and go again when it narrows`);
  t.ok(narrow.errs.length === 0, `${label}: no page errors ${narrow.errs.join(' | ')}`);
  await narrow.ctx.close();

  // ---------- the Weekends switch (kept on the device) and today's soft column
  const today = (await call(S, '/api/week', undefined, VISITOR)).j.today;
  const tDay = new Date(today + 'T12:00:00Z').getUTCDay();
  const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  await add({ title: 'Weekend walk', days: [6], start: '18:00', end: '19:00' });
  const heads = () => w.$$eval('.ttv-head', e => e.map(x => x.innerText).join());
  const lastHour = () => w.$$eval('.ttv-time', e => e[e.length - 1].innerText);
  const open = async () => { await w.waitForSelector('.tt-week'); await w.click('.tt-week'); await w.waitForSelector('.ttv-block'); await wait(500); };
  const shut = async () => { await w.click('.ttv-x'); await wait(600); };
  let w = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1 });
  await open();
  const sw = w.locator('.ttv-ctl .tt-toggle');
  t.ok(await sw.count() === 1 && /Weekends\s*On/.test(await sw.innerText()) && await sw.getAttribute('aria-pressed') === 'true', `${label}: the popup has a Weekends switch, On to begin with, with its state in words`);
  const sb = await sw.boundingBox();
  t.ok(sb.height >= 44, `${label}: the Weekends switch is a full size target (${Math.round(sb.height)}px)`);
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun' && await lastHour() === '18:00', `${label}: with weekends On there are seven columns, and the hours run to the weekend walk`);
  // today
  const hl = await w.$$eval('.ttv-head.ttv-today', e => e.map(x => ({ t: x.innerText, c: x.getAttribute('aria-current') })));
  t.ok(hl.length === 1 && hl[0].t === NAMES[tDay] && hl[0].c === 'date', `${label}: today's heading (${NAMES[tDay]}) is marked, and says so to a screen reader`);
  const colLabels = await w.$$eval('.ttv-col.ttv-today', e => e.map(x => x.getAttribute('aria-label')));
  t.ok(colLabels.length === 1 && /\(today\)$/.test(colLabels[0]), `${label}: and so is today's column (${colLabels.join()})`);
  const bg = await w.$$eval('.ttv-col', e => e.map(x => getComputedStyle(x).backgroundColor));
  const alpha = s => { const m = /rgba\(.*,\s*([\d.]+)\)$/.exec(s); return m ? Number(m[1]) : (s === 'rgba(0, 0, 0, 0)' ? 0 : 1); };
  const tinted = bg.map(alpha).filter(a => a > 0);
  t.ok(tinted.length === 1 && tinted[0] > 0 && tinted[0] <= 0.12, `${label}: only today's column has a background, and it is soft (${bg.join(' | ')})`);
  // hide the weekend
  await sw.click(); await wait(300);
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri' && await lastHour() === '16:00', `${label}: Off leaves Monday to Friday, and the hours drop the weekend only things`);
  t.ok(/Weekends\s*Off/.test(await sw.innerText()) && await sw.getAttribute('aria-pressed') === 'false', `${label}: the switch says Off`);
  // by keyboard (WebKit does not focus a button on a click): the switch works with Space and keeps focus, because only the grid is redrawn
  await sw.focus(); await w.keyboard.press('Space'); await wait(300);
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun' && await w.evaluate(() => document.activeElement && document.activeElement.classList.contains('tt-toggle')), `${label}: the keyboard works the switch and focus stays on it`);
  await w.keyboard.press('Space'); await wait(300);
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri', `${label}: and back again`);
  const cols5 = await w.$$eval('.ttv-col', e => e.map(c => c.getBoundingClientRect().width));
  t.ok(cols5.length === 5 && Math.max(...cols5) - Math.min(...cols5) < 2 && await w.locator('.ttv-block').count() === 2 + 5 + 5 + 2 + 1 + 1, `${label}: five equal columns, and every weekday entry is there`);
  t.ok(await w.locator('.ttv-head.ttv-today').count() === (tDay >= 1 && tDay <= 5 ? 1 : 0), `${label}: today is still marked when it is a weekday, and not drawn when it is hidden`);
  await shut(); await open();
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri', `${label}: closing and opening again keeps weekends hidden`);
  await shut();
  await w.reload(); await open();
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri' && await w.locator('.ttv-ctl .tt-toggle').getAttribute('aria-pressed') === 'false', `${label}: and so does reloading the page (kept on the device)`);
  t.ok(await w.locator('.tt-toggle').first().getAttribute('aria-pressed') === 'true', `${label}: the slot list's own Timetable switch is not touched`);
  await w.locator('.ttv-ctl .tt-toggle').click(); await wait(300);
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun', `${label}: On brings the weekend back`);
  await shut(); await w.reload(); await open();
  t.ok(await heads() === 'Mon,Tue,Wed,Thu,Fri,Sat,Sun', `${label}: and that is kept too`);
  t.ok(w.errs.length === 0, `${label}: no page errors ${w.errs.join(' | ')}`);
  await w.ctx.close();
  // the switch sits in the heading row, to the left of the X, and a wide window (a tablet, a computer) gets five columns too, not seven
  for (const [name, vp] of [['phone', { width: 430, height: 900 }], ['tablet', { width: 1180, height: 820 }], ['wide', { width: 1974, height: 1082 }]]) {
    const q = await openAs(browser, S, null, { viewport: vp, scale: 1 });
    await q.evaluate(() => localStorage.setItem('vttwe', 'off')); await q.reload();
    await q.waitForSelector('.tt-week'); await q.click('.tt-week'); await q.waitForSelector('.ttv-block'); await wait(600);
    const sb2 = await q.locator('.ttv-ctl .tt-toggle').boundingBox(), xb2 = await q.locator('.ttv-x').boundingBox(), h3 = await q.locator('.ttv-top h3').boundingBox();
    t.ok(sb2.x + sb2.width <= xb2.x && Math.abs(sb2.y + sb2.height / 2 - (xb2.y + xb2.height / 2)) < 12 && sb2.x > h3.x, `${label}, ${name}: the Weekends switch is in the top row, left of the X`);
    const g = await q.$eval('.ttv', e => ({ cols: getComputedStyle(e).gridTemplateColumns.split(' ').length, w: e.getBoundingClientRect().width }));
    const widths = await q.$$eval('.ttv-col', e => e.map(c => c.getBoundingClientRect().width));
    const heads2 = await q.$$eval('.ttv-head', e => e.map(c => Math.round(c.getBoundingClientRect().width)));
    t.ok(g.cols === 6 && widths.length === 5 && Math.max(...widths) - Math.min(...widths) < 2, `${label}, ${name}: with weekends hidden the grid has a time column and five equal day columns (${g.cols} tracks, ${widths.map(Math.round).join(', ')})`);
    t.ok(heads2.every((w, i) => Math.abs(w - widths[i]) < 3), `${label}, ${name}: each heading sits over its column`);
    const tops = await q.$$eval('.ttv-times, .ttv-col', e => e.map(c => Math.round(c.getBoundingClientRect().top)));
    t.ok(new Set(tops).size === 1, `${label}, ${name}: the times and the columns start on the same row`);
    t.ok(await q.$eval('.ttv-wrap', e => e.scrollWidth <= e.clientWidth + 1), `${label}, ${name}: no sideways scrolling`);
    await q.ctx.close();
  }

  // a timetable with only weekend things, weekends hidden
  for (const x of await stored()) if (!/Weekend walk/.test(x.title)) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN);
  w = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1 });
  await w.evaluate(() => localStorage.setItem('vttwe', 'off')); await w.reload();
  await w.waitForSelector('.tt-week'); await w.click('.tt-week'); await w.waitForSelector('.ttv-wrap'); await wait(500);
  t.ok(/Nothing is on the timetable for the days shown/.test(await w.$eval('.ttv-wrap', e => e.innerText)) && await w.locator('.ttv-ctl .tt-toggle').count() === 1, `${label}: with only weekend things and weekends hidden it says so, and the switch is still there`);
  await w.locator('.ttv-ctl .tt-toggle').click(); await wait(300);
  t.ok(await w.locator('.ttv-block').count() === 1, `${label}: turning weekends On shows them`);
  await w.ctx.close();

  for (const x of await stored()) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN);
}

(async () => {
  const t = suite('Timetable week popup');
  const S = await startApp();
  const browsers = [];
  try {
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, wk, 'WebKit'); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
