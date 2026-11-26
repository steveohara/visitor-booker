# README, Help and screenshots stay in step with the code

This is a standing instruction. A change is not finished until the README and the Help describe it and the screenshots show it.

## README (`README.md`)

The README is for whoever installs, builds, runs, deploys and maintains the app. Update it in the same change whenever you:

- add or change an **install, build, run, Docker or deploy step** (including `npm` scripts, new files `deploy.sh` must copy, new Docker stages);
- add an **environment variable**, a **route/endpoint**, a **data field** in `db.json`, or a **background job**;
- change how a **feature behaves** (rules, scoring, limits, who can see what);
- add a **word list, model or other data file** (what it is, where it came from, how to rebuild it).

Keep the existing structure (Quick start, Help site, What visitors can do, feature sections, Security, Run with the env table,
Hosting). The "Quick start" and "Run" sections must always work exactly as written on a clean checkout. If you changed them,
run them for real.

## Help site (`help/`)

The Help is for ordinary visitors, carers and the admin, not developers.

- Pages are MDX in `help/src/content/docs/`, listed in the sidebar in `help/astro.config.mjs`. A new page needs a sidebar entry,
  and a card on `index.mdx` if it is a main feature.
- **Every user-visible feature or change is in the Help in the same change:** a new page or a new/updated section, with plain
  UK English, short sentences and numbered steps for tasks. No em dashes, and no ` -- ` either (it is rendered as one); see `writing-style.md`. Say what happens, what the person sees and what to do if it goes wrong.
  No code, no jargon, no internal names.
- Admin-only features go in the Admin pages (an overview, `admin-guide`, and four others: `admin-schedule`, `admin-settings`, `admin-users`, `admin-site`; pick the one that matches where the feature lives in the app), and say what is deleted or kept for anything destructive.
- Update any other page that mentions the changed behaviour (search the Help for it). Stale text is a bug.
- Build it (`cd help && npm run build`) and make sure it passes. Then check the pages open and every image loads: serve the
  app on a test port and fetch `/help/<page>/`.
- `help/dist` is built output and is never committed. Docker and `deploy.sh` build it.

## Screenshots

Every Help page that explains something on screen has screenshots, and they must match what the app looks like now.

- Take a screenshot for each new screen, sheet or state you add, and **retake** the existing ones that a visual change affects
  (for example a colour change retakes every screenshot showing that colour). Look at each picture before keeping it.
- Show them with the `Screenshot` component (`help/src/components/Screenshot.astro`), always with a useful `alt` and a short
  `caption`, and import them from `help/src/assets/screenshots/`.
- Take them with a **script** (Playwright), not by hand, so they can be retaken. Keep those scripts with the tests (see the
  testing steering file), not in `/tmp`.
- Use made-up data in a throwaway copy of the app (its own `DATA_DIR`, see the safety steering file). Never photograph the real
  site. No real names, phone numbers, emails or photos. Pictures are drawn on a canvas.
- Phone shots: 430 px wide window at 2x. Tablet/alphabet-board/Talk shots: 1180 x 820 at 1.5x. Light mode unless the page is about dark mode.
- Crop to what matters. Bottom sheets are captured as the sheet itself (a locator screenshot).
- Save PNGs with **no palette reduction** (it bands the gradients). Files are kebab-case and descriptive.
- Add the new screenshot names to the table in `help/src/assets/screenshots/README.md`.
