#!/bin/sh
# Copies the files the app needs to run to the host, via scp.
#
# What gets sent:
#   - the app itself: server.js, package.json, package-lock.json, public/, site/ (the front page, its pictures and its script), words/, scripts/ (backup, restore and the operator password tool)
#     (public/ includes public/vendor/, the Talk board's face-tracking files, which
#     `npm run vendor` fetches locally just before the copy -- it is not committed to git)
#   - the Help site, pre-built locally (help/dist/) -- the host only needs the compiled
#     output, never help/src, help/node_modules or Astro's own package.json. It includes
#     visit-booker-help.pdf, the whole Help as one file, made by `npm run build` in help/
#     (headless Chrome, so Node 22.12+ and a Chrome are needed here; if that step fails,
#     this script stops before anything is sent), and visit-booker-tour.mp4, the video
#     tour, which that build copies in from docs/video/ (if one has been recorded).
#   - VERSION, a one-line marker written fresh by this script every run (a UTC timestamp,
#     the current short git commit, and +dirty if there are uncommitted changes), so an
#     admin can check in the app (Admin, any tab, bottom of the page) that a restart really
#     picked up new code. server.js reads it at startup; see APP_VERSION there.
#
# After copying, this script also runs on the host:
#   - `npm install --omit=dev` in the app folder, to pick up any dependency changes
#   - `pm2 restart ecosystem.config.js`, to pick up the new code
#
# What does NOT get sent (deliberately):
#   - node_modules/        -- installed fresh on the host by the npm install step above
#   - data/                -- live booking data; this script must never overwrite it
#   - help/ source, help/node_modules, help/.astro -- only help/dist is needed on the host
#   - ecosystem.config.js, .env -- host-specific pm2 config and secrets; set up once on the
#     host itself (see ecosystem.config.js). The .env file belongs outside this app
#     folder (one level up by default, or wherever ENV_FILE points), never inside it.
#   - .git, .idea, .run, Dockerfile, deploy.sh itself
#
# Usage: ./deploy.sh
set -eu

HOST='fourng@visitingtime.org'
REMOTE_DIR='visit-booker'
KEY="$HOME/.ssh/steve.pk"
SCP="scp -i $KEY -r"

cd "$(dirname "$0")"

echo "==> Checking ssh-agent for $KEY"
ssh-add -l 2>/dev/null | grep -q steve.pk || ssh-add "$KEY"

echo '==> Writing a deploy version marker (VERSION)...'
GIT_HASH=$(git rev-parse --short HEAD 2>/dev/null || echo 'nogit')
DIRTY=''
if ! git diff --quiet 2>/dev/null || ! git diff --cached --quiet 2>/dev/null; then DIRTY='+dirty'; fi
echo "$(date -u +%Y%m%d-%H%M%S)-$GIT_HASH$DIRTY" > VERSION
echo "    $(cat VERSION)"

echo '==> Building the Help site (help/dist/) before sending it...'
( cd help && npm install && npm run build )

echo '==> Fetching the face-tracking files for the Talk board gestures (public/vendor/)...'
npm install && npm run vendor

echo "==> Copying app files to $HOST:$REMOTE_DIR"
$SCP server.js package.json package-lock.json ecosystem.config.js public site words scripts VERSION "$HOST:$REMOTE_DIR/"

echo "==> Copying the built Help site to $HOST:$REMOTE_DIR/help/dist"
ssh -i "$KEY" "$HOST" "mkdir -p '$REMOTE_DIR/help'"
$SCP help/dist "$HOST:$REMOTE_DIR/help/"

echo "==> Installing production dependencies on $HOST"
ssh -i "$KEY" "$HOST" "cd '$REMOTE_DIR' && npm install --omit=dev"

echo "==> Restarting the app on $HOST (pm2 reload ecosystem.config.js --update-env && pm2 save)"
ssh -i "$KEY" "$HOST" "cd '$REMOTE_DIR' && pm2 reload ecosystem.config.js --update-env && pm2 save"

echo '==> Done.'
