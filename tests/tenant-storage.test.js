'use strict';
// Where the data lives (platform.json plus tenants/<id>/), the one-off migration of an existing
// single-ward install, that nothing is lost by a hard kill and restart, where the signing key comes from, and that backups are pruned.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { suite, startApp, call, until, tenantDir, readTenantDb } = require('./helpers');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUAAScy0lUAAAAASUVORK5CYII=';
const PNG_BYTES = Buffer.from(PNG.split(',')[1], 'base64');
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
const get = (S, url) => fetch(S.base + url);

(async () => {
  const t = suite('Tenant storage');
  const cleanup = [];
  try {
    // ---------- a fresh install
    {
      const S = await startApp();
      cleanup.push(S);
      const platform = JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
      const ids = Object.keys(platform.tenants);
      t.ok(ids.length === 1 && platform.defaultTenant === ids[0], 'a fresh install has one tenant in platform.json');
      t.ok(fs.existsSync(path.join(S.DATA, 'tenants', ids[0], 'db.json')), 'and that tenant has its own db.json');
      t.ok(!fs.existsSync(path.join(S.DATA, 'db.json')), 'there is no db.json beside platform.json any more');
      t.ok(/^[a-z0-9]{12}$/.test(platform.tenants[ids[0]].slug), 'the tenant has a random slug, not a name');
      const files = walk(S.DATA).filter(f => !f.endsWith('.png') && !f.endsWith('.jpg'));
      const secrets = files.filter(f => /"secret"/.test(fs.readFileSync(f, 'utf8')));
      t.ok(!secrets.length, 'no data file holds a signing key');
      t.ok(!fs.existsSync(path.join(S.DATA, 'session.key')), 'with SESSION_SECRET set, no key file is written either');

      // data written by one request is in that tenant's file, and the site still works
      const key = 'k'.repeat(20);
      const slot = (await call(S, '/api/week')).j.days.flatMap(d => d.slots.filter(s => !s.past && !s.block).map(s => ({ date: d.date, start: s.start })))[0];
      const booked = await call(S, '/api/book', { name: 'Jo', date: slot.date, start: slot.start, photo: PNG }, { 'x-key': key });
      t.ok(booked.ok && booked.j.created.length === 1, 'a visit can be booked');
      const dir = tenantDir(S.DATA), saved = readTenantDb(S.DATA);
      t.ok(saved.bookings.length === 1 && saved.bookings[0].name === 'Jo', 'the booking is in the tenant\'s db.json');
      const photo = saved.bookings[0].photos[0];
      t.ok(fs.existsSync(path.join(dir, 'booking-photos', photo)), 'its picture is in the tenant\'s booking-photos folder');
      t.ok((await get(S, '/booking-photos/' + photo)).ok, 'and the picture is served');
      t.ok(!fs.existsSync(path.join(S.DATA, 'booking-photos')), 'nothing is written to a shared booking-photos folder');

      // gallery pictures are per tenant too
      const add = await call(S, '/api/admin/pictures/add', { photo: PNG }, S.adminHeaders);
      t.ok(add.ok && fs.existsSync(path.join(dir, 'pictures', add.j.name)), 'a gallery picture goes in the tenant\'s pictures folder');
      t.ok((await get(S, '/pictures/' + add.j.name)).ok, 'and is served from there');
      t.ok((await call(S, '/api/pictures')).j.pictures.includes(add.j.name), 'and listed in the gallery');

      // a crash (no chance to save) loses nothing, because every change is written when it is made
      await S.restart(true);
      const again = await call(S, '/api/mine', undefined, { 'x-key': key });
      t.ok(again.j.bookings.length === 1 && again.j.bookings[0].photos.length === 1, 'after a hard kill and restart the booking and its picture are still there');
      t.ok((await get(S, '/pictures/' + add.j.name)).ok, 'and so is the gallery picture');
      t.ok(Object.keys(JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8')).tenants).length === 1, 'and a restart does not make another tenant');

      // the daily copy is in the tenant's backups, and old dated and safety copies are pruned
      const bdir = path.join(dir, 'backups');
      t.ok(fs.readdirSync(bdir).some(f => /^db-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(f)), 'a dated daily copy (gzipped) is in the tenant\'s backups folder');
      fs.writeFileSync(path.join(bdir, 'db-2020-01-01.json'), '{}');
      fs.writeFileSync(path.join(bdir, 'db-2020-01-02.json.gz'), require('zlib').gzipSync('{}'));
      fs.writeFileSync(path.join(bdir, 'db-before-reset-2020-01-01T00-00-00-000Z.json'), '{}');
      const recent = `db-before-delete-user-${new Date(Date.now() - 86_400_000).toISOString().replace(/[:.]/g, '-')}.json.gz`;
      fs.writeFileSync(path.join(bdir, recent), require('zlib').gzipSync('{}'));
      for (const f of fs.readdirSync(bdir)) if (f === `db-${new Date().toISOString().slice(0, 10)}.json.gz`) fs.rmSync(path.join(bdir, f));
      await call(S, '/api/admin/block', { date: slot.date, start: slot.start }, S.adminHeaders);   // any change saves, which makes today's copy again
      t.ok(!fs.existsSync(path.join(bdir, 'db-2020-01-01.json')), 'a plain daily copy older than BACKUP_DAYS is deleted');
      t.ok(!fs.existsSync(path.join(bdir, 'db-2020-01-02.json.gz')), 'and so is a gzipped one');
      t.ok(!fs.existsSync(path.join(bdir, 'db-before-reset-2020-01-01T00-00-00-000Z.json')), 'a safety copy from a destructive action is deleted after the same time, so "keep a copy" means what the screen says');
      t.ok(fs.existsSync(path.join(bdir, recent)), 'but yesterday\'s safety copy is kept');

      // a safety copy for "Reset all bookings" goes in the tenant's folder
      const reset = await call(S, '/api/admin/reset-bookings', { confirm: 'RESET' }, S.adminHeaders);
      t.ok(reset.ok && fs.readdirSync(bdir).some(f => f.startsWith('db-before-reset-20') && !f.includes('2020-01-01')), 'resetting bookings takes its safety copy into the tenant\'s backups');
    }

    // ---------- an existing single-ward install is migrated, and nothing is lost
    {
      let legacyPictures;
      const S = await startApp({
        seed: DATA => {
          legacyPictures = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-legacy-pics-'));
          fs.writeFileSync(path.join(legacyPictures, 'old.png'), PNG_BYTES);
          fs.writeFileSync(path.join(legacyPictures, 'notes.txt'), 'not a picture');
          fs.mkdirSync(path.join(DATA, 'booking-photos'), { recursive: true });
          fs.writeFileSync(path.join(DATA, 'booking-photos', 'visit1.png'), PNG_BYTES);
          fs.mkdirSync(path.join(DATA, 'backups'), { recursive: true });
          fs.writeFileSync(path.join(DATA, 'backups', 'db-2026-10-01.json'), '{"config":{}}');
          fs.mkdirSync(path.join(DATA, 'thumbs'), { recursive: true });
          fs.writeFileSync(path.join(DATA, 'thumbs', 'old.png.jpg'), 'thumb');
          fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify({
            secret: 'OLD-SESSION-KEY-MUST-NOT-SURVIVE',
            config: { personName: 'Pat Example', title: 'Visit Pat' },
            bookings: [{ id: 'b1', key: 'z'.repeat(20), name: 'Sam', partySize: 1, date: '2031-01-05', start: '15:00', createdAt: '2026-10-01T00:00:00.000Z', photos: ['visit1.png'] }],
            blocks: [], users: [{ id: 'u1', key: 'y'.repeat(20), email: 'sam@example.com', name: 'Sam', hash: 'x', verified: true, createdAt: 1 }],
          }));
        },
        env: { get PICTURES_DIR() { return legacyPictures; } },
      });
      cleanup.push(S);
      const dir = tenantDir(S.DATA), saved = readTenantDb(S.DATA);
      t.ok(dir && saved.config.personName === 'Pat Example' && saved.bookings.length === 1 && saved.users.length === 1, 'the old settings, booking and account are in the new tenant');
      t.ok((await call(S, '/api/week')).j.config.slotMinutes === 60, 'and settings the old file did not have take their defaults');
      t.ok(!('secret' in saved), 'the old signing key was not copied into the tenant');
      const holdsOldKey = walk(S.DATA).filter(f => !f.endsWith('.png') && fs.readFileSync(f, 'utf8').includes('OLD-SESSION-KEY-MUST-NOT-SURVIVE'));
      t.ok(holdsOldKey.length === 1 && holdsOldKey[0].endsWith('db.json.pre-multitenant'), 'the old key remains only in the kept copy of the old file');
      t.ok(fs.existsSync(path.join(S.DATA, 'db.json.pre-multitenant')) && !fs.existsSync(path.join(S.DATA, 'db.json')), 'the old db.json is kept as db.json.pre-multitenant');
      t.ok(fs.existsSync(path.join(dir, 'booking-photos', 'visit1.png')) && !fs.existsSync(path.join(S.DATA, 'booking-photos')), 'visit pictures moved under the tenant');
      t.ok(fs.existsSync(path.join(dir, 'backups', 'db-2026-10-01.json')) && !fs.existsSync(path.join(S.DATA, 'backups')), 'the saved daily copies moved under the tenant');
      t.ok(fs.existsSync(path.join(dir, 'pictures', 'old.png')) && !fs.existsSync(path.join(dir, 'pictures', 'notes.txt')), 'gallery pictures were copied in, and only pictures');
      t.ok(fs.existsSync(path.join(legacyPictures, 'old.png')), 'the original pictures folder is left exactly as it was');
      t.ok((await get(S, '/booking-photos/visit1.png')).ok && (await get(S, '/pictures/old.png')).ok, 'both kinds of picture are served after the move');
      t.ok((await call(S, '/api/week')).j.config.personName === 'Pat Example', 'the site shows the old settings');
      const mine = await call(S, '/api/mine', undefined, { 'x-key': 'z'.repeat(20) });
      t.ok(mine.j.bookings.length === 1 && mine.j.bookings[0].photos[0] === 'visit1.png', 'and the old booking is still its owner\'s, with its picture');

      // starting again does not migrate again or change anything
      const before = fs.readFileSync(path.join(dir, 'db.json'), 'utf8'), platformBefore = fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8');
      await S.restart();
      t.ok(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8') === platformBefore && readTenantDb(S.DATA).bookings.length === 1 && fs.readFileSync(path.join(dir, 'db.json'), 'utf8') === before, 'a second start leaves the registry and the data as they were');
      fs.rmSync(legacyPictures, { recursive: true, force: true });
    }

    // ---------- the signing key: from the environment, or kept beside the data (not in a tenant) when it is not set
    {
      const S = await startApp({ accounts: true, env: { SESSION_SECRET: '' } });
      cleanup.push(S);
      t.ok(fs.existsSync(path.join(S.DATA, 'session.key')), 'with no SESSION_SECRET a key is made once and kept in DATA_DIR/session.key');
      t.ok(/SESSION_SECRET is not set/.test(S.log), 'and the log says to set SESSION_SECRET');
      const files = walk(path.join(S.DATA, 'tenants')).filter(f => f.endsWith('.json'));
      const keyText = fs.readFileSync(path.join(S.DATA, 'session.key'), 'utf8').trim();
      t.ok(files.every(f => !fs.readFileSync(f, 'utf8').includes(keyText)), 'the key is not inside any tenant file or backup');
      const email = 'kim@example.com';
      await call(S, '/api/auth/signup', { name: 'Kim', email, password: 'correct-horse-9' });
      await until(() => S.mail.code(), 3000);
      const v = await call(S, '/api/auth/verify', { email, code: S.mail.code() });
      t.ok(v.ok && v.cookie, 'an account can sign up and confirm');
      t.ok((await call(S, '/api/auth/me', undefined, { cookie: v.cookie })).j.user, 'its session works');
      await S.restart();
      t.ok((await call(S, '/api/auth/me', undefined, { cookie: v.cookie })).j.user, 'and still works after a restart (the key was kept)');
      fs.rmSync(path.join(S.DATA, 'session.key'));
      await S.restart();
      t.ok(!(await call(S, '/api/auth/me', undefined, { cookie: v.cookie })).j.user, 'with a different key, the old session is not accepted (people sign in again)');
    }
    {
      const S = await startApp({ accounts: true, env: { SESSION_SECRET: 'first-secret' } });
      cleanup.push(S);
      const email = 'lee@example.com';
      await call(S, '/api/auth/signup', { name: 'Lee', email, password: 'correct-horse-9' });
      await until(() => S.mail.code(), 3000);
      const v = await call(S, '/api/auth/verify', { email, code: S.mail.code() });
      t.ok(v.ok && (await call(S, '/api/auth/me', undefined, { cookie: v.cookie })).j.user, 'with SESSION_SECRET set, sign-in works');
      t.ok(!fs.existsSync(path.join(S.DATA, 'session.key')), 'and no key file is written');
      const tenantFiles = walk(path.join(S.DATA, 'tenants')).map(f => fs.readFileSync(f, 'utf8')).join('');
      t.ok(!tenantFiles.includes('first-secret'), 'the secret is in no tenant file');
    }
  } finally {
    for (const S of cleanup) await S.close();
  }
  process.exit(t.done() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
