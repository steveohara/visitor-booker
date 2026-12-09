'use strict';
// The board's theme on the server (Admin → Board → Theme): one of four colour schemes, and an optional background picture with a transparency.
// What is accepted and refused, who may set it, that everyone (signed out too, for the sign-in screen) is told it, that the picture is served from
// its own address and not sent inside the settings, that boards keep their own, and that it survives a restart.
const { suite, startApp, call, makeUsers, asUser, readTenantDb, wait } = require('./helpers');

const t = suite('Theme API');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const bytesOf = d => Buffer.from(d.split(',')[1], 'base64');
const URL_RE = /^(?:\/b\/[a-z0-9]+)?\/config-image\/background\?v=[0-9a-f]{16}$/;

async function get(S, url, headers = {}) {
  const r = await fetch(S.base + url, { headers, redirect: 'manual' });
  return { status: r.status, headers: r.headers, body: Buffer.from(await r.arrayBuffer()) };
}

(async () => {
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', ALLOW_NEW_BOARDS: '1' } });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', vic: 'Vic Visitor' });
    const adm = { ...S.adminHeaders, cookie: users.sam.cookie }, vis = asUser(users.vic);
    const setConfig = config => call(S, '/api/admin/config', { config }, adm);
    const week = async () => (await call(S, '/api/week', undefined, vis)).j.config;
    const me = async () => (await call(S, '/api/auth/me')).j;

    // ---------- a new board has the original look and no picture
    let c = await week();
    t.ok(c.theme === 'blue' && c.backgroundUrl === '' && c.backgroundTransparency === 40, 'a new board is blue, with no picture and a transparency of 40: ' + JSON.stringify([c.theme, c.backgroundUrl, c.backgroundTransparency]));
    let m = await me();
    t.ok(m.theme === 'blue' && m.backgroundUrl === '' && m.backgroundTransparency === 40, 'the sign-in screen is told the same, with nobody signed in');
    t.ok((await get(S, '/config-image/background')).status === 404, 'and there is no background picture to fetch (404)');

    // ---------- the four colour schemes
    for (const id of ['violet', 'green', 'rose', 'blue']) {
      const r = await setConfig({ theme: id });
      t.ok(r.ok && r.j.config.theme === id && (await week()).theme === id && (await me()).theme === id, `choosing ${id} is saved, and visitors and the sign-in screen are told`);
    }
    await setConfig({ theme: 'rose' });
    for (const [label, v] of [['a colour that is not on offer', 'orange'], ['a made-up word', 'x'], ['nothing', ''], ['a number', 3], ['a script', '<script>']]) {
      const r = await setConfig({ theme: v, title: 'Changed too' });
      t.ok(r.status === 400, `refused: ${label}`);
    }
    c = await week();
    t.ok(c.theme === 'rose' && c.title !== 'Changed too', 'and those refusals changed nothing, not even the other things in the same save');
    t.ok((await setConfig({ title: 'Ward visits' })).j.config.theme === 'rose', 'a save that does not mention the theme leaves it alone');

    // ---------- the background picture: the settings carry an address, never the picture
    let r = await setConfig({ backgroundUrl: PNG });
    t.ok(r.ok && URL_RE.test(r.j.config.backgroundUrl), 'saving a picture answers with an address for it: ' + r.j.config.backgroundUrl);
    c = await week();
    const url = c.backgroundUrl;
    t.ok(URL_RE.test(url) && !JSON.stringify(c).includes('data:image'), 'the settings carry the address and no picture data');
    m = await me();
    t.ok(m.backgroundUrl === url && !JSON.stringify(m).includes('data:image'), 'the sign-in screen is told the same address');
    let img = await get(S, url);
    t.ok(img.status === 200 && img.headers.get('content-type') === 'image/png' && img.body.equals(bytesOf(PNG)), 'the address returns the picture, as a PNG, with nobody signed in');
    t.ok(/immutable/.test(img.headers.get('cache-control') || '') && !!img.headers.get('etag'), 'it may be kept for a year (the address changes with the picture) and has an ETag');
    t.ok((await get(S, url, { 'if-none-match': img.headers.get('etag') })).status === 304, 'asking again with the ETag costs no picture (304)');

    // the form hands back the address it was given: that must keep the picture
    r = await setConfig({ backgroundUrl: url, theme: 'green' });
    t.ok(r.ok && r.j.config.backgroundUrl === url && r.j.config.theme === 'green' && (await get(S, url)).body.equals(bytesOf(PNG)), 'saving with the address the page was given keeps the picture');

    // a different picture gets a different address
    r = await setConfig({ backgroundUrl: JPG });
    t.ok(r.ok && URL_RE.test(r.j.config.backgroundUrl) && r.j.config.backgroundUrl !== url, 'a new picture gets a new address');
    t.ok((await get(S, r.j.config.backgroundUrl)).headers.get('content-type') === 'image/jpeg', 'and is served as what it is');

    // ---------- transparency
    for (const [sent, kept, label] of [[0, 0, 'none'], [55, 55, 'a middle value'], [90, 90, 'the most'], [150, 90, 'more than the most is held at the most'], [-5, 0, 'below none is held at none'], [37.6, 38, 'a fraction is rounded'], ['25', 25, 'a number sent as text']]) {
      r = await setConfig({ backgroundTransparency: sent });
      t.ok(r.ok && r.j.config.backgroundTransparency === kept && (await week()).backgroundTransparency === kept, `transparency: ${label} (${JSON.stringify(sent)} gives ${kept})`);
    }
    r = await setConfig({ backgroundTransparency: 'lots', theme: 'violet' });
    t.ok(r.status === 400 && (await week()).theme === 'green' && (await week()).backgroundTransparency === 25, 'a transparency that is not a number is refused, and the rest of that save is not applied');
    t.ok((await me()).backgroundTransparency === 25, 'the sign-in screen is told it too');

    // ---------- pictures that are not accepted, and what happens to the rest of the save
    const good = (await week()).backgroundUrl;
    for (const [label, v] of [['a web page as data', 'data:text/html;base64,PGgxPmhpPC9oMT4='], ['an address on another site', 'https://evil.example/x.png'], ['a script address', 'javascript:alert(1)'],
      ['an address that only looks like ours', '/config-image/background?v=zzzz'], ['the photo\'s address (not the background\'s)', '/config-image/other?v=0123456789abcdef'],
      ['a picture over the size limit', 'data:image/jpeg;base64,' + 'A'.repeat(1_400_001)]]) {
      r = await setConfig({ backgroundUrl: v, theme: 'rose' });
      t.ok(r.status === 400, `refused: ${label}`);
    }
    c = await week();
    t.ok(c.backgroundUrl === good && c.theme === 'green' && (await get(S, good)).body.equals(bytesOf(JPG)), 'and the picture and the colour scheme are as they were');
    const nearLimit = 'data:image/jpeg;base64,' + 'A'.repeat(1_399_000);
    r = await setConfig({ backgroundUrl: nearLimit });
    t.ok(r.ok && URL_RE.test(r.j.config.backgroundUrl), 'a picture just under the limit is accepted');

    // ---------- a big picture does not make the once-a-minute refresh big
    const raw = await fetch(S.base + '/api/week', { headers: vis }), text = await raw.text();
    t.ok(text.length < 20_000, `with a 1 MB picture set, the weekly answer is ${(text.length / 1024).toFixed(1)} KB`);
    await setConfig({ backgroundUrl: JPG });

    // ---------- who may do it, and who may see it
    r = await call(S, '/api/admin/config', { config: { theme: 'rose', backgroundUrl: PNG, backgroundTransparency: 10 } }, vis);
    t.ok(r.status === 403, 'a visitor cannot change the theme: ' + r.status);
    r = await call(S, '/api/admin/config', { config: { theme: 'rose' } });
    t.ok(r.status === 401 || r.status === 403, 'nor can someone signed out: ' + r.status);
    c = await week();
    t.ok(c.theme === 'green' && URL_RE.test(c.backgroundUrl), 'a visitor gets the theme the admin chose, with the settings');

    // ---------- it is kept through a restart, and is in the board's own file
    await S.restart();
    const again = await call(S, '/api/week', undefined, vis);
    t.ok(again.j.config.theme === 'green' && again.j.config.backgroundTransparency === 25 && URL_RE.test(again.j.config.backgroundUrl), 'the theme is still there after a restart');
    const stored = readTenantDb(S.DATA).config;
    t.ok(stored.theme === 'green' && stored.backgroundTransparency === 25 && stored.backgroundUrl === JPG, 'and it is in the board\'s own data file');

    // ---------- removing the picture
    r = await setConfig({ backgroundUrl: '' });
    t.ok(r.ok && r.j.config.backgroundUrl === '' && r.j.config.theme === 'green' && r.j.config.backgroundTransparency === 25, 'saving an empty picture removes it and keeps the colours and the transparency');
    t.ok((await get(S, url)).status === 404 && (await me()).backgroundUrl === '', 'nothing is left to fetch, and the sign-in screen is told there is none');
    t.ok(readTenantDb(S.DATA).config.backgroundUrl === '', 'and it is gone from the data file');

    // ---------- boards each keep their own
    const makeBoard = async (email, name, boardName) => {
      const b = await call(S, '/api/platform/boards/create', { email, name, boardName, password: 'board-owner-pw-1' });
      await wait(150);
      const v = await call(S, `/b/${b.j.slug}/api/auth/verify`, { email, code: S.mail.code() });
      return { slug: b.j.slug, cookie: v.cookie, ok: b.ok && v.ok };
    };
    const A = await makeBoard('owen@example.com', 'Owen Reid', 'Ward Nine'), B = await makeBoard('bob@example.com', 'Bob Hale', 'Ward Ten');
    t.ok(A.ok && B.ok, 'two more boards are made');
    t.ok((await call(S, `/b/${A.slug}/api/auth/me`)).j.theme === 'blue', 'a new board starts blue');
    r = await call(S, `/b/${A.slug}/api/admin/config`, { config: { theme: 'violet', backgroundUrl: PNG, backgroundTransparency: 70 } }, { cookie: A.cookie });
    const aUrl = r.j.config.backgroundUrl;
    t.ok(r.ok && r.j.config.theme === 'violet' && aUrl.startsWith(`/b/${A.slug}/config-image/background?v=`), 'a board\'s picture has an address under its own board address: ' + aUrl);
    t.ok((await get(S, aUrl)).body.equals(bytesOf(PNG)), 'and returns that board\'s picture, signed out');
    const bMe = (await call(S, `/b/${B.slug}/api/auth/me`)).j;
    t.ok(bMe.theme === 'blue' && bMe.backgroundUrl === '' && (await get(S, `/b/${B.slug}/config-image/background?v=${aUrl.split('v=')[1]}`)).status === 404, 'another board is not changed, and A\'s fingerprint at B\'s address gets nothing');
    t.ok((await me()).theme === 'green', 'nor is the original ward');
    r = await call(S, `/b/${B.slug}/api/admin/config`, { config: { theme: 'rose' } }, { cookie: A.cookie });
    t.ok(r.status === 401 || r.status === 403 || r.status === 404, 'and an owner of one board cannot set another board\'s theme: ' + r.status);
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
