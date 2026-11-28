'use strict';
// Puts a backup made by backup.js back into a data folder.
//
//   node scripts/restore.js --to /srv/visit-booker/data              the newest copy of everything
//   node scripts/restore.js --to /srv/visit-booker/data --at 2026-11-09T04:00:00Z    as it was at that time
//   node scripts/restore.js --verify                                 decrypt and check the newest copy, write nothing
//   add --force to write into a folder that is not empty
// Archived boards (the zips in the app's ARCHIVE_DIR) come back into <folder>/archive.
//
// Same settings as backup.js (BACKUP_KEY and BACKUP_DIR or S3_*). After a restore:
//   * start the app on the folder with the same SESSION_SECRET as before, so the erased.json list can be matched (anyone who asked to be erased since
//     the copy was made, and whose request reached the newest erased.json copy, is erased again at start-up);
//   * people who were signed out will stay signed out only if the secret changed; otherwise they are still signed in.
// A restore brings back anything erased after the copy was taken, until the app starts and applies erased.json. Do not open the site before that.
const fs = require('fs');
const path = require('path');
const L = require('./backup-lib');

const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

async function restore({ to, at, verify, force, env = process.env, log = console.log }) {
  const key = L.keyFrom(env.BACKUP_KEY), store = L.storeFromEnv(env);
  const limit = at ? L.stamp(new Date(at)) : '99999999-999999';
  if (at && isNaN(new Date(at))) throw new Error('--at must be a date, like 2026-11-09 or 2026-11-09T04:00:00Z');
  if (!verify) {
    if (!to) throw new Error('Say where to put it: --to <folder>');
    if (fs.existsSync(to) && fs.readdirSync(to).length && !force) throw new Error(to + ' is not empty. Use an empty folder, or --force to write into it.');
  }
  const all = await store.list(''), newest = new Map();
  for (const o of all) {
    const m = o.key.match(/^(tenants\/[^/]+|archives\/[^/]+|platform|erased)\/(\d{8}-\d{6})\.vbk$/);
    if (!m) continue;
    const isErased = m[1] === 'erased';
    if (!isErased && m[2] > limit) continue;
    if (!newest.has(m[1]) || m[2] > newest.get(m[1]).at) newest.set(m[1], { key: o.key, at: m[2] });
  }
  if (!newest.has('platform')) throw new Error('No copy of platform.json was found' + (at ? ' at or before that time' : '') + '. Is this the right place and the right key?');
  const read = async k => L.untar(L.open(await store.get(k), key));
  const plat = (await read(newest.get('platform').key)).find(f => f.name === 'platform.json');
  const ids = Object.keys(JSON.parse(plat.data.toString('utf8')).tenants);
  const result = { boards: 0, archives: 0, missing: [], files: 0, platformFrom: newest.get('platform').at, erasedFrom: newest.has('erased') ? newest.get('erased').at : null };
  const write = (rel, data) => { if (verify) return; const f = L.safeJoin(to, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
  write('platform.json', plat.data);
  for (const id of ids) {
    const n = newest.get('tenants/' + id);
    if (!n) { result.missing.push(id); continue; }
    const files = await read(n.key), db = files.find(f => f.name === 'db.json');
    if (!db) throw new Error(`the copy of board ${id} has no db.json`);
    JSON.parse(db.data.toString('utf8'));   // it must be readable
    for (const f of files) write(`tenants/${id}/${f.name}`, f.data);
    result.boards++; result.files += files.length;
  }
  // Archived boards go back into the archive folder of the data folder (set ARCHIVE_DIR to somewhere else afterwards if it lives elsewhere).
  for (const [g, n] of newest) if (g.startsWith('archives/')) {
    for (const f of await read(n.key)) if (/^t[0-9a-f]{12}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.zip$/.test(f.name)) { write('archive/' + f.name, f.data); result.archives++; }
  }
  if (newest.has('erased')) for (const f of await read(newest.get('erased').key)) write(f.name, f.data);
  log(`${verify ? 'checked' : 'restored'} ${result.boards} of ${ids.length} boards (${result.files} files) from copies made up to ${result.platformFrom}` +
    (result.missing.length ? `; NO COPY for ${result.missing.length} board(s): ${result.missing.join(', ')}` : '') + (result.erasedFrom ? `; erased list from ${result.erasedFrom}` : '; no erased list') + (result.archives ? `; ${result.archives} archived board${result.archives === 1 ? '' : 's'}` : ''));
  return result;
}
module.exports = { restore };
if (require.main === module) {
  restore({ to: opt('--to'), at: opt('--at'), verify: args.includes('--verify'), force: args.includes('--force') }).then(r => { if (r.missing.length) process.exit(2); }).catch(e => { console.error('restore FAILED: ' + e.message); process.exit(1); });
}
