# How we work: the definition of done

## Before you start

- Read how the area already works (the code, the README section, the Help page) and follow its patterns. Reuse helpers.
- Check the other steering files in this folder. They hold decisions that have already been made.
- If the request is ambiguous in a way that matters, ask. Otherwise choose a sensible default and say so afterwards.

## A task is done only when all of these are true

1. **It works**, for the person it is for (check the accessibility rules in `product.md`).
2. **Tests are written and the ones for the area you changed pass** (`node tests/<name>.test.js`), including browser checks in
   Chrome (and WebKit for iPad features). Playwright is installed if it was missing. The **whole** suite (`npm test`) is run
   only when the developer asks for it, not as a routine part of finishing a task. See `testing.md`.
3. **The README is updated** for anything that changes install, build, run, deploy, configuration, endpoints, data or behaviour.
4. **The Help is updated** (page or section, sidebar, index card, any other page that mentions it) and **builds**.
5. **Screenshots are taken or retaken** for every new or changed screen, by a script, and each one has been looked at.
6. **Data safety is handled** for anything new: account deletion, backups, league/booking resets, restarts (`safety-and-data.md`).
7. **Light and dark mode, phone and wide layouts** have been looked at for any visual change.
8. **No em dashes** anywhere you wrote (the check is in `writing-style.md`).
9. **Nothing is left running** that you started (servers, browsers) and temp folders are removed. The developer's dev server is untouched.
10. **Nothing is committed.** The developer commits.

If you cannot do one of these, say which one and why. Do not claim done.

## Working style

- Keep changes small and in the style of the surrounding code. No drive-by refactors. No new dependencies without a reason.
- Fix the cause, not the symptom. If a test fails, find out why before changing the test.
- Look at what you built: take a screenshot, read the Help page as a visitor would, run the steps in the README as written.
- Prefer verifying with the real thing (a real browser, a real server on a test port) to reasoning that it should work.
- **The full suite runs in parallel by default** (`npm test`, see "Running the suite in parallel" in `testing.md`), commonly
  4 to 5 minutes; games under test use a short, rigged length (a couple of seconds), not a real 60-second round, so none of
  that time is spent waiting out a game. What is real is dwell/settle guards (deliberately 600ms to 1.5s) and launching
  real browsers for each UI file. **Run only the test file(s) for the area you are changing** (`node tests/<name>.test.js`)
  and any file that shares the code you touched, every time, including before saying a task is done. **The whole suite is
  run on demand, not automatically**: do not run `npm test` after every edit, and do not run it as a routine last step;
  run it only when the developer asks for it. If a run is clearly going to take a long time and you need to move on, say
  so rather than blocking the session on it.

## How to report back

- Short, plain, direct. Lead with the result. No filler and no restating the question. No em dashes.
- Say what was done in terms the developer cares about (what a person can now do), then the choices made that they might want to
  change, then anything not done or not tested. Be honest about gaps (for example "not tried on a real iPad").
- List assumptions as assumptions, each one easy to reverse. Offer, do not impose, extras.
- Mention that nothing is committed, and what needs restarting (the dev server) to see the change.
- When the developer gives a standing instruction ("keep the Help up to date", "use Playwright"), add it to these steering files so it
  survives into the next session. Put it in `.kiro/steering/`, never in `AGENTS.md`, `CLAUDE.md` or the other agents' files: they only point here.

## Backlog notes

- `tests/` now holds the Boggle checks (`boggle-api`, `boggle-ui`), the Letters and Numbers API checks (`countdown-games`), booking and
  adding pictures to a visit including past weeks (`booking-api`, `booking-ui`), the admin test email and text checks (`messaging-api`, `messaging-ui`), the Numbers game screen (`numbers-ui`), the camera being taken by iPad Head Tracking (`camera-busy`), how hard face tracking works the device and the still backdrop (`camera-load`), addresses and Back/Forward (`history`), app-wide face gestures (`gestures`), the head pointer in Chrome and WebKit (`head-pointer`, with `FACE_STUB` in `helpers.js` standing in for the face model), the word game board checks (`game-board`, `game-board-2`,
  `game-newgame`, `game-keycolours`) and four screenshot scripts (`tests/screenshots/boggle.js`, `games.js`, `messaging.js`, `numbers.js`, `gestures.js` and others). Camera-gesture checks
  need recorded face videos that are not in the repository (`FACE_VIDEOS` folder); without them they are skipped.
- Checks written during early sessions that are **still not in the repository** (they lived in a temporary folder):
  accounts and admin, Talk board, Letters and Numbers **UI** (the API checks are now in `countdown-games.test.js`), leagues, account deletion (API and UI), invites, and the
  older Help screenshot scripts. When you work on one of these areas, bring the matching checks into `tests/` as part of the change.
- The `.run/` folder has a **Run tests** configuration for `npm test`.
