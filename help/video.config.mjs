// video.config.mjs: constants shared by everything that touches the quick tour video.
//
// WHY THIS FILE EXISTS
// The video is recorded by tests/videos/walkthrough.js, which writes docs/video/visit-booker-tour.mp4. The Help build copies it into the
// built site (scripts/tour-video.mjs), and the link beside the PDF link (src/components/SearchWithPdf.astro) points at it. Both must agree
// on the file name and on where the file is made, so they are kept in one module (the same idea as pdf.config.mjs).
import {join, resolve} from 'node:path'

/** VIDEO_FILENAME is the name of the video in docs/video/ and in the built Help root. */
export const VIDEO_FILENAME = 'visit-booker-tour.mp4'

/**
 * VIDEO_SOURCE is where the recorded video lives. Builds run from the help/ folder, so the repository's docs/ folder is next door.
 * TOUR_VIDEO is for tests only.
 */
export const VIDEO_SOURCE = process.env.TOUR_VIDEO || resolve(join(process.cwd(), '..', 'docs', 'video', VIDEO_FILENAME))
