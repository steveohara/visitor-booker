'use strict';
// /api/week sorts the bookings of the days asked for in one pass, instead of looking through every booking ever made for each slot of each day
// (which took longer with every year of visits, and every open page asks once a minute). This checks the answer is exactly what it should be, worked
// out here from the raw data a different way: every slot of every day, every booking in its own slot in the order they were made, bookings at
// times the opening hours no longer include still shown, and bookings on other days never leaking in. (Speed is not asserted here: a timing check
// that cannot fail is no guard. The saving is measured, not tested: see the performance notes.)
const crypto = require('crypto');
const { suite, startApp, call, makeUsers, asUser, readTenantDb } = require('./helpers');

const t = suite('Weekly view: each booking in its own slot, from one pass');
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const weekday = d => new Date(d + 'T00:00:00Z').getUTCDay();
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const fromMin = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

(async () => {
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com' } });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', tom: 'Tom Becker' });
    const tomKey = readTenantDb(S.DATA).users.find(u => u.id === users.tom.id).key;
    const today = new Date().toISOString().slice(0, 10);
    const STARTS = ['10:00', '11:00', '14:00', '15:00', '16:00', '17:00', '03:17', '23:45'];   // the last two are in no opening hours: they must still be shown
    await S.patchDb(d => {
      d.bookings = [];
      for (let i = 0; i < 4000; i++) {
        d.bookings.push({ id: 'b' + i, seriesId: 's' + i, key: i % 7 === 0 ? tomKey : crypto.randomBytes(18).toString('base64url'), name: 'Visitor ' + i, contact: '07700900123', email: '', smsPhone: null,
          partySize: 1 + (i % 3), note: 'note ' + i, date: addDays(today, (i * 37) % 800 - 400), start: STARTS[(i * 5) % STARTS.length], createdAt: new Date(1700000000000 + i * 1000).toISOString() });
      }
    });
    const db = readTenantDb(S.DATA);
    t.ok(db.bookings.length === 4000, '4,000 bookings are in place, spread over two years, in 8 start times (2 outside the opening hours)');
    const scheduleFor = date => { const out = []; for (const [s, e] of db.config.hours[weekday(date)] || []) for (let m = toMin(s); m + db.config.slotMinutes <= toMin(e); m += db.config.slotMinutes) out.push(fromMin(m)); return out; };

    const check = async (label, query, from, days) => {
      const r = await call(S, '/api/week' + query, undefined, asUser(users.tom));
      if (!r.ok) return t.ok(false, `${label}: the answer came back (${r.status})`);
      const want = [];
      for (let i = 0; i < days; i++) {
        const date = addDays(from, i), onDay = db.bookings.filter(b => b.date === date);
        const starts = [...new Set([...scheduleFor(date), ...onDay.map(b => b.start)])].sort();
        want.push({ date, slots: starts.map(start => ({ start, ids: onDay.filter(b => b.start === start).map(b => b.id) })) });
      }
      const got = r.j.days.map(d => ({ date: d.date, slots: d.slots.map(s => ({ start: s.start, ids: s.bookings.map(b => b.id) })) }));
      const same = JSON.stringify(got) === JSON.stringify(want);
      const total = got.reduce((n, d) => n + d.slots.reduce((m, s) => m + s.ids.length, 0), 0);
      t.ok(same && r.j.days.length === days, `${label}: ${days} days, ${total} bookings, every one in its own slot, in the order made${same ? '' : '\n  got ' + JSON.stringify(got).slice(0, 300) + '\n  want ' + JSON.stringify(want).slice(0, 300)}`);
      return r;
    };
    await check('the default week', '', today, 7);
    await check('a week 30 days ago', `?from=${addDays(today, -30)}&days=7`, addDays(today, -30), 7);
    const grid = await check('the 28 day grid', `?from=${addDays(today, -10)}&days=28`, addDays(today, -10), 28);
    await check('31 days from a year ago', `?from=${addDays(today, -365)}&days=31`, addDays(today, -365), 31);
    await check('one day', `?from=${addDays(today, 3)}&days=1`, addDays(today, 3), 1);
    await check('a window with no bookings in it (three years ahead)', `?from=${addDays(today, 1100)}&days=7`, addDays(today, 1100), 7);
    await check('more days than allowed is cut to 31', `?from=${today}&days=500`, today, 31);
    await check('a start date that is not a date falls back to today', '?from=not-a-date&days=7', today, 7);

    // what a visitor may see of each booking is unchanged: details only on their own
    const mine = grid.j.days.flatMap(d => d.slots.flatMap(s => s.bookings));
    const tomsOwn = mine.filter(b => 'note' in b), others = mine.filter(b => !('note' in b));
    const tomIds = new Set(db.bookings.filter(b => b.key === tomKey).map(b => b.id));
    t.ok(tomsOwn.length > 0 && others.length > 0 && tomsOwn.every(b => tomIds.has(b.id)) && others.every(b => !tomIds.has(b.id)), `a visitor sees the details of their own ${tomsOwn.length} bookings in the grid, and not of the other ${others.length}`);
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
