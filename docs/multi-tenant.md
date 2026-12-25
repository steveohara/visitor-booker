# Boards (tenants): how it works

One server holds many **boards**. A board (a tenant) is one person being visited. It owns all its data in its own folder, and nothing on one board
can be seen from another. This page describes the design as it is. The README has the settings, endpoints and how to run it.

## Data

```
DATA_DIR/
  platform.json              board registry, counters, erasure log and jobs (no personal data)
  erased.json                keyed hashes of addresses erased by "Erase me everywhere", with dates (never addresses)
  backup-state.json          fingerprints kept by scripts/backup.js
  deleted-boards/            a board's db.json, kept `BACKUP_DAYS` (14) days only when its owner asked for a copy
  tmp/                       zips being made for a download (streamed, then removed; emptied at start-up; never backed up)
  archive/                   archived boards, one zip each (ARCHIVE_DIR can put it elsewhere); see Archiving below
  tenants/
    <id>/
      db.json                settings, accounts, visits, blocks, games, Talk boards, leagues
      pictures/              the board's gallery
      booking-photos/        pictures attached to visits
      thumbs/                thumbnails of both
      backups/               daily copies of db.json (gzipped, db-DATE.json.gz), kept `BACKUP_DAYS` (14) days
```

- `platform.json` holds board ids, addresses (slugs), join codes, status, counters (texts used, timetable photos read as `aiReads`, last active), the theme new boards start with (`defaultTheme`, set by the operator), the erasure log and any erasure job in
  progress, and `ai`: the site's choice of AI model for reading timetable photos, the models found on the key, typed prices and the running cost (tokens and dollars, by model and month).
  It holds no names, emails, phone numbers or passwords. An erasure job holds the address while it runs and nothing after.
- Each board's `db.json` holds its own accounts. An email only has to be unique within the board. A person on two boards has two accounts and nothing
  links them.
- The signing key comes from `SESSION_SECRET`; each board's key is derived from it. No key is in any data file or backup. Without `SESSION_SECRET` a key is
  made once in `DATA_DIR/session.key` and a warning is logged.
- The original ward is just the first board, served at the site's root. `MASTER_ACCOUNT`, `ADMIN_PASSWORD` and `ACCESS_CODE` apply to it only.

## Inside the process

- `db` is a stand-in for the current board's data, carried by `AsyncLocalStorage`. Used outside a board it throws. `runIn(T, fn)` and `inTenant(fn)` set the
  board for work that runs later (timers, listeners).
