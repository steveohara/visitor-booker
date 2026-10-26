# How the code is built

## Shape of the project

| Path | What it is |
|---|---|
| `server.js` | The whole backend: one Node process, no framework, **no runtime dependencies** (Node 18+, built-ins only). `sharp` is an optional extra for thumbnails. |
| `public/index.html` | The whole client: one file of vanilla JavaScript, CSS and HTML. No framework and no build step. |
| `public/vendor/` | Third-party browser files fetched by `npm run vendor` (MediaPipe face model). Git-ignored, never committed. |
| `words/` | Word lists and the scripts that build them (`build-common.js`, `build-dictionary.js`, `build-guesses.js`) with their licences. |
| `help/` | The Help site (Astro + Starlight). Built to `help/dist`, which `server.js` serves at `/help/`. `help/dist` is not committed. |
| `scripts/` | Small Node scripts (`vendor.js`). |
| `data/` | Live data (`db.json`, `backups/`, `booking-photos/`, `thumbs/`). Git-ignored. Never read, edit or delete it. |
| `Dockerfile`, `deploy.sh`, `ecosystem.config.js` | Deployment. Keep them in step with anything new the app needs at run time. |
| `.run/` | IntelliJ run configurations. Add one when you add an npm script or a dev step people will run. |

## Backend conventions

- **Single process, synchronous writes.** `db` is an in-memory object written whole with `save()` (atomic temp-file rename, plus
  one dated copy a day in `data/backups/`). Do not add a second process, a database or a queue.
- **The server is the judge.** Validate everything on the server (game answers, permissions, bookings). The client's checks are
  only for quick feedback. Never send other people's hidden data to the client (other players' answers, other people's contact details).
- **Admin routes** are under `/api/admin/` and require the `x-admin` password. With accounts on, a signed-in user is needed too.
- **Anything tied to a person needs three things:** show it in the admin Users list (`userMetrics`), remove it in `purgeUser`
  (account deletion, and the backup scrub uses the same function), and be counted in the delete sheet. If you add a new kind of
  per-account data and miss this, deletion silently leaves personal data behind.
- Configuration comes from environment variables (see the README's env table). Secrets never go in code, logs or screenshots.
- Dates are `YYYY-MM-DD` and times `HH:MM` in the configured timezone (default Europe/London).
- Games: a word game has no `type`; `letters` and `numbers` games have a `type`. Reuse the game plumbing (`gamesInvolving`, `publicGame`,
  `gameStatus`, `finalizeGame`) rather than building a parallel one.

## Frontend conventions

- Build DOM with the `h(tag, attrs, ...kids)` helper. Reuse `sheet()`, `confirmSheet()`, `toast()`, `sfx()`, `api()`, `plural()`.
  Do not introduce a framework, a bundler or a new dependency for the client.
- Keep state the user is building (tiles picked, steps taken) in a plain object, not in the DOM, so a redraw cannot lose it.
- **CSS class names must be unique.** Prefix new ones for the feature (`tg-`, `gk-`, `tk-`, `wg-`). Several bugs came from reusing
  `.help`, `.person` and `.hit`. Search the file before naming a class.
- Use the CSS variables (`--card`, `--ink`, `--muted`, `--accent`, `--free`, `--booked`...) so light and dark mode both work.
  Check both.
- Phone width is the default design (a 430 px wide window). Wide screens and iPad on its side must also work.
- Re-rendering the whole app must never wipe something the user is in the middle of typing or building.
- Long timers and polls: stop them when the screen is left (`stopGamePoll`, `tgStop`). A page that keeps polling for ever is a bug.

## Dependencies

- Prefer the Node standard library. Add a dependency only when there is no sensible alternative, and say why.
- Runtime dependencies are `sharp` only (optional). Everything else is a **dev** dependency (`@mediapipe/tasks-vision`, test tooling).
  The Docker image installs with `--omit=dev`, so a dev dependency never reaches production.
- If something is better done in the browser with **WebAssembly**, do it that way (Chrome is the target where a choice is needed),
  and vendor the files rather than loading them from a CDN.
- Pin versions of vendored or model files exactly.

## Words and licences

- Third-party data (word lists, models) must have a licence that allows use. Keep the licence text next to the data, say what
  was changed, and make the build script repeatable (`words/README.md` is the model).
- Strong profanity and slurs are left out of anything the app suggests or accepts.
