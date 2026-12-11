# The quick tour video

A script that records a screen video walking a newcomer through the main features (about seven minutes, 1920 x 1080, no sound,
with captions). It is made by driving a throwaway copy of the app in a real Chrome, so it can be recorded again whenever the screens change.

```bash
node tests/videos/walkthrough.js                  # writes docs/video/visit-booker-tour.mp4 and chapters.txt
OUT=/tmp/tour node tests/videos/walkthrough.js    # somewhere else
PACE=0.6 node tests/videos/walkthrough.js         # a quicker rehearsal to check the steps still work (not for the real thing)
SHOTS=1 node tests/videos/walkthrough.js          # also keep a picture after each step, to look at (the folder is printed at the end)
```

It needs Chrome (as the tests do) and `ffmpeg` on the path. Nothing is sent anywhere: the app is a throwaway copy with its own data folder and
port (never the developer's server on 3000), email is stood in for by a stub, and the pictures are drawn in the page.

## Where it goes

The video is written to `docs/video/`. The Help build (`cd help && npm run build`) copies it into the built Help, and a **Video** link beside the PDF link
downloads it (see `help/README.md`, "The video tour"). So after recording a new one, build the Help again. On a failed run, the script prints the folder holding a
picture of where it stopped.

## What is in it

| Part | On screen |
|---|---|
| Opening | Title card, then a card saying the difference between admins and visitors |
| 1 Admin | Laptop. Make a board, confirm the email code, board details (name, photo, place, notice), visiting hours, timetable, invite someone |
| 2 Visitor | Laptop: open the invitation, create an account, book a slot with a note. Then laptop and phone side by side: sign in on the phone, add a picture to the visit |
| 3 Side by side | Admin laptop and visitor laptop together: what an admin sees of a booking, what a visitor gets if they try the admin pages, then a summary card |
| 4 Games | The Play tab, the New game sheet with every game, and one guess in the word game |
| 5 Talk board | Admin laptop and visitor phone: spell a word, invite the visitor, and see the sentence appear live on both |

## How it works

- `stage.js` is one 1920 x 1080 page that holds the devices as frames (an admin laptop, a visitor laptop, a visitor phone). Each frame is on its
  own host name (`owner.demo.test`, `visitor.demo.test`, `phone.demo.test`, all pointing at this machine by Chrome's `--host-resolver-rules`),
  so each has its own cookies and can be a different person. The stage also draws the pointer, click ripples, captions, labels and title cards, so one recording
  holds the whole timeline.
- The app refuses to be shown in a frame (X-Frame-Options and `frame-ancestors`). That is not changed in the app: only this recording browser takes those
  two headers off the pages it loads (`allowFraming`).
- Frames are taken straight from the browser as high-quality JPEGs and piped to ffmpeg (`startCapture`), because Playwright's own recorder makes small writing soft.
- The phone is a 390 pixel wide frame, so the app lays itself out as it does on a phone. It is not a touch device, so "Take photo" would open the
  page's camera window; the script adds the picture with the "Add a picture" button instead.
- To change what is said, edit the captions in `walkthrough.js` (`tell`, `say`, `card`). Plain UK English, and no em dashes.
- Pauses scale with `PACE`. Keep it at 1 for the real recording: the app's own animations run in real time.
