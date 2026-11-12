# Visit booker Help

The Help site, built with [Astro](https://astro.build) and [Starlight](https://starlight.astro.build).
It's a separate static site, built on its own and served by the main app at `/help/`.

Pages are MDX under `src/content/docs/`; screenshots and other images live in
`src/assets/screenshots/` (see the README in that folder for how to add and reference one). Site search
is built in via Starlight/Pagefind, so there's nothing to configure.

## Why this isn't part of the root project

The main app (`../server.js`) deliberately keeps its own runtime dependencies to a minimum (currently `web-push`, for
notifications, plus optional `sharp`). This help site needs Astro, Starlight and their own dependencies, so it lives
in its own folder with its own `package.json` and `node_modules`, kept entirely separate from the root project's.

## What's committed and what isn't

Source MDX files, screenshots/images, and config (`astro.config.mjs`, `content.config.ts`, etc.) **are**
committed to git. The compiled output (`dist/`), `node_modules/` and Astro's `.astro/` cache **are not** (see the root `.gitignore`). That means after cloning the repo, or before deploying, you need to build
it yourself:

```bash
cd help
npm install
npm run build
```

This produces `help/dist/`, which `server.js` serves at `/help/`. If you start the main server without
having built this first, `/help` shows a short message explaining how to build it instead of a 404.

## Local preview while writing docs

```bash
cd help
npm install
npm run dev
```

Opens a live-reloading preview (default `http://localhost:4321/help/`) separate from the main app, so
you don't need the main server running just to edit help pages. Run `npm run build` (and restart the
main server, or just reload once it's served the new `dist/`) when you're happy with the changes.
