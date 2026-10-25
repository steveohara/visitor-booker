# Visit booker

A tiny visiting-slot booker for friends and family. No accounts, no app to install, just share one link.

## Quick start
```bash
npm install
npm run vendor     # optional: fetches the face-tracking files for the Talk board's camera gestures
ADMIN_PASSWORD='something-long' RESEND_API_KEY='re_…' MAIL_FROM='Visits <visits@yourdomain.com>' node server.js
```
Visitors open `http://localhost:3000/` and sign up; you open `/admin`. (No Resend account yet? Use `ACCESS_CODE='sunflower'` instead of the two mail settings for a simple shared password and share `http://localhost:3000/?code=sunflower`.) The server reads `public/index.html` once at startup, so **restart it after editing the page**.

Visitors and admins can also open **Help** (linked from the sidebar and from the sign-in screen) for a
searchable guide to using the site -- see **Help site** below for how to build it; it's a separate,
one-off build step and isn't required to run the booker itself.

## Help site
A full help site lives in `help/`, built separately with [Astro](https://astro.build) and
[Starlight](https://starlight.astro.build). It covers booking, managing visits, accounts/email, SMS
reminders, photos, the word game, the Talk board, and an admin guide, with full-text search built in (via Starlight's
bundled [Pagefind](https://pagefind.app)).

It's a deliberately separate project (its own `package.json`, its own `node_modules`) so the main server
stays dependency-free. **Its compiled output isn't committed to git** -- only the MDX source pages and
screenshots are (see `help/src/content/docs/` and `help/src/assets/screenshots/`). Build it once before
starting the server (or as part of your deploy):
```bash
cd help && npm install && npm run build
```
This writes `help/dist/`, which `server.js` serves at `/help/` -- reachable without signing in or
entering an access code, so it works from the login screen as well as from inside the app. If you start
the server before building it, `/help` shows a short message with the command above instead of a 404.
The included `Dockerfile` builds it automatically as part of the image, so this step is only something
you need to remember when running the app directly with `node server.js`.

See `help/README.md` for how to preview changes live (`npm run dev`) and how to add a screenshot.

### Running from IntelliJ
Shared run configurations live in `.run/` and appear automatically in the Run/Debug dropdown once you
open the project (requires the bundled **Node.js** plugin to be enabled: *Settings → Plugins*):
- **Build Help** -- runs `npm run build` inside `help/`, same as the command above.
- **Install Help deps** -- runs `npm install` inside `help/`; use this once (or after changing
  `help/package.json`) before **Build Help** will work.
- **Help Dev Server** -- runs `npm run dev` for a live-reloading preview while editing help pages.
- **Fetch Talk camera files** -- runs `npm run vendor` in the project root (see **Talk board → Camera gestures**).
- **Visit booker** -- runs `server.js` and, as a "before launch" step, runs **Build Help** first, so the
  help site is always present when you start the app from the IDE.

The first time you open the project, IntelliJ needs a Node.js interpreter configured (it'll prompt you,
or set one at *Settings → Languages & Frameworks → Node.js*); the npm configurations above use whichever
interpreter the project is set to. Then run **Install Help deps** once, and **Visit booker** from then on.

## Look & feel
A bold "aurora" theme: a gradient hero with the person's photo and name, glass cards, spring animations, light and dark modes (follows the device), and sound effects (switch off in **Settings**). On a desktop-width screen the header and tabs become a left-hand panel with the content on the right; on a phone the header stays compact and only the content scrolls (and hides entirely during a live word game, to leave room for the keyboard). Motion respects "reduce motion".

## What visitors can do
- See the week's visiting slots and who's coming (names can be hidden in settings). A one-line summary of the booking rules (slot length, people per booking, bookings per slot, how far ahead) is shown above the slots.
- **Overview**: a calendar of the next four weeks where every slot is a small pip (free, booked, yours or closed), so availability is clear at a glance. Tap a day to see and book its slots. **List** is the classic day-by-day view.
- Tap a free slot → name (remembered), optional phone number, party size, note → **Book**. If SMS reminders are turned on (see **SMS reminders**) and the number is a UK mobile, a tick-box offers a reminder text on the morning of the visit.
- **Repeat**: "Every Tuesday for N weeks" in the same form. Full or blocked weeks are skipped and reported.
- **Pictures on a booking**: attach a photo (e.g. one of you together) when booking, or later via the dashed **📷 Add photo** pill beside **You** in the slot, or from **My visits**. On a phone **Take photo** opens the camera. Up to 4 per visit; past visits can still have pictures added. Thumbnails show in the slot. Tap one for the full-size view (swipe to browse) and a **Delete picture** button.
- **My visits**: upcoming visits (manage pictures, cancel one, or cancel "this and all later repeats") plus **Past visits**, where pictures can still be added.
- Cancel their own upcoming visits (visits that have already happened can't be cancelled, only given pictures). Every delete or cancel asks for a clear confirmation first, and successful actions play a short sound (mute it in **Settings**).
- A personal link (`/?me=…`) to manage their bookings from another device, and a calendar subscription (`/ics/<key>.ics`).
- **Photos**: a mosaic gallery of whatever's dropped into `pictures/`, grouped by month (thumbnails are made automatically); tap one for a full-size view with swipe/arrow-key browsing. Above it, **Visit memories** shows the pictures people attached to their own visits as polaroids (admins see everyone's). The latest gallery photos also peek out of the header.
- Tap the person's photo in the header for a full-size view.
- **Settings**: a "Play sounds" toggle (works with or without accounts), and, once signed in, **Account settings** to change your name, email or password — changing the email or password needs your current password typed again, and a changed email only takes effect once you enter the confirmation code sent to the new address.
- **Play** (once signed in; see **Word game** below): start or join a live word game with other registered visitors, and a league table of points, wins and games played.
- **Talk** (once signed in; see **Talk board** below): a shared alphabet board for someone who can't speak, mirrored live to everyone added to it.
- The header stays put and only the slot list scrolls; the scroll position is kept when things refresh.

Without accounts, identity is a random key in the browser's localStorage, so nobody signs up, and if someone loses it you can cancel for them from admin. With accounts switched on (see **Accounts and email**) people sign in instead.

## Word game
Once accounts are on (see **Accounts and email**), signed-in visitors can play a live, Wordle-style word game together from the **Play** tab:
- Anyone signed in — the person being visited or a visitor — can start a game from **Play → Games → New word game**, choosing how long the round runs (in minutes) and who to invite from the other registered, confirmed accounts.
- Everyone races the same secret 5-letter word against the same deadline. Joining partway through just means less time, since the clock started when the game was created, not when each player joins.
- Up to 6 guesses each, checked against a bundled list of common English words. Guesses are private: nobody can see anyone else's letters until the round ends (either everyone still playing has finished, or the deadline passes), at which point every player's guesses and the answer are revealed to the whole group.
- **Scoring**: a solved round scores `100 − 15 × (guesses − 1)` points (never less than 20: 100, 85, 70, 55, 40, 25 for 1 to 6 guesses) plus a speed bonus of up to 30 that falls in a straight line from 30 (solved the moment the player joined) to 0 (at the deadline), measured against the whole round length (`pointsFor()` in `server.js`; the constants are `SCORE_*`). Not solving it in time (or running out of guesses) scores nothing. The most a round can earn is 130. The League tab explains this to players in a *How the league is scored* panel, filled from the `scoring` the league endpoint sends so the page and the server cannot disagree. **Clearing the league (admin):** `POST /api/admin/league/reset` (the *Clear the league table…* button on the League tab when signed in as admin, and in Settings → Danger zone) removes every account's `gameStats`, records `leagueResetAt` (the League tab then says "Counting rounds finished since …") and first saves `backups/db-before-league-reset-<time>.json`. Games and their per-player points are kept. Anyone who joined but didn't finish before the deadline is still recorded as a loss, so the league reflects everyone who played, not just whoever happened to finish first.
- **Play → League** shows a standings table (games played, wins, average guesses, total points) across everyone who's played, ranked by points.
- **Voice**: works by typing on any device, with two layers of voice support for anyone who can't use their hands — spoken read-back of each guess's result and the final reveal (works everywhere, including iOS Safari, via the browser's built-in text-to-speech), and a microphone button for speech-to-text where the browser supports it (desktop Chrome/Edge, Android Chrome). Where speech-to-text isn't available, the device's own keyboard dictation (e.g. the mic key on the iOS keyboard) still works on the guess field with no extra setup.
- The live game screen polls every few seconds while open, and hides the page header on phones to leave more room for the on-screen keyboard.

- **Alphabet board by default.** Opening a game opens a full-screen board unless the player chose *Use the device keyboard instead* in its menu (`localStorage.vgameboard = 'off'`; *Open the alphabet board* on the game screen turns it back on). It is the same style as the Talk tab (outside `#app` so the game's refresh can't disturb a scan or dwell): the guess grid with the game's colours on one side, and on the other only A to Z, Delete, Clear and Guess, with no suggestions, numbers or punctuation. Keys are chosen by looking/touching or by the board scanning (one-switch), in A-Z, commonest-first or keyboard order, and the letter keys are coloured after each guess by the best result that letter has had (green beats yellow beats grey, so a key never goes backwards; a letter only ever grey is absent), with the result also in each key's accessible name; camera gestures can be assigned to Guess, Delete, Clear, Select or New game using the same face model, hold time and thresholds as the Talk board. Settings and the camera choice are stored on the device (`localStorage`), not on the server, and are separate from any Talk board's. The top bar shows a how-to-play blurb (`.gk-about`) at 960 px wide or more; a `ResizeObserver` (`gameAboutFit`) hides it, keeping its space, whenever it would not fit in full beside the title and chips. It shares the Talk board's scanning and camera code; Closing takes two presses; a hardware keyboard also works. When the player's round is over, one big **New game** key replaces Delete/Guess/Clear (ignored for 1.5 s after it appears). It calls the existing `POST /api/game/create` with the same invited players (the host included, the player excluded) and the same length in minutes, then switches the open overlay to the new game (`gameBoardSwitch`) so the camera and scan keep running. The `newgame` gesture action does the same and is off by default. The normal game screen has a *New game with the same players* button once a game has ended.

The word list lives in `words/5letter.txt` (one word per line) and ships with the app — no setup needed. If that file is ever missing or unreadable, the server logs a warning at startup and the **Play** tab's game features are disabled; everything else keeps working.

## Talk board
An alphabet board for someone who is paralysed and non-verbal, used by looking at, touching or scanning to letters. It is a real-time chat feature with accessibility built in. Everyone added to a board sees the sentence being spelled out live and can help; every sentence that is said is kept in a history they can scroll back through. Only with accounts on (see **Accounts and email**), and only for signed-in, confirmed, unblocked users. Full instructions for carers are in the Help site (**Talk board**).

- **Boards.** **Talk → New board** creates one; its creator is the **owner**. The owner and anyone with **Can type and correct** can edit it, spell for the patient, change settings and add people; **Watch only** people see the sentence and history but get no keys. Up to 5 boards per person. Only the owner can delete a board.
- **Spelling and correction.** Large, well-spaced keys (letters, numbers, punctuation), word suggestions, a key to finish the word and one to say the whole sentence. Every edit is applied by the server in order, so correction is always safe with several people attached: **Delete** (a letter, then reopen the previous word), **Undo** and **Redo** (every change, including a wrong suggestion or *Clear all*), **Clear word**, **Clear all**, and tapping any word in the sentence to fix just that word. Past sentences can be said again or brought back to change.
- **Inviting.** An **Invite** button sits in the board's top bar beside History and Close, shown to the owner and to anyone who can type. It opens a full-screen invite flow built for eye tracking and dwell: large name tiles (paged with big buttons rather than scrolled), then two very large choices, **Just watch** and **Can type and help**, then a confirmation. Only existing, confirmed, unblocked accounts can be added. The person is emailed (best effort, at most one an hour per person per board) and the board appears in their Talk tab. A short quiet period after each screen change ignores a press that is really a dwell still resting on the previous button. The flow is also scannable with a single switch. Removing people stays in **Menu → People on this board**.
- **Gesture limits (measured).** The bundled face model returns no score at all for tongue out, and always returns 0 for nose wrinkle even on clear photos of one, so neither is offered (they were in an earlier version and could never fire). Pursed lips (0.83 to 1.0 against about 0 at rest) and frown replace them. A frown is ignored while smiling, because a broad smile reads as pulled-down brows (0.84 on a smiling test photo). Boards saved with the old gestures are migrated on startup. For tongue and nose, iPadOS 26 Head Tracking can map them at system level (unverified on a given iPad). A web page cannot be told that a native gesture happened: the system turns it into an ordinary action and the page only sees the result (typically a tap), which the board already accepts (in scan mode a tap anywhere is a one-switch select). One source reports that Head Tracking turns Eye Tracking off; not confirmed against Apple's documentation.
- **Conversation.** What is said is kept as a chat history (up to 1,000 messages per board), shown as bubbles: your own on the right, everyone else's on the left with their name. Every device sees every message live, and a message from someone else is also shown above the sentence, highlighted for a few seconds, counted on the History button while History is closed, and announced by a soft chime on devices that do not speak it aloud. The list opens on the newest message and stays there as messages arrive, like a messaging app; scrolling back to read is never interrupted, and a **↓ Latest** button returns to the end. On the patient's iPad the list starts closed so the keys stay large (open beside the keys from about 1300px wide); on a phone it replaces the keys while open. A board has a single shared sentence, so a helper's message is spoken on the patient's behalf and attributed to the helper; there is not yet a separate channel for a visitor to write to the patient.
- **Suggestions.** From a bundled list of the 20,000 commonest English words, plus words and word pairs learned from what has been said on that board, which are offered first. Care words (pain, nurse, thirsty…) are lifted so they appear early.
- **Speech.** The server announces what was said; each *device* decides whether to speak it, using the browser's text-to-speech. A board's owner's device speaks by default, others stay quiet unless turned on (**Menu → Voice**). A word is said as it is finished (optional) and the sentence on request. Browsers only allow speech after a first touch, so the board asks for one. The header always says whether the voice is on, speaking or has failed (and why), and **Menu → Voice → Try the voice** reports the real outcome, because a talking device that goes silent without saying so is the worst failure this feature can have. Speech is untested on a real iPad; see **Notes for iPads**.
- **Choosing keys.** Two modes, set per board: **Look at or touch a key** (iPadOS Eye Tracking, Dwell Control, Switch Control or a finger do the detecting; the page just supplies big, accessible buttons), and **Board scans by itself** (highlights rows, then keys; any tap, Space/Enter or a gesture picks). Three key orders: A to Z, commonest first, keyboard. A hardware keyboard also types for a helper.
- **Camera gestures (optional).** Blink, eyebrows up, smile, pursed lips, frown and open mouth, recognised on the device with Google's MediaPipe Face Landmarker running as **WebAssembly**, mapped per board to actions (pick, take first suggestion, say sentence, undo, delete, finish word). Each gesture has to be held for a set time and then released before it can fire again, with live meters to tune thresholds. Camera frames are processed in the browser and never sent anywhere.
- **Live updates.** Server-Sent Events (`/api/talk/stream`, no extra dependency) with a polling fallback, so a dropped connection or a server restart catches up by itself. The open connections are held in the server process's memory, so this needs the single-process setup described under **Run**.
- **Data.** Boards (the sentence being built, undo steps, history of up to 1,000 sentences, learned words, settings and members) are stored under `talk` in `db.json`, written a moment after typing and straight away for anything that matters; a shutdown flushes pending changes. The history is private to the board's members, but it is a record of what a patient has said, so treat `DATA_DIR` backups accordingly.

### Camera gestures: build step
The face-tracking runtime is **not committed to git** (about 30 MB) and the camera feature shows "files are missing" without it. Fetch it once:
```bash
npm install
npm run vendor
```
This copies the WebAssembly runtime from the `@mediapipe/tasks-vision` dev dependency (Apache-2.0) into `public/vendor/mediapipe/` and downloads Google's `face_landmarker.task` model (Apache-2.0) once. `server.js` serves it from there (gzipped and cached), so it works without internet access at runtime and nothing loads from a third-party CDN. The Dockerfile does this in its own build stage (it needs network access while building) and `deploy.sh` does it before copying files, so the step is only something to remember when running `node server.js` directly. Camera access needs **HTTPS** (or `localhost`).

Everything else on the Talk board works without this step.

### Word list
`words/common-words.txt` is derived from the OpenSubtitles-based [FrequencyWords](https://github.com/hermitdave/FrequencyWords) list (**CC BY-SA 4.0**, so the adapted list is shared under the same licence). `words/README.md` records what was changed, and `node words/build-common.js` rebuilds it. If the file is missing, the server logs a warning and the board only suggests words it has learned.

### Notes for iPads
Eye Tracking, Dwell Control and Switch Control are iPadOS features and are set up in the iPad's own **Settings → Accessibility**. On an iPad every browser, including Chrome, uses Apple's WebKit engine, so use Safari-compatible features only; WebAssembly is supported. **Not yet tested on a real iPad:** spoken output (it is verified in desktop Chrome and in WebKit, the engine iPad Safari uses, but not on the device), and whether the browser can use the front camera while iPadOS Eye Tracking or Head Tracking is also using it. If it cannot, the board still works fully with the iPad's own features and the camera gestures can be left off.

## What you (admin) can do at `/admin`
- Settings: the name of the person being visited (shown boldly throughout, with an optional photo), title, ward/location, notice (ward rules, what to bring), a custom browser-tab favicon, slot length, bookings per slot, max people per booking, how far ahead, visiting hours per weekday.
- Sign in at `/admin` (or the Admin tab) with `ADMIN_PASSWORD`; the browser remembers it for the session.
- Tap any slot: see contacts/notes and booking pictures (tap to enlarge or delete), cancel bookings (or a whole series), block the slot, or book on someone's behalf.
- **Book on someone's behalf**: from a slot, **Book for someone** lets you pick an existing, confirmed account to book against (so that visitor gets the normal confirmation email and reminders) or leave it as a new guest visitor, with optional phone and email fields either way. Typing a guest email never creates an account — it's just contact info, same as the phone field.
- **Reset all bookings** (Settings → Danger zone): deletes every booking and its pictures, keeping settings, hours and blocked slots. You must type `RESET` to confirm, and a copy of the data is saved first as `backups/db-before-reset-<time>.json`.
- **Sign out** from the Admin tab.
- **Users** (Admin → Users, with accounts on): see **Accounts and email** below for what you can do here.
- **Insights** (Admin → Insights): headline numbers (upcoming visits, this week, different visitors, how full the next 14 days are, pictures shared), visits per week, a busiest-days-and-times heat map, regular visitors and a visitor timeline. Charts have hover/keyboard tooltips and a "View as table" fallback.
- "Close day" for procedures/rest days, with a reason visitors see.
- A private calendar feed of **all** visits to subscribe to on your phone.

Uploaded images for settings (favicon, person photo) are resized/compressed in the browser and stored as data URLs inside `db.json`.

## Photos
Drop image files (`.jpg`, `.png`, `.gif`, `.webp`) into `pictures/` (default: a folder next to `server.js`, or set `PICTURES_DIR`) and they show up in the **Photos** tab automatically, newest first. Other file types (video, HEIC) are skipped, as most browsers can't display them inline anyway.

Admins don't need file access: signed in as admin, the **Photos** tab has **Take photo** / **Choose picture** buttons that add to the gallery, and opening any gallery photo shows a **Delete picture** button (with a confirmation). Deleting also removes its thumbnail.

### Thumbnails
Thumbnails (480px squares) are stored in `DATA_DIR/thumbs`, never in the pictures folder. They are:
- created the first time anyone loads the Photos tab, and for any new file shortly after it appears in the folder (the folder is watched; also a sweep at startup);
- deleted when their picture is removed from the folder.

This needs the optional [`sharp`](https://sharp.pixelplumbing.com/) package (`npm install`; the Dockerfile does it). Without it the app still works and the gallery shows full-size images.

## Booking pictures
Pictures attached to bookings are resized in the browser (max 1600px) and stored as files in `DATA_DIR/booking-photos`, with small thumbnails built on demand in `booking-photos/thumbs`. Only the visitor who made the booking (by their device key) and admins can see or change them; other visitors just see "Booked". Cancelling a visit deletes its pictures. Include `DATA_DIR` in your backups. It now holds more than `db.json`.

## Accounts and email (optional)
Set `RESEND_API_KEY` (from [Resend](https://resend.com)) and the site asks everyone to **sign up or sign in** before they see anything:
- **Sign up** with name, email and a password (8+ characters). We email a **6-digit code**; the account only works once the code is entered. Codes last 30 minutes, allow 5 tries, and can be re-sent (once a minute) from the same screen.
- **Sign in** with email + password. An unconfirmed account can't sign in; it's sent back to the code screen with a fresh code. **Forgot password** emails a code to set a new one (this signs out every other device).
- **Sessions** last 30 days (signed, HttpOnly cookie). Your visits belong to your account, so they follow you to any phone or computer. **Sign out** is the button at the top right of the header on every tab.
- **Existing visitors keep their bookings:** the first time someone signs in on a browser that was used before accounts, bookings made from that browser are moved onto the account (once per browser).
- **Manage accounts (admin):** Admin → **Users** lists every account, sorted by name (ignoring capitals) unless you pick another order (name, email, joined, last sign-in, visits, games played, Talk messages, either way round). Each card shows the email, the phone number from their most recent booking (accounts have no phone field of their own), confirmed / unconfirmed / blocked, joined and last sign-in, and what they have contributed: visits (and how many are coming up, and pictures), games (played, won, points, started) and Talk (boards owned, boards they are on, messages). `GET /api/admin/users` returns these numbers (`userMetrics()` in `server.js`). **Resend code** (shown beside Block for anyone who hasn't confirmed yet) emails them a fresh confirmation code. **Reset password…** emails them a password-reset code (the same one "Forgot password" sends) — admins never set or see the password itself, only the account owner can actually choose a new one. **Block…** signs the person out immediately and stops them signing in again; their bookings stay. **Unblock** reverses it. **Delete…** removes an account for good (`POST /api/admin/users/delete`, `purgeUser()` in `server.js`); the sheet lists what goes and the admin must type `DELETE`. It deletes the account, its visits and their pictures (files too), its league record, the word games it started and the Talk boards it owns with their whole history. On games and boards owned by other people it is only taken off, and its messages on another person's board stay, without a name (shown as “Former member”), because they are part of that person's conversation. The saved daily copies in `data/backups` still hold the account, so by default (the sheet's tick-box, `eraseBackups`) the account is erased from them too and no copy is kept; unticking it saves `backups/db-before-delete-user-<time>.json` first so the deletion could be undone by restoring it. Open Talk streams for the person end at once. Unconfirmed sign-ups are cleared after 7 days.
- **Change your own details:** signed in, the **Settings** tab lets anyone update their name, email or password. Changing the email or password needs the current password typed again (so a session left open on a shared device can't take over the account), and a changed email needs the confirmation code sent to the new address before it takes effect.
- **Emails:** a **confirmation** with an `.ics` calendar invitation attached whenever someone books (one invitation covering every visit when they repeat), and a **cancellation** email with a cancel `.ics` that removes the visit from their calendar, whether they cancelled or an admin did. Every email carries the person's photo and name in its header (if you've set a photo in Settings), a button linking back to the site, and a booking confirmation also includes any picture attached to the booking. Email trouble never stops a booking; it's logged on the server.
- **Daily reminders:** every day at **04:00 UTC** the server emails everyone with a confirmed account who has a visit booked that day (same look as the booking confirmation). "That day" is worked out in the booker's configured timezone, the same as the slot list. Only visits tied to a confirmed, unblocked account can get a reminder — there's no accounts, no reminders (and no other mail).

**`ACCESS_CODE` as an invitation code:** if you also set `ACCESS_CODE`, creating an account requires it. The sign-up form has an **Access code** field; a wrong or missing code means no account and no email, the person is returned to the sign-in screen with "Account creation is blocked", and repeated wrong codes lock that address out for 15 minutes. People who already have an account sign in as normal without it. Share `https://your.site/?code=sunflower` and the field is pre-filled. To use admin features you need an account first, then the admin password on top.

**Resend setup:** create an API key, then **verify a domain** in Resend and set `MAIL_FROM` to an address on it. The default sender (`onboarding@resend.dev`) only delivers to your own Resend account address, so it's for testing only (the server warns at startup). Leave `RESEND_API_KEY` unset and the site works as before, without accounts or email.

## SMS reminders (optional)
As well as (or instead of) email reminders, visitors can ask for a text message on the morning of their visit. This works independently of accounts/email — it only needs a UK mobile number on the booking.

- **UK mobiles only.** The booking form only offers the "Text me a reminder" tick-box once the phone number field looks like a UK mobile (`07…`, `+447…` or `447…`); it's greyed out otherwise. The number is normalised and validated again on the server, so a bad or non-UK number is never sent a text, it's just silently not stored for reminders.
- **Vonage first, Twilio as a fallback.** Set `VONAGE_API_KEY` and `VONAGE_API_SECRET` to send through [Vonage](https://www.vonage.com/communications-apis/sms/). If those aren't set but `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM_NUMBER` are, the server sends through [Twilio](https://www.twilio.com/docs/sms) instead. If neither provider is fully configured, SMS reminders are off entirely and the tick-box never appears — nobody sees an option that wouldn't work.
- **Same schedule as email reminders:** every day at **04:00 UTC**, worked out in the booker's configured timezone. Someone with more than one visit that day gets a single text listing all of them, not one per visit.
- Texts never block or fail a booking; a send failure is just logged on the server, same as email.
- The phone number is otherwise treated like the existing "Phone number" field: visible only to the visitor who booked and to admins, never shown to other visitors. Admins see a small message-bubble icon next to a booking's phone number when that visitor has opted in.

| env | purpose |
|---|---|
| `VONAGE_API_KEY`, `VONAGE_API_SECRET` | Vonage credentials (from your [Vonage dashboard](https://dashboard.nexmo.com/)); enables SMS reminders via Vonage (tried first). |
| `VONAGE_SMS_FROM` | the sender name/number shown to recipients (default `VisitBooker`); for UK delivery this is usually an alphanumeric sender ID. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Twilio credentials and the Twilio phone number to send from; used only when the Vonage variables above aren't set. |

## Security
Up to three layers, all set as environment variables:
- **`RESEND_API_KEY`: accounts (see above).** Email + password sign-in with email confirmation. Passwords are stored as salted scrypt hashes, never in plain text. Wrong-password and wrong-code attempts are rate limited, signing up with an existing email reveals nothing (the owner gets an email instead), one account locks for 15 minutes after 10 wrong passwords, and data is only ever shown to the signed-in person who owns it. Everything (pages' data, API, pictures, thumbnails) needs a valid session.
- **`ACCESS_CODE`: the shared code.** With accounts on it's the invitation code needed to *create* an account (above). Without accounts it's the site-wide visitor password: Everything is locked behind it: the page, the API, gallery pictures, thumbnails and booking pictures. Visitors without it see only a code prompt. Entering it (or opening a `?code=…` link) sets a cookie that lasts a year, so it's asked for once per device. It is case-insensitive and shared by everyone, so to cut someone off you change the code and send out the new link. If it isn't set, anyone with the link can use the site and the server prints a warning at startup.
- **`ADMIN_PASSWORD`: the admin password.** Needed for `/admin` and every admin action, including adding and deleting gallery pictures. Sent in a request header, never stored in the page; signing out clears it.
- **Lockout:** after 8 wrong codes or wrong admin passwords, that address is refused for 15 minutes. Set `TRUST_PROXY=1` behind a proxy so it counts real visitors.
- **Privacy between visitors:** other people's booking details, contacts, notes and pictures are visible only to the person who made the booking and to admins. Without accounts, visitors are identified by a random key in their browser; with accounts, by their sign-in.
- **SMS reminders:** only sent when the visitor ticked "Text me a reminder" on that booking and their phone number validated as a UK mobile; an untracked or non-UK number in the plain phone field is never texted. Vonage/Twilio credentials are only ever used server-side.
- **Word game:** only available with accounts on, and only to signed-in, confirmed, unblocked users. A guess is visible only to the player who made it until their round ends, so nobody can see another player's letters mid-game.
- **Talk board:** only available with accounts on, and only to people the board's owner (or a helper) has added; everyone else gets "not found". Every action is checked on the server against the person's role, so a watch-only person cannot type even by calling the API directly. Blocking an account closes its open boards within about 20 seconds. The camera is only ever read in the browser.
- **Back up `DATA_DIR` carefully** (and remember that deleting an account only clears the copies in `data/backups`, not any you have taken elsewhere): with accounts on, `db.json` and its daily backups contain email addresses, password hashes and the key that signs sessions, and with the Talk board in use they also hold what patients have said.
- **Calendar feeds** (`/ics/…`) do not need the code. Their addresses contain a long random key (the admin feed's is derived from the admin password), so treat those links as private.
- **Help site** (`/help/…`) is intentionally reachable without the access code or an account, same as the sign-in screen itself -- it's general usage help, not visitor data, so there's nothing there to protect.
- **Use HTTPS.** Without it the codes travel in clear text. The hosts listed below, or Caddy, provide it.
- Uploads are limited to PNG/JPEG/WebP of about 2.5 MB after in-browser resizing; file names are generated by the server and path tricks are rejected.
- Limits: this is a shared-password gate, not per-user accounts. It stops strangers, not someone you've given the code to.

## Run
```bash
npm install   # optional: adds sharp for thumbnails
npm run vendor   # optional: the Talk board's camera-gesture files (see Talk board)
ADMIN_PASSWORD='something-long' ACCESS_CODE='sunflower' node server.js   # Node 18+
```
| env | purpose |
|---|---|
| `ADMIN_PASSWORD` | enables `/admin` (required for admin) |
| `ACCESS_CODE` | **recommended**: the shared code. With accounts on, it must be entered to create an account; without accounts, it's the site-wide password. Without it anyone with the link can use the site (the server warns at startup). Everything (pages, API, pictures) is locked behind a code prompt; remembered for a year via cookie. Share as `https://your.site/?code=sunflower` and nobody ever has to type it. After 8 wrong codes (or wrong admin passwords) an address is locked out for 15 minutes. |
| `RESEND_API_KEY` | turns on accounts: sign-up with email confirmation, and booking/cancellation emails with `.ics` attachments, sent through Resend. Unset = no accounts. |
| `MAIL_FROM` | the sender, e.g. `Visits <visits@yourdomain.com>`, which must be on a domain verified in Resend (default `Visit booker <onboarding@resend.dev>` is test-only). |
| `PUBLIC_URL` | **set this when accounts are on**, e.g. `https://visits.example.com`, the link back to the site in emails. Without it, booking and cancellation emails use the address the signed-in person is browsing from, but sign-up and password-reset emails carry no link (so a forged request can't plant one). |
| `TRUST_PROXY` | set to `1` when running behind a reverse proxy/host that sets `X-Forwarded-For`, so the lockout counts the real visitor, not the proxy. Use HTTPS in front so the code and cookie aren't sent in clear text. |
| `DATA_DIR` | where `db.json`, daily backups, thumbnails and booking pictures go (default `./data`) |
| `PICTURES_DIR` | where photos for the gallery live (default `./pictures`) |
| `PORT` | default 3000 |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET` | turns on SMS visit reminders via Vonage (tried first; see **SMS reminders**). |
| `VONAGE_SMS_FROM` | sender name/number for Vonage texts (default `VisitBooker`). |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | SMS reminders via Twilio, used only if the Vonage variables above aren't set. |

Booking data is one JSON file written atomically; a dated copy goes to `data/backups/` once per day. Single process only (writes are synchronous, so no booking races, and the Talk board's live connections are held in that one process's memory).

## Hosting options
- **Docker anywhere**: `docker build -t visits . && docker run -d -p 3000:3000 -v visits:/data -v visit-photos:/pictures -e ADMIN_PASSWORD=… -e RESEND_API_KEY=… -e MAIL_FROM=… visits` (add `-e ACCESS_CODE=…` for an extra shared password). This builds the help site and fetches the Talk board's camera files automatically (see **Help site** and **Talk board**; the build needs network access).
- **Fly.io / Railway / Render**: deploy the Dockerfile and attach small persistent volumes at `/data` and `/pictures`.
- **Home box / Raspberry Pi**: run it and expose with a Cloudflare Tunnel or Tailscale Funnel, which gives you HTTPS with no port-forwarding.
- **Running `node server.js` directly, without Docker:** build the help site yourself first (`cd help && npm install && npm run build`) and, if you want camera gestures on the Talk board, run `npm install && npm run vendor` in the project root -- the Dockerfile does both steps for you, a bare `node server.js` doesn't.
- **`deploy.sh`** (copies to a host over `scp` and restarts it with pm2) builds the help site, runs `npm run vendor`, then sends the app, `public/` (including `public/vendor/`), `words/` and `help/dist`.
- **Behind a proxy:** the Talk board uses Server-Sent Events, so the proxy must not buffer responses (the server sends `X-Accel-Buffering: no`, which nginx honours; other proxies stream these by default but this hasn't been tried on each, so check that a second device sees letters appear as they are typed). If streaming is blocked the board falls back to checking every 3 seconds, so it still works, just less smoothly. The camera also needs HTTPS (or `localhost`).
- Put it behind HTTPS (the platforms above or Caddy do this), since the admin password travels in a header.

## Ideas if you want to extend
- Per-person codes or links, so one person's access can be revoked without changing everyone's.
