# How the code is built

## Shape of the project

| Path | What it is |
|---|---|
| `server.js` | The whole backend: one Node process, no framework, built on the Node standard library with as few extra runtime dependencies as make sense (currently `web-push`, for notifications; see Dependencies below). `sharp` is an optional extra for thumbnails. |
| `docs/multi-tenant.md` | How boards (tenants) work: data layout, addresses, accounts, lifecycle, erasure, security, limits. Read it before touching storage, sessions or file paths. |
| `public/index.html` | The whole client: one file of vanilla JavaScript, CSS and HTML. No framework and no build step. |
| `public/vendor/` | Third-party browser files fetched by `npm run vendor` (MediaPipe face model). Git-ignored, never committed. |
| `site/` | The front page (the shop window at `/` for someone who is not signed in) with its pictures (`site/img/`, made from the Help's screenshots by `scripts/make-site-images.js`) and its one script. Plain HTML, CSS inside the file, no framework and no build step. `deploy.sh` ships it. Read the README, **Front page**, before touching it. |
| `help/` | The Help site (Astro + Starlight). Built to `help/dist`, which `server.js` serves at `/help/`. `help/dist` is not committed. `npm run build` there also writes `help/dist/visit-booker-help.pdf` (the whole Help in one file, linked beside the search box), the same way as the OKR Manager help site: headless Chrome through Puppeteer, `help/scripts/build-pdf.mjs`. It needs Node 22.12 or later and a Chrome. |
| `data/` | Live data: `platform.json` and `tenants/<id>/` (each with `db.json`, `pictures/`, `booking-photos/`, `thumbs/`, `backups/`). Git-ignored. Never read, edit or delete it. |
| `Dockerfile`, `deploy.sh`, `ecosystem.config.js` | Deployment. Keep them in step with anything new the app needs at run time. |
| `ops/`, `scripts/backup.js`, `restore.js`, `restore-drill.js` | The server setup script, Caddyfile, systemd units, and the encrypted backup, restore and drill (standard library only). A new thing the app writes to `DATA_DIR` outside `tenants/` and `platform.json` must be added to the backup. |
| `.kiro/steering/` | These rules: the **source of truth** for every coding agent. `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `opencode.json` and `.github/copilot-instructions.md` only point here. Never put rules in those files; when a steering file is added, renamed or removed, update both lists in `AGENTS.md` (`tests/agent-instructions.test.js` checks). |

## Backend conventions

- **Single process, synchronous writes.** `db` is the in-memory data of the **tenant the running request belongs to** (a stand-in over
  `AsyncLocalStorage`; it throws outside a tenant), written whole with `save()` (atomic temp-file rename, plus one dated copy a day in that
  tenant's `backups/`, pruned after 30 days). Do not add a second process, a database or a queue.
- **Tenant data and files.** Use `picturesDir()`, `thumbDir()`, `bookingPhotoDir()`, `backupDir()` and `dbFile()`, never a path built from
  `DATA_DIR` or a shared folder. A listener added with `req.on(...)` or a timer that runs later must be wrapped with `inTenant(...)` or
  started inside `runIn(T, ...)` if it touches `db`. The signing key comes from `SESSION_SECRET` (`secretKey()` is the tenant's); no key goes in
  a data file. A request reaches its tenant through `handle()` (`/b/<slug>/...`, or the original ward at the root); decide what an account may do with
  `can(user, action)` and `accountAdmins()`, never with a role or `ADMIN_PASSWORD` directly (those belong to the original ward only). Remove an account only with `eraseAccount()` and a whole board only with `deleteTenant()`; a live stream or timer that belongs to a tenant carries its tenant id (`talkClients` entries have `tid`).
- **Texts, space and the operator.** Send a text only with `smsSend()` (it checks the site budget, kill switch and the board's allowance, and counts it); never call `smsSendRaw()`. Check `storageFull()` before storing any new picture. A board's counters live on its entry in `platform.json`. Operator routes (`operatorRoute`) show a board's name, its owners' names and emails, its address and numbers (standing instruction from the developer), never what a board holds (visits, pictures, messages). A board is removed from the site only through `deleteTenant()`; archiving (`archiveTenant()`, `restoreArchive()`) packs it into `ARCHIVE_DIR` first and checks the zip. Anything new a board owns must be in that zip, in the backup and in the restore (see `docs/multi-tenant.md`, Archiving).
- **The client lives under a board address.** `public/index.html` works out `BASE` (`/b/<slug>`, or nothing for the original ward) and every URL it builds for the app (a call, picture, live stream, calendar feed, vendor file, history entry) must go through `U(path)`; the router sees `relPath()`, the address without `BASE`. `/api/platform/...` and `/help/` belong to no board and are not prefixed. A new screen address also goes in `APP_PATH`. `tests/boards-ui.test.js` covers it.
- **The front page is separate from the app.** `showLanding()` in `server.js` serves `site/index.html` for exactly `/` to someone with no session, on the site's own address only, when new boards are open, and not when the address carries a link meant for the app (`APP_QUERY`). The sign-in screen is `/signin` (in `APP_PATH` and handled by the client like any unknown address once signed in). Keep it that way: any new link that must reach the app from `/` with a query string either joins `APP_QUERY` or lives on its own path. The page has its own policy (`LANDING_CSP`): no inline script, no inline event handler, nothing from another site; its script is a file in `site/`. Its wording and `FAQPage` data must match (`tests/landing.test.js` checks). A new file in `site/` must be webp, png, jpg, svg or js, at most one folder deep. Every app address is `X-Robots-Tag: noindex`; never let a board's page become indexable.
- **The app page has a content security policy** (`APP_CSP` in `server.js`): one inline script (allowed by its hash, which follows the file), no inline event handlers (`onclick="..."`), nothing from another site, no `eval`. Wire events with `addEventListener` or `h()`, and put any new script in `public/` as a file served from the same address. `tests/csp.test.js` fails if the page breaks under it. A new route is swept automatically by `tests/tenancy.test.js` (it reads the route list from `server.js`), so write it as `p === '/api/...'` like the others.
- **Hardening conventions** (from the penetration test, see README, Security; `tests/pentest-*.test.js` hold them in place). Send a file with `streamFile(res, file)`, never `createReadStream(...).pipe(res)` (an unhandled stream error stops the whole process). Decode a file name from an address with `unescapeName()` (a bad `%` escape throws, and a throw is a 500). Test an email with `EMAIL_RE.test()` only (it checks the length first and cannot backtrack); never run a pattern with a nested or overlapping repeat on text a visitor sent, and check its length before the pattern. `body()` always returns an object, so a handler may read `b.x` without a guard. Work that is heavy on the shared helper threads or memory (password hashing, picture decoding) goes through a `makeGate()`, and a picture is opened only with `limitInputPixels: THUMB_MAX_PIXELS`. A password check is counted with `startAuthAttempt()` before it starts, not only after it fails. Anything keyed by a visitor's address goes through `clientIp()` (it groups IPv6 by /64) and a table that is trimmed (`trimTable`). A plain object keyed by anything a person typed (Talk words) is read with `Object.hasOwn`, never by `obj[key]` alone ("constructor" is a word). A state-changing route is already refused when it comes from another website (`crossSite()`); do not add a route that changes something on GET. A new outbound address the server connects to from a visitor's input needs the three push checks (README, Security). Send a reply that may follow a thrown error through `failRequest()`.
- **Zip files are never built in memory** (standing instruction from the developer). Write one with `zipWriter()` (one entry at a time, each streamed from its file through the compressor into a file on the disk), and send it from that file with `pipeline(fs.createReadStream(file), res)`, removing the file afterwards (`exportBoardFile()` and the board download route are the model; temporary zips go in `EXPORT_TMP`, which is emptied at start-up). Read one with `zipOpen()`: `pipeTo()` and `check()` stream an entry, `read()` is only for the small ones (the manifest and `db.json`). Do not add a function that returns a zip, or a whole file, as a Buffer. `tests/zip-streaming.test.js` checks the server's memory.
- **Files that must survive a crash** (`db.json`, `platform.json`, a backup) are written with `writeFileDurable()` / `writeJsonAtomic()`: a side file, `fsync`, then rename. Do not use a plain `writeFileSync` for them.
- **Passwords** go through `hashPw()` and `checkPw()` only. The scrypt cost is stored in each hash (`SCRYPT_NOW`), so raising it later needs no migration; `needsRehash()` upgrades an older hash when its owner signs in. Never log or return a hash.
- **Text we serve ourselves** (the app page, the Help site) is compressed by `zipped()`, so nothing depends on a proxy doing it. A Help file may be cached for ever only if its name changes with its content (`HELP_HASHED`); everything else is revalidated with an ETag.
- **`server.js` is about 200k characters: never read it whole.** Search it (Grep) and read only the lines you need.
- **The server is the judge.** Validate everything on the server (game answers, permissions, bookings). The client's checks are
  only for quick feedback. Never send other people's hidden data to the client (other players' answers, other people's contact details).
- **Admin routes** are under `/api/admin/` and checked by `isAdmin(req)`. With `MASTER_ACCOUNT` set (and email on) that means a signed-in **admin
  account** (`isAdminUser`); otherwise the `x-admin` password, and with accounts on a signed-in user too. Never check `ADMIN_PASSWORD` directly.
- **Anything tied to a person needs three things:** show it in the admin Users list (`userMetrics`), remove it in `purgeUser`
  (account deletion, and the backup scrub uses the same function), and be counted in the delete sheet. If you add a new kind of
  per-account data and miss this, deletion silently leaves personal data behind.
- Configuration comes from environment variables (see the README's env table). Secrets never go in code, logs or screenshots.
- Dates are `YYYY-MM-DD` and times `HH:MM` in the configured timezone (default Europe/London).
- Games: a word game has no `type`; `letters` and `numbers` games have a `type`. Reuse the game plumbing (`gamesInvolving`, `publicGame`,
  `gameStatus`, `finalizeGame`) rather than building a parallel one.

- **AI (Timetable from a photo).** Everything is in `server.js` under "Reading a printed timetable with AI", on the pattern of the sister project's `lib/ai.js` (DigitalOcean Serverless Inference over `fetch`, OpenAI-style). It exists only with `DO_INFERENCE_API_KEY`. A read never saves: `/api/admin/timetable/read` returns a draft and `/api/admin/timetable/replace` (confirmed, checked again, safety copy first) is the only way it reaches the timetable. Every answer goes through `cleanTimetableItem()`. The model is the operator's choice for the whole site, found by testing (`aiDiscoverModels`), kept with the running cost in `platform.json` `ai`. Never log or return the key, a photo or a raw reply; `redact()` covers the key. Add or re-price a model in `AI_MODELS`. The Wordcross lucky dip (`wcAiMove()`) also uses `aiChat()`, `aiChosen()` and `aiRecordUse()`, but never saves anything the AI says without `wcPlaceWord()` accepting it first, and the search (`wcBestMove()`) always answers when the AI cannot.

## Frontend conventions

- Build DOM with the `h(tag, attrs, ...kids)` helper. Reuse `sheet()`, `confirmSheet()`, `toast()`, `sfx()`, `api()`, `plural()`.
  Do not introduce a framework, a bundler or a new dependency for the client.
- Keep state the user is building (tiles picked, steps taken) in a plain object, not in the DOM, so a redraw cannot lose it.
- **Take photo uses `photoButtons()`**, never a bare file input: a computer's browser ignores `capture` and only shows its file picker, so on a computer (no touch screen) it opens the camera in the page (`cameraSheet()`), and on a phone or tablet the device's own camera screen. A sheet that holds something (a camera stream) lets it go in `close.onClose`. Escape closes every open sheet; the camera window takes Escape first so it closes only itself.
- **Every modal is a `sheet()`** (or `confirmSheet()`). It makes the rest of the page inert while it is open (so Tab, a switch's scan and a screen reader cannot reach what is behind it) and returns focus to the button that opened it. Never append your own overlay to `document.body`. `tests/modal-focus.test.js` covers it.
- **CSS class names must be unique.** Prefix new ones for the feature (`tg-`, `gk-`, `tk-`, `wg-`). Several bugs came from reusing
  `.help`, `.person` and `.hit`. Search the file before naming a class.
- Use the CSS variables (`--card`, `--ink`, `--muted`, `--accent`, `--free`, `--booked`...) so light and dark mode both work.
  Check both.
- Phone width is the default design (a 430 px wide window). Wide screens and iPad on its side must also work.
- Re-rendering the whole app must never wipe something the user is in the middle of typing or building.
- Long timers and polls: stop them when the screen is left (`stopGamePoll`, `tgStop`). A page that keeps polling for ever is a bug.
- **No endless decorative animation.** A looping animation that is only decoration (the drifting backdrop, the glow, the pulsing dot) keeps the screen
  redrawing on every refresh and was measured at about half a processor core. Add any new one to the `html.gx-still` and `(hover:none) and (pointer:coarse)`
  rules next to the aurora backdrop in the CSS, so it stands still while face tracking is on and on every touch screen. An animation that tells the person
  something (a spinner, a loading shimmer, the listening pulse) may keep moving. `tests/camera-load.test.js` checks both.
- **Tooltips are the app's own.** Use `title` on an element (it is swapped for the app's `.apptip` tooltip while it is shown, so never the system's) and do not draw a hover label of your own; the chart tooltip (`showTip`) is the one other. A tooltip must not be the only way to learn something, because a touch screen never shows one. See README, Tooltips.
- **Every screen has an address** (standing instruction from the developer): moving around writes to the browser history so Back and Forward
  work and a landing page can be bookmarked. A new screen, tab or section gets an address in `parseRoute`/`routePath` (and in `APP_PATH` in
  `server.js`), and `syncUrl()` is called when it opens and closes. Back must never do more than a deliberate press would (see `routeTo`):
  sheets and menus close first, boards take two presses, leaving a live game asks first. Cover it in `tests/history.test.js`.

## Camera and face tracking (the whole app: see "Face gestures and head pointer" in the README)

Standing guidance from the developer for anything that reads camera frames:

- **Fire on new frames only.** Use `requestVideoFrameCallback` (Safari supports it), not `requestAnimationFrame`, so a frame is never
  processed twice. Keep the `currentTime` check for the fallback.
- **One model pass per frame.** Gestures (blendshapes) and the head pointer (landmarks) come from the same `detectForVideo` call. Do not add
  a second pass or a second model.
- **Allocate buffers once.** If custom WASM is ever added, do not `_malloc` every frame, and re-read `Module.HEAPU8` after any memory growth.
- **Fit the frame budget.** CPU use goes with the number of model looks a second (each is about 10 to 15 ms of the page and as much of the graphics
  chip). The loop looks 15 times a second with a face in view, 30 when the head pointer follows the head or Settings says Smoother, and 4 while no
  face is in view; a device where a look averages over `CAM_HEAVY_MS` is held to 15. Schedule looks by time (`CAM.due`), never by counting frames,
  or a 20 pictures a second camera gives 10 looks. Keep the picture 640 x 480 (a smaller one was measured and saves almost nothing). Do not add a
  second model pass. A Web Worker moves the cost off the main thread but does not reduce it: only do it if the screen stutters on the iPad.
- **Mirror once.** The model gets the unmirrored picture. Only the preview is mirrored (CSS), and x is turned round once when working out the
  cursor position.

## Dependencies

- Prefer the Node standard library, and keep the number of runtime dependencies as small as it sensibly can be. That does
  not mean none: where hand-rolling something would be slower, riskier or just reinvent a solved problem (cryptography,
  a well-known wire protocol), add the dependency instead, as long as it is **freely distributable** (a permissive licence
  that allows this app's use, e.g. MIT, Apache-2.0, BSD) and you say why in the commit or the steering file. Prefer a small,
  well-maintained, widely used package over a bigger framework.
- Runtime dependencies today: `sharp` (optional, thumbnails) and `web-push` (VAPID-signed, encrypted web push notifications;
  hand-rolling RFC 8291/8292 was judged a worse trade-off than a well-tested dependency, since a subtly wrong encryption
  implementation fails silently and is hard to verify against real browsers). Everything else is a **dev** dependency
  (`@mediapipe/tasks-vision`, test tooling, and `qrcode-generator` (MIT), which only `scripts/make-poster.js` uses to draw the QR code on the A4 poster; the PDF it makes is committed in `site/`). The Docker image installs with `--omit=dev`, so a dev dependency never reaches
  production, but anything in `dependencies` does: keep that list short and justified.
- If something is better done in the browser with **WebAssembly**, do it that way (Chrome is the target where a choice is needed),
  and vendor the files rather than loading them from a CDN.
- Pin versions of vendored or model files exactly.

## Words and licences

- Third-party data (word lists, models) must have a licence that allows use. Keep the licence text next to the data, say what
  was changed, and make the build script repeatable (`words/README.md` is the model).
- Strong profanity and slurs are left out of anything the app suggests or accepts.
