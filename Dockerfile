# Visit booker: zero build step for the app itself, one Node process, data on a couple of mounted volumes.
# The help site (help/) is the one thing that *does* need a build step -- see the separate stage below --
# because its compiled output is deliberately not committed to git (only its MDX source and screenshots are).

# ---- build the help site (Astro/Starlight) in its own stage, so its node_modules never reach the final image ----
FROM node:20-slim AS help-build
WORKDIR /help
COPY help/package.json help/package-lock.json* ./
RUN npm install
COPY help/ ./
RUN npm run build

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

# DATA_DIR and PICTURES_DIR point at the two volumes from the README's `docker run` example
# (-v visits:/data -v visit-photos:/pictures), independent of WORKDIR above.
ENV DATA_DIR=/data \
    PICTURES_DIR=/pictures \
    PORT=3000
RUN mkdir -p /data /pictures

# Run as an unprivileged user; it just needs to read/write the two mounted volumes.
RUN chown -R node:node /data /pictures
USER node

EXPOSE 3000
CMD ["node", "server.js"]
