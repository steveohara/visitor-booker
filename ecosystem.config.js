// Generic pm2 config for Visit booker: no secrets or hosts live in this file.
// Every setting server.js reads (ADMIN_PASSWORD, ACCESS_CODE, RESEND_API_KEY, VONAGE_*, TWILIO_*, PORT,
// DATA_DIR, PICTURES_DIR, PUBLIC_URL, MAIL_FROM, TRUST_PROXY...) comes from the environment instead.
//
// Values are picked up from three places. Later ones win over earlier ones:
//   1. A shared `.env` file in the app folder's parent directory (e.g. /home/fourng/.env), for settings
//      common to every app on the server (MAIL_FROM, TRUST_PROXY, shared API keys...). Optional.
//   2. An app-specific `<app-folder-name>.env` file in the same parent directory
//      (e.g. /home/fourng/visit-booker.env), for this app's own settings (PORT, DATA_DIR, ADMIN_PASSWORD...).
//      Anything set here overrides the shared .env. Optional.
//   3. Whatever's already exported in the shell/session pm2 runs under (e.g. set by your host's secrets
//      manager, systemd EnvironmentFile, CI/CD, etc.) -- `process.env` here already has those.
//
// So the priority is: shell environment > <app>.env > shared .env. An operator can always override a
// single value just by exporting it before running `pm2 start`, without touching any file.
//
// Both files are KEY=VALUE per line, '#' comments allowed. Either or both can be absent -- skip them
// entirely if you're setting variables another way.
//
// Keep per-app values (PORT, DATA_DIR, PICTURES_DIR, PUBLIC_URL, passwords) out of the shared .env:
// any app that forgets to override them would otherwise inherit another app's port or data folder.
//
// Both files deliberately live OUTSIDE the app folder (one level up by default), never inside it:
// this app directory is what deploy.sh overwrites on every deploy and the thing closest to anything a
// static-file bug could ever expose, so secrets have no business being in it. Override the locations
// with SHARED_ENV_FILE and ENV_FILE if you'd rather put them somewhere else entirely,
// e.g. ENV_FILE=/etc/visit-booker/visit-booker.env.
//
// .env files are read once, when pm2 loads this config. After editing one, apply it with:
//   pm2 restart ecosystem.config.js --update-env && pm2 save
//
// Copy this file to ecosystem.config.js (gitignored -- see .gitignore) and create whichever .env files
// you need at the paths below. None of these files should ever be committed.
'use strict';
const fs = require('fs');
const path = require('path');

function loadDotEnv(file) {
  const vars = {};
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return vars; }
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let [, key, value] = m;
    if (/^(['"])[\s\S]*\1$/.test(value)) value = value.slice(1, -1); // strip one layer of matching quotes
    vars[key] = value;
  }
  return vars;
}

// Shared settings for every app, default: the app folder's parent directory,
// e.g. app is /home/fourng/visit-booker -> /home/fourng/.env
const SHARED_ENV_FILE = process.env.SHARED_ENV_FILE || path.join(__dirname, '..', '.env');

// App-specific settings, default: named after the app folder, in the same parent directory,
// e.g. app is /home/fourng/visit-booker -> /home/fourng/visit-booker.env
const ENV_FILE = process.env.ENV_FILE || path.join(__dirname, '..', `${path.basename(__dirname)}.env`);

// Later spreads win: shared .env < app .env < shell environment.
const env = {
  ...loadDotEnv(SHARED_ENV_FILE),
  ...loadDotEnv(ENV_FILE),
  ...process.env,
};

module.exports = {
  apps: [{
    name: 'visit-booker',
    script: 'server.js',
    cwd: __dirname,
    env,
    // Visit booker keeps its own JSON file consistent with synchronous writes -- do not run more than
    // one instance / cluster mode, or concurrent bookings can race each other.
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    max_memory_restart: '300M',
  }],
};