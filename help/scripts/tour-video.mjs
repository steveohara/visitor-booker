// tour-video.mjs: an Astro integration that puts the quick tour video into the built Help.
//
// WHY THIS FILE EXISTS
// The video is a big file made by a script (tests/videos/walkthrough.js) into docs/video/, not a page of the Help, so Astro does not know about
// it. After every build (`npm run build` and `npm run build:site`), this copies it into dist/ beside the PDF, so server.js serves it at
// /help/visit-booker-tour.mp4 and the link next to the PDF link (src/components/SearchWithPdf.astro) can download it.
// With no video recorded yet, nothing is copied and the link is not shown, so a fresh checkout still builds.
import {copyFileSync, existsSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

import {VIDEO_FILENAME, VIDEO_SOURCE} from '../video.config.mjs'

export default function tourVideo() {
  return {
    name: 'tour-video',
    hooks: {
      'astro:build:done': ({dir, logger}) => {
        if (!existsSync(VIDEO_SOURCE)) {
          logger.info(`no ${VIDEO_FILENAME} in docs/video/, so the Help has no video link (record it with: node tests/videos/walkthrough.js)`)
          return
        }
        copyFileSync(VIDEO_SOURCE, join(fileURLToPath(dir), VIDEO_FILENAME))
        logger.info(`copied ${VIDEO_FILENAME} into the built Help`)
      },
    },
  }
}
