# Data, privacy and destructive actions

The site holds real people's names, emails, phone numbers, pictures and, on the Talk board, what a patient has said. Treat it carefully.

## Live data and the developer's machine

- **Never read, edit, move or delete `data/`, `pictures/` or `ecosystem.config.js` settings** to "fix" something. Use a throwaway copy.
- **Never stop or restart the developer's dev server** (port 3000, started from IntelliJ). Tell the developer to restart it when a
  change needs it.
- Do not use the real `db.json` for screenshots, examples or tests. Do not paste real data into docs, commits or chat.
- Do not commit unless asked. The developer commits. Leave changes in the working tree and list what changed.
- **`node server.js --clean`** empties `DATA_DIR` on purpose (development only, see README, Running from IntelliJ). It moves the first real data to
  `DATA_DIR.before-clean-<time>` and refuses under `NODE_ENV=production` or a `PUBLIC_URL` that is not this machine. Never add `--clean` to
  `ecosystem.config.js`, the Dockerfile, `deploy.sh` or any server's start command, and never run it against a real `DATA_DIR`.

## Privacy

- Other people's hidden information (game answers before the round ends, contact details, other people's pictures) must never
  reach the client of someone who should not see it. Test that the API does not send it, not just that the page does not show it.
- Contact details are visible only to the person themselves and the admin.
- A blocked account is signed out at once and loses access to boards. Block keeps everything; Delete removes it.
- Talk board: only people added by the board's owner or a helper can see it; everyone else gets "not found". Every action is checked on the server.

## Destructive actions

Every destructive admin action follows the same pattern, so a mistake is hard:

1. A sheet that says **exactly what will be deleted and what will stay**, using real numbers.
2. Something deliberate to confirm: typing a word (`RESET`, `DELETE`) for the big ones, a clear confirm sheet for smaller ones.
3. A **safety copy** of the data in `data/backups/` first (`db-before-<action>-<time>.json`), unless the admin explicitly chooses to erase the
   copies too (account deletion with "also erase from backups").
4. A Help section describing it, and a test that checks what is removed, what is kept and that the safety copy exists.

When you add any new kind of data, ask: what happens to it when an account is deleted, when the league is cleared, when bookings are
reset, when a lobby is abandoned? Handle each case, or write down why not.

## Keeping data safe across deployments

- The deploy must never overwrite or move `DATA_DIR`. `deploy.sh` sends only code, words, public files and the built Help.
- A restart or upgrade must keep bookings and pictures (`tests/tenant-storage.test.js` does this: write data, kill hard, start the new
  version on the same folder, check it is all still there, and migrate an old single-ward `db.json`). Run it when you touch storage or startup.
- A deleted board's data is kept only when its owner asked for a copy: one file in `DATA_DIR/deleted-boards/`, removed after 30 days. "Erase me everywhere" (`/api/platform/erase/*`) must keep working through a restart (its job is in `platform.json`) and its log must never hold an email address; `tests/tenancy-lifecycle.test.js` checks both.
- **Backups** (`scripts/backup.js`) are encrypted with `BACKUP_KEY`, which never goes in a repository, a log or a screenshot, and a copy of which is kept off the server. They hold no secret (`SESSION_SECRET` stays in the environment). `tests/backup.test.js` checks that nothing readable is in a backup, that restores refuse a wrong key, a changed file and an unsafe path, and that erased people stay erased after a restore (`erased.json`, hashes only). Run it when you touch backups, erasure or `platform.json`.
- Each tenant's data is its own folder under `DATA_DIR/tenants/`, and the migration never deletes anything (the old `db.json` is kept as
  `db.json.pre-multitenant`, the old pictures folder is copied, not moved). Keep it that way.
- If a user reports lost data, first work out whether the **files** are missing or the **configuration** (`DATA_DIR`, `PICTURES_DIR`) points
  somewhere new. Do not guess. Give the developer the commands to check on the host.
- Known inconsistency to settle with the developer rather than silently change: `deploy.sh` copies `ecosystem.config.js` to the
  host although its header says it never does. A host-specific copy could be overwritten.

## What leaves the server

- **Timetable from a photo** sends the one photo an admin takes or chooses to DigitalOcean, when they press the button, and nothing else about the board or anyone on it. The photo is not stored or logged. The prompt tells the model not to copy a patient's name, and the screen and the Help ask admins to keep it out of the picture. The privacy notice names DigitalOcean. The key (`DO_INFERENCE_API_KEY`) is only in the environment: never in a data file, a page, a log, a test or a screenshot.
- **Wordcross lucky dip** (only with `DO_INFERENCE_API_KEY`, and only when a player pays for one) sends DigitalOcean the letters on that game's board and on that one player's rack as text, and nothing else: no name, no account, no id. The reply is parsed as data, never trusted (it must pass `wcPlaceWord()` like any move), and neither it nor the request is stored or logged. A lucky dip bought by a person is removed with them (`purgeUser()`, `removeFromGame()`).

## Secrets and security

- Secrets (admin password, API keys, the session secret) come from the environment or `.env` outside the app folder. They are never
  in code, docs, screenshots, test output or commits.
- Passwords are stored hashed (scrypt). Codes are single-use and expire. Keep rate limits and lockouts when you add routes.
- Escape or build DOM safely (`h()` with text nodes). Do not put user text into `innerHTML`.
- Quote and escape anything untrusted before putting it into a shell command.
