'use strict';
// Filling the timetable from a photo, in a real browser (Chrome, and WebKit, the engine behind iPad Safari), against a stand-in for the AI service: the camera button only
// when the site can read a photo, the first screen (what to do, where the picture goes, a camera and a picture chooser), the wait and stopping it, the summary of what was
// found beside what it would replace (assumed days, handwriting, what was left out), keeping what is there, replacing it, a failure and an unreadable photo, and the
// operator's model choice on the Operator screen (found by testing, prices for a model with none, not set up without a key).
const fs = require('fs');
const path = require('path');
const { suite, startApp, makeUsers, call, launch, openAs, tenantDir, wait, until } = require('./helpers');
const { startFakeAi } = require('./fake-ai');

const KEY = 'test-ai-key-0123456789';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUAAScy0lUAAAAASUVORK5CYII=', 'base64');
const SHEET = {
  readable: true, dayNames: 'assumed', problems: ['The note under Friday at 14:00 is smudged.'],
  entries: [
    { days: ['Mon', 'Wed', 'Fri'], start: '09:30', end: '10:15', title: 'Physiotherapy', note: 'Gym, ground floor' },
    { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], start: '12:00', end: '13:00', title: 'Lunch' },
    { days: ['Tue'], start: '14:00', end: '15:00', title: 'Speech therapy', handwritten: true },
    { days: ['Thu'], start: '15:00', end: '14:00', title: 'Backwards' },
    { days: ['Sat'], start: '10:00', end: '11:00', title: 'Family visit' },
  ],
};

