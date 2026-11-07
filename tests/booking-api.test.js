'use strict';
// The booking schedule on the server: browsing past weeks (read-only), that a past slot still cannot be booked,
// and that a picture can be added to (and removed from) a visit in the past.
const { suite, startApp, call } = require('./helpers');

(async () => {
  const t = suite('Booking API');
  const S = await startApp();
  try {
    const key = 'a'.repeat(20);
    const asVisitor = { 'x-key': key };
    const get = url => call(S, url, undefined, asVisitor);
    const post = (url, body) => call(S, url, body, asVisitor);

    // ---------- browsing past weeks is allowed, read-only
    const home = (await get('/api/week')).j;
    const today = home.today;
    const r = await get('/api/week?from=2000-01-03&days=7'); // a Monday, long before today
    t.ok(r.ok, 'a visitor (not just the admin) can ask for a week before today');
    t.ok(r.j.from === '2000-01-03', 'the week returned starts on the date asked for, not clamped to today');
    t.ok(r.j.days.every(d => d.slots.every(s => s.past === true)), 'every slot in that week is marked past');

    // an invalid date still falls back to today, same as before
    const bad = await get('/api/week?from=not-a-date');
    t.ok(bad.j.from === today, 'a nonsense "from" still falls back to today');

    // ---------- booking a slot in the past is still refused
    const pastBook = await post('/api/book', { name: 'Jo', date: '2000-01-03', start: '10:00' });
    t.ok(pastBook.j.created.length === 0 && pastBook.j.skipped[0].reason === 'in the past', 'a slot in the past cannot be booked: ' + JSON.stringify(pastBook.j));

    // ---------- a picture can be added to, and removed from, a visit that has already happened
    await S.patchDb(d => {
      d.bookings.push({ id: 'pastvisit1', key, name: 'Jo', partySize: 1, date: '2000-01-03', start: '10:00', createdAt: new Date().toISOString(), photos: [] });
    });
    const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUAAScy0lUAAAAASUVORK5CYII=';
    let pr = await post('/api/photo/add', { id: 'pastvisit1', photo: png1x1 });
    t.ok(pr.ok && pr.j.photos.length === 1, 'a picture can be added to a booking in the past: ' + JSON.stringify(pr.j));
    const mine = (await get('/api/mine')).j.bookings.find(b => b.id === 'pastvisit1');
    t.ok(mine && mine.past === true && mine.photos.length === 1, 'the past visit shows the picture in "my visits"');
    pr = await post('/api/photo/remove', { id: 'pastvisit1', file: mine.photos[0] });
    t.ok(pr.ok && pr.j.photos.length === 0, 'and it can be removed again');

    // someone else's key cannot add a picture to that visit
    const stranger = await call(S, '/api/photo/add', { id: 'pastvisit1', photo: png1x1 }, { 'x-key': 'b'.repeat(20) });
    t.ok(stranger.status === 404, 'a different visitor key cannot add a picture to someone else\'s visit');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
