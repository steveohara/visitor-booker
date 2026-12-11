# Visit booker: zero build step for the app itself, one Node process, data on a couple of mounted volumes.
# The help site (help/) is the one thing that *does* need a build step -- see the separate stage below --
# because its compiled output is deliberately not committed to git (only its MDX source and screenshots are).

# ---- build the help site (Astro/Starlight) in its own stage, so its node_modules never reach the final image ----
# Node 22 here (the app itself stays on 20): the Help build also makes help/dist/visit-booker-help.pdf with headless Chrome, driven by Puppeteer, which needs Node 22.12 or later.
# Debian's own Chromium (and fonts, including colour emoji for the cover) is used instead of the Chrome Puppeteer would download; build-pdf.mjs starts it without
# the sandbox because the build runs as root.
FROM node:22-slim AS help-build
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*
ENV PUPPETEER_SKIP_DOWNLOAD=1 PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
WORKDIR /help
COPY help/package.json help/package-lock.json* ./
RUN npm install
COPY help/ ./
# docs/video/ holds the quick tour video, which the Help build copies into help/dist/ (help/scripts/tour-video.mjs) for the Video link beside the PDF link
COPY docs/ /docs/
RUN npm run build

# ---- fetch the face-tracking files for the Talk board's camera gestures (public/vendor, not committed to git) ----
# The runtime is a devDependency, so the final image's `npm install --omit=dev` would never get it; this stage runs the
# same `npm run vendor` step as deploy.sh and the final image just copies the result. Needs network access during the build.
FROM node:20-slim AS vendor-build
WORKDIR /v
COPY package.json package-lock.json ./
COPY scripts/ ./scripts/
RUN npm install --omit=optional && node scripts/vendor.js

# ---- the app itself ----
# node:slim (Debian/glibc) rather than alpine: sharp ships prebuilt binaries for glibc, so thumbnails
# just work without pulling in a compiler toolchain for a musl build.
FROM node:20-slim

WORKDIR /app

# Install dependencies first so `docker build` only re-runs this layer when package*.json actually changes.
COPY package.json package-lock.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY . .
COPY --from=help-build /help/dist ./help/dist
COPY --from=vendor-build /v/public/vendor ./public/vendor

# DATA_DIR and PICTURES_DIR point at the two volumes from the README's `docker run` example
# (-v visits:/data -v visit-photos:/pictures), independent of WORKDIR above. Everything lives in /data now (one
# folder per tenant); /pictures is only read once, to copy an older install's gallery in on the first start.
ENV DATA_DIR=/data \
    PICTURES_DIR=/pictures \
    PORT=3000
RUN mkdir -p /data /pictures

# Run as an unprivileged user; it just needs to read/write the two mounted volumes.
RUN chown -R node:node /data /pictures
USER node

EXPOSE 3000
CMD ["node", "server.js"]