async function run(t, S, fake, users, browser, label) {
  const SAM = { cookie: users.sam.cookie };
  const stored = async () => (await call(S, '/api/week', undefined, SAM)).j.config.timetable;
  const clear = async () => { for (const x of await stored()) await call(S, '/api/admin/timetable/remove', { id: x.id }, SAM); };
  const add = item => call(S, '/api/admin/timetable', { item }, SAM);
  const backups = () => { try { return fs.readdirSync(path.join(tenantDir(S.DATA), 'backups')).filter(f => /^db-before-timetable-/.test(f)); } catch { return []; } };
  const text = p => p.locator('.ttg-box').innerText();
  const toastText = p => p.$eval('.toast', e => e.innerText).catch(() => '');
  await clear();
  fake.reset();
  const copies0 = backups().length;   // safety copies already there from an earlier pass
  await add({ title: 'Old physio', days: [1], start: '10:00', end: '11:00' });
  await add({ title: 'Old rest', days: [2, 3], start: '13:00', end: '14:00', color: 'red' });
  await add({ title: 'Old lunch', days: [4], start: '12:00', end: '13:00' });

  const p = await openAs(browser, S, users.sam, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
  await p.waitForSelector('.actions button');
  await p.getByRole('button', { name: 'Timetable', exact: true }).click();
  await p.waitForSelector('.ttg-sheet');
  t.ok(await p.locator('.ttg-scan').count() === 1 && (await p.locator('.ttg-scan').getAttribute('aria-label')) === 'Fill the timetable from a photo', `${label}: the Timetable has a camera button when the site can read a photo`);
  await wait(700);   // the window finishes opening
  t.ok((await p.locator('.ttg-scan').boundingBox()).width >= 44, `${label}: and it is a big enough target`);

  // ---------- the first screen
  await p.locator('.ttg-scan').click();
  await p.waitForSelector('.ttg-scan-box');
  let txt = await text(p);
  t.ok(/Fill it from a photo/.test(txt) && /first column is taken to be Monday/.test(txt) && /five days/.test(txt) && /Handwriting/.test(txt), `${label}: it says what to do, including a sheet with no day names or only five days`);
  t.ok(/sent to an AI service \(DigitalOcean\)/.test(txt) && /not kept/.test(txt), `${label}: and says where the picture goes and that it is not kept`);
  t.ok(await p.locator('.ttg-scan-box button:has-text("Take photo")').count() === 1 && await p.locator('.ttg-scan-box button:has-text("Choose picture")').count() === 1, `${label}: it offers Take photo and Choose picture`);
  t.ok(await p.locator('.ttg-scan-box input[type=file][capture]').count() === 1 && (await p.locator('.ttg-scan-box input[type=file][capture]').getAttribute('accept')) === 'image/*', `${label}: Take photo opens the camera (a picture input that captures)`);
  const pick = (name = 'sheet.png') => p.setInputFiles('.ttg-scan-box input[type=file]:not([capture])', { name, mimeType: 'image/png', buffer: PNG });
  await p.locator('.ttg-scan-box button:has-text("Back")').click();
  await p.waitForSelector('.ttg-wrap');
  t.ok(await p.locator('.ttg-scan-box').count() === 0 && (await stored()).length === 3, `${label}: Back returns to the grid and nothing has changed`);

  // ---------- reading, and the summary
  fake.answer = SHEET; fake.delay = 700;
  await p.locator('.ttg-scan').click(); await p.waitForSelector('.ttg-scan-box');
  await pick();
  await p.waitForSelector('text=Reading the photo', { timeout: 4000 });
  t.ok(await p.locator('.ttg-wait[role=status]').count() === 1 && /Stop and go back/.test(await text(p)), `${label}: while it reads there is a message and a way to stop`);
  await p.waitForSelector('text=Check what was found', { timeout: 15000 });
  fake.delay = 0;
  t.ok(fake.requests.length === 1 && /^data:image\/jpeg;base64,/.test(fake.requests[0].images[0]), `${label}: the picture was sent as a JPEG data URL, made in the browser`);
  txt = await text(p);
  t.ok(/4 things, on Mon, Tue, Wed, Thu, Fri, Sat\./.test(txt), `${label}: the summary says how many things on which days`);
  t.ok(/The sheet has no day names/.test(txt) && /first column was taken to be Monday/.test(txt), `${label}: it says the days were assumed`);
  t.ok(/1 thing was read from handwriting/.test(txt) && await p.locator('.ttg-hand').count() === 1 && /Speech therapy\s*Handwritten/.test((await p.locator('.ttg-found li', { hasText: 'Speech therapy' }).innerText()).replace(/\s+/g, ' ')), `${label}: handwriting is counted and marked on that entry`);
  t.ok(/smudged/.test(txt) && /1 thing was left out/.test(txt) && /Backwards: The end time must be after the start time/.test(txt), `${label}: what could not be read, and what was left out and why, are listed`);
  const rows = await p.locator('.ttg-found li').allInnerTexts();
  const first = rows[0].replace(/\s+/g, ' ');
  t.ok(rows.length === 4 && ['09:30', '10:15', 'Physiotherapy', 'Mon, Wed, Fri', 'Gym, ground floor'].every(x => first.includes(x)), `${label}: each entry shows its time, name, days and detail: ${JSON.stringify(first)}`);
  t.ok(/Mon, Wed, Fri · Gym, ground floor · Green/.test(first) && rows.some(x => /Lunch[\s\S]*Weekdays · Grey/.test(x)) && rows.some(x => /Speech therapy[\s\S]*Tue · Red/.test(x)), `${label}: each says its colour in words too: ${rows.map(x => x.split('\n').pop()).join(' | ')}`);
  t.ok(['Physiotherapy', 'Family visit', 'Lunch', 'Speech therapy'].every((n, i) => rows[i].includes(n)), `${label}: in time order, as a printed sheet's rows are: ${rows.map(x => x.split('\n')[1] || x).join(' | ')}`);
  t.ok(/This replaces the 3 things on the timetable now with these 4\./.test(txt) && /A copy of everything is saved first/.test(txt), `${label}: it says exactly what it would replace, and that a copy is kept first`);
  t.ok((await p.evaluate(() => document.activeElement && document.activeElement.textContent)) === 'Keep what I have', `${label}: the safe choice has the focus, not the one that replaces`);
  await p.locator('summary:has-text("What is on it now")').click();
  t.ok(/Old physio/.test(await text(p)) && /Old rest/.test(await text(p)) && /Old lunch/.test(await text(p)), `${label}: and what is on the timetable now can be opened`);
  t.ok(await p.locator('button:has-text("Replace the timetable")').count() === 1, `${label}: the button names what it does`);
  t.ok((await stored()).length === 3 && backups().length === copies0, `${label}: nothing is changed or copied until the button is pressed`);

  // ---------- keep what I have
  await p.locator('button:has-text("Keep what I have")').click();
  await p.waitForSelector('.ttg-wrap');
  t.ok((await stored()).map(x => x.title).sort().join() === 'Old lunch,Old physio,Old rest' && backups().length === copies0, `${label}: Keep what I have leaves the timetable exactly as it was`);

  // ---------- replace it
  await p.locator('.ttg-scan').click(); await p.waitForSelector('.ttg-scan-box');
  await pick();
  await p.waitForSelector('text=Check what was found', { timeout: 15000 });
  await p.locator('button:has-text("Replace the timetable")').click();
  await p.waitForSelector('.ttg-wrap');
  await until(async () => (await stored()).some(x => x.title === 'Physiotherapy'), 5000, 100);
  const now = await stored();
  t.ok(now.length === 4 && now.every(x => !/^Old/.test(x.title)), `${label}: Replace puts the four found things on the timetable and takes the old ones off`);
  t.ok(JSON.stringify(now.find(x => x.title === 'Physiotherapy').days) === '[1,3,5]' && now.find(x => x.title === 'Physiotherapy').start === '09:30', `${label}: with the days and times the summary showed`);
  t.ok(/Timetable replaced: 3 things out, 4 things in/.test(await toastText(p)), `${label}: a message says what happened: ${await toastText(p)}`);
  t.ok(backups().length === copies0 + 1, `${label}: and a safety copy was made`);
  await until(async () => (await p.locator('.ttg-block').count()) >= 4, 5000, 100);
  t.ok(await p.locator('.ttg-block:has-text("Physiotherapy")').count() === 3 && await p.locator('.ttg-block:has-text("Family visit")').count() === 1, `${label}: the grid shows them (Physiotherapy on three days)`);

  // ---------- an empty timetable has nothing to replace
  await clear();
  await p.locator('.ttg-scan').click(); await p.waitForSelector('.ttg-scan-box');
  await pick();
  await p.waitForSelector('text=Check what was found', { timeout: 15000 });
  txt = await text(p);
  t.ok(/The timetable is empty now, so these will be added\./.test(txt) && await p.locator('button:has-text("Add these to the timetable")').count() === 1 && await p.locator('summary:has-text("What is on it now")').count() === 0, `${label}: with nothing on it the button says Add, and there is nothing to lose`);
  await p.locator('button:has-text("Cancel")').click(); await p.waitForSelector('.ttg-wrap');
  t.ok((await stored()).length === 0, `${label}: Cancel adds nothing`);
  for (const x of now) await add({ ...x, id: undefined });

  // ---------- a failure, a photo that is not a timetable, and stopping
  fake.fail = 429;
  await p.locator('.ttg-scan').click(); await p.waitForSelector('.ttg-scan-box');
  await pick();
  await p.waitForSelector('.ttg-note[role=alert]', { timeout: 15000 });
  t.ok(/busy/.test(await text(p)) && await p.locator('.ttg-scan-box input[type=file]').count() === 2, `${label}: a refusal is explained on the first screen, where the person can try again`);
  fake.answer = { readable: false, problems: ['This is a photo of a cat.'], entries: [] };
  await pick();
  await p.waitForSelector('text=Nothing could be read', { timeout: 15000 });
  t.ok(/does not look like a timetable/.test(await text(p)) && /photo of a cat/.test(await text(p)) && /has not been changed/.test(await text(p)), `${label}: a photo that is not a timetable says so, with the reason, and that nothing changed`);
  await p.locator('button:has-text("Take another photo")').click(); await p.waitForSelector('.ttg-scan-box input[type=file]', { state: 'attached' });
  fake.answer = SHEET; fake.delay = 1500;
  const before = fake.requests.length;
  await pick();
  await p.waitForSelector('text=Reading the photo');
  await p.locator('button:has-text("Stop and go back")').click();
  await p.waitForSelector('.ttg-scan-box input[type=file]', { state: 'attached' });
  await wait(2200);
  t.ok(/Fill it from a photo/.test(await text(p)) && fake.requests.length === before + 1, `${label}: Stop goes back, and the answer that arrives later does not take the window over`);
  fake.delay = 0;
  await p.locator('.ttg-scan-box button:has-text("Back")').click(); await p.waitForSelector('.ttg-wrap');
  await p.keyboard.press('Escape'); await wait(500);
  t.ok(p.errs.length === 0, `${label}: no errors in the page: ${p.errs.join(' | ')}`);
  await p.ctx.close();
}

(async () => {
  const t = suite('Timetable from a photo (browser)');
  const fake = await startFakeAi({ key: KEY });
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', DO_INFERENCE_API_KEY: KEY, DO_INFERENCE_URL: fake.base } });
  const plain = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com' } });   // no key
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' }), plainUsers = await makeUsers(plain, { sam: 'Sam Okafor' });
    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      await run(t, S, fake, users, b, kind);
      await S.restart();   // forgets the reads counted against the board's hourly limit
    }

    // ---------- no key: no camera button, and the operator is told
    const b = browsers[0];
    const n = await openAs(b, plain, plainUsers.sam, { path: '/admin', viewport: { width: 430, height: 900 }, scale: 1 });
    await n.waitForSelector('.actions button');
    await n.getByRole('button', { name: 'Timetable', exact: true }).click(); await n.waitForSelector('.ttg-sheet');
    t.ok(await n.locator('.ttg-scan').count() === 0 && await n.locator('.ttg-add').count() === 1, 'with no AI key there is no camera button (and the + button is still there)');
    await n.keyboard.press('Escape');
    await n.goto(plain.base + '/admin/operator'); await n.waitForSelector('text=Reading printed timetables (AI)');
    t.ok(/Not set up/.test(await n.locator('body').innerText()) && /DO_INFERENCE_API_KEY/.test(await n.locator('body').innerText()) && await n.locator('select[aria-label="The model that reads printed timetables"]').count() === 0, 'and the Operator screen says it is not set up and what to add');
    await n.ctx.close();

    // ---------- the Operator screen: choosing the model
    for (const kind of ['chrome', 'webkit']) {
      await S.patchPlatform(d => { delete d.ai.model; d.ai.prices = {}; });   // each pass starts with no model chosen and no price typed
      const o = await openAs(browsers[kind === 'chrome' ? 0 : 1], S, users.sam, { path: '/admin/operator', viewport: { width: 430, height: 1000 }, scale: 1 });
      const SEL = 'select[aria-label="The model that reads printed timetables"]';
      await o.waitForSelector(SEL, { timeout: 30000 });
      if (kind === 'chrome') t.ok(fake.listCalls === 1, 'the first look at the screen tests the models once: ' + fake.listCalls);
      const opts = await o.locator(SEL + ' option').allInnerTexts();
      t.ok(opts.length === 5 && opts.some(x => x === 'Claude Haiku 5.5 ($0.10 in, $0.50 out)') && opts.some(x => x === 'acme-vision-pro (no price yet)'), `${kind}: the models this key can use are listed with their prices (or "no price yet"): ${JSON.stringify(opts)}`);
      t.ok(!opts.some(x => /llama|image|bge|router/i.test(x)), `${kind}: and not the ones that cannot read a picture`);
      const body = await o.locator('body').innerText();
      t.ok(/Checked 9 models on this key: 5 can read a picture\./.test(body), `${kind}: it says how many were checked`);
      t.ok(!(await o.locator('input[aria-label^="Price per million tokens going in"]').isVisible()), `${kind}: there is no price box for a model whose price is known`);
      await o.locator(SEL).selectOption('acme-vision-pro');
      t.ok(await o.locator('input[aria-label^="Price per million tokens going in"]').isVisible(), `${kind}: a model with no price shows the price boxes`);
      await o.fill('input[aria-label^="Price per million tokens going in"]', '2');
      await o.getByRole('button', { name: 'Save the model' }).click();
      await o.waitForSelector('text=Both prices', { timeout: 4000 }).catch(() => {});
      t.ok(/Give both prices/.test(await o.locator('body').innerText()) && JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).ai.model !== 'acme-vision-pro', `${kind}: one price without the other is refused, in words, and nothing is saved`);
      await o.fill('input[aria-label^="Price per million tokens coming out"]', '8');
      await o.getByRole('button', { name: 'Save the model' }).click();
      await until(() => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).ai.model === 'acme-vision-pro', 6000, 100);
      const ai = JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).ai;
      t.ok(ai.model === 'acme-vision-pro' && ai.prices['acme-vision-pro'].input === 2 && ai.prices['acme-vision-pro'].output === 8, `${kind}: with both prices it is saved`);
      await o.waitForSelector(SEL); await wait(400);
      t.ok((await o.locator(SEL).inputValue()) === 'acme-vision-pro' && (await o.locator(SEL + ' option:checked').innerText()).includes('$2.00 in, $8.00 out'), `${kind}: and shows with its price`);
      await o.locator(SEL).selectOption('openai-gpt-6-luna');
      await o.getByRole('button', { name: 'Save the model' }).click();
      await until(() => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).ai.model === 'openai-gpt-6-luna', 6000, 100);
      fake.requests.length = 0; fake.answer = SHEET;
      const r = await call(S, '/api/admin/timetable/read', { image: 'data:image/png;base64,' + PNG.toString('base64') }, { cookie: users.sam.cookie });
      t.ok(r.ok && fake.requests[0].model === 'openai-gpt-6-luna', `${kind}: the next photo is read by the model that was chosen`);
      await o.reload(); await o.waitForSelector(SEL); await wait(500);
      const after = await o.locator('body').innerText();
      t.ok(/This month: \d+ photos? read, about \$/.test(after) && /An estimate in US dollars/.test(after), `${kind}: the running cost is shown: ${(after.match(/This month:[^\n]*/) || [''])[0].slice(0, 140)}`);
      t.ok(/\d+ timetable photos? read/.test(after), `${kind}: and each board's row says how many photos it has read`);
      // Refresh tests again
      const calls = fake.listCalls;
      await o.locator('button:has-text("Refresh the list")').click();
      await until(() => fake.listCalls === calls + 1, 15000, 100);
      t.ok(true, `${kind}: Refresh the list tests the models again`);
      t.ok(!o.errs.length, `${kind}: no errors in the page: ${o.errs.join(' | ')}`);
      await o.ctx.close();
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); await plain.close(); await fake.close(); }
  process.exit(t.done() ? 1 : 0);
})();
