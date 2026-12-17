'use strict';
// The person's photo and the website icon are served from their own address (/config-image/<kind>), not sent inside the board's settings. The settings
// go out with every refresh of every open page, and a photo can be over a megabyte of text that hardly compresses, so a 300 KB photo used to add
// 300 KB to a minute's refresh of every open tab. The picture's address carries a fingerprint (?v=), so a browser keeps it for a year and asks again
// only when it changes. The sign-in screen shows the photo before anyone has signed in, so the address needs no sign-in. Emails still carry the photo.
const crypto = require('crypto');
const { suite, startApp, call, makeUsers, asUser, wait, approveBoard } = require('./helpers');

const t = suite('Person photo and website icon are served from their own address');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const bytesOf = d => Buffer.from(d.split(',')[1], 'base64');
const URL_RE = kind => new RegExp('^(?:/b/[a-z0-9]+)?/config-image/' + kind + '\\?v=[0-9a-f]{16}$');

async function get(S, url, headers = {}) {
  const r = await fetch(S.base + url, { headers, redirect: 'manual' });
  return { status: r.status, headers: r.headers, body: Buffer.from(await r.arrayBuffer()) };
}

(async () => {
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', ALLOW_NEW_BOARDS: '1' } });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const as = asUser(users.sam), adm = { ...S.adminHeaders, cookie: users.sam.cookie };
    const setConfig = config => call(S, '/api/admin/config', { config }, adm);
    const week = async () => (await call(S, '/api/week', undefined, as));
    const home = (await call(S, '/api/auth/me', undefined, as)).j.slug;   // the original ward's own board address: its sign-in screen, now that the site's root shows a plain one (see tenancy-signin.test.js)
    const me = async () => (await call(S, `/b/${home}/api/auth/me`)).j;

    // ---------- nothing set yet
    let w = await week();
    t.ok(w.j.config.personPhotoUrl === '' && w.j.config.faviconUrl === '', 'with no photo or icon set, the settings say so with empty strings');
    t.ok((await me()).personPhotoUrl === '', 'and so does the sign-in screen\'s information');
    t.ok((await get(S, '/config-image/person')).status === 404 && (await get(S, '/config-image/favicon')).status === 404, 'and there is nothing to fetch at either address (404)');

    // ---------- set both: the settings carry an address, never the picture
    let r = await setConfig({ personPhotoUrl: PNG, faviconUrl: GIF });
    t.ok(r.ok && URL_RE('person').test(r.j.config.personPhotoUrl) && URL_RE('favicon').test(r.j.config.faviconUrl), 'saving a photo and an icon answers with an address for each: ' + JSON.stringify([r.j.config.personPhotoUrl, r.j.config.faviconUrl]));
    w = await week();
    const photoUrl = w.j.config.personPhotoUrl, iconUrl = w.j.config.faviconUrl;
    t.ok(URL_RE('person').test(photoUrl) && URL_RE('favicon').test(iconUrl) && !JSON.stringify(w.j).includes('data:image'), 'the weekly settings carry the addresses and no picture data at all');
    const m1 = await me();
    t.ok(m1.personPhotoUrl === photoUrl && !JSON.stringify(m1).includes('data:image'), 'the sign-in screen\'s information carries the same address');

    // ---------- fetching the picture (signed out: the sign-in screen needs it)
    let img = await get(S, photoUrl);
    t.ok(img.status === 200 && img.headers.get('content-type') === 'image/png' && img.body.equals(bytesOf(PNG)), 'the photo address returns the photo, as a PNG, with nobody signed in');
    t.ok(/immutable/.test(img.headers.get('cache-control') || '') && /max-age=31536000/.test(img.headers.get('cache-control') || '') && !!img.headers.get('etag'), 'at the address the settings gave, it may be kept for a year (the address changes when the picture does) and has an ETag');
    const icon = await get(S, iconUrl);
    t.ok(icon.status === 200 && icon.headers.get('content-type') === 'image/gif' && icon.body.equals(bytesOf(GIF)), 'the icon address returns the icon, as a GIF');
    const bare = await get(S, '/config-image/person'), stale = await get(S, '/config-image/person?v=0000000000000000');
    t.ok(bare.status === 200 && bare.body.equals(bytesOf(PNG)) && bare.headers.get('cache-control') === 'no-cache', 'with no fingerprint it still answers, but must be checked each time');
    t.ok(stale.status === 200 && stale.body.equals(bytesOf(PNG)) && stale.headers.get('cache-control') === 'no-cache', 'with an out of date fingerprint it answers with the current picture, and is checked each time');

    // ---------- the browser asks again: a 304 costs no picture
    const etag = img.headers.get('etag');
    let again = await get(S, photoUrl, { 'if-none-match': etag });
    t.ok(again.status === 304 && again.body.length === 0, 'asking again with the ETag gets a 304 and no body');
    again = await get(S, photoUrl, { 'if-none-match': 'W/' + etag });
    t.ok(again.status === 304, 'a weak form of the same ETag matches too, as the HTTP rules say');
    again = await get(S, photoUrl, { 'if-none-match': '"something-else"' });
    t.ok(again.status === 200 && again.body.equals(bytesOf(PNG)), 'a different ETag gets the picture');

    // ---------- the form sends back what it was given; that must not change or clear the picture
    r = await setConfig({ title: 'Ward visits', personPhotoUrl: photoUrl, faviconUrl: iconUrl });
    t.ok(r.ok && r.j.config.personPhotoUrl === photoUrl && r.j.config.faviconUrl === iconUrl, 'saving the details form with the addresses it was given keeps both pictures as they were');
    t.ok((await get(S, photoUrl)).body.equals(bytesOf(PNG)), 'and the photo is still the photo');

    // ---------- a big photo does not make the weekly refresh big (the point of all this)
    const BIG = 'data:image/jpeg;base64,' + crypto.randomBytes(225_000).toString('base64');
    r = await setConfig({ personPhotoUrl: BIG });
    const bigUrl = r.j.config.personPhotoUrl;
    t.ok(r.ok && bigUrl !== photoUrl && URL_RE('person').test(bigUrl), 'a new photo gets a new address (the fingerprint changed)');
    const raw = await fetch(S.base + '/api/week', { headers: as }), text = await raw.text();
    t.ok(text.length < 20_000, `with a 300 KB photo set, the weekly answer is ${(text.length / 1024).toFixed(1)} KB, not 300 KB more`);
    const big = await get(S, bigUrl);
    t.ok(big.status === 200 && big.body.length === 225_000 && big.headers.get('content-type') === 'image/jpeg' && big.body.equals(bytesOf(BIG)), 'and the whole photo is there at its own address');
    const old = await get(S, photoUrl);
    t.ok(old.status === 200 && old.body.equals(bytesOf(BIG)) && old.headers.get('cache-control') === 'no-cache', 'the old address now gives the new photo, checked each time, never the old one kept for a year');
    t.ok((await get(S, bigUrl, { 'if-none-match': big.headers.get('etag') })).status === 304 && big.headers.get('etag') !== etag, 'the new photo has its own ETag');

    // ---------- bad input is still refused, and changes nothing
    for (const [label, v] of [['a web page as data', 'data:text/html;base64,PGgxPmhpPC9oMT4='], ['an address on another site', 'https://evil.example/x.png'], ['a script address', 'javascript:alert(1)'], ['an address that only looks like ours', '/config-image/person?v=zzzz']]) {
      r = await setConfig({ personPhotoUrl: v });
      t.ok(r.status === 400, `refused: ${label}`);
    }
    t.ok((await get(S, bigUrl)).body.equals(bytesOf(BIG)), 'and the photo is unchanged after those');

    // ---------- the photo still goes in emails (they are built from the stored picture, not from the address)
    r = await setConfig({ personPhotoUrl: PNG });
    const week7 = (await week()).j.days.flatMap(d => d.slots.filter(s => !s.past && !s.block).map(s => ({ date: d.date, start: s.start })));
    const before = S.mail.mails.length;
    r = await call(S, '/api/book', { name: 'Sam Okafor', partySize: 1, date: week7[0].date, start: week7[0].start }, as);
    await wait(500);
    const withPhoto = S.mail.mails.slice(before).find(m => (m.attachments || []).some(a => a.content_id === 'person'));
    t.ok(r.ok && withPhoto && withPhoto.attachments.find(a => a.content_id === 'person').content === PNG.split(',')[1], 'the booking email still carries the photo as its inline picture');

    // ---------- removing them
    r = await setConfig({ personPhotoUrl: '', faviconUrl: '' });
    t.ok(r.ok && r.j.config.personPhotoUrl === '' && r.j.config.faviconUrl === '' && (await get(S, photoUrl)).status === 404 && (await get(S, iconUrl)).status === 404, 'clearing the photo and icon empties the addresses, and nothing is left to fetch');

    // ---------- boards: each has its own, under its own address
    const makeBoard = async (email, name, boardName) => {
      const m = await call(S, '/api/platform/boards/create', { email, name, boardName, password: 'board-owner-pw-1' });
      await wait(150);
      const v = await call(S, `/b/${m.j.slug}/api/auth/verify`, { email, code: S.mail.code() });
      await approveBoard(S, m.j.slug);
      return { slug: m.j.slug, cookie: v.cookie, ok: m.ok && v.ok };
    };
    const A = await makeBoard('owen@example.com', 'Owen Reid', 'Ward Nine'), B = await makeBoard('bob@example.com', 'Bob Hale', 'Ward Ten');
    t.ok(A.ok && B.ok, 'two boards are made');
    const setOn = (b, config) => call(S, `/b/${b.slug}/api/admin/config`, { config }, { cookie: b.cookie });
    r = await setOn(A, { personPhotoUrl: PNG });
    const aUrl = r.j.config.personPhotoUrl;
    t.ok(r.ok && aUrl.startsWith(`/b/${A.slug}/config-image/person?v=`), 'a board\'s photo address is under its own board address: ' + aUrl);
    t.ok((await get(S, aUrl)).body.equals(bytesOf(PNG)), 'and returns that board\'s photo, signed out');
    const bsWay = await get(S, `/b/${B.slug}/config-image/person?v=${aUrl.split('v=')[1]}`);
    t.ok(bsWay.status === 404, 'board B has no photo, so A\'s fingerprint at B\'s address gets nothing (404), not A\'s photo');
    r = await setOn(B, { personPhotoUrl: GIF });
    t.ok((await get(S, r.j.config.personPhotoUrl)).body.equals(bytesOf(GIF)) && (await get(S, aUrl)).body.equals(bytesOf(PNG)), 'once B sets its own, each address gives its own board\'s photo');
    t.ok((await get(S, '/config-image/person')).status === 404, 'and the original ward, which has none, still has nothing at the root address');
    const authA = await call(S, `/b/${A.slug}/api/auth/me`);
    t.ok(authA.j.personPhotoUrl === aUrl, 'board A\'s sign-in screen is told A\'s address');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
