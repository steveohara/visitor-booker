# Tests: always included, always run (the whole suite is on demand)

Tests are part of every change. This overrides any general habit of adding tests only when asked: here they are always expected.
The tests for the area you touch always run, as part of doing the work; the **whole** suite is something the developer asks for,
not something you run on your own initiative after every change.

## What "included" means

- **New feature:** new tests in the same change. **Bug fix:** a test that fails without the fix. **Changed behaviour:** update the tests.
- Tests live **in the repository** under `tests/` and run with `npm test`. Do not leave them in `/tmp`.
- Cover the **server API** (rules, permissions, hidden data, edge cases, who can and cannot do something) and the **user
  interface in a real browser** (the actual taps, typing and what appears on screen).
- **Run only the test file(s) for the area you changed** (`node tests/<name>.test.js`), and any other file that shares the code
  you touched. Do this every time, including before saying a task is done, and report the result honestly. If something fails
  and it is not caused by your change, say so and say why you think so.
- **The whole suite (`npm test`) is run on demand, not automatically.** Do not run it after every change, and do not run it as
  a routine part of finishing a task. Run it only when the developer asks for it.

## Layout (create it the first time it is needed)

```
tests/
  helpers.js          start a throwaway server, sign cookies, fake mail, seed data, launch browsers, ok()/until()/shot()
  <feature>.test.js   one plain Node script per feature or area
  screenshots/        scripts that take the Help screenshots (see the docs steering file)
  run-all.js          runs every *.test.js in parallel, prints a summary, exits non-zero on any failure
```

`package.json` gets `"test": "node tests/run-all.js"`. Tests are plain scripts that print `ok` / `FAIL` lines and a final
`... PASSED`, in the spirit of the zero-dependency app. No test framework.

## Running the suite in parallel

Every test file starts its own throwaway app (its own free port, its own temp `DATA_DIR`, see "Never touch real things"
below), so files never share state and can run at the same time. `npm test` (`tests/run-all.js`) takes advantage of that:
it runs several `*.test.js` files at once with a small worker pool, instead of one after another.

- **`npm test`** runs everything with 4 workers by default. Measured on the developer's machine (12 cores, 36 GB RAM, with
  other ordinary apps open) this takes about 4 to 5 minutes, against roughly 20 minutes run one file at a time; both runs
  pass the same 31 files.
