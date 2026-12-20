'use strict';
// Settings, Sounds: each person chooses their own voice and speaking speed for the games to be read out in. It is kept on the device under their own account, so two people
// who share a device each get their own, the games speak in it, and a Talk board with no voice of its own uses it.
const { suite, startApp, makeUsers, launch, openAs, until, wait } = require('./helpers');

(async () => {
  const t = suite('Settings: your own voice');
  const S = await startApp({ accounts: true });
  let browser;
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', priya: 'Priya Nair' });
    browser = await launch('chrome');
    // a device that lists three voices, two of them English, and records everything it is asked to say
    const init = () => {
      const voices = [{ voiceURI: 'v-gb', name: 'Test Voice GB', lang: 'en-GB' }, { voiceURI: 'v-us', name: 'Test Voice US', lang: 'en-US' }, { voiceURI: 'v-fr', name: 'Voix Test', lang: 'fr-FR' }, { voiceURI: 'google-uk-f', name: 'Google UK English Female', lang: 'en-GB' }];
      window.speechSynthesis.getVoices = () => voices;
      window.__spoken = [];
      window.speechSynthesis.speak = u => { window.__said.push(u.text); window.__spoken.push({ text: u.text, voice: u.voice ? u.voice.voiceURI : null, rate: u.rate, lang: u.lang || null }); };
    };
    const sam = await openAs(browser, S, users.sam, { viewport: { width: 430, height: 900 }, scale: 1, path: '/settings/sounds', init });
    await sam.waitForSelector('#voice-pick', { timeout: 10000 });
    const spoken = p => p.evaluate(() => window.__spoken.slice());
    const opts = p => p.$$eval('#voice-pick option', o => o.map(x => ({ v: x.value, t: x.textContent, sel: x.selected })));

    // ---- what is offered
    let o = await opts(sam);
    t.ok(o.length === 4 && o[0].v === '' && o[0].t === 'Default (Google UK English Female)' && o.slice(1).map(x => x.v).join() === 'v-gb,v-us,google-uk-f', 'the list is the default and the English voices the device has (the French one is left out): ' + o.map(x => x.t).join(' | '));
    t.ok(o[0].sel, 'with nothing chosen, the default is the choice');
    await sam.click('text=Try the voice'); await wait(300);
    let first = await spoken(sam);
    t.ok(first.length === 1 && first[0].voice === 'google-uk-f' && first[0].lang === 'en-GB', 'and with nothing chosen it speaks in Google UK English Female: ' + JSON.stringify(first));
    await sam.evaluate(() => { window.__spoken.length = 0; });
    t.ok(await sam.$eval('#voice-speed', e => +e.value === 95), 'and the speed starts at 95%, as the games always spoke');
    t.ok(/Your voice/.test(await sam.innerText('.help >> nth=1')) || /Your voice/.test(await sam.innerText('main')), 'the card is called Your voice');

    // ---- choosing a voice: it is tried at once, and kept
    await sam.selectOption('#voice-pick', 'v-us'); await wait(300);
    let sp = await spoken(sam);
    t.ok(sp.length === 1 && sp[0].voice === 'v-us' && sp[0].lang === 'en-US' && /how your voice will sound/.test(sp[0].text), 'choosing a voice says a test sentence in it straight away: ' + JSON.stringify(sp));
    t.ok(await sam.evaluate(id => JSON.parse(localStorage.getItem('vvoice:' + id)).uri, users.sam.id) === 'v-us', 'it is kept under Sam\'s own account on this device');
    // ---- the speed
    await sam.$eval('#voice-speed', e => { e.value = 130; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(300);
    sp = await spoken(sam);
    t.ok(sp.length === 2 && sp[1].voice === 'v-us' && Math.abs(sp[1].rate - 1.3) < 0.001, 'the speed is applied to what is said next: ' + JSON.stringify(sp[1]));
    t.ok(/130%/.test(await sam.innerText('.tk-range output')), 'and the slider shows its value');
    await sam.click('text=Try the voice'); await wait(300);
    sp = await spoken(sam);
    t.ok(sp.length === 3 && sp[2].voice === 'v-us' && Math.abs(sp[2].rate - 1.3) < 0.001, 'Try the voice says the sentence again');
    t.ok(/Speaking now/.test(await sam.innerText('main')), 'and says that it is speaking, so a silent device is noticed');

    // ---- the rest of the app speaks in it: a Wordcross game announces a move
    const { call, asUser } = require('./helpers');
    await sam.reload(); await sam.waitForSelector('#voice-pick'); await wait(300);
    o = await opts(sam);
    t.ok(o.find(x => x.sel).v === 'v-us' && Math.round(+await sam.$eval('#voice-speed', e => e.value)) === 130, 'a fresh load still has the choice');
    const g = (await call(S, '/api/game/create', { type: 'wordcross', invited: [users.priya.id] }, asUser(users.sam))).j;
    await call(S, '/api/game/join', { id: g.id }, asUser(users.priya));
    await call(S, '/api/game/wordcross/start', { id: g.id }, asUser(users.sam));
    await S.patchDb(d => { const game = d.games.find(x => x.id === g.id); game.players[users.sam.id].rack = ['C', 'A', 'T', 'N', 'N', 'N', 'N']; game.players[users.priya.id].rack = ['S', 'O', 'N', 'N', 'N', 'N', 'N']; game.bag = Array(50).fill('E'); });
    await sam.goto(S.base + '/play/game/' + g.id); await sam.waitForSelector('.gk .wc-cell', { timeout: 10000 });
    await call(S, '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 7, col: 6, letter: 'C' }, { row: 7, col: 7, letter: 'A' }, { row: 7, col: 8, letter: 'T' }] }, asUser(users.sam));
    await call(S, '/api/game/wordcross/place', { id: g.id, tiles: [{ row: 6, col: 8, letter: 'S' }, { row: 6, col: 9, letter: 'O' }] }, asUser(users.priya)).catch(() => {});
    await call(S, '/api/game/wordcross/pass', { id: g.id }, asUser(users.sam)).catch(() => {});
    await call(S, '/api/game/wordcross/pass', { id: g.id }, asUser(users.priya)).catch(() => {});
    t.ok(await until(async () => (await spoken(sam)).some(x => /Priya Nair|Sam Okafor/.test(x.text) && x.voice === 'v-us' && Math.abs(x.rate - 1.3) < 0.001), 12000), "a move read out during a game is in Sam's voice and at his speed: " + JSON.stringify((await spoken(sam)).slice(-2)));

    // ---- another person on the same device has their own
    await sam.context().addCookies([{ name: 'vs', value: users.priya.cookie.slice(3), url: S.base }]);
    await sam.goto(S.base + '/settings/sounds'); await sam.waitForSelector('#voice-pick');
    o = await opts(sam);
    t.ok(o[0].sel && await sam.$eval('#voice-speed', e => +e.value) === 95, "signed in as Priya on the same device, she has the default voice and speed, not Sam's");
    await sam.selectOption('#voice-pick', 'v-gb'); await wait(300);
    t.ok(await sam.evaluate(id => JSON.parse(localStorage.getItem('vvoice:' + id)).uri, users.priya.id) === 'v-gb', 'her choice is kept under her own account');
    await sam.context().addCookies([{ name: 'vs', value: users.sam.cookie.slice(3), url: S.base }]);
    await sam.goto(S.base + '/settings/sounds'); await sam.waitForSelector('#voice-pick');
    o = await opts(sam);
    t.ok(o.find(x => x.sel).v === 'v-us', "and back as Sam, his voice is still his: " + o.find(x => x.sel).t);

    // ---- a voice the device no longer has falls back to Automatic, and a bad stored value does no harm
    await sam.evaluate(id => localStorage.setItem('vvoice:' + id, '{"uri":"gone","rate":"x"}'), users.sam.id);
    await sam.reload(); await sam.waitForSelector('#voice-pick');
    o = await opts(sam);
    t.ok(o[0].sel && await sam.$eval('#voice-speed', e => +e.value) === 95, 'a voice that has gone, and a speed that is not a number, quietly give the default voice at the usual speed');
    await sam.evaluate(() => { window.__spoken.length = 0; });
    await sam.click('text=Try the voice'); await wait(300);
    t.ok((await spoken(sam))[0].voice === 'google-uk-f', 'and it speaks in the default voice, Google UK English Female');
    await sam.evaluate(id => localStorage.setItem('vvoice:' + id, 'not json'), users.sam.id);
    await sam.reload(); await sam.waitForSelector('#voice-pick');
    t.ok(sam.errs.length === 0, 'no page errors' + (sam.errs.length ? ': ' + sam.errs.join(' | ') : ''));

    // ---- the Talk board uses it when the board has no voice of its own
    await sam.evaluate(id => localStorage.setItem('vvoice:' + id, '{"uri":"v-gb","rate":0.95}'), users.sam.id);
    const tb = (await call(S, '/api/talk/create', {}, asUser(users.sam))).j;
    await sam.goto(S.base + '/talk/' + tb.id); await sam.waitForSelector('.tk', { timeout: 10000 });
    await sam.evaluate(() => { document.querySelector('.tk-top button, .tk-btn')?.click(); });
    await wait(500);
    const boardVoice = await sam.$$eval('select[aria-label="Voice"] option', os => os.filter(x => x.selected).map(x => x.value));
    t.ok(boardVoice.join() === 'v-gb', "a Talk board that has no voice of its own shows the person's own voice as its choice: " + boardVoice.join());
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { if (browser) await browser.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
