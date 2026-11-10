'use strict';
// The quarterly restore drill: restores the newest backup into a temporary folder, starts the app on it (on a spare port, with the same SESSION_SECRET),
// checks it answers and that every board is there, then removes everything. It touches nothing live. Run it on any machine that has the backup key.
//
//   node scripts/restore-drill.js
//
// Needs BACKUP_KEY, BACKUP_DIR or S3_*, and SESSION_SECRET (as on the live server). Exit 0 only if every check passed.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { restore } = require('./restore');

const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'visit-booker-drill-')); let srv;
  try {
    if (!process.env.SESSION_SECRET) throw new Error('Set SESSION_SECRET to the live server\'s value, or erased people cannot be matched');
    const r = await restore({ to: dir });
    if (r.missing.length) throw new Error('boards with no copy: ' + r.missing.join(', '));
    const port = await freePort();
    srv = spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, DATA_DIR: dir, PICTURES_DIR: path.join(dir, 'pictures'), PORT: String(port), RESEND_API_KEY: '', VONAGE_API_KEY: '', TWILIO_ACCOUNT_SID: '' }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; srv.stderr.on('data', d => err += d);
    let up = false;
    for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${port}/healthz`)).ok; } catch { await new Promise(r => setTimeout(r, 150)); } }
    if (!up) throw new Error('the restored app did not start: ' + err.slice(0, 300));
    const platform = JSON.parse(fs.readFileSync(path.join(dir, 'platform.json'), 'utf8'));
    let boards = 0;
    for (const t of Object.values(platform.tenants)) if (t.status === 'active') { const res = await fetch(`http://127.0.0.1:${port}/b/${t.slug}/api/auth/me`); if (res.ok || res.status === 401) boards++; }
    const active = Object.values(platform.tenants).filter(t => t.status === 'active').length;
    if (boards !== active) throw new Error(`only ${boards} of ${active} active boards answered`);
    console.log(`DRILL PASSED: ${r.boards} boards restored from copies up to ${r.platformFrom}, the app started on them, and ${boards} active boards answered.`);
  } catch (e) { console.error('DRILL FAILED: ' + e.message); process.exitCode = 1; }
  finally { if (srv) { srv.kill(); await new Promise(r => setTimeout(r, 300)); } fs.rmSync(dir, { recursive: true, force: true }); }
})();