- **The default is 4, not the number of CPU cores, on purpose.** Most of the suite's time is in the UI tests, and each of
  those launches one or two real browsers (Chrome and WebKit), sometimes several contexts at once. Tried at 12 workers on
  this machine, the load average went past 100 and 5 otherwise-passing files failed from resource starvation (a slow
  render racing a click, a rate measurement coming out low, a server not answering its first request in time), not from a
  real bug. Going above 4 trades a true result for a faster wrong one, which `testing.md` has never allowed ("do not fix a
  failing test by loosening it"); the same reasoning applies to raising concurrency until a test fails for a reason that
  has nothing to do with what it is testing.
- **`VB_TEST_WORKERS=<n> npm test`** overrides the worker count, for a smaller machine (try 1 to 2) or a bigger one you've
  actually measured (increase it a step at a time and run the full suite twice at each step; only raise it while both
  runs pass cleanly).
- **`npm test -- --serial`** runs one file at a time, closest to the old behaviour, useful if the machine is busy with
  something else or you are trying to tell a real failure apart from a resource one.
- **`npm test -- boggle`** still runs only the files whose name contains "boggle" (any filter works with any of the above).
- A file's own `ok`/`FAIL` lines are printed as one block as soon as that file finishes, so two files running at once never
  interleave their output. Blocks appear in whichever order files finish, not alphabetical; the final Summary is
  alphabetical, same as before.
- This parallelism is for `run-all.js` running whole files side by side. It does not change how a single file behaves:
  within one file, steps still happen in the order the script runs them, and two tests in the same file still run one
  after another, because they usually build on what the one before left behind (the same booking, the same game).

## Playwright

- Use **Playwright** for all browser checks and for screenshots. If it is not installed, **install it** instead of skipping
  the check: `npm install --save-dev playwright-core`, use the system Chrome with `channel: 'chrome'`, and add WebKit
  (the engine behind iPad Safari) with `npx playwright-core install webkit`. It is a **dev** dependency only.
- Run UI checks in Chrome and also in WebKit for anything an iPad uses. Check phone width, the wider layout, and dark mode
  (`colorScheme: 'dark'`) for visual changes.
- Take screenshots and **look at them**. Do not assume a layout is right because the test passed.

## Never touch real things

- Start the app with a **temporary `DATA_DIR`** (for example `fs.mkdtempSync('/tmp/visitor-booker-test-')`), its own
  `PICTURES_DIR`, a port that is not 3000, and `ADMIN_PASSWORD` set. Never point a test at `./data` or the real database.
- **The developer's own dev server runs from IntelliJ on port 3000. Never stop, restart or kill it.** Only kill processes you
  started. Check with `lsof -ti tcp:<port>` and the process's parent before killing anything. Make every test kill its own
  server on exit, and clean up temp folders you made.
- Accounts need `RESEND_API_KEY` set to any value and `RESEND_API_URL` pointing at a local stub that records the mail, so a test
  can read confirmation codes. Never send real email or SMS from a test. `startApp` in `tests/helpers.js` blanks the Resend, Vonage and
  Twilio settings unless a test sets them, and `stubServer` stands in for those services (`RESEND_API_URL`, `VONAGE_SMS_URL`, `TWILIO_API_URL`).

## Making tests reliable

- Dates are relative to today. Do not hard-code them. Opening hours differ by weekday, so pick a slot from `/api/week`.
- To control randomness (the secret word, the letters, the numbers, the target), stop the server (SIGTERM saves), edit
  `db.json`, and start it again. Put that in a helper.
- **A game's length is a request parameter, not a fixed wait.** `minutes` on `/api/game/create` is whatever the test
  passes (Boggle defaults to 1 minute, Connections to 10, the word game to 5, if a test does not set it); a test is never
  sitting through a real round just because a default is longer than it needs. To test what happens when time runs out,
  rig it: either pass a short `minutes`, or use `S.patchDb` to move `deadline` (and, for the word game, `createdAt`) to a
  couple of seconds from now, then `until()` the screen that follows, with a sensible ceiling (`boggle-ui.test.js` and
  `game-newgame.test.js` do this; copy that pattern for a new one). Never add a test that waits out a genuine 30 or 60
  second round in real time.
- Wait for a condition (`until`), not a fixed sleep. But some guards are time-based on purpose: dwell/settle guards ignore
  presses for about 600 ms to 1.5 s, and a repeat press of the same key within 250 ms is ignored. Pace test input to suit.
  These are a real, deliberate part of the app (they stop a stray glance or a dwelling cursor firing twice), not test
  slowness to engineer away: shortening them in the app to make tests faster would weaken the real protection they give an
  eye-tracking or switch-control user.
- **Stub `speechSynthesis`** in browser tests. The real macOS speech engine can freeze the page for 10+ seconds and make tests flaky.
- A button can be re-created by a redraw between the test finding it and clicking it; for those, click inside `page.evaluate`.
- Use more than one browser context to test multi-person features (host and guest, patient and carer), each with its own cookie.
- CSS `text-transform` changes what `innerText` returns; match case-insensitively. A closed `<details>` returns only its summary.
- Do not read a screenshot in the same step that creates it; it may be missing or stale.
- Tool tip: do not start a background process with `&` in a foreground command; it can hang. Run it in the background properly or
  write the output to a file and wait.
- Do not "fix" a failing test by loosening it until it passes. Find out whether it is a real bug, a timing problem or a wrong expectation.
  A test that only fails when several files run at once, and passes alone, is very likely resource contention (see "Running the suite in
  parallel" above): check with `--serial` or a lower `VB_TEST_WORKERS` before assuming the test or the app is wrong.

## Coverage to look for in this app

Permissions (signed-out, signed-in, admin, blocked, another person's data), data that must stay hidden until the right time,
the destructive paths (cancel, delete account, clear leagues, reset bookings) including that backups are handled, restart/upgrade
safety (data and pictures survive a restart), both light and dark, phone and wide, and keyboard-only use.
