# Tests: layout and running the suite

Moved out of `.kiro/steering/testing.md` so it is not loaded every session.

## Layout

```
tests/
  helpers.js          start a throwaway server, sign cookies, fake mail, seed data, launch browsers, ok()/until()/shot()
  <feature>.test.js   one plain Node script per feature or area
  screenshots/        scripts that take the Help screenshots (see the docs steering file)
  videos/             the script that records the quick tour video (see videos/README.md); not part of npm test
  run-all.js          runs every *.test.js in parallel, prints a summary, exits non-zero on any failure
```

`package.json` gets `"test": "node tests/run-all.js"`. Tests are plain scripts that print `ok` / `FAIL` lines and a final
`... PASSED`, in the spirit of the standard-library-first app (see Dependencies in `.kiro/steering/tech.md`). No test framework.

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
- **`npm test -- wordz`** still runs only the files whose name contains "wordz" (any filter works with any of the above).
- A file's own `ok`/`FAIL` lines are printed as one block as soon as that file finishes, so two files running at once never
  interleave their output. Blocks appear in whichever order files finish, not alphabetical; the final Summary is
  alphabetical, same as before.
- This parallelism is for `run-all.js` running whole files side by side. It does not change how a single file behaves:
  within one file, steps still happen in the order the script runs them, and two tests in the same file still run one
  after another, because they usually build on what the one before left behind (the same booking, the same game).
