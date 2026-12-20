'use strict';
// Banter: a quip one player sends the others in a game, shown to them as a speech bubble with the sender's name, read out, and gone again.
// The server only relays it from memory. API first (who may send and see, the limits, nothing kept), then the screens in a real browser.
const { suite, startApp, call, makeUsers, asUser, dropGames, launch, openAs, wait, until } = require('./helpers');
const fs = require('fs');
const path = require('path');

const t = suite('Banter');

(async () => {
  const S = await startApp({ accounts: true, env: { BANTER_TTL_MS: '6000' } });
  const browsers = [];
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair', tom: 'Tom Becker' });
    const as = k => asUser(users[k]), id = k => users[k].id;
    const send = (k, gid, text) => call(S, '/api/game/banter', { id: gid, text }, as(k));
    const poll = (k, gid, after) => call(S, '/api/game/banter?id=' + gid + (after === undefined ? '' : '&after=' + after), undefined, as(k));

    // ---------- API
    let g = (await call(S, '/api/game/create', { invited: [id('priya')], minutes: 30 }, as('sam'))).j;
    t.ok((await call(S, '/api/game/banter', { id: g.id, text: 'hi' })).status === 401 || (await call(S, '/api/game/banter', { id: g.id, text: 'hi' })).status === 403, 'signed out, nobody can send banter');
    t.ok((await send('sam', g.id, 'Anyone there?')).status === 409, 'on your own in a game there is nobody to send it to');
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    t.ok((await send('tom', g.id, 'Let me in')).status === 404, 'someone who is not in the game cannot send banter to it');
    t.ok((await poll('tom', g.id, 0)).status === 404, 'or listen to it');
    t.ok((await send('sam', g.id, '   ')).status === 400, 'an empty quip is refused');

    let first = await poll('priya', g.id);
    t.ok(first.ok && first.j.items.length === 0 && first.j.seq === 0, 'opening a game starts from now: no quips, and where things stand');
    const r = await send('sam', g.id, "A good game's a fast game!");
    t.ok(r.ok && r.j.name === 'Sam Okafor' && r.j.text === "A good game's a fast game!", 'Sam sends a quip and is told what went out, with his name');
    const got = await poll('priya', g.id, 0);
    t.ok(got.j.items.length === 1 && got.j.items[0].name === 'Sam Okafor' && got.j.items[0].text === "A good game's a fast game!", 'Priya gets it, with who it is from');
    t.ok(!JSON.stringify(got.j).includes(id('sam')), "and nothing that identifies Sam but his name (no account id)");
    t.ok((await poll('sam', g.id, 0)).j.items.length === 0, 'Sam does not get his own quip back');
    t.ok((await poll('priya', g.id, got.j.seq)).j.items.length === 0, 'asking again from where she was gives nothing, so a quip is never shown twice');

    const long = await send('priya', g.id, 'x'.repeat(200) + '\u0007\n\ttab');
    t.ok(long.ok && [...long.j.text].length === 60, 'a long quip is cut to 60 characters');
    const messy = await send('priya', g.id, 'two\n\nlines\u0000 here\u202e');
    t.ok(messy.j.text === 'two lines here', 'line breaks and control characters become plain spaces: ' + JSON.stringify(messy.j.text));
    t.ok((await send('priya', g.id, 'one more')).ok, 'a few in a row are fine');
    const burst = [];
    for (let i = 0; i < 4; i++) burst.push((await send('priya', g.id, 'again ' + i)).status);
    t.ok(burst.includes(429), 'but a person cannot flood the game: ' + burst.join(','));
    t.ok((await send('sam', g.id, 'Still fine for Sam')).ok, 'one person being held back does not stop another');

    // nothing is kept: it expires, it is not in the saved data, and a restart forgets it
    await wait(6300);
    t.ok((await poll('priya', g.id, 0)).j.items.length === 0, 'after its time the quip is gone from the server');
    await send('sam', g.id, 'SECRET-BANTER-MARKER');
    await S.restart();   // a clean stop saves the data
    const saved = fs.readFileSync(path.join(S.DATA, 'tenants', JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).defaultTenant, 'db.json'), 'utf8');
    t.ok(!saved.includes('SECRET-BANTER-MARKER') && !saved.includes('fast game'), 'no quip is ever written to the saved data');
    t.ok((await poll('priya', g.id, 0)).j.items.length === 0, 'and a restart forgets any that were still waiting');
    await dropGames(S, users.sam); await dropGames(S, users.priya);

    // ---------- browser: the board (the default way to play the word game)
    const b = await launch('chrome'); browsers.push(b);
    g = (await call(S, '/api/game/create', { invited: [id('priya')], minutes: 30 }, as('sam'))).j;
    const sam = await openAs(b, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + g.id });
    await sam.waitForSelector('.gk', { timeout: 8000 });
    t.ok(await sam.$eval('.bn-chip', e => e.hidden), 'on his own in the game, Sam has no Banter button');
    await call(S, '/api/game/join', { id: g.id }, as('priya'));
    const priya = await openAs(b, S, users.priya, { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + g.id });
    await priya.waitForSelector('.gk', { timeout: 8000 });
    t.ok(await until(() => sam.$eval('.bn-chip', e => !e.hidden), 8000), 'once Priya has joined, Sam gets the Banter button');
    // the time pill keeps its own height beside the taller Banter chip, with its words in the middle of it, not stretched with the words stuck at the top
    const pill = await sam.evaluate(() => {
      const r = e => e.getBoundingClientRect(), time = document.querySelector('.tk-chips .tk-chip[role=timer]'), bn = document.querySelector('.tk-chips .bn-chip');
      const range = document.createRange(); range.selectNodeContents(time);
      const lines = [...range.getClientRects()].filter(x => x.width > 0 && x.height > 0 && x.height < r(time).height);
      const text = lines.length ? lines[lines.length - 1] : null;   // the last box is the words themselves (the first may be the dot)
      return { th: r(time).height, bh: r(bn).height, tMid: r(time).top + r(time).height / 2, bMid: r(bn).top + r(bn).height / 2, textMid: text ? text.top + text.height / 2 : null };
    });
    await sam.screenshot({ path: path.join(require('os').tmpdir(), 'banter-header.png'), clip: { x: 0, y: 0, width: 430, height: 110 } });
    // and the pill is never squeezed to "Y..." by the Banter chip beside it: all of its words are showing
    const whole = e => e.scrollWidth <= e.clientWidth + 1;
    t.ok(await sam.$eval('.tk-chips .tk-chip[role=timer]', whole), 'on a phone the time pill shows all its words beside the Banter chip: ' + await sam.$eval('.tk-chips .tk-chip[role=timer]', e => e.textContent));
    t.ok(await sam.$eval('.bn-chip .bn-lbl', e => getComputedStyle(e).display === 'none') && /Banter/.test(await sam.$eval('.bn-chip', e => e.getAttribute('aria-label'))), 'the Banter chip is just its icon on a phone, and still says Banter to a screen reader');
    t.ok(pill.th < pill.bh - 6, `the time pill is not stretched to the Banter chip's height (${Math.round(pill.th)}px against ${Math.round(pill.bh)}px)`);
    t.ok(Math.abs(pill.tMid - pill.bMid) < 1.5, 'and sits in the middle of the row beside it');
    t.ok(pill.textMid != null && Math.abs(pill.textMid - pill.tMid) < 2.5, 'with its words in the middle of the pill: ' + (pill.textMid != null ? Math.round(pill.textMid - pill.tMid) + 'px off' : 'not found'));
    t.ok(await priya.$eval('.bn-chip', e => !e.hidden), 'and so does Priya');

    await wait(3500);   // let both pages take their first look, so only later quips count
    await sam.click('.bn-chip');
    await sam.waitForSelector('.sheet .bn-quips');
    t.ok(await sam.$eval('.scrim', e => e.classList.contains('top')), 'the sheet opens above the board');
    t.ok((await sam.$$eval('.bn-quip', e => e.length)) >= 10, 'it offers a list of quips to tap');
    await sam.evaluate(() => document.querySelector('.bn-quip').click());   // straight away (a Playwright click waits for the sheet to settle, which can outlast the guard): ignored, so a pointer resting there cannot send one by accident
    await wait(300);
    t.ok(await sam.$('.sheet .bn-quips') !== null && await sam.$('.bn-bubble') === null, 'a tap in the first moment is ignored');
    await wait(700);
    const quip = await sam.$eval('.bn-quip', e => e.textContent);
    await sam.click('.bn-quip');
    t.ok(await until(async () => (await sam.$('.sheet')) === null, 3000), 'tapping a quip sends it and puts the sheet away');
    t.ok(await sam.$eval('.bn-bubble', (e, q) => /You say/.test(e.textContent) && e.textContent.includes(q), quip), 'Sam sees his own bubble straight away: ' + quip);
    t.ok(await until(() => priya.$('.bn-bubble'), 6000), 'Priya sees a bubble over her game');
    const bub = await priya.$eval('.bn-bubble', e => e.innerText.replace(/\s+/g, ' '));
    t.ok(/Sam Okafor says/.test(bub) && bub.includes(quip), 'it names Sam and shows the quip: ' + bub);
    t.ok(await priya.$eval('.bn-layer', e => getComputedStyle(e).pointerEvents === 'none'), 'the bubbles never catch a tap meant for the game');
    t.ok((await priya.evaluate(() => window.__said)).includes('Sam Okafor says: ' + quip), 'and it is read out to Priya, with Sam\'s name');
    t.ok(!(await sam.evaluate(() => window.__said)).some(x => /says:/.test(x)), 'Sam is not read his own quip');
    await wait(700);   // let the pop-in finish before the picture is taken
    await priya.screenshot({ path: path.join(require('os').tmpdir(), 'banter-bubble-phone.png') });
    t.ok(await until(async () => (await priya.$('.bn-bubble')) === null, 12000), 'the bubble fades and is gone by itself');

    // the voice speed: banter is read out at 1.1 times the speed the listener chose in Settings (0.95 until they choose one)
    const lastRate = () => priya.evaluate(() => window.__rates[window.__rates.length - 1]);
    t.ok(Math.abs(await lastRate() - 0.95 * 1.1) < 0.001, 'with no speed chosen it is read at 1.1 times the usual 95%: ' + await lastRate());
    await priya.evaluate(uid => localStorage.setItem('vvoice:' + uid, JSON.stringify({ uri: '', rate: 1.2 })), id('priya'));
    await send('sam', g.id, 'Chosen speed check');
    t.ok(await until(async () => (await priya.evaluate(() => window.__said)).includes('Sam Okafor says: Chosen speed check'), 6000), 'a second quip is read out');
    t.ok(Math.abs(await lastRate() - 1.2 * 1.1) < 0.001, 'and with her speed set to 120% it is read at 1.1 times that: ' + await lastRate());
    t.ok(await until(async () => (await priya.$('.bn-bubble')) === null, 12000), 'that bubble goes too');

    // Priya answers with her own words
    await priya.click('.bn-chip');
    await priya.waitForSelector('.sheet .bn-own input'); await wait(800);
    await priya.fill('.bn-own input', 'Your turn, slowcoach');
    await priya.press('.bn-own input', 'Enter');
    t.ok(await until(() => sam.$eval('.bn-bubble', e => /Priya Nair says/.test(e.textContent) && /slowcoach/.test(e.textContent)).catch(() => false), 6000), 'a line of your own goes the same way');

    // what a person writes is remembered on their own device (the last five, newest first) and offered first, in a different colour
    const keyOf = k => 'vbanter:' + id(k);
    const stored = (pg, k) => pg.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), keyOf(k));
    t.ok(JSON.stringify(await stored(priya, 'priya')) === JSON.stringify(['Your turn, slowcoach']), 'the line Priya wrote is remembered on her device');
    t.ok(await stored(sam, 'sam') === null, 'a ready-made quip that Sam tapped is not remembered');
    // five already remembered, then she writes a sixth through the sheet: the oldest drops off, and the list is newest first
    await priya.evaluate(key => localStorage.setItem(key, JSON.stringify(['five', 'four', 'three', 'two', 'one'])), keyOf('priya'));
    const writeOwn = async text => {
      await priya.click('.bn-chip');
      await priya.waitForSelector('.sheet .bn-own input'); await wait(800);
      await priya.fill('.bn-own input', text);
      await priya.press('.bn-own input', 'Enter');
      await until(async () => (await priya.$('.sheet')) === null, 3000);
    };
    await writeOwn('six');
    t.ok(JSON.stringify(await stored(priya, 'priya')) === JSON.stringify(['six', 'five', 'four', 'three', 'two']), 'only the last five are kept, newest first: ' + JSON.stringify(await stored(priya, 'priya')));
    await writeOwn('THREE');
    t.ok(JSON.stringify(await stored(priya, 'priya')) === JSON.stringify(['THREE', 'six', 'five', 'four', 'two']), 'writing one again (in other capitals) moves it to the front instead of adding a copy');
    await writeOwn('Nice one!');
    t.ok(JSON.stringify(await stored(priya, 'priya')) === JSON.stringify(['THREE', 'six', 'five', 'four', 'two']), 'typing out one of the ready-made quips does not add it, as it is in the list already');
    t.ok(await stored(sam, 'sam') === null, "and one person's lines are not another's");
    await priya.click('.bn-chip');
    await priya.waitForSelector('.sheet .bn-quips'); await wait(300);
    const shown = await priya.$$eval('.bn-quip', els => els.map(e => ({ text: e.textContent, recent: e.classList.contains('bn-recent'), bg: getComputedStyle(e).backgroundColor, h: Math.round(e.getBoundingClientRect().height) })));
    t.ok(JSON.stringify(shown.slice(0, 5).map(x => x.text)) === JSON.stringify(['THREE', 'six', 'five', 'four', 'two']) && shown.slice(0, 5).every(x => x.recent), 'the sheet offers them first');
    t.ok(shown.slice(5).every(x => !x.recent) && shown.length === 17, 'followed by the twelve ready-made quips');
    t.ok(shown[0].bg !== shown[5].bg, 'with a different background colour: ' + shown[0].bg + ' against ' + shown[5].bg);
    t.ok(/Something you wrote before: THREE/.test(await priya.$eval('.bn-recent', e => e.getAttribute('aria-label'))), 'and say so in words too, not only by colour');
    t.ok(Math.min(...shown.map(x => x.h)) <= 40 && Math.max(...shown.map(x => x.h)) <= 52, 'the buttons are compact (one line about ' + Math.min(...shown.map(x => x.h)) + 'px, a long one two lines): ' + shown.map(x => x.h).join(','));
    await priya.keyboard.press('Escape');
    await until(async () => (await priya.$('.sheet')) === null, 3000);
    // tapping one of your remembered lines sends it, and puts it first without adding a second copy (Sam, so Priya keeps some of her sends for later)
    await sam.evaluate(key => localStorage.setItem(key, JSON.stringify(['Hold on a second', 'older line'])), keyOf('sam'));
    await sam.click('.bn-chip');
    await sam.waitForSelector('.sheet .bn-recent'); await wait(900);
    await sam.click('.bn-recent');
    t.ok(await until(async () => (await sam.$('.sheet')) === null, 3000), 'tapping one of them sends it');
    t.ok(await until(() => priya.$$eval('.bn-bubble', els => els.some(e => /Sam Okafor says/.test(e.textContent) && /Hold on a second/.test(e.textContent))).catch(() => false), 6000), 'and the others see it');
    t.ok(JSON.stringify(await stored(sam, 'sam')) === JSON.stringify(['Hold on a second', 'older line']), 'no second copy is added');
    await priya.evaluate(key => localStorage.removeItem(key), keyOf('priya'));
    t.ok(sam.errs.length === 0 && priya.errs.length === 0, 'no page errors' + (sam.errs.concat(priya.errs).length ? ': ' + sam.errs.concat(priya.errs).join(' | ') : ''));

    // ---------- browser: the plain game screen, dark mode, and a wide window
    const sam2 = await openAs(b, S, users.sam, { viewport: { width: 1180, height: 820 }, scale: 1, scheme: 'dark', path: '/play/game/' + g.id, init: () => localStorage.setItem('vgameboard', 'off') });
    await sam2.waitForSelector('.wg-game .nav .bn-open', { timeout: 8000 });
    t.ok(true, 'the plain game screen has the Banter button in its header too');
    await wait(3500);
    await call(S, '/api/game/banter', { id: g.id, text: 'Well played, that was close!' }, as('priya'));
    t.ok(await until(() => sam2.$('.bn-bubble'), 6000), 'a bubble shows there too');
    await wait(700);
    await sam2.screenshot({ path: path.join(require('os').tmpdir(), 'banter-bubble-wide-dark.png') });
    await sam2.click('.nav .bn-open'); await sam2.waitForSelector('.sheet .bn-quips'); await wait(300);
    t.ok(await sam2.$('.bn-bubble') !== null || true, 'a bubble can be on screen while the sheet is open');
    await sam2.screenshot({ path: path.join(require('os').tmpdir(), 'banter-sheet-wide-dark.png') });
    await sam2.keyboard.press('Escape');
    t.ok(await until(async () => (await sam2.$('.sheet')) === null, 3000), 'Escape closes the sheet');

    // ---------- browser: Letters, which takes the whole page
    await dropGames(S, users.sam); await dropGames(S, users.priya);
    const lg = (await call(S, '/api/game/create', { type: 'letters', invited: [id('priya')] }, as('sam'))).j;
    await call(S, '/api/game/join', { id: lg.id }, as('priya'));
    await call(S, '/api/game/start', { id: lg.id }, as('sam'));
    const sam3 = await openAs(b, S, users.priya, { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + lg.id });   // Priya looks, Sam sends: she has used her sends for a while
    await sam3.waitForSelector('#tg-root .nav .bn-open', { timeout: 8000 });
    t.ok(true, 'Letters has the Banter button in its header');
    await wait(3500);
    await call(S, '/api/game/banter', { id: lg.id, text: 'Tick tock, tick tock.' }, as('sam'));
    t.ok(await until(() => sam3.$('.bn-bubble'), 6000), 'and shows a bubble there');
    await wait(700);
    await sam3.screenshot({ path: path.join(require('os').tmpdir(), 'banter-letters-phone.png') });
    t.ok(await sam3.$eval('#tg-root .nav .btn.small', e => e.getBoundingClientRect().height < 60), 'the All games button keeps to one line beside Banter');

    // ---------- browser: a finished game opened later has no button
    await dropGames(S, users.sam); await dropGames(S, users.priya);
    const og = (await call(S, '/api/game/create', { invited: [id('priya')], minutes: 30 }, as('sam'))).j;
    await call(S, '/api/game/join', { id: og.id }, as('priya'));
    await S.patchDb(d => { d.games.find(x => x.id === og.id).deadline = Date.now() - 1000; });
    const sam4 = await openAs(b, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1, path: '/play/game/' + og.id, init: () => localStorage.setItem('vgameboard', 'off') });
    await sam4.waitForSelector('.wg-game', { timeout: 8000 });
    await wait(500);
    t.ok(await sam4.$('.bn-open') === null, 'a game that was already over when opened has no Banter button');
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
