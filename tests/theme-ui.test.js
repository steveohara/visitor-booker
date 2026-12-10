'use strict';
// The board's theme in a real browser: Admin → Board → Theme, the sheet it opens (five colour schemes, one of them with a picture of its own, a background picture and its transparency), the
// page changing as things are chosen, going back when the sheet is closed without saving, and what a visitor then sees (light and dark).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { suite, startApp, call, launch, openAs, wait, until, makePng } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };

async function run(t, S, browser, label, PICTURE) {
  const cfg = async () => (await call(S, '/api/week', undefined, { 'x-key': 'q'.repeat(20) })).j.config;
  const rootAttr = p => p.evaluate(() => document.documentElement.getAttribute('data-theme'));
  const accent = p => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  const layer = p => p.evaluate(() => { const e = document.querySelector('#bgpic'); return e ? { img: e.style.backgroundImage, opacity: e.style.opacity, size: getComputedStyle(e).backgroundSize, box: e.getBoundingClientRect().toJSON() } : null; });
  const sheets = p => p.$$eval('.sheet', e => e.length);
  await call(S, '/api/admin/config', { config: { theme: 'blue', backgroundUrl: '', backgroundTransparency: 40 } }, ADMIN);

  const p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  await p.click('.seg button:has-text("Board")');

  // ---------- the card
  const card = p.locator('.help:has(b:text-is("Theme"))');
  await card.waitFor({ timeout: 8000 }).catch(() => {});
  t.ok(await card.count() === 1, `${label}: Admin → Board has a Theme card`);
  const cardText = await card.innerText();
  t.ok(/Colour scheme\s*Blue/.test(cardText) && /Background picture\s*None/.test(cardText), `${label}: it says the scheme is Blue and there is no picture: ${JSON.stringify(cardText.replace(/\s+/g, ' '))}`);
  t.ok(!cardText.includes('\u2014'), `${label}: no em dash on the card`);
  t.ok(await rootAttr(p) === null && await layer(p) === null, `${label}: a blue board with no picture sets nothing on the page (the original look)`);

  // ---------- the sheet
  await card.locator('button:has-text("Change theme")').click();
  await p.waitForSelector('.sheet h3:has-text("Theme")');
  const radios = p.locator('.sheet input[type=radio]');
  t.ok(await radios.count() === 5, `${label}: the sheet offers five colour schemes`);
  t.ok(JSON.stringify(await p.$$eval('.sheet .th-opt', els => els.map(e => e.innerText.trim()))) === JSON.stringify(['Blue', 'Violet', 'Green', 'Rose', 'RNOH']), `${label}: each is named in words (not by colour alone)`);
  t.ok(await p.$eval('.sheet input[value=blue]', e => e.checked), `${label}: Blue, the original, is the one chosen`);
  const optBox = await p.locator('.sheet .th-opt').first().boundingBox();
  t.ok(optBox.height >= 44 && optBox.width >= 44, `${label}: each choice is a big target (${Math.round(optBox.width)} x ${Math.round(optBox.height)})`);
  t.ok(await p.$eval('.sheet .th-range', e => e.disabled), `${label}: the transparency slider is off until there is a picture`);
  t.ok(await p.locator('.sheet button:has-text("Remove picture")').isHidden() && /Choose a picture/.test(await p.locator('.sheet .pic-add .btn').first().innerText()), `${label}: no Remove button yet, and the picture button says Choose a picture`);
  t.ok(!(await p.locator('.sheet').innerText()).includes('\u2014'), `${label}: no em dash on the sheet`);

  // choosing a scheme changes the page at once; Cancel puts it back
  await p.locator('.sheet .th-opt:has-text("Violet")').click();
  t.ok(await rootAttr(p) === 'violet' && await accent(p) === '#6a45d6', `${label}: choosing Violet changes the colours straight away (${await accent(p)})`);
  t.ok(await p.$eval('.sheet input[value=violet]', e => e.checked) && !await p.$eval('.sheet input[value=blue]', e => e.checked), `${label}: and shows which is chosen`);
  t.ok((await cfg()).theme === 'blue', `${label}: but nothing is saved yet`);
  await p.locator('.sheet button:has-text("Cancel")').click(); await wait(600);
  t.ok(await sheets(p) === 0 && await rootAttr(p) === null && await accent(p) === '#2a78d6', `${label}: Cancel closes the sheet and the page goes back to blue`);

  // ---------- a scheme and a picture
  await card.locator('button:has-text("Change theme")').click();
  await p.waitForSelector('.sheet h3:has-text("Theme")');
  await p.locator('.sheet .th-opt:has-text("Rose")').click();
  await p.setInputFiles('.sheet input[type=file]', PICTURE);
  t.ok(await until(async () => await layer(p) !== null, 8000), `${label}: choosing a picture puts it behind the page at once`);
  let L = await layer(p);
  t.ok(/^url\("data:image\/jpeg;base64,/.test(L.img) && L.opacity === '0.6' && L.size === 'cover', `${label}: it covers the screen and starts 40% see-through (opacity ${L.opacity}, ${L.size})`);
  t.ok(Math.round(L.box.width) === 430 && Math.round(L.box.height) === 900 && L.box.left === 0 && L.box.top === 0, `${label}: and it fills the whole window (${Math.round(L.box.width)} x ${Math.round(L.box.height)})`);
  t.ok(await p.evaluate(() => document.documentElement.classList.contains('has-bg') && getComputedStyle(document.body, '::before').display === 'none'), `${label}: the drifting colour backdrop gives way to the picture`);
  t.ok(!await p.$eval('.sheet .th-range', e => e.disabled) && await p.locator('.sheet button:has-text("Remove picture")').isVisible() && /different picture/.test(await p.locator('.sheet .pic-add .btn').first().innerText()), `${label}: the slider and Remove are now there, and the button says Choose a different picture`);
  t.ok(await p.$eval('.sheet .th-prev-pic', e => e.style.backgroundImage.startsWith('url("data:image/jpeg')), `${label}: the small preview shows it too`);
  t.ok(await p.$eval('.sheet .th-val', e => e.innerText) === '40%', `${label}: the slider says 40%`);
  await p.focus('.sheet .th-range'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
  t.ok(await p.$eval('.sheet .th-val', e => e.innerText) === '50%' && (await layer(p)).opacity === '0.5', `${label}: the keyboard moves the slider in steps of 5, and the picture follows (50% see-through is opacity ${(await layer(p)).opacity})`);
  t.ok(await p.$eval('.sheet .th-range', e => e.getAttribute('aria-valuetext')) === '50 percent see-through', `${label}: a screen reader hears "50 percent see-through"`);
  t.ok((await cfg()).backgroundUrl === '' && (await cfg()).theme === 'blue', `${label}: still nothing saved`);

  // Save
  await p.locator('.sheet button:has-text("Save")').click();
  t.ok(await until(async () => { const c = await cfg(); return c.theme === 'rose' && /config-image\/background\?v=/.test(c.backgroundUrl) && c.backgroundTransparency === 50; }, 8000), `${label}: Save keeps the scheme, the picture and 50`);
  await wait(900);
  t.ok(await sheets(p) === 0, `${label}: and closes the sheet`);
  t.ok(await until(async () => /config-image\/background\?v=/.test((await layer(p) || {}).img || ''), 8000), `${label}: the page now uses the saved picture from its own address, not the one held while choosing`);
  t.ok(/Colour scheme\s*Rose/.test(await card.innerText()) && /50% see-through/.test(await card.innerText()) && await card.locator('img[alt="The background picture"]').count() === 1, `${label}: the card shows Rose, the transparency and a small picture`);

  // ---------- a visitor
  for (const scheme of ['light', 'dark']) {
    const v = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1, scheme });
    await v.waitForSelector('.hero');
    const want = scheme === 'light' ? '#c92a6e' : '#f06fa4';
    t.ok(await rootAttr(v) === 'rose' && await accent(v) === want, `${label}: a visitor sees Rose (${scheme}): ${await accent(v)}`);
    const vl = await layer(v);
    t.ok(vl && /config-image\/background\?v=/.test(vl.img) && vl.opacity === '0.5' && vl.size === 'cover', `${label}: and the picture, 50% see-through, covering the screen (${scheme})`);
    t.ok(await v.$eval('.hero', (e, rgb) => getComputedStyle(e).backgroundImage.includes(rgb), scheme === 'light' ? 'rgb(201, 42, 110)' : 'rgb(224, 80, 140)'), `${label}: the header uses the scheme's colours (${scheme})`);
    t.ok(await v.$eval('meta[name=theme-color]', e => e.content) === '#c92a6e', `${label}: and so does the browser's own bar colour`);
    const img = await v.evaluate(async () => { const u = document.querySelector('#bgpic').style.backgroundImage.slice(5, -2); const r = await fetch(u); return [r.status, r.headers.get('content-type')]; });
    t.ok(img[0] === 200 && /^image\//.test(img[1]), `${label}: the picture really loads for a visitor (${img.join(' ')})`);
    t.ok(v.errs.length === 0, `${label}: no page errors for the visitor (${scheme}) ${v.errs.join(' | ')}`);
    await v.ctx.close();
  }

  // ---------- reopening shows what is saved; closing without saving puts it back
  await card.locator('button:has-text("Change theme")').click();
  await p.waitForSelector('.sheet h3:has-text("Theme")');
  t.ok(await p.$eval('.sheet input[value=rose]', e => e.checked) && await p.$eval('.sheet .th-val', e => e.innerText) === '50%' && await p.locator('.sheet button:has-text("Remove picture")').isVisible(), `${label}: reopening shows Rose, 50% and the picture`);
  await p.locator('.sheet button:has-text("Remove picture")').click();
  t.ok(await layer(p) === null && !await p.evaluate(() => document.documentElement.classList.contains('has-bg')) && await p.$eval('.sheet .th-val', e => e.innerText) === 'No picture' && await p.$eval('.sheet .th-range', e => e.disabled), `${label}: Remove takes the picture off the page at once, and switches the slider off`);
  t.ok((await cfg()).backgroundUrl !== '', `${label}: but it is still saved`);
  await p.keyboard.press('Escape'); await wait(600);
  t.ok(await sheets(p) === 0 && await layer(p) !== null && await p.evaluate(() => document.documentElement.classList.contains('has-bg')), `${label}: Escape closes the sheet and the picture comes back`);

  // ---------- removing it for good
  await card.locator('button:has-text("Change theme")').click();
  await p.waitForSelector('.sheet h3:has-text("Theme")');
  await p.locator('.sheet button:has-text("Remove picture")').click();
  await p.locator('.sheet .th-opt:has-text("Green")').click();
  await p.locator('.sheet button:has-text("Save")').click();
  t.ok(await until(async () => { const c = await cfg(); return c.theme === 'green' && c.backgroundUrl === '' && c.backgroundTransparency === 50; }, 8000), `${label}: Save with the picture removed clears it, keeps the transparency, and sets Green`);
  await wait(900);
  t.ok(await layer(p) === null && await rootAttr(p) === 'green' && /Background picture\s*None/.test(await card.innerText()), `${label}: the page and the card agree`);
  // Green keeps "mine" apart from the free-slot tint, which is in the scheme's own colour
  t.ok(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--aqua').trim()) === '#2a78d6', `${label}: in Green, "mine" is blue so it is not confused with a free slot`);

  // ---------- it is still there after a reload
  await p.reload(); await wait(1500);
  t.ok(await rootAttr(p) === 'green', `${label}: a reload keeps the scheme`);
  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);

  // ---------- the RNOH scheme brings its own picture
  const THEME_PIC = /\/themes\/rnoh\.svg\?v=[0-9a-f]{16}$/;
  await card.locator('button:has-text("Change theme")').click();
  await p.waitForSelector('.sheet h3:has-text("Theme")');
  t.ok(await p.locator('.sheet button:has-text("Remove picture")').isHidden() && await layer(p) === null, `${label}: before choosing it there is no picture`);
  t.ok(/Royal National Orthopaedic Hospital Charity/.test(await p.locator('.sheet').innerText()), `${label}: the sheet says what RNOH is, in words`);
  await p.locator('.sheet .th-opt:has-text("RNOH")').click();
  t.ok(await rootAttr(p) === 'rnoh' && await accent(p) === '#007792', `${label}: choosing RNOH changes the colours straight away (${await accent(p)})`);
  L = await layer(p);
  t.ok(L && /\/themes\/rnoh\.svg/.test(L.img) && L.size === 'cover' && L.opacity === '0.5', `${label}: and puts its picture behind the page at once, covering the screen (${L && L.img}, opacity ${L && L.opacity})`);
  t.ok(await p.locator('.sheet button:has-text("Remove picture")').isVisible() && /Use my own picture/.test(await p.locator('.sheet .pic-add .btn').first().innerText()) && /comes with the theme/.test(await p.locator('.sheet .th-note[role=status]').innerText()), `${label}: the sheet says the picture comes with the theme, and offers your own instead`);
  t.ok(!await p.$eval('.sheet .th-range', e => e.disabled), `${label}: the transparency slider works on it`);
  t.ok((await cfg()).theme === 'green', `${label}: nothing is saved yet`);
  await p.locator('.sheet button:has-text("Save")').click();
  t.ok(await until(async () => { const c = await cfg(); return c.theme === 'rnoh' && c.backgroundPreset === 'rnoh' && THEME_PIC.test(c.backgroundUrl); }, 8000), `${label}: Save keeps RNOH and its picture (the settings carry the theme's picture address, not a copy)`);
  await wait(900);
  t.ok(await sheets(p) === 0 && /Colour scheme\s*RNOH/.test(await card.innerText()) && /that comes with the theme/.test(await card.innerText()), `${label}: the card says RNOH and that the picture comes with the theme`);
  for (const scheme of ['light', 'dark']) {
    const v = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1, scheme });
    await v.waitForSelector('.hero');
    const want = scheme === 'light' ? '#007792' : '#4fc3d0';
    t.ok(await rootAttr(v) === 'rnoh' && await accent(v) === want, `${label}: a visitor sees RNOH (${scheme}): ${await accent(v)}`);
    const vl = await layer(v);
    t.ok(vl && THEME_PIC.test(vl.img.slice(5, -2)) && vl.size === 'cover', `${label}: with the theme's picture behind the page (${scheme})`);
    const img = await v.evaluate(async () => { const u = document.querySelector('#bgpic').style.backgroundImage.slice(5, -2); const r = await fetch(u); return [r.status, r.headers.get('content-type')]; });
    t.ok(img[0] === 200 && img[1] === 'image/svg+xml', `${label}: the picture really loads for a visitor (${img.join(' ')}, ${scheme})`);
    t.ok(await v.$eval('.hero', (e, rgb) => getComputedStyle(e).backgroundImage.includes(rgb), scheme === 'light' ? 'rgb(0, 130, 154)' : 'rgb(10, 150, 173)'), `${label}: the header uses the scheme's colours (${scheme})`);
    t.ok(v.errs.length === 0, `${label}: no page errors for the visitor (${scheme}) ${v.errs.join(' | ')}`);
    await v.ctx.close();
  }
  // a picture of your own takes its place; leaving RNOH while on the theme's picture drops it; leaving RNOH with your own picture keeps it
  await card.locator('button:has-text("Change theme")').click();
  await p.waitForSelector('.sheet h3:has-text("Theme")');
  t.ok(await p.$eval('.sheet input[value=rnoh]', e => e.checked) && await p.locator('.sheet button:has-text("Remove picture")').isVisible(), `${label}: reopening shows RNOH and its picture`);
  await p.setInputFiles('.sheet input[type=file]', PICTURE);
  t.ok(await until(async () => /^url\("data:image\/jpeg/.test((await layer(p) || {}).img || ''), 8000), `${label}: choosing your own picture replaces the theme's`);
  await p.locator('.sheet .th-opt:has-text("Violet")').click();
  t.ok(/^url\("data:image\/jpeg/.test((await layer(p) || {}).img || ''), `${label}: changing the scheme keeps your own picture`);
  await p.locator('.sheet .th-opt:has-text("RNOH")').click();
  t.ok(/^url\("data:image\/jpeg/.test((await layer(p) || {}).img || ''), `${label}: and choosing RNOH does not swap it for the theme's (it is yours)`);
  await p.locator('.sheet button:has-text("Save")').click();
  t.ok(await until(async () => { const c = await cfg(); return c.theme === 'rnoh' && c.backgroundPreset === '' && /config-image\/background\?v=/.test(c.backgroundUrl); }, 8000), `${label}: saved as your own picture on RNOH, not the theme's`);
  await wait(900);
  await card.locator('button:has-text("Change theme")').click();
  await p.waitForSelector('.sheet h3:has-text("Theme")');
  await p.locator('.sheet button:has-text("Remove picture")').click();
  await p.locator('.sheet .th-opt:has-text("Violet")').click();
  await p.locator('.sheet .th-opt:has-text("RNOH")').click();
  t.ok(/\/themes\/rnoh\.svg/.test(((await layer(p)) || {}).img || ''), `${label}: choosing RNOH again brings its picture back`);
  await p.locator('.sheet .th-opt:has-text("Blue")').click();
  t.ok(await layer(p) === null, `${label}: leaving RNOH while on its picture takes the picture away`);
  await p.locator('.sheet button:has-text("Save")').click();
  t.ok(await until(async () => { const c = await cfg(); return c.theme === 'blue' && c.backgroundPreset === '' && c.backgroundUrl === ''; }, 8000), `${label}: saved as Blue with no picture`);
  await wait(900);
  t.ok(p.errs.length === 0, `${label}: no page errors in the RNOH steps ${p.errs.join(' | ')}`);
  await p.ctx.close();
}

(async () => {
  const t = suite('Theme UI');
  const S = await startApp();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-theme-pic-'));
  const PICTURE = path.join(tmp, 'wall.png');
  makePng(PICTURE);   // a plain gradient
  const browsers = [];
  try {
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, chrome, 'Chrome', PICTURE);
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, wk, 'WebKit', PICTURE); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  process.exit(t.done() ? 1 : 0);
})();
