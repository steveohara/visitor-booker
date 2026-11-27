'use strict';
// The Google Maps link for the ward (Board details -> Location / ward), on the server: what is accepted, what is turned away, who may set it,
// that visitors can read it, and that it survives a restart.
const { suite, startApp, call, readTenantDb } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };

(async () => {
  const t = suite('Map link API');
  const S = await startApp();
  try {
    const check = text => call(S, '/api/admin/map-link', { text }, ADMIN);
    const accepted = async (text, label, expectHref) => {
      const r = await check(text);
      t.ok(r.ok && typeof r.j.url === 'string' && r.j.url.startsWith('https://') && (!expectHref || expectHref.test(r.j.url)), `accepted: ${label} -> ${r.j.url || r.j.error}`);
      return r.j.url;
    };
    const refused = async (text, label) => {
      const r = await check(text);
      t.ok(r.status === 400 && /Google Maps link/.test(r.j.error || '') && !r.j.url, `refused: ${label}`);
    };

    // ---------- links people really copy
    await accepted('https://maps.app.goo.gl/AbC123xyz', 'a Share link from the phone app', /^https:\/\/maps\.app\.goo\.gl\/AbC123xyz$/);
    await accepted('https://www.google.com/maps/place/Evelina+London+Children%27s+Hospital/@51.4986,-0.1189,17z/data=!3m1!4b1', 'a link from the address bar', /^https:\/\/www\.google\.com\/maps\/place\//);
    await accepted('https://www.google.co.uk/maps/place/St+Thomas%27+Hospital/@51.4988,-0.1183,17z', 'a UK address bar link', /google\.co\.uk\/maps\/place/);
    await accepted('https://maps.google.com/?q=51.4988,-0.1183', 'the older maps.google.com form');
    await accepted('https://goo.gl/maps/AbCdEf', 'the older goo.gl/maps short link');
    await accepted('http://maps.app.goo.gl/AbC123xyz', 'http is upgraded', /^https:\/\//);
    await accepted('  https://maps.app.goo.gl/AbC123xyz  ', 'spaces round it are ignored', /^https:\/\/maps\.app\.goo\.gl\/AbC123xyz$/);
    await accepted('Evelina Ward 3\nhttps://maps.app.goo.gl/AbC123xyz', 'a link with the place name before it (some phones add it)', /^https:\/\/maps\.app\.goo\.gl\/AbC123xyz$/);
    const withHash = await accepted('https://www.google.com/maps/place/Ward#section', 'a fragment is dropped');
    t.ok(!/#/.test(withHash), 'so the saved link has no #');
    const coords = await accepted('51.4988, -0.1183', 'a latitude and longitude', /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=51\.4988%2C-0\.1183$/);
    t.ok(!!coords, 'and it becomes a Google Maps address');
    await accepted('-33.86,151.21', 'southern and eastern coordinates');

    // ---------- things that must never become a Map button
    await refused('https://evil.example/maps/place/x', 'another website');
    await refused('https://www.google.com.evil.example/maps/place/x', 'a look-alike host that only starts with Google');
    await refused('https://evilgoogle.com/maps/x', 'a look-alike host that ends in google.com');
    await refused('https://google.com@evil.example/maps/x', 'a web address with a name in front of the real host');
    await refused('https://user:pw@www.google.com/maps/x', 'a link with a name and password in it');
    await refused('https://www.google.com:8443/maps/x', 'a link with a port');
    await refused('https://www.google.com/search?q=ward', 'a Google page that is not a map');
    await refused('https://www.google.com/mapsx/place', 'a Google path that only starts with the letters "maps"');
    await refused('https://goo.gl/abcdef', 'a goo.gl short link that is not a maps one');
    await refused('https://maps.app.goo.gl/', 'a maps.app.goo.gl address with nothing after it');
    await refused('javascript:alert(1)', 'a script address');
    await refused('data:text/html,<script>alert(1)</script>', 'a data address');
    await refused('ftp://maps.google.com/x', 'another kind of address');
    await refused('hello', 'plain words');
    await refused('91, 10', 'a latitude past 90');
    await refused('10, 181', 'a longitude past 180');
    await refused('https://www.google.com/maps/' + 'a'.repeat(900), 'a link that is far too long');
    let r = await check('');
    t.ok(r.status === 400 && /first/.test(r.j.error), 'an empty box asks for a link rather than saying it is wrong: ' + r.j.error);
    r = await call(S, '/api/admin/map-link', {}, ADMIN);
    t.ok(r.status === 400, 'no text at all is turned away too');

    // ---------- who may do it
    r = await call(S, '/api/admin/map-link', { text: 'https://maps.app.goo.gl/AbC123xyz' });
    t.ok(r.status === 403, 'checking a link needs the admin password: ' + r.status);
    r = await call(S, '/api/admin/map-link', { text: 'https://maps.app.goo.gl/AbC123xyz' }, { 'x-admin': 'wrong' });
    t.ok(r.status === 403, 'and a wrong one is refused');
    r = await call(S, '/api/admin/config', { config: { mapUrl: 'https://maps.app.goo.gl/AbC123xyz' } }, { 'x-key': 'v'.repeat(20) });
    t.ok(r.status === 403, 'a visitor cannot set the map link by saving the settings');

    // ---------- saving it
    let wk = await call(S, '/api/week', undefined, { 'x-key': 'v'.repeat(20) });
    t.ok(wk.j.config.mapUrl === '', 'a new site has no map link, and says so with an empty one, not a missing one');
    r = await call(S, '/api/admin/config', { config: { location: 'Evelina ward 3', mapUrl: 'Ward 3\nhttp://maps.app.goo.gl/AbC123xyz' } }, ADMIN);
    t.ok(r.ok && r.j.config.mapUrl === 'https://maps.app.goo.gl/AbC123xyz' && r.j.config.location === 'Evelina ward 3', 'saving cleans the link the same way: ' + JSON.stringify(r.j.config.mapUrl));
    wk = await call(S, '/api/week', undefined, { 'x-key': 'v'.repeat(20) });
    t.ok(wk.j.config.mapUrl === 'https://maps.app.goo.gl/AbC123xyz', 'an ordinary visitor gets the link with the rest of the page settings');

    r = await call(S, '/api/admin/config', { config: { mapUrl: 'https://evil.example/maps/x', location: 'Changed too' } }, ADMIN);
    t.ok(r.status === 400, 'a link that is not Google Maps stops the whole save');
    wk = await call(S, '/api/week', undefined, { 'x-key': 'v'.repeat(20) });
    t.ok(wk.j.config.mapUrl === 'https://maps.app.goo.gl/AbC123xyz' && wk.j.config.location === 'Evelina ward 3', 'and nothing else in that save was applied, so the old link and place stay');

    r = await call(S, '/api/admin/config', { config: { title: 'A new title' } }, ADMIN);
    t.ok(r.ok && r.j.config.mapUrl === 'https://maps.app.goo.gl/AbC123xyz', 'a save that does not mention the link leaves it alone');

    // ---------- restart: it is kept
    await S.restart();
    wk = await call(S, '/api/week', undefined, { 'x-key': 'v'.repeat(20) });
    t.ok(wk.j.config.mapUrl === 'https://maps.app.goo.gl/AbC123xyz', 'the link is still there after a restart');
    t.ok(readTenantDb(S.DATA).config.mapUrl === 'https://maps.app.goo.gl/AbC123xyz', 'and it is in the board\'s own data file');

    // ---------- removing it
    r = await call(S, '/api/admin/config', { config: { mapUrl: '' } }, ADMIN);
    t.ok(r.ok && r.j.config.mapUrl === '', 'saving an empty link removes it');
    wk = await call(S, '/api/week', undefined, { 'x-key': 'v'.repeat(20) });
    t.ok(wk.j.config.mapUrl === '', 'and visitors no longer get one');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
