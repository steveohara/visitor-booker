'use strict';
// Two limits on what the site costs to keep: the daily copies of each board's data are gzipped (a board keeps 30 of them, so plain they took about 31 times the
// board's own size), and when the site's disk is nearly full no picture is added and no board is made, so one busy board cannot fill the disk every board shares.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { suite, startApp, call, makeUsers, asUser, until, wait, approveBoard } = require('./helpers');

const t = suite('Gzipped daily copies and the free disk guard');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const today = () => new Date().toISOString().slice(0, 10);
const tenantDir = S => { const d = path.join(S.DATA, 'tenants'); return path.join(d, fs.readdirSync(d)[0]); };

(async () => {
  // ---------- daily copies
  let S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com' } });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const adm = { ...S.adminHeaders, cookie: users.sam.cookie };
    await call(S, '/api/admin/block', { date: '2031-03-03', start: '10:00' }, adm);
    const bdir = path.join(tenantDir(S), 'backups'), gz = path.join(bdir, `db-${today()}.json.gz`);
    t.ok(fs.existsSync(gz) && !fs.existsSync(gz.slice(0, -3)), 'the daily copy is a .json.gz file and no plain copy is made as well');
    const copy = JSON.parse(zlib.gunzipSync(fs.readFileSync(gz)).toString('utf8'));
    t.ok(Array.isArray(copy.bookings) && copy.users.some(u => /sam@example\.com/.test(u.email)), 'and it unzips to the board\'s data, with the accounts in it');
    t.ok(fs.statSync(gz).size < fs.statSync(path.join(tenantDir(S), 'db.json')).size, 'and it is smaller than the data it holds');
    t.ok(!fs.readdirSync(bdir).some(f => f.endsWith('.tmp')), 'no half-written file is left beside it');

    // a plain copy made today by an older version is respected: no second copy is made
    fs.rmSync(gz); fs.writeFileSync(gz.slice(0, -3), '{}');
    await call(S, '/api/admin/block', { date: '2031-03-04', start: '10:00' }, adm);
    t.ok(!fs.existsSync(gz) && fs.existsSync(gz.slice(0, -3)), 'if today\'s plain copy from an older version exists, no gzipped one is added beside it');

    // safety copies are gzipped too (they are kept for ever)
    const reset = await call(S, '/api/admin/reset-bookings', { confirm: 'RESET' }, adm);
    const safety = fs.readdirSync(bdir).find(f => f.startsWith('db-before-reset-'));
    t.ok(reset.ok && /\.json\.gz$/.test(safety || '') && JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(bdir, safety))).toString('utf8')).users, 'the safety copy taken before "Reset all bookings" is a gzipped copy of the data');
  } finally { await S.close(); }

  // ---------- how long daily copies are kept is BACKUP_DAYS (14 when not set)
  for (const [days, env] of [[14, {}], [3, { BACKUP_DAYS: '3' }]]) {
    S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', ...env } });
    try {
      const users = await makeUsers(S, { sam: 'Sam Okafor' });
      const adm = { ...S.adminHeaders, cookie: users.sam.cookie }, bdir = path.join(tenantDir(S), 'backups');
      const ago = n => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
      for (const n of [days - 1, days + 2]) fs.writeFileSync(path.join(bdir, `db-${ago(n)}.json.gz`), zlib.gzipSync('{}'));
      fs.rmSync(path.join(bdir, `db-${today()}.json.gz`), { force: true });
      await call(S, '/api/admin/block', { date: '2031-03-05', start: '10:00' }, adm);   // a save makes today's copy, which prunes
      t.ok(fs.existsSync(path.join(bdir, `db-${ago(days - 1)}.json.gz`)) && !fs.existsSync(path.join(bdir, `db-${ago(days + 2)}.json.gz`)), `with ${env.BACKUP_DAYS ? 'BACKUP_DAYS=' + days : 'BACKUP_DAYS unset'} a copy ${days - 1} days old is kept and one ${days + 2} days old is deleted`);
    } finally { await S.close(); }
  }

  // ---------- safety copies last as long as daily copies, and the screens are told how long
  for (const [days, env] of [[14, {}], [5, { BACKUP_DAYS: '5' }]]) {
    S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', ...env } });
    try {
      const users = await makeUsers(S, { sam: 'Sam Okafor' });
      const adm = { ...S.adminHeaders, cookie: users.sam.cookie }, bdir = path.join(tenantDir(S), 'backups');
      const at = n => new Date(Date.now() - n * 86_400_000).toISOString().replace(/[:.]/g, '-');
      for (const [kind, n] of [['reset', days + 2], ['delete-user', days + 2], ['league-reset', days + 2], ['reset', days - 1], ['delete-user', days - 1], ['league-reset', days - 1]]) {
        fs.writeFileSync(path.join(bdir, `db-before-${kind}-${at(n)}.json.gz`), zlib.gzipSync('{}'));
      }
      fs.rmSync(path.join(bdir, `db-${today()}.json.gz`), { force: true });
      await call(S, '/api/admin/block', { date: '2031-03-06', start: '10:00' });
      await call(S, '/api/admin/block', { date: '2031-03-06', start: '10:00' }, adm);
      const left = fs.readdirSync(bdir).filter(f => f.startsWith('db-before-'));
      t.ok(left.length === 3 && left.every(f => f.includes(at(days - 1).slice(0, 10))), `with ${days} days: the three kinds of safety copy older than that are deleted and the three newer are kept`);
      t.ok((await call(S, '/api/auth/me')).j.backupDays === days, `and the sign-in screen is told ${days} days, which its "keep a copy" tick boxes show`);
    } finally { await S.close(); }
  }

  // ---------- the disk guard: switched on (the app can never have this much free), so nothing is added
  S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', ALLOW_NEW_BOARDS: '1', MIN_FREE_DISK_MB: '999999999' } });
  try {
    t.ok(await until(() => /short of space|MB of disk is free/i.test(S.log) || /MIN_FREE_DISK_MB/.test(S.log), 3000, 100), 'the app warns at start-up that the disk is below the limit');
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const adm = { ...S.adminHeaders, cookie: users.sam.cookie }, as = asUser(users.sam);
    const pic = await call(S, '/api/admin/pictures/add', { photo: PNG }, adm);
    t.ok(pic.status === 503 && /short of space/.test(pic.j.error || ''), 'a gallery picture is refused (503) with a plain message');
    const slot = (await call(S, '/api/week', undefined, as)).j.days.flatMap(d => d.slots.filter(x => !x.past && !x.block).map(x => ({ date: d.date, start: x.start })))[0];
    const bk = await call(S, '/api/book', { name: 'Sam Okafor', date: slot.date, start: slot.start, contact: 'x' }, as);
    const mine = await call(S, '/api/mine', undefined, as), id = (mine.j.bookings || [])[0]?.id;
    t.ok(bk.ok && id, 'a visit can still be booked');
    const vp = await call(S, '/api/photo/add', { id, photo: PNG }, as);
    t.ok(vp.status === 503 && /short of space/.test(vp.j.error || ''), 'but a picture for the visit is refused too');
    const nb = await call(S, '/api/platform/boards/create', { email: 'new@example.com', name: 'New Owner', password: 'long-enough-pw', boardName: 'Someone' });
    t.ok(nb.status === 503 && /short of space/.test(nb.j.error || ''), 'a new board cannot be made');
    t.ok((await call(S, '/api/week', undefined, as)).ok, 'but everything else, such as the week\'s visits, carries on');
  } finally { await S.close(); }

  // ---------- with the check off (0) or plenty of room (1 MB), pictures go in
  for (const mb of ['0', '1']) {
    S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', MIN_FREE_DISK_MB: mb } });
    try {
      const users = await makeUsers(S, { sam: 'Sam Okafor' });
      const pic = await call(S, '/api/admin/pictures/add', { photo: PNG }, { ...S.adminHeaders, cookie: users.sam.cookie });
      t.ok(pic.ok, `with MIN_FREE_DISK_MB=${mb} a picture is added as usual`);
    } finally { await S.close(); }
  }

  // ---------- the default limit for a board's pictures is 50 MB (the original ward has none)
  S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', ALLOW_NEW_BOARDS: '1' } });
  try {
    const email = 'olive@example.com', m = await call(S, '/api/platform/boards/create', { email, name: 'Olive Owner', boardName: 'Ward Nine', password: 'board-owner-pw-1' });
    await wait(150);
    const v = await call(S, `/b/${m.j.slug}/api/auth/verify`, { email, code: S.mail.code() });
    await approveBoard(S, m.j.slug);
    const usage = await call(S, `/b/${m.j.slug}/api/admin/usage`, undefined, { cookie: v.cookie });
    t.ok(m.ok && v.ok && usage.j.storage.capBytes === 50 * 1048576, 'a new board\'s picture limit is 50 MB when STORAGE_CAP_MB is not set: ' + JSON.stringify(usage.j.storage));
  } finally { await S.close(); }
})().catch(e => { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }).finally(() => process.exit(t.done() ? 1 : 0));
