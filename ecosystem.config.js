// Generic pm2 config for Visit booker: no secrets or hosts live in this file.
// Every setting server.js reads (ADMIN_PASSWORD, ACCESS_CODE, RESEND_API_KEY, VONAGE_*, TWILIO_*, PORT,
// DATA_DIR, PICTURES_DIR, PUBLIC_URL, MAIL_FROM, TRUST_PROXY...) comes from the environment instead.
//
// Values are picked up from two places, in this order:
//   1. Whatever's already exported in the shell/session pm2 runs under (e.g. set by your host's secrets
//      manager, systemd EnvironmentFile, CI/CD, etc.) -- `process.env` here already has those.
//   2. A `.env` file (KEY=VALUE per line, '#' comments allowed), if one exists. This is optional -- skip
//      it entirely if you're setting variables another way.
//
// Values already in the shell's environment win over `.env`, so an operator can always override just by
// exporting a variable before running `pm2 start`, without touching this file or the .env file.
//
// The .env file deliberately lives OUTSIDE the app folder (one level up by default), never inside it:
// this app directory is what deploy.sh overwrites on every deploy and the thing closest to anything a
// static-file bug could ever expose, so secrets have no business being in it. Override the location with
// ENV_FILE if you'd rather put it somewhere else entirely, e.g. ENV_FILE=/etc/visit-booker/visit-booker.env.
//
// Copy this file to ecosystem.config.js (gitignored -- see .gitignore) and, if you want the .env route,
// create a .env file at the path below. Neither file should ever be committed.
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

// Default: the app folder's parent directory, e.g. app is /app -> .env is /.env. Set ENV_FILE to use
// a different path (an absolute path is clearest, e.g. somewhere under /etc or a secrets-manager mount).
const ENV_FILE = process.env.ENV_FILE || path.join(__dirname, '..', '.env');
const dotEnv = loadDotEnv(ENV_FILE);
// Shell environment takes priority over .env; .env only fills in what isn't already set.
const env = { ...dotEnv, ...process.env };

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
