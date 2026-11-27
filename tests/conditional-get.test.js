'use strict';
// A browser that already holds a file should be told "unchanged" (304, no body), not sent it again.
//  - The app page (about 160 KB compressed) was sent with no-store and no ETag, so every load, reload and deep link downloaded it in full.
//    It now carries no-cache and an ETag for each way of compressing it, and the content security policy is still on a 304.
//  - The face-tracking runtime and model (megabytes), pictures, thumbnails and visit pictures were kept for a day with nothing to check them
//    by, so a day later each was downloaded again in full. They now carry an ETag and Last-Modified.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { suite, startApp, call, makeUsers, asUser, tenantDir, ROOT, wait } = require('./helpers');

const t = suite('Conditional requests: the app page, pictures and the face-tracking files');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_BYTES = Buffer.from(PNG.split(',')[1], 'base64');

async function get(S, url, headers = {}) {
  const r = await fetch(S.base + url, { headers, redirect: 'manual' });
  return { status: r.status, headers: r.headers, body: Buffer.from(await r.arrayBuffer()) };
}

(async () => {
  const vendorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-vendor-'));
  fs.mkdirSync(path.join(vendorDir, 'mediapipe'), { recursive: true });
  const mjs = 'export const x = ' + JSON.stringify('face '.repeat(2000)) + ';\n';
  fs.writeFileSync(path.join(vendorDir, 'mediapipe', 'vision_bundle.mjs'), mjs);
  fs.writeFileSync(path.join(vendorDir, 'mediapipe', 'README.txt'), 'pinned files\n');
  fs.writeFileSync(path.join(vendorDir, 'mediapipe', 'face_landmarker.task'), crypto.randomBytes(5000));
  const S = await startApp({ accounts: true, env: { VENDOR_DIR: vendorDir } });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const as = asUser(users.sam);
    const withAuth = h => ({ ...as, ...h });

    // ================= the app page
    const page = fs.readFileSync(path.join(ROOT, 'public', 'index.html'));
    const tag = crypto.createHash('sha256').update(page).digest('base64url').slice(0, 22);
    const br = await get(S, '/', { 'accept-encoding': 'br' }), gz = await get(S, '/', { 'accept-encoding': 'gzip' }), plain = await get(S, '/', { 'accept-encoding': 'identity' });
    t.ok(br.status === 200 && br.headers.get('etag') === `"${tag}-br"` && gz.headers.get('etag') === `"${tag}-gzip"` && plain.headers.get('etag') === `"${tag}"`, 'the page\'s ETag is a fingerprint of its content (so a new deploy changes it), different for brotli, gzip and uncompressed');
    t.ok([br, gz, plain].every(r => r.headers.get('cache-control') === 'no-cache'), 'it is no-cache (check each time), not no-store (never keep)');
    t.ok(plain.body.equals(page) && plain.headers.get('content-length') === String(page.length), 'the uncompressed answer is still the page, with its length');
    let again = await get(S, '/', { 'accept-encoding': 'br', 'if-none-match': br.headers.get('etag') });
    t.ok(again.status === 304 && again.body.length === 0, `asking again with the ETag gets a 304 and no body (instead of ${br.headers.get('content-length')} bytes)`);
    t.ok(/script-src/.test(again.headers.get('content-security-policy') || '') && again.headers.get('etag') === br.headers.get('etag') && /Accept-Encoding/i.test(again.headers.get('vary') || ''), 'the 304 still carries the content security policy, the ETag and Vary');
    again = await get(S, '/', { 'accept-encoding': 'gzip', 'if-none-match': br.headers.get('etag') });
    t.ok(again.status === 200 && again.headers.get('content-encoding') === 'gzip', 'a brotli ETag does not stand for the gzip copy: the browser gets what it asked for');
    again = await get(S, '/', { 'accept-encoding': 'identity', 'if-none-match': plain.headers.get('etag') });
    t.ok(again.status === 304, 'the uncompressed copy is revalidated too');
    again = await get(S, '/play/games', { 'accept-encoding': 'br', 'if-none-match': br.headers.get('etag') });
    t.ok(again.status === 304, 'every app address (a bookmark of /play/games) shares it');
    await S.restart();
    again = await get(S, '/', { 'accept-encoding': 'br', 'if-none-match': br.headers.get('etag') });
    t.ok(again.status === 304, 'a restart of the same version keeps the ETag, so nobody downloads it again just because the server restarted');

    // ================= the face-tracking files
    const txt = await get(S, '/vendor/mediapipe/README.txt', withAuth({ 'accept-encoding': 'identity' }));
    t.ok(txt.status === 200 && !!txt.headers.get('etag') && !!txt.headers.get('last-modified') && txt.headers.get('cache-control') === 'public, max-age=86400', 'a face-tracking file has an ETag and Last-Modified, and is still kept for a day');
    again = await get(S, '/vendor/mediapipe/README.txt', withAuth({ 'if-none-match': txt.headers.get('etag') }));
    t.ok(again.status === 304 && again.body.length === 0 && again.headers.get('etag') === txt.headers.get('etag'), 'asking again with the ETag gets a 304 and no body');
    again = await get(S, '/vendor/mediapipe/README.txt', withAuth({ 'if-modified-since': new Date(Date.now() + 86_400_000).toUTCString() }));
    t.ok(again.status === 304, 'asking with only a date at least as new as the file gets a 304 too');
    again = await get(S, '/vendor/mediapipe/README.txt', withAuth({ 'if-modified-since': new Date(Date.now() - 10 * 365 * 86_400_000).toUTCString() }));
    t.ok(again.status === 200, 'a date older than the file gets the file');
    const jsGz = await get(S, '/vendor/mediapipe/vision_bundle.mjs', withAuth({ 'accept-encoding': 'gzip' })), jsPlain = await get(S, '/vendor/mediapipe/vision_bundle.mjs', withAuth({ 'accept-encoding': 'identity' }));
    t.ok(jsGz.headers.get('content-encoding') === 'gzip' && /-gz"$/.test(jsGz.headers.get('etag')) && !/-gz"$/.test(jsPlain.headers.get('etag')) && jsPlain.body.toString() === mjs, 'the gzipped copy of a script has its own ETag, different from the plain copy\'s');
    again = await get(S, '/vendor/mediapipe/vision_bundle.mjs', withAuth({ 'accept-encoding': 'gzip', 'if-none-match': jsGz.headers.get('etag') }));
    t.ok(again.status === 304 && again.body.length === 0, 'asking again for the gzipped copy gets a 304 and no body');
    again = await get(S, '/vendor/mediapipe/vision_bundle.mjs', withAuth({ 'accept-encoding': 'identity', 'if-none-match': jsGz.headers.get('etag') }));
    t.ok(again.status === 200 && again.body.toString() === mjs, 'the gzipped copy\'s ETag does not stand for the plain one');
    const model = await get(S, '/vendor/mediapipe/face_landmarker.task', withAuth({ 'accept-encoding': 'gzip' }));
    t.ok(model.status === 200 && !model.headers.get('content-encoding') && !!model.headers.get('etag') && (await get(S, '/vendor/mediapipe/face_landmarker.task', withAuth({ 'if-none-match': model.headers.get('etag') }))).status === 304, 'the model (never compressed) is revalidated too');
    fs.writeFileSync(path.join(vendorDir, 'mediapipe', 'README.txt'), 'pinned files, updated\n');
    again = await get(S, '/vendor/mediapipe/README.txt', withAuth({ 'if-none-match': txt.headers.get('etag') }));
    t.ok(again.status === 200 && again.body.toString() === 'pinned files, updated\n' && again.headers.get('etag') !== txt.headers.get('etag'), 'when a file changes the old ETag no longer matches, and the new file is sent');
    t.ok((await get(S, '/vendor/mediapipe/nothing.txt', as)).status === 404 && (await get(S, '/vendor/..%2f..%2fserver.js', as)).status === 404, 'a missing file and a path out of the folder are still refused');

    // ================= pictures
    const pics = path.join(tenantDir(S.DATA), 'pictures');
    fs.mkdirSync(pics, { recursive: true });
    fs.writeFileSync(path.join(pics, 'ward.png'), PNG_BYTES);
    const pic = await get(S, '/pictures/ward.png', as);
    t.ok(pic.status === 200 && pic.body.equals(PNG_BYTES) && !!pic.headers.get('etag') && !!pic.headers.get('last-modified') && pic.headers.get('content-length') === String(PNG_BYTES.length), 'a gallery picture has an ETag and Last-Modified');
    again = await get(S, '/pictures/ward.png', withAuth({ 'if-none-match': pic.headers.get('etag') }));
    t.ok(again.status === 304 && again.body.length === 0, 'asking again gets a 304 and no body');
    fs.writeFileSync(path.join(pics, 'ward.png'), Buffer.concat([PNG_BYTES, Buffer.from('x')]));
    again = await get(S, '/pictures/ward.png', withAuth({ 'if-none-match': pic.headers.get('etag') }));
    t.ok(again.status === 200 && again.body.length === PNG_BYTES.length + 1, 'a changed picture is sent in full');
    t.ok((await get(S, '/pictures/ward.png')).status !== 200, 'and a picture still needs a signed-in person');

    // ================= visit pictures
    const slot = (await call(S, '/api/week', undefined, as)).j.days.flatMap(d => d.slots.filter(s => !s.past && !s.block).map(s => ({ date: d.date, start: s.start })))[0];
    const booked = await call(S, '/api/book', { name: 'Sam Okafor', partySize: 1, date: slot.date, start: slot.start, photo: PNG }, as);
    await wait(200);
    const dbFile = require('./helpers').readTenantDb(S.DATA), photoName = (dbFile.bookings.find(b => b.photos && b.photos.length) || { photos: [] }).photos[0];
    t.ok(booked.ok && !!photoName, 'a booking with a picture is made');
    const vp = await get(S, '/booking-photos/' + photoName, as);
    t.ok(vp.status === 200 && vp.body.equals(PNG_BYTES) && !!vp.headers.get('etag'), 'a visit picture has an ETag');
    t.ok((await get(S, '/booking-photos/' + photoName, withAuth({ 'if-none-match': vp.headers.get('etag') }))).status === 304, 'and asking again gets a 304');

    // ================= thumbnails (made by sharp, which is optional: skipped where it is not installed)
    const hasSharp = (await call(S, '/api/pictures', undefined, as)).j.thumbs === true;
    if (!hasSharp) t.ok(true, 'thumbnails skipped: sharp is not installed here, so none are made (run this test where it is)');
    else {
      fs.writeFileSync(path.join(pics, 'ward.png'), PNG_BYTES);
      const th = await get(S, '/thumbs/ward.png', as);
      t.ok(th.status === 200 && th.headers.get('content-type') === 'image/jpeg' && !!th.headers.get('etag'), 'a gallery thumbnail has an ETag');
      t.ok((await get(S, '/thumbs/ward.png', withAuth({ 'if-none-match': th.headers.get('etag') }))).status === 304, 'and asking again gets a 304');
      const bt = await get(S, '/booking-thumbs/' + photoName, as);
      t.ok(bt.status === 200 && !!bt.headers.get('etag') && (await get(S, '/booking-thumbs/' + photoName, withAuth({ 'if-none-match': bt.headers.get('etag') }))).status === 304, 'a visit picture thumbnail has an ETag and gets a 304 too');
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); fs.rmSync(vendorDir, { recursive: true, force: true }); }
  process.exit(t.done() ? 1 : 0);
})();
