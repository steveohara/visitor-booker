#!/bin/sh
# Sets up a fresh Ubuntu 22.04 or 24.04 server (a DigitalOcean Droplet, an AWS instance, any machine) to run Visit booker behind Caddy.
# Run it as root, from a copy of this repository:   sudo sh ops/setup-server.sh visits.example.org
# It is safe to run again: it never touches the data folder, an existing settings file or an existing key.
#
# What it does: installs Node 20, Caddy, a firewall (22, 80, 443 only), automatic security updates; makes the `visitbooker` user and the folders
# /srv/visit-booker/app and /srv/visit-booker/data; installs the systemd units and the Caddyfile; makes /etc/visit-booker/visit-booker.env (mode 600)
# with new SESSION_SECRET and BACKUP_KEY values if it is new; turns on the hourly backup timer.
# What it does NOT do: send the app (use deploy.sh, or copy the files to /srv/visit-booker/app), fill in your email, operator and backup-store
# settings, or point your DNS. It prints what is left to do.
set -eu

SITE="${1:-}"
[ "$(id -u)" = 0 ] || { echo 'Run this as root (sudo sh ops/setup-server.sh your.site.name)'; exit 1; }
[ -n "$SITE" ] || { echo 'Give the site name: sudo sh ops/setup-server.sh visits.example.org'; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
APP=/srv/visit-booker/app
DATA=/srv/visit-booker/data
ENVF=/etc/visit-booker/visit-booker.env

echo '==> Packages'
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg ufw unattended-upgrades debian-keyring debian-archive-keyring apt-transport-https
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)'; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi

echo '==> User and folders (the data folder is only created, never emptied)'
id visitbooker >/dev/null 2>&1 || useradd --system --home /srv/visit-booker --shell /usr/sbin/nologin visitbooker
mkdir -p "$APP" "$DATA" /etc/visit-booker /var/log/caddy
chown -R visitbooker:visitbooker /srv/visit-booker
chown caddy:caddy /var/log/caddy 2>/dev/null || true

echo '==> Settings file (made once; never overwritten)'
if [ ! -f "$ENVF" ]; then
  install -m 600 -o root -g root "$HERE/visit-booker.env.example" "$ENVF"
  SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
  BKEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=$SECRET|; s|^BACKUP_KEY=.*|BACKUP_KEY=$BKEY|; s|^PUBLIC_URL=.*|PUBLIC_URL=https://$SITE|" "$ENVF"
  echo
  echo '    ******************************************************************************'
  echo '    COPY THIS BACKUP KEY SOMEWHERE THAT IS NOT THIS SERVER (a password manager) NOW.'
  echo "    BACKUP_KEY=$BKEY"
  echo '    Without it, no backup can ever be read. It is also in the settings file.'
  echo '    ******************************************************************************'
  echo
else
  echo "    $ENVF already exists: left alone"
fi
chmod 600 "$ENVF"; chown root:root "$ENVF"

echo '==> Services'
install -m 644 "$HERE/visit-booker.service" /etc/systemd/system/visit-booker.service
install -m 644 "$HERE/visit-booker-backup.service" /etc/systemd/system/visit-booker-backup.service
install -m 644 "$HERE/visit-booker-backup.timer" /etc/systemd/system/visit-booker-backup.timer
install -m 644 "$HERE/Caddyfile" /etc/caddy/Caddyfile
echo "SITE_ADDRESS=$SITE" > /etc/caddy/caddy.env
mkdir -p /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/caddy/caddy.env\n' > /etc/systemd/system/caddy.service.d/env.conf
systemctl daemon-reload
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile || { echo 'The Caddyfile did not validate: fix it, then run: systemctl restart caddy'; }
systemctl enable --now visit-booker-backup.timer
systemctl enable visit-booker.service
systemctl restart caddy || true

echo '==> Firewall and updates'
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true
# Password logins are switched off only when a key is already in place, so this cannot lock you out.
if [ -s /root/.ssh/authorized_keys ] && ! grep -rqs '^PasswordAuthentication no' /etc/ssh/sshd_config /etc/ssh/sshd_config.d; then
  echo 'PasswordAuthentication no' > /etc/ssh/sshd_config.d/99-visit-booker.conf
  systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
fi

cat <<EOF

Done. What is left:
  1. Point DNS for $SITE at this server's address (Caddy then gets its certificate by itself).
  2. Fill in $ENVF: RESEND_API_KEY, MAIL_FROM, OPERATOR_EMAIL, OPERATOR_PASSWORD_HASH (node scripts/hash-password.js) and the S3_* store (or BACKUP_DIR).
  3. Send the app to $APP (server.js, package.json, package-lock.json, public/, words/, scripts/, help/dist/, VERSION), then:
       cd $APP && sudo -u visitbooker npm install --omit=dev
       sudo systemctl start visit-booker
  4. Check:  curl https://$SITE/healthz   and   sudo systemctl start visit-booker-backup && journalctl -u visit-booker-backup -n 5
  5. Put an uptime monitor on https://$SITE/healthz (see the README, Operations), and run the restore drill (node scripts/restore-drill.js) once now.
EOF