- `save()` writes only that board (atomic rename), plus one dated copy a day.
- Boards are loaded when first used and kept in memory. Live Talk boards and games stay in memory; each live stream carries its board id (`tid`).
- Scanning (erasure, export by address, the operator's list) reads one board at a time without keeping it.

## Addresses and requests

- A board is at `/b/<slug>/...` (a random slug). `/b/<slug>` gets its slash, and `/?b=<slug or join code>` goes on to `/b/<slug>/` (a join code also carries
  `?j=<code>`). The original ward is the app at the root.
- **The site's own address shows a stranger no board.** With `ALLOW_NEW_BOARDS` on, a request at the root with no session gets only `{ generic: true }` from `/api/auth/me` (no name, person, photo, colours or board address), unless it carries an invitation link that checks out. The page then shows a plain sign-in screen, or, if the device remembers a board (`vboard`), asks that board's own address for its name, photo and colours. A board's own address always shows that board.
- **The front page.** With new boards open, a request for exactly `/` with no session and no link meant for the app (`?i`, `?e`, `?j`, `?code`, `?me`) gets the front page in `site/` instead of the app (`showLanding()` in `server.js`; see the README, **Front page**). It names no board and holds no board's data. The sign-in screen is at `/signin`. Nothing under `/b/<slug>/` is ever the front page, and every app address and a waiting board's page carry `X-Robots-Tag: noindex, nofollow`, with `Disallow: /b/` in `robots.txt`, so a board is never offered to a search engine.
- An unknown, closed or mistyped board always gets the same "not found". Slugs and join codes are random; there is no directory or search.
- Every answer carries `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff` and `X-Frame-Options: DENY`. The app page has a content security
  policy (see the README, Security).
- The page works out its board from its address and every call, picture, stream and screen address it makes starts with it (`BASE` and `U()` in
  `public/index.html`). `/api/platform/...` and `/help/` belong to no board.

## Accounts, roles and sessions

- Roles: `owner`, `helper`, `visitor`. `can(user, action)` is the one place that decides what a role may do. A board always has an owner.
- The cookie holds the account id and a token version (bumped when the password changes) and is signed with the board's own key. It is `HttpOnly`,
  `SameSite=Lax` (and `Secure` behind HTTPS) and its path is `/b/<slug>`, so another board never receives it and would not accept it.
- Email confirmation is by 6-digit code, single use, expiring. Wrong codes and passwords share one lockout per address (8 in 15 minutes).

## Making and joining a board

- **Making** (when `ALLOW_NEW_BOARDS` is on and someone can approve): name, email, password; a code is emailed; when the owner confirms it the board is `awaiting` and the
  operator is emailed, with a link to Admin, Operator. **The board opens only when the operator approves it** (`active`; the owner is then emailed the board's address and its join code, with what the code is for); turning it down deletes it and emails the owner.
  Limits per address and per day. A board nobody confirms is deleted after 7 days; a confirmed board waiting for the operator is not deleted for waiting.
  An awaiting board is closed: its address shows a fixed page, every call is a 404, it cannot be found or joined, and it is not archived, reminded or counted as in use.
- **Naming:** a board's name is `config.title` in its own `db.json` (used in emails, texts and the page title) and can be changed at any time from Admin → Board.
  The id and slug never change, and the registry (`platform.json`) holds no name.
- **Joining:** open the invitation link made for you, or use the join code, then make an account on that board. The owner can block or remove anyone, change roles, and make
  a new join code (the slug does not change, so nobody is signed out).
  On the original ward the sign-up code is `ACCESS_CODE` until its owner makes a new code; after that it uses a join code like any board (`codeCycled` in
  `platform.json`). The owner can also make a link for one email address (`POST /api/admin/board/invite-link`) or have it emailed
  (`POST /api/admin/board/invite`). The link carries a signed token (board id, email address, expiry of 24 hours, the board's current join code, signed with the
  board's own key), so it works for that address on that board only, runs out by itself, and is cancelled by a new join code. Nothing about an invitation is
  stored, and the email never holds the join code. A board can send `MAX_INVITES_PER_DAY` emails a day (counted in the board's own `db.json`).

## Board lifecycle

| Action | What happens |
|---|---|
| Disable / reopen | Operator only. Data kept, nobody can enter, live streams close, reminders stop. |
| Archive / restore | Operator, or automatically after months of no use. The board is packed into a zip in the archive folder and removed from the site; restoring puts it back as it was. See Archiving below. |
| Leave | An account deletes itself with its password and `DELETE`. The only owner cannot; they make someone else an owner first, or delete the board. |
| Delete a board | An owner, with password and `DELETE`, after a sheet with real counts. The whole folder goes. A copy of `db.json` (not pictures) is kept `BACKUP_DAYS` (14) days only if asked. |
| Download | An owner gets a zip of the board's data and pictures, without password hashes, codes or device keys. |
| Unused | After `INACTIVE_MONTHS` (2) with no signed-in use the owners are emailed once; after `ARCHIVE_AFTER_MONTHS` (3), and at least 14 days after that email, the board is archived (see Archiving). Nothing is deleted automatically. |

Removing an account always goes through `eraseAccount()`, and removing a board through `deleteTenant()` (archiving ends with it too), so there is one routine to keep correct.

## Archiving

A board nobody has used for `ARCHIVE_AFTER_MONTHS` (default 3, changeable by the operator, stored as `archiveAfterMonths` in `platform.json`; 0 is never) is archived by the
daily check, and the operator can archive any open or disabled board at once. Never the original ward. For the daily check the owners are warned first (`inactiveWarning`, after
`warnAfterMonths()`: `inactiveMonths()`, which is `INACTIVE_MONTHS` or what the operator set, stored as `inactiveAfterMonths` in `platform.json`, but always at least a month, or half a month, sooner than the archive time), and a board is archived at least 14 days after the warning (`ARCHIVE_GRACE_DAYS`),
which also protects a site that has just been upgraded. The operator routes refuse a warning time longer than the archive time (and an archive time shorter than the warning time). With warnings off (`INACTIVE_MONTHS=0`) there is no wait. A manual archive needs neither.

- **The file:** `ARCHIVE_DIR/<id>-<time>.zip` holds `archive.json` (format, the board's registry entry, its name, owners and counts), `board/db.json`,
  `board/pictures`, `board/booking-photos` and `board/backups`. Thumbnails are rebuilt. It is not encrypted and holds password hashes, so the folder is as private as `DATA_DIR`.
- **Order of work:** status becomes `archiving` (closed to everyone), the zip is written to `.partial`, read back and every file checked, then renamed into place, and
  only then `deleteTenant()` removes the board. Any failure puts the status back. After a crash, start-up puts an `archiving` board back and removes the half-made files.
  The folder is refused (and the board left alone) if it holds a file that does not belong, rather than losing it.
- **Restore:** the zip is opened and checked (only expected file names, sizes, CRCs, a readable `db.json`), unpacked beside the tenants and renamed into place, then the
  registry entry is rebuilt from the manifest (only known fields, each checked) and the archive file removed. Same id, address, join code and key, so people stay signed in.
  `lastActive` is set to today, or the next daily check would archive it again. Refused if the id or address is in use.
- **Upload:** the zip is streamed to a `.partial` file (1 GB at most), fully checked, and filed under a name made from its own manifest, so a path in a name is never used.
- **Backups:** `scripts/backup.js` sends each archive once and removes its copies when the archive is deleted (and does nothing if the folder cannot be read).
- **Erasure:** an archived board is not searched by "Erase me from every board". Restore it first, or delete the archive.


## Erasing a person from every board

There is no list of who is on which board, so the tools search every board for an address.

- **"Erase me from every board"** (no sign-in): enter the address, enter the emailed code, see numbers only (no names) including boards that would be deleted
  because the person is their only owner, type `ERASE`. A background job works through the boards one at a time, using `eraseAccount()`, and emails the person
  at the end. Its progress is in `platform.json`, so a restart carries on.
- **"Send me my information"**: the same code and scan, giving one JSON file from every board.
- **The operator** can start the same job on request, with a reference and a statement that identity was checked another way.
- **The log** records an id, dates, counts and outcome, never an address. The one account that runs the original ward is skipped and counted.
- **`erased.json`** keeps a keyed hash of the address and the date, so a restore from an older backup cannot bring the person back: at start-up the app removes
  accounts older than the date whose address matches. `KEEP_ERASED_HASHES=0` keeps nothing (then a restore can bring people back).
- Saved daily copies are scrubbed unless the person chose a safety copy. Safety copies (`db-before-*`) are deleted after `BACKUP_DAYS` too, so the "keep a copy" tick boxes, which show that number, are true. Encrypted off-site backups can hold a person for up to `BACKUP_DAYS` (14) days, and the
  privacy notice must say so.

## Security

1. A handler can only reach the current board's data (`db` throws outside a board).
2. No file holds everyone. A leaked board file or backup exposes one board.
3. Cookies are per board (path and key). Files are served only through a route that has already resolved the board; no static serving of `tenants/`.
4. Live streams are keyed by board and re-checked per account.
5. Secrets (signing key, operator hash, API keys, backup key) are in the environment, never in a board's data or a backup.
6. Rate limits per address for sign-up, code requests, sign-in, joins, erasure and texts. Anyone not signed in may send at most 20 KB.
7. `tests/tenancy.test.js` calls every route in `server.js` with another board's ids, as an owner, a visitor, a same-email account and signed out, and checks
   nothing comes back or changes. `tests/erasure.test.js` checks nothing of an erased person remains in the data folder.

## Costs and limits

- **Texts:** off for a new board until its owner turns them on; a monthly allowance per board; one monthly budget for the site with a kill switch and alerts to
  the operator at 50%, 80% and 100%. Every text goes through `smsSend()`.
- **Space:** one cap on a board's pictures and visit pictures together (`STORAGE_CAP_MB`, or a limit the operator sets for one board, stored as `storageCapMb`). The default is 50 MB. Visit pictures are removed 90 days after the visit. Separately, `MIN_FREE_DISK_MB` (default 1024) stops all picture uploads and new boards when the whole disk is that near full. The original ward has no cap and
  keeps its pictures.
- **The operator** is the master account of the original ward, signed in (Admin, Operator), or a separate identity from `OPERATOR_EMAIL` and `OPERATOR_PASSWORD_HASH` with an emailed code. It sees
  each board's name, its owners' names and email addresses, its address and numbers, never what a board holds (visits, pictures, messages). It can disable and reopen a board, archive one, restore, download, upload and delete archives,
  delete a board (the master account's password is asked for again), set allowances and a space limit for one board, set the budget, the kill switch and the months of no use before archiving, message an owner and start an erasure on request.
  Disabled boards are closed to everyone and keep all their data.

## Operations

One server, Caddy for HTTPS, the app under systemd, hourly encrypted backups to a folder or an S3-style store, a restore drill, and `/healthz` reporting backup
age. The files are in `ops/` and `scripts/`; the README (Operations) has the steps. The setup script and Caddyfile have not been run on a real server in the
repository's tests, so check them the first time.

## Upgrading an older single-ward install

Take a copy of `data/` first. On first start the old `db.json` is split into `platform.json` and `tenants/<id>/db.json`, with the pictures copied (never
moved) and the old file kept as `db.json.pre-multitenant`. Everyone is signed out once, because the cookie path and key change.

## Known limits

- Every board that has been opened stays in memory. A thousand busy boards at 1 to 5 MB each is fine; far more would need idle boards unloaded.
- The guessing guards count by the address the server sees, so `TRUST_PROXY=1` is needed behind a proxy.
- `localStorage` (sound, theme, gestures) is shared by every board in one browser.
- A calendar feed address from one board used on another gives an empty calendar, not "not found".
- The text budget counts texts, not money.
- No second server and no pictures on object storage.
