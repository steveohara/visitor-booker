'use strict';
// Encrypted backups of DATA_DIR. Run it from cron or a systemd timer (see ops/). Standard library only.
//
//   node scripts/backup.js              back up what changed since the last run
//   node scripts/backup.js --full       back up every board again
//   node scripts/backup.js --new-key    print a new random BACKUP_KEY and stop
//
// Settings (environment):
//   DATA_DIR         the app's data folder (needed)
//   BACKUP_KEY       32 random bytes, as 64 hex characters. Keep it OFF the server's disks and away from the backups (a password manager, and a sealed copy).
//   BACKUP_DIR       a folder to write to (for example a mounted volume)       } one of these two
//   S3_BUCKET, S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY, S3_SECRET_KEY            } (DigitalOcean Spaces, AWS S3, MinIO...)
//   BACKUP_DAYS      how long older copies are kept (default 30). The newest copy of every board is always kept.
//   ARCHIVE_DIR      where the app keeps archived boards (the same setting as the app; default DATA_DIR/archive)
//
// What is in a backup: for each board, db.json, pictures and visit pictures (not thumbnails, which are rebuilt, and not the board's own daily copies, which this replaces).
// Also platform.json (the list of boards) and erased.json (who asked to be erased, as hashes), and every archived board (the zip in ARCHIVE_DIR, sent once, as
// it never changes; its copies are removed when the archive is deleted). Nothing else, and no secret: SESSION_SECRET stays in the environment.
// A board that has not changed is not sent again. A board that has been deleted has its backups deleted at the next run.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./backup-lib');

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--new-key')) { console.log(crypto.randomBytes(32).toString('hex')); return; }
  const DATA = process.env.DATA_DIR;
  if (!DATA || !fs.existsSync(path.join(DATA, 'platform.json'))) throw new Error('DATA_DIR must be the app\'s data folder (it has no platform.json)');
  const key = L.keyFrom(process.env.BACKUP_KEY), store = L.storeFromEnv();
  const days = Math.max(1, parseInt(process.env.BACKUP_DAYS || '30', 10) || 30), full = args.includes('--full');
  const platform = JSON.parse(fs.readFileSync(path.join(DATA, 'platform.json'), 'utf8')), ids = Object.keys(platform.tenants);
  const stateFile = path.join(DATA, 'backup-state.json');
  let state = {}; try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
  const ts = L.stamp(), done = { boards: 0, unchanged: 0, bytes: 0, removed: 0, archives: 0 };
  const send = async (k, files) => { const blob = L.seal(L.tarOf(files), key); await store.put(k, blob); done.bytes += blob.length; };

  const walk = (root, rel = '') => {
    const out = [];
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (!rel && (e.name === 'backups' || e.name === 'thumbs')) continue;
      if (e.isDirectory()) out.push(...walk(root, r)); else if (e.isFile() && !e.name.endsWith('.tmp')) out.push(r);
    }
    return out;
  };
  for (const id of ids) {
    const dir = path.join(DATA, 'tenants', id);
    if (!fs.existsSync(dir)) { console.warn('board ' + id + ' is in platform.json but has no folder'); continue; }
    const rels = walk(dir).sort(), stats = rels.map(r => fs.statSync(path.join(dir, r)));
    const fp = L.sha(rels.map((r, i) => `${r}:${stats[i].size}:${Math.floor(stats[i].mtimeMs)}`).join('\n'));
    if (!full && state[id] === fp) { done.unchanged++; continue; }
    await send(`tenants/${id}/${ts}.vbk`, rels.map((r, i) => ({ name: r, data: fs.readFileSync(path.join(dir, r)), mtime: stats[i].mtimeMs })));
    state[id] = fp; done.boards++;
  }
  for (const id of Object.keys(state)) if (!ids.includes(id) && id !== 'erased' && !id.startsWith('archive:')) delete state[id];
  // Archived boards. If the folder cannot be read (a drive that is not mounted, say) nothing is removed from the backups on its account.
  const ARCHIVE = path.resolve(process.env.ARCHIVE_DIR || path.join(DATA, 'archive')), ARCHIVE_RE = /^t[0-9a-f]{12}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.zip$/;
  let archives = null;
  try { archives = fs.readdirSync(ARCHIVE).filter(f => ARCHIVE_RE.test(f)); } catch (e) { if (!process.env.ARCHIVE_DIR && e.code === 'ENOENT') archives = []; else console.warn('could not read the archive folder ' + ARCHIVE + ': ' + e.message); }
  for (const f of archives || []) {
    const st = fs.statSync(path.join(ARCHIVE, f)), fp = `${st.size}:${Math.floor(st.mtimeMs)}`;
    if (!full && state['archive:' + f] === fp) continue;
    await send(`archives/${f}/${ts}.vbk`, [{ name: f, data: fs.readFileSync(path.join(ARCHIVE, f)), mtime: st.mtimeMs }]);
    state['archive:' + f] = fp; done.archives++;
  }
  if (archives) for (const k of Object.keys(state)) if (k.startsWith('archive:') && !archives.includes(k.slice(8))) delete state[k];
  await send(`platform/${ts}.vbk`, [{ name: 'platform.json', data: fs.readFileSync(path.join(DATA, 'platform.json')) }]);
  const erased = path.join(DATA, 'erased.json');
  if (fs.existsSync(erased)) {
    const data = fs.readFileSync(erased), h = L.sha(data);
    if (full || state.erased !== h) { await send(`erased/${ts}.vbk`, [{ name: 'erased.json', data }]); state.erased = h; }
  }

  // Old copies go (the newest of each board stays), and a deleted board's copies go with it.
  const cutoff = Date.now() - days * 86_400_000, all = await store.list('');
  const groups = new Map();
  for (const o of all) { const m = o.key.match(/^(tenants\/[^/]+|archives\/[^/]+|platform|erased)\/(\d{8}-\d{6})\.vbk$/); if (m) (groups.get(m[1]) || groups.set(m[1], []).get(m[1])).push({ ...o, at: m[2] }); }
  for (const [g, objs] of groups) {
    objs.sort((a, b) => b.at.localeCompare(a.at));
    const gone = (g.startsWith('tenants/') && !ids.includes(g.slice(8))) || (g.startsWith('archives/') && archives !== null && !archives.includes(g.slice(9)));
    for (const [i, o] of objs.entries()) {
      const t = Date.UTC(+o.at.slice(0, 4), +o.at.slice(4, 6) - 1, +o.at.slice(6, 8), +o.at.slice(9, 11), +o.at.slice(11, 13), +o.at.slice(13, 15));
      if (gone || (i > 0 && t < cutoff)) { await store.del(o.key); done.removed++; }
    }
  }
  fs.writeFileSync(stateFile + '.tmp', JSON.stringify(state)); fs.renameSync(stateFile + '.tmp', stateFile);
  console.log(`backup ${ts}: ${done.boards} board${done.boards === 1 ? '' : 's'} sent, ${done.unchanged} unchanged, ${Math.round(done.bytes / 1024)} KB, ${done.removed} old copies removed, to ${store.name}` + (done.archives ? `; ${done.archives} archived board${done.archives === 1 ? '' : 's'} sent` : ''));
}
main().catch(e => { console.error('backup FAILED: ' + e.message); process.exit(1); });
