'use strict';
// The weekly timetable on the server: what is accepted and turned away, who may change it, that visitors can read it, that it survives a restart,
// a settings save and a booking reset, and above all that it never changes what can be booked.
const { suite, startApp, call, readTenantDb } = require('./helpers');

const ADMIN = { 'x-admin': 'test-admin' };
const VISITOR = { 'x-key': 'v'.repeat(20) };

(async () => {
  const t = suite('Timetable API');
  const S = await startApp();
  try {
    const add = (item, headers = ADMIN) => call(S, '/api/admin/timetable', { item }, headers);
    const remove = (id, headers = ADMIN) => call(S, '/api/admin/timetable/remove', { id }, headers);
    const visible = async () => (await call(S, '/api/week', undefined, VISITOR)).j.config.timetable;
    const physio = { title: 'Physiotherapy', days: [1, 3, 5], start: '10:00', end: '11:00', note: 'Gym, ground floor' };

    // ---------- a new board has an empty timetable, said as an empty list
    t.ok(Array.isArray(await visible()) && (await visible()).length === 0, 'a new site has an empty timetable (a list, not a missing field)');

    // ---------- who may change it
    let r = await add(physio, {});
    t.ok(r.status === 403, 'adding needs the admin password: ' + r.status);
    r = await add(physio, { 'x-admin': 'wrong' });
    t.ok(r.status === 403, 'and a wrong one is refused');
    r = await add(physio, VISITOR);
    t.ok(r.status === 403, 'a visitor cannot add to it');
    r = await remove('anything', VISITOR);
    t.ok(r.status === 403, 'a visitor cannot remove from it');
    r = await call(S, '/api/admin/config', { config: { timetable: [{ id: 'sneaky1', title: 'Sneaky', days: [1], start: '10:00', end: '11:00' }] } }, ADMIN);
    t.ok(r.ok && (await visible()).length === 0, 'the settings save cannot be used to write the timetable');

    // ---------- adding one
    r = await add(physio);
    t.ok(r.ok && typeof r.j.id === 'string' && r.j.id.length >= 6, 'an admin can add an activity and gets its id: ' + JSON.stringify(r.j.id));
    let list = await visible();
    t.ok(list.length === 1 && list[0].id === r.j.id && list[0].title === 'Physiotherapy' && list[0].start === '10:00' && list[0].end === '11:00' && list[0].note === 'Gym, ground floor', 'a visitor gets it with the page settings');
    t.ok(JSON.stringify(list[0].days) === '[1,3,5]', 'with its days: ' + JSON.stringify(list[0].days));
    t.ok(JSON.stringify(r.j.config.timetable) === JSON.stringify(list), 'and the answer to the admin holds the same list');
    const physioId = r.j.id;

    // ---------- tidying what is typed
    r = await add({ title: '  Lunch \u0000 with   family  ', days: [6, 0, 6, '0', 2.5, 9, -1, 'x', null], start: '12:00', end: '13:00' });
    const lunch = r.j.config.timetable.find(x => x.id === r.j.id);
    t.ok(r.ok && lunch.title === 'Lunch with family', 'a title is trimmed and its stray characters and spaces removed: ' + JSON.stringify(lunch && lunch.title));
    t.ok(JSON.stringify(lunch.days) === '[0,6]', 'days are whole numbers 0 to 6, with no repeats, in order: ' + JSON.stringify(lunch.days));
    t.ok(lunch.note === '', 'a missing note is an empty one');
    r = await add({ title: 'x'.repeat(200), days: [2], start: '08:00', end: '09:00', note: 'n'.repeat(500) });
    const long = r.j.config.timetable.find(x => x.id === r.j.id);
    t.ok(r.ok && long.title.length === 60 && long.note.length === 120, 'a long title and note are cut to 60 and 120 characters');
    await remove(r.j.id);

    // ---------- what is turned away (and nothing changes)
    const before = JSON.stringify(await visible());
    const refused = async (item, why, re) => {
      const x = await add(item);
      t.ok(x.status === 400 && re.test(x.j.error || ''), `refused: ${why} (${x.j.error})`);
    };
    await refused({ ...physio, title: '' }, 'no title', /what is happening/);
    await refused({ ...physio, title: '   ' }, 'a title of spaces', /what is happening/);
    await refused({ ...physio, title: undefined }, 'no title at all', /what is happening/);
    await refused({ ...physio, days: [] }, 'no days', /at least one day/);
    await refused({ ...physio, days: [7, -1, 'x'] }, 'only days that do not exist', /at least one day/);
    await refused({ ...physio, days: 'mon' }, 'days that are not a list', /at least one day/);
    await refused({ ...physio, start: '' }, 'no start time', /start and an end/);
    await refused({ ...physio, end: '25:00' }, 'an hour that does not exist', /start and an end/);
    await refused({ ...physio, end: '10:75' }, 'a minute that does not exist', /start and an end/);
    await refused({ ...physio, start: '9:00' }, 'a time without its leading zero', /start and an end/);
    await refused({ ...physio, start: '10:00', end: '10:00' }, 'ending when it starts', /after the start/);
    await refused({ ...physio, start: '11:00', end: '10:00' }, 'ending before it starts', /after the start/);
    r = await add(null);
    t.ok(r.status === 400, 'nothing at all is refused');
    r = await add('Physio');
    t.ok(r.status === 400, 'text instead of an activity is refused');
    r = await call(S, '/api/admin/timetable', {}, ADMIN);
    t.ok(r.status === 400, 'a request with no activity is refused');
    t.ok(JSON.stringify(await visible()) === before, 'and none of those changed the timetable');

    // ---------- changing one
    r = await add({ ...physio, id: physioId, title: 'Physio with Sam', days: [2, 4], start: '14:30', end: '15:15', note: '' });
    list = await visible();
    t.ok(r.ok && r.j.id === physioId && list.filter(x => x.id === physioId).length === 1, 'sending an existing id changes that activity, it does not add another');
    const changed = list.find(x => x.id === physioId);
    t.ok(changed.title === 'Physio with Sam' && JSON.stringify(changed.days) === '[2,4]' && changed.start === '14:30' && changed.end === '15:15' && changed.note === '', 'with its new details');
    r = await add({ ...physio, id: physioId, title: '' });
    t.ok(r.status === 400 && (await visible()).find(x => x.id === physioId).title === 'Physio with Sam', 'a bad change leaves the old one as it was');
    r = await add({ ...physio, id: '../../etc/passwd' });
    const odd = r.j.config.timetable.find(x => x.id === r.j.id);
    t.ok(r.ok && /^[A-Za-z0-9_-]{6,24}$/.test(r.j.id) && r.j.id !== '../../etc/passwd' && !!odd, 'an id that is not a plain code is replaced by a new one: ' + r.j.id);
    await remove(r.j.id);

    // ---------- it never changes what can be booked
    const week = async () => (await call(S, '/api/week?days=14', undefined, VISITOR)).j;
    const shape = w => JSON.stringify(w.days.map(d => ({ date: d.date, dayBlock: d.dayBlock, slots: d.slots.map(s => [s.start, s.end, s.full, !!s.block]) })));
    for (const x of [...(await visible())]) await remove(x.id);
    const empty = shape(await week());
    t.ok(JSON.parse(empty).every(d => d.slots.length > 0), 'a week without a timetable has its usual visiting slots');
    r = await add({ title: 'Busy all day, every day', days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' });
    t.ok(r.ok, 'an activity that covers every visiting hour of every day is allowed');
    const covered = await week();
    t.ok(shape(covered) === empty, 'and the week of slots visitors are offered is exactly the same as without it');
    const day = covered.days.find(d => d.slots.some(s => !s.past && !s.full && !s.block));
    const slot = day.slots.find(s => !s.past && !s.full && !s.block);
    r = await call(S, '/api/book', { name: 'Jo', date: day.date, start: slot.start, partySize: 1 }, VISITOR);
    t.ok(r.ok && r.j.created.length === 1, `a visit can still be booked in the middle of an activity (${day.date} ${slot.start})`);
    r = await call(S, '/api/week?days=14', undefined, VISITOR);
    t.ok(r.j.days.find(d => d.date === day.date).slots.find(s => s.start === slot.start).bookings.length === 1, 'and shows in the week');
    for (const x of [...(await visible())]) await remove(x.id);

    // ---------- removing
    const a = (await add(physio)).j.id, b = (await add({ ...physio, title: 'Rest', days: [0] })).j.id;
    r = await remove(a);
    list = await visible();
    t.ok(r.ok && list.length === 1 && list[0].id === b, 'removing one takes away only that one');
    t.ok(JSON.stringify(r.j.config.timetable) === JSON.stringify(list), 'and the answer holds what is left');
    r = await remove('doesnotexist');
    t.ok(r.ok && (await visible()).length === 1, 'removing something that is not there changes nothing');
    r = await call(S, '/api/admin/timetable/remove', {}, ADMIN);
    t.ok(r.ok && (await visible()).length === 1, 'removing with no id changes nothing');

    // ---------- the limit
    for (const x of [...(await visible())]) await remove(x.id);
    await S.patchDb(d => { d.config.timetable = Array.from({ length: 100 }, (_, i) => ({ id: 'seed' + String(i).padStart(4, '0'), days: [1], start: '08:00', end: '09:00', title: 'Item ' + i, note: '' })); });
    r = await add(physio);
    t.ok(r.status === 400 && /up to 100/.test(r.j.error) && (await visible()).length === 100, 'a board holds up to 100 things, and the 101st is refused: ' + r.j.error);
    r = await add({ ...physio, id: 'seed0003', title: 'Changed at the limit' });
    t.ok(r.ok && (await visible()).length === 100 && (await visible()).find(x => x.id === 'seed0003').title === 'Changed at the limit', 'but a full timetable can still be edited');
    await remove('seed0003');
    r = await add(physio);
    t.ok(r.ok && (await visible()).length === 100, 'and removing one makes room');
    for (const x of [...(await visible())]) await remove(x.id);

    // ---------- what is kept
    const keep = (await add(physio)).j.id;
    r = await call(S, '/api/admin/config', { config: { title: 'Another title', hours: { 1: [['09:00', '12:00']] } } }, ADMIN);
    t.ok(r.ok && r.j.config.timetable.length === 1 && r.j.config.timetable[0].id === keep, 'saving the settings and hours leaves the timetable alone');
    r = await call(S, '/api/admin/reset-bookings', { confirm: 'RESET' }, ADMIN);
    t.ok(r.ok && (await visible()).length === 1, 'resetting all bookings keeps the timetable');
    await S.restart();
    list = await visible();
    t.ok(list.length === 1 && list[0].id === keep && list[0].title === 'Physiotherapy', 'it is still there after a restart');
    t.ok(readTenantDb(S.DATA).config.timetable.length === 1, 'and it is in the board\'s own data file');
    await S.restart(true);
    t.ok((await visible()).length === 1, 'and after a crash');

    // ---------- an old board that has never had one
    await S.patchDb(d => { delete d.config.timetable; });
    list = await visible();
    t.ok(Array.isArray(list) && list.length === 0, 'a board saved before timetables existed starts with an empty one');
    r = await add(physio);
    t.ok(r.ok && (await visible()).length === 1, 'and can add to it');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
