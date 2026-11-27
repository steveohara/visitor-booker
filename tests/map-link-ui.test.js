'use strict';
// The map link for the ward in a real browser: the pin button beside Location / ward in Board details, the sheet it opens, and the pin
// visitors get at the top of the page. Google is never contacted: the pages a link would open are answered by a stand-in.
const { suite, startApp, call, launch, openAs, wait, until } = require('./helpers');

const LINK = 'https://maps.app.goo.gl/AbC123xyz';
const ADMIN = { 'x-admin': 'test-admin' };

async function run(t, S, browser, label) {
  const sheetCount = p => p.$$eval('.sheet', e => e.length);
  const visitorHero = async scheme => {
    const v = await openAs(browser, S, null, { viewport: { width: 430, height: 900 }, scale: 1, scheme });
    await v.waitForSelector('.hero');
    return v;
  };

  // Start from a known place and no link.
  await call(S, '/api/admin/config', { config: { location: 'Evelina ward 3', mapUrl: '' } }, ADMIN);

  // ---------- a visitor sees no pin until a link is set
  let v = await visitorHero();
  t.ok(await v.$('.hero-map') === null, `${label}: with no link set, visitors get no pin`);
  await v.ctx.close();

  // the place and its map pin are in Admin → Board → Edit board details (the Board tab stays open after a save, so it is only clicked the first time)
  const openDetails = async pg => { if (!await pg.$('button:has-text("Edit board details")')) await pg.click('.seg button:has-text("Board")'); await pg.click('button:has-text("Edit board details")'); await pg.waitForSelector('.sheet h3:has-text("Board details")'); };
  // ---------- the admin's Board details
  const p = await openAs(browser, S, null, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
  await p.ctx.route(/^https:\/\/(www\.google\.com|maps\.app\.goo\.gl)\//, r => r.fulfill({ contentType: 'text/html', body: '<title>Stand-in for ' + new URL(r.request().url()).hostname + '</title>' }));
  await p.fill('input[placeholder="Admin password"]', 'test-admin'); await p.keyboard.press('Enter'); await wait(1200);
  await openDetails(p);
  const top = () => p.locator('.sheet').last();
  const pin = () => p.locator('.sheet .loc-btn');
  const note = () => p.$eval('.sheet .loc-note', e => e.innerText);
  t.ok(await pin().count() === 1, `${label}: Board details has a pin button beside Location / ward`);
  t.ok(/Add a Google Maps link/.test(await pin().getAttribute('aria-label')) && await pin().getAttribute('title') === await pin().getAttribute('aria-label'), `${label}: it is named for a screen reader and has a tooltip: "${await pin().getAttribute('aria-label')}"`);
  const box = await pin().boundingBox();
  t.ok(box.width >= 44 && box.height >= 44, `${label}: it is big enough to hit (${box.width} x ${box.height})`);
  t.ok(await p.$eval('.sheet .loc-field input', e => e.value) === 'Evelina ward 3', `${label}: it sits beside the Location / ward box, which still holds the place`);
  t.ok(/No map link/.test(await note()) && !await pin().evaluate(e => e.classList.contains('set')), `${label}: with no link the note says so and the button is plain: "${await note()}"`);

  // open the sheet
  await pin().click(); await p.waitForSelector('.sheet h3:has-text("Map location")');
  t.ok(await sheetCount(p) === 2, `${label}: the pin opens a sheet on top of Board details`);
  const find = p.locator('.sheet a.loc-find');
  const href = await find.getAttribute('href');
  t.ok(href === 'https://www.google.com/maps/search/?api=1&query=Evelina%20ward%203', `${label}: Open Google Maps searches for the place typed in Location / ward: ${href}`);
  t.ok(await find.getAttribute('target') === '_blank' && /noopener/.test(await find.getAttribute('rel')), `${label}: and opens in a new tab that cannot reach back into this one`);
  const popupP = p.waitForEvent('popup');
  await find.click();
  const popup = await popupP; await popup.waitForLoadState();
  t.ok(/google\.com\/maps\/search/.test(popup.url()), `${label}: pressing it really opens Google Maps: ${popup.url()}`);
  await popup.close();
  t.ok(await top().locator('.loc-steps li').count() === 3, `${label}: the sheet lists the three steps`);
  t.ok(!(await top().innerText()).includes('\u2014'), `${label}: no em dash on the sheet`);

  // something that is not a Google Maps link is turned away, on the sheet, in words
  await p.fill('.sheet input[aria-label="Google Maps link"]', 'https://evil.example/maps/x');
  await p.click('.sheet button:has-text("Use this link")');
  t.ok(await until(async () => /not a Google Maps link/.test(await p.$eval('.sheet .loc-result', e => e.innerText)), 6000), `${label}: a link that is not Google Maps is refused with a plain message`);
  t.ok(await p.$eval('.sheet .loc-result', e => e.classList.contains('bad')) && await sheetCount(p) === 2, `${label}: shown as a problem, and the sheet stays open`);
  t.ok(!await p.$eval('.sheet button[type=submit]', e => e.disabled), `${label}: and the button is usable again`);

  // Cancel changes nothing
  await top().locator('button:has-text("Cancel")').click(); await wait(600);
  t.ok(await sheetCount(p) === 1 && /No map link/.test(await note()), `${label}: Cancel goes back to Board details with nothing changed`);

  // Escape closes only the sheet on top, so what was typed in Board details underneath is not thrown away
  await p.fill('.sheet .loc-field input', 'Evelina ward 3, typed just now');
  await pin().click(); await p.waitForSelector('.sheet h3:has-text("Map location")');
  await p.keyboard.press('Escape'); await wait(600);
  t.ok(await sheetCount(p) === 1 && await p.$eval('.sheet .loc-field input', e => e.value) === 'Evelina ward 3, typed just now', `${label}: Escape on the map sheet closes only that sheet and keeps what was typed in Settings`);
  await p.fill('.sheet .loc-field input', 'Evelina ward 3');

  // a good link, copied the way a phone gives it (the place name first)
  await pin().click(); await p.waitForSelector('.sheet h3:has-text("Map location")');
  await p.fill('.sheet input[aria-label="Google Maps link"]', 'Evelina Ward 3\n' + LINK);
  await p.keyboard.press('Enter');
  t.ok(await until(async () => await sheetCount(p) === 1, 6000), `${label}: a good link (even with the place name before it) closes the sheet`);
  t.ok(await pin().evaluate(e => e.classList.contains('set')) && /Check where it goes/.test(await note()) && /not saved yet/.test(await note()), `${label}: the pin changes, and the note says visitors will see a map pin but it is not saved yet: "${await note()}"`);
  t.ok(/Change the Google Maps link/.test(await pin().getAttribute('aria-label')), `${label}: the pin is now named for changing the link`);
  t.ok(await p.$eval('.sheet .loc-note a', (e, L) => e.href === L && e.target === '_blank', LINK), `${label}: the note links to what was set, so it can be checked`);
  // nothing is stored until Save
  t.ok((await call(S, '/api/week', undefined, { 'x-key': 'q'.repeat(20) })).j.config.mapUrl === '', `${label}: nothing is stored until Save is pressed`);

  // Save
  await p.click('.sheet button:has-text("Save")');
  t.ok(await until(async () => (await call(S, '/api/week', undefined, { 'x-key': 'q'.repeat(20) })).j.config.mapUrl === LINK, 6000), `${label}: Save stores the cleaned link`);
  await wait(900);
  t.ok(await sheetCount(p) === 0, `${label}: and the Board details sheet closes`);

  // ---------- what a visitor sees
  v = await visitorHero();
  const map = v.locator('.hero a.hero-map');
  t.ok(await map.count() === 1 && await map.getAttribute('href') === LINK, `${label}: visitors now get a pin in the header, going to the link`);
  t.ok(await map.getAttribute('target') === '_blank' && /noopener/.test(await map.getAttribute('rel')), `${label}: it opens in a new tab that cannot reach back`);
  t.ok((await map.innerText()).trim() === '' && await map.locator('svg').count() === 1, `${label}: it is just a small pin icon, with no label or button shape`);
  t.ok(/^Open Evelina ward 3 in Google Maps/.test(await map.getAttribute('aria-label')) && await map.getAttribute('title') === 'Open in Google Maps', `${label}: a screen reader hears where it goes, and there is a tooltip: "${await map.getAttribute('aria-label')}"`);
  const mb = await map.boundingBox();
  t.ok(mb.height >= 32 && mb.width >= 32, `${label}: the icon is small but its tap area is not (${Math.round(mb.width)} x ${Math.round(mb.height)})`);
  const subBox = await v.locator('.hero-sub').boundingBox(), lineH = parseFloat(await v.$eval('.hero-sub', e => getComputedStyle(e).lineHeight));
  t.ok(subBox.height < lineH * 3.5, `${label}: and it does not make the header's text block taller than the text itself (${Math.round(subBox.height)}px)`);
  t.ok(await v.$eval('.hero-sub', e => e.lastElementChild.querySelector('.hero-map') !== null && !!e.querySelector('.hero-nowrap') && /Evelina ward 3\s*$/.test(e.innerText)), `${label}: it comes at the end of the place name`);
  t.ok(await v.$eval('.hero-sub', e => e.innerText.includes('Evelina ward 3')), `${label}: the place name is still shown beside it`);
  const hp = v.waitForEvent('popup'); await v.ctx.route(/^https:\/\/maps\.app\.goo\.gl\//, r => r.fulfill({ contentType: 'text/html', body: '<title>ok</title>' }));
  await map.click(); const hpop = await hp; await hpop.waitForLoadState();
  t.ok(/maps\.app\.goo\.gl\/AbC123xyz/.test(hpop.url()) && v.url().startsWith(S.base), `${label}: pressing it opens the map in a new tab and leaves the booking page where it was`);
  t.ok(v.errs.length === 0, `${label}: no page errors on the visitor's page ${v.errs.join(' | ')}`);
  await v.ctx.close();

  // a pin with no place name at all
  await call(S, '/api/admin/config', { config: { location: '', personName: '' } }, ADMIN);
  v = await visitorHero();
  t.ok(await v.locator('.hero a.hero-map').count() === 1, `${label}: the pin still shows when there is no place name`);
  t.ok(/^Open the location in Google Maps/.test(await v.locator('.hero a.hero-map').getAttribute('aria-label')), `${label}: and its name makes sense without one`);
  await v.ctx.close();
  await call(S, '/api/admin/config', { config: { location: 'Evelina ward 3' } }, ADMIN);

  // ---------- change and remove it
  await openDetails(p);
  t.ok(await pin().evaluate(e => e.classList.contains('set')) && !/not saved/.test(await note()), `${label}: reopening Board details shows the saved link, as saved`);
  await pin().click(); await p.waitForSelector('.sheet h3:has-text("Map location")');
  t.ok(await p.$eval('.sheet input[aria-label="Google Maps link"]', e => e.value) === LINK, `${label}: the sheet starts with the saved link`);
  await p.click('.sheet button:has-text("Remove the map link")'); await wait(600);
  t.ok(await sheetCount(p) === 1 && /No map link/.test(await note()), `${label}: removing it goes back to Board details and says no map link`);
  t.ok((await call(S, '/api/week', undefined, { 'x-key': 'q'.repeat(20) })).j.config.mapUrl === LINK, `${label}: and the link is still stored until Save`);
  await p.click('.sheet button:has-text("Save")');
  t.ok(await until(async () => (await call(S, '/api/week', undefined, { 'x-key': 'q'.repeat(20) })).j.config.mapUrl === '', 6000), `${label}: Save removes it`);
  await wait(900);

  // coordinates are accepted too
  await openDetails(p);
  await pin().click(); await p.waitForSelector('.sheet h3:has-text("Map location")');
  t.ok(await p.$('.sheet button:has-text("Remove the map link")') === null, `${label}: with no link there is nothing to remove`);
  await p.fill('.sheet input[aria-label="Google Maps link"]', '51.4988, -0.1183'); await p.keyboard.press('Enter');
  t.ok(await until(async () => await sheetCount(p) === 1, 6000) && await p.$eval('.sheet .loc-note a', e => e.href.startsWith('https://www.google.com/maps/search/?api=1&query=51.4988')), `${label}: a latitude and longitude become a Google Maps address`);
  await p.keyboard.press('Escape'); await wait(600);

  // ---------- keyboard only
  if (await sheetCount(p) === 0) { await openDetails(p); }
  await pin().focus(); await p.keyboard.press('Enter');
  t.ok(await p.waitForSelector('.sheet h3:has-text("Map location")', { timeout: 3000 }).then(() => true, () => false), `${label}: the pin can be pressed from the keyboard`);
  t.ok(await until(() => p.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label') === 'Google Maps link'), 3000), `${label}: focus lands in the link box`);
  await top().locator('button:has-text("Cancel")').click(); await wait(600);
  t.ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains('loc-btn')), `${label}: and goes back to the pin when the sheet closes`);

  t.ok(p.errs.length === 0, `${label}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();
}

(async () => {
  const t = suite('Map link UI');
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
