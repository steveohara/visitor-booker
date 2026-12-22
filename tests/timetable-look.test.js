'use strict';
// How a timetable entry looks: one of seven colours (Standard plus six) and bold, italic and strikethrough. What the server accepts and refuses, the
// form (choices, live preview), and that it comes through in the admin grid, in the slot lists on the Book a visit page (the colour becomes the colour of
// the writing, lighter in dark mode), in the week popup, and when something is dragged, copied or made a copy of.
const { suite, startApp, call, launch, openAs, wait } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };
const VISITOR = { 'x-key': 'v'.repeat(20) };
const rgb = (r, g, b) => `rgb(${r}, ${g}, ${b})`;

async function run(t, S, browser, label) {
  const stored = async () => (await call(S, '/api/week', undefined, VISITOR)).j.config.timetable;
  const clear = async () => { for (const x of await stored()) await call(S, '/api/admin/timetable/remove', { id: x.id }, ADMIN); };
  const add = item => call(S, '/api/admin/timetable', { item }, ADMIN);
  const base = { title: 'Look', days: [1, 2, 3, 4, 5, 6, 0], start: '10:00', end: '11:00' };
  await clear();

  // ---------- the server
  let r = await add({ ...base, color: 'red', bold: true, italic: true, strike: true });
  let x = (await stored())[0];
  t.ok(r.ok && x.color === 'red' && x.bold === true && x.italic === true && x.strike === true, `${label}: the server keeps a colour and all three styles, and visitors are sent them`);
  r = await add({ ...base, id: x.id, title: 'Look' });
  x = (await stored())[0];
  t.ok(r.ok && !('color' in x) && !('bold' in x) && !('italic' in x) && !('strike' in x), `${label}: saving again without them takes them off, so a plain entry stores nothing extra (${Object.keys(x).join()})`);
  await add({ ...base, id: x.id, color: 'teal' });
  t.ok((await stored())[0].color === 'green', `${label}: Teal is no longer a colour, and an entry sent with it is saved as Green`);
  for (const c of ['orange', 'green', 'purple', 'grey', 'red']) { await add({ ...base, id: x.id, color: c }); t.ok((await stored())[0].color === c, `${label}: ${c} is accepted`); }
  for (const bad of ['pink', 'gray', 'Grey', 'Red', 'RED', '', 'standard', '<script>', 'red; background:url(x)', 7, null, ['red']]) {
    await add({ ...base, id: x.id, color: bad });
    if ('color' in (await stored())[0]) { t.ok(false, `${label}: ${JSON.stringify(bad)} should not be accepted as a colour`); }
  }
  t.ok(true, `${label}: and nothing else is accepted as a colour (pink, Red, standard, a script, a style, a number, a list)`);
  await add({ ...base, id: x.id, bold: 'true', italic: 1, strike: 'yes' });
  const odd = (await stored())[0];
  t.ok(!('bold' in odd) && !('italic' in odd) && !('strike' in odd), `${label}: a style is only on for the real value true, not for the text "true", 1 or "yes"`);
  await add({ ...base, id: x.id, color: 'green', bold: true });
  await call(S, '/api/admin/config', { config: { personName: 'Grandma Jane' } }, ADMIN);
  t.ok((await stored())[0].color === 'green' && (await stored())[0].bold === true, `${label}: a settings save leaves it alone`);
  await clear();

  // ---------- the form
  await add({ ...base, title: 'Plain' });
  await add({ title: 'Pink thing', days: [1, 3], start: '10:00', end: '11:00', color: 'red', bold: true, strike: true, note: 'Gym' });
  const view = { width: 1180, height: 1000 };
  const open = async () => {
    const p = await openAs(browser, S, null, { path: '/admin', viewport: view, scale: 1, init: "localStorage.setItem('vttg', '09:00|13:00|30')" });
    await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
    await p.click('.actions .btn:has-text("Timetable")'); await p.waitForSelector('.ttg-block'); await wait(700);
    return p;
  };
  let p = await open();
  await p.click('.ttg-cell >> nth=0'); await p.waitForSelector('.sheet h3:has-text("Add to the timetable")');
  const names = await p.$$eval('.tt-looks:nth-of-type(1) label, .tt-looks label', e => e.map(l => l.innerText.trim()));
  const radios = await p.$$eval('input[name="ttcolour"]', e => e.map(i => [i.value, i.checked]));
  t.ok(radios.length === 6 && radios[0][0] === '' && radios[0][1] === true && radios.slice(1).every(a => a[1] === false), `${label}: a new entry offers Standard and five colours (no Teal), with Standard chosen (${radios.map(a => a[0] || 'standard').join()})`);
  t.ok(names.slice(0, 6).join() === 'Standard,Red,Orange,Green,Purple,Grey' && names.slice(6).join() === 'Bold,Italic,Strikethrough', `${label}: each is named in words, not only by its colour (${names.join()})`);
  t.ok(await p.locator('.tt-looks input[type=checkbox]').count() === 3 && await p.locator('.tt-looks input[type=checkbox]:checked').count() === 0, `${label}: and three style boxes, none ticked`);
  await p.fill('.ttg-form input[maxlength="60"]', 'Art group');
  const pv = () => p.$eval('.tt-preview li', e => ({ cls: e.className, b: e.querySelector('b').className, text: e.innerText.replace(/\s+/g, ' ').trim(), color: getComputedStyle(e).color, weight: getComputedStyle(e.querySelector('b')).fontWeight, deco: getComputedStyle(e.querySelector('b')).textDecorationLine, style: getComputedStyle(e.querySelector('b')).fontStyle }));
  let v = await pv();
  t.ok(/Art group/.test(v.text) && v.cls === '' && v.b === '', `${label}: the preview shows the name as it is typed, plain to begin with (${v.text})`);
  await p.click('.tt-looks label:has-text("Green")'); await p.click('.tt-looks label:has-text("Bold")'); await p.click('.tt-looks label:has-text("Italic")'); await p.click('.tt-looks label:has-text("Strikethrough")');
  v = await pv();
  t.ok(v.cls === 'tc-green' && v.b === 'tx-b tx-i tx-s' && v.color === rgb(27, 127, 60) && Number(v.weight) >= 700 && v.deco.includes('line-through') && v.style === 'italic', `${label}: choosing Green, bold, italic and strikethrough changes the preview at once (${v.cls}, ${v.b}, ${v.color})`);
  await p.click('.tt-looks label:has-text("Italic")');
  t.ok((await pv()).b === 'tx-b tx-s', `${label}: and each style can be turned off again`);
  await p.click('.tt-looks label:has-text("Standard")');
  t.ok((await pv()).cls === '', `${label}: Standard takes the colour off`);
  await p.click('.tt-looks label:has-text("Purple")');
  await p.click('.ttg-form button[type=submit]'); await p.waitForSelector('.sheet h3:text-is("Timetable")');
  const art = (await stored()).find(y => y.title === 'Art group');
  t.ok(art && art.color === 'purple' && art.bold === true && art.strike === true && !art.italic, `${label}: saving stores exactly what was chosen (${JSON.stringify(art)})`);
  const blk = await p.locator('.ttg-block:has(b:text-is("Art group"))').first().evaluate(e => ({ cls: e.className, b: e.querySelector('b').className, bg: getComputedStyle(e).backgroundColor, bl: getComputedStyle(e).borderLeftColor }));
  const plainBlk = await p.locator('.ttg-block:has(b:text-is("Plain"))').first().evaluate(e => ({ cls: e.className, bl: getComputedStyle(e).borderLeftColor }));
  t.ok(/tc-purple/.test(blk.cls) && blk.b === 'tx-b tx-s' && blk.bl === rgb(109, 40, 217) && blk.bl !== plainBlk.bl && !/tc-/.test(plainBlk.cls), `${label}: in the admin grid the block takes the colour, and the name its styles; a plain one is as before (${blk.bl})`);
  // editing shows what was saved
  await p.click('.ttg-block:has(b:text-is("Pink thing")) >> nth=0'); await p.waitForSelector('.sheet h3:has-text("Change this")');
  const st = await p.evaluate(() => ({ c: document.querySelector('input[name="ttcolour"]:checked').value, boxes: [...document.querySelectorAll('.tt-looks input[type=checkbox]')].map(i => i.checked).join() }));
  t.ok(st.c === 'red' && st.boxes === 'true,false,true', `${label}: changing an entry opens with its colour and styles already chosen (${JSON.stringify(st)})`);
  // Make a copy keeps them
  await p.click('.sheet .btn:text-is("Make a copy…")'); await p.waitForSelector('.sheet h3:text-is("Add a copy")');
  const st2 = await p.evaluate(() => ({ c: document.querySelector('input[name="ttcolour"]:checked').value, boxes: [...document.querySelectorAll('.tt-looks input[type=checkbox]')].map(i => i.checked).join() }));
  t.ok(st2.c === 'red' && st2.boxes === 'true,false,true', `${label}: Make a copy keeps them too`);
  await p.click('.ttg-form button[type=submit]'); await p.waitForSelector('.sheet h3:text-is("Timetable")');
  const copies = (await stored()).filter(y => y.title === 'Pink thing');
  t.ok(copies.length === 2 && copies.every(y => y.color === 'red' && y.bold && y.strike && !y.italic), `${label}: and the copy is saved with them`);

  // drag a coloured block (move, then copy) by its handle
  const gripOf = async nth => { const g = await p.locator('.ttg-block:has(b:text-is("Art group"))').nth(nth).locator('xpath=following-sibling::*[1]').boundingBox(); return { x: g.x + g.width / 2, y: g.y + g.height / 2 }; };
  const dragTo = async (from, dx, dy, opts = {}) => { await p.mouse.move(from.x, from.y); await p.mouse.down({ button: opts.button || 'left' }); for (let i = 1; i <= 8; i++) await p.mouse.move(from.x + dx * i / 8, from.y + dy * i / 8); await p.mouse.up({ button: opts.button || 'left' }); await wait(500); };
  const colW = await p.$eval('.ttg-col', e => e.getBoundingClientRect().width);
  await dragTo(await gripOf(0), 0, 2 * 44 + 3);   // an hour later on Monday
  let moved = (await stored()).find(y => y.title === 'Art group');
  t.ok(moved.start !== art.start && moved.color === 'purple' && moved.bold === true && moved.strike === true, `${label}: moving it keeps the colour and styles (${moved.start})`);
  const nBefore = (await stored()).length;
  await dragTo(await gripOf(0), colW, 0, { button: 'right' });
  const all = await stored();
  t.ok(all.length === nBefore + 1 && all.filter(y => y.title === 'Art group').every(y => y.color === 'purple' && y.bold && y.strike), `${label}: so does copying it`);
  // A browser from before 2023 does not know color-mix() and would drop the whole line, leaving a block with no fill. Take away every rule that uses it (as
  // such a browser would) and check the plain version still gives each block a solid fill, a coloured edge and a border.
  const sup = await p.evaluate(() => {
    let removed = 0;
    for (const sh of document.styleSheets) for (let i = sh.cssRules.length - 1; i >= 0; i--) if (/color-mix/.test(sh.cssRules[i].cssText)) { sh.deleteRule(i); removed++; }
    const look = e => { const c = getComputedStyle(e); return { bgc: c.backgroundColor, bgi: c.backgroundImage, bl: c.borderLeftColor, bt: c.borderTopColor, bw: c.borderTopWidth }; };
    const q = n => look([...document.querySelectorAll('.ttg-block')].find(e => e.querySelector('b') && e.querySelector('b').textContent === n));
    return { removed, art: q('Art group'), plain: q('Plain'), pink: q('Pink thing') };
  });
  const solid = o => o.bgc !== 'rgba(0, 0, 0, 0)' && /linear-gradient\(rgba\(\d+, \d+, \d+, 0\.16\)/.test(o.bgi) && parseFloat(o.bw) >= 1 && /^rgba\(\d+, \d+, \d+, 0\.45\)$/.test(o.bt);
  t.ok(sup.removed > 0 && solid(sup.art) && solid(sup.plain) && solid(sup.pink), `${label}: with color-mix() taken away, every block in the admin grid still has a fill and a border (${JSON.stringify(sup.art)})`);
  t.ok(sup.art.bl === rgb(109, 40, 217) && sup.art.bgi.includes('rgba(109, 40, 217, 0.16)') && sup.pink.bgi.includes('rgba(198, 40, 40, 0.16)') && sup.plain.bgi !== sup.art.bgi, `${label}: and each still takes its own colour (${sup.pink.bgi})`);
  await p.keyboard.press('Escape'); await wait(500);
  t.ok(p.errs.length === 0, `${label}: no page errors in the admin ${p.errs.join(' | ')}`);
  await p.ctx.close();

  // ---------- an entry saved as Teal before it was dropped is shown as Green
  await clear();
  await add({ title: 'Old teal', days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '09:30' });
  await S.patchDb(d => { for (const e of d.config.timetable) e.color = 'teal'; });
  const ot = await openAs(browser, S, null, { viewport: { width: 430, height: 1100 }, scale: 1 });
  await ot.waitForSelector('section.day .tt-day, section.day .tt-slot'); await wait(600);
  const cls = await ot.locator('li', { hasText: 'Old teal' }).first().getAttribute('class');
  t.ok(/tc-green/.test(cls || ''), `${label}: an entry still saved as Teal shows as Green (${cls})`);
  await ot.ctx.close();
  // ---------- Book a visit page and the week popup, light and dark
  await clear();
  await add({ title: 'Physiotherapy', days: [0, 1, 2, 3, 4, 5, 6], start: '11:00', end: '12:00', color: 'red', bold: true, note: 'Gym' });
  await add({ title: 'Lunch', days: [0, 1, 2, 3, 4, 5, 6], start: '12:30', end: '14:00', color: 'orange', italic: true });
  await add({ title: 'Speech', days: [0, 1, 2, 3, 4, 5, 6], start: '15:30', end: '16:15', color: 'purple', strike: true });
  await add({ title: 'Reading', days: [0, 1, 2, 3, 4, 5, 6], start: '16:30', end: '17:00' });
  await add({ title: 'Quiet', days: [0, 1, 2, 3, 4, 5, 6], start: '17:30', end: '18:00', color: 'grey' });
  for (const [scheme, expect] of [['light', { red: rgb(198, 40, 40), purple: rgb(109, 40, 217), grey: rgb(115, 122, 137) }], ['dark', { red: rgb(255, 138, 128), purple: rgb(196, 165, 255), grey: rgb(138, 145, 163) }]]) {
    const v2 = await openAs(browser, S, null, { viewport: { width: 430, height: 1100 }, scale: 1, scheme });
    await v2.waitForSelector('section.day .tt-day, section.day .tt-slot'); await wait(900);
    const rows = await v2.$$eval('section.day:first-of-type li', els => els.map(l => ({ text: l.innerText.replace(/\s+/g, ' '), color: getComputedStyle(l).color, w: getComputedStyle(l.querySelector('b')).fontWeight, s: getComputedStyle(l.querySelector('b')).fontStyle, d: getComputedStyle(l.querySelector('b')).textDecorationLine, note: l.querySelector('small') ? getComputedStyle(l.querySelector('small')).color : '' })));
    const by = n => rows.find(y => y.text.includes(n));
    t.ok(by('Physiotherapy').color === expect.red && Number(by('Physiotherapy').w) >= 700, `${label}, ${scheme}: on the Book a visit page the colour is the colour of the writing (${by('Physiotherapy').color}) and bold is bold`);
    t.ok(by('Lunch').s === 'italic' && by('Speech').d.includes('line-through') && by('Speech').color === expect.purple, `${label}, ${scheme}: italic and strikethrough come through too`);
    t.ok(by('Reading').d === 'none' && by('Reading').s === 'normal' && by('Reading').color !== expect.red, `${label}, ${scheme}: a plain entry is as it was (${by('Reading').color})`);
    t.ok(by('Quiet').color === expect.grey, `${label}, ${scheme}: Grey is a light grey as writing in the slot lists (${by('Quiet').color})`);
    t.ok(by('Physiotherapy').note !== by('Physiotherapy').color, `${label}, ${scheme}: and the detail line stays muted`);
    // the detail runs on after the name, on the same line, in the muted colour, wherever the entry is shown in the schedule (under a slot or at the foot of the day)
    const lines = await v2.$$eval('section.day .tt-slot li, section.day .tt-day li', els => els.filter(l => l.querySelector('.tt-what small')).map(l => {
      const b = l.querySelector('.tt-what b').getBoundingClientRect(), n = l.querySelector('.tt-what small').getBoundingClientRect();
      return { sameLine: Math.abs(n.bottom - b.bottom) < 4 && n.left >= b.right - 1, note: getComputedStyle(l.querySelector('.tt-what small')).color, muted: getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() };
    }));
    const probe = await v2.evaluate(() => { const e = document.createElement('span'); e.style.color = 'var(--muted)'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; });
    t.ok(lines.length > 0 && lines.every(x => x.sameLine), `${label}, ${scheme}: in the schedule the detail sits on the same line as the name (${lines.length} checked)`);
    t.ok(lines.every(x => x.note === probe), `${label}, ${scheme}: in the muted colour (${lines[0] && lines[0].note}), not the entry's own`);
    // the week popup: the colour tints the block
    await v2.click('.tt-week'); await v2.waitForSelector('.ttv-block'); await wait(700);
    const pb = await v2.locator('.ttv-block:has(b:text-is("Physiotherapy"))').first().evaluate(e => ({ cls: e.className, bl: getComputedStyle(e).borderLeftColor, w: getComputedStyle(e.querySelector('b')).fontWeight }));
    const sb = await v2.locator('.ttv-block:has(b:text-is("Speech"))').first().evaluate(e => getComputedStyle(e.querySelector('b')).textDecorationLine);
    t.ok(/tc-red/.test(pb.cls) && pb.bl === expect.red && Number(pb.w) >= 700 && sb.includes('line-through'), `${label}, ${scheme}: in the week popup the block takes the colour and the name its styles`);
    t.ok(v2.errs.length === 0, `${label}, ${scheme}: no page errors ${v2.errs.join(' | ')}`);
    await v2.ctx.close();
  }
  await clear();
}

(async () => {
  const t = suite('Timetable colours and styles');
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
