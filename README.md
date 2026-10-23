# Visit booker

A tiny visiting-slot booker for friends and family. No accounts, no app to install, just share one link.

## Quick start
```bash
npm install
ADMIN_PASSWORD='something-long' RESEND_API_KEY='re_…' MAIL_FROM='Visits <visits@yourdomain.com>' node server.js
```
Visitors open `http://localhost:3000/` and sign up; you open `/admin`. (No Resend account yet? Use `ACCESS_CODE='sunflower'` instead of the two mail settings for a simple shared password and share `http://localhost:3000/?code=sunflower`.) The server reads `public/index.html` once at startup, so **restart it after editing the page**.

Visitors and admins can also open **Help** (linked from the sidebar and from the sign-in screen) for a
searchable guide to using the site -- see **Help site** below for how to build it; it's a separate,
one-off build step and isn't required to run the booker itself.

## Help site
A full help site lives in `help/`, built separately with [Astro](https://astro.build) and
[Starlight](https://starlight.astro.build). It covers booking, managing visits, accounts/email, SMS
reminders, photos, the word game, and an admin guide, with full-text search built in (via Starlight's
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
- The header stays put and only the slot list scrolls; the scroll position is kept when things refresh.

Without accounts, identity is a random key in the browser's localStorage, so nobody signs up, and if someone loses it you can cancel for them from admin. With accounts switched on (see **Accounts and email**) people sign in instead.

## Word game
Once accounts are on (see **Accounts and email**), signed-in visitors can play a live, Wordle-style word game together from the **Play** tab:
- Anyone signed in — the person being visited or a visitor — can start a game from **Play → Games → New word game**, choosing how long the round runs (in minutes) and who to invite from the other registered, confirmed accounts.
- Everyone races the same secret 5-letter word against the same deadline. Joining partway through just means less time, since the clock started when the game was created, not when each player joins.
- Up to 6 guesses each, checked against a bundled list of common English words. Guesses are private: nobody can see anyone else's letters until the round ends (either everyone still playing has finished, or the deadline passes), at which point every player's guesses and the answer are revealed to the whole group.
- **Scoring**: fewer guesses and a faster finish score more points; not solving it in time (or running out of guesses) scores nothing. Anyone who joined but didn't finish before the deadline is still recorded as a loss, so the league reflects everyone who played, not just whoever happened to finish first.
- **Play → League** shows a standings table (games played, wins, average guesses, total points) across everyone who's played, ranked by points.
- **Voice**: works by typing on any device, with two layers of voice support for anyone who can't use their hands — spoken read-back of each guess's result and the final reveal (works everywhere, including iOS Safari, via the browser's built-in text-to-speech), and a microphone button for speech-to-text where the browser supports it (desktop Chrome/Edge, Android Chrome). Where speech-to-text isn't available, the device's own keyboard dictation (e.g. the mic key on the iOS keyboard) still works on the guess field with no extra setup.
- The live game screen polls every few seconds while open, and hides the page header on phones to leave more room for the on-screen keyboard.

The word list lives in `words/5letter.txt` (one word per line) and ships with the app — no setup needed. If that file is ever missing or unreadable, the server logs a warning at startup and the **Play** tab's game features are disabled; everything else keeps working.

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
- **Block accounts (admin):** Admin → **Users** lists every account (confirmed / unconfirmed / blocked, joined, last sign-in, number of visits). **Resend code** (shown beside Block for anyone who hasn't confirmed yet) emails them a fresh confirmation code. **Reset password…** emails them a password-reset code (the same one "Forgot password" sends) — admins never set or see the password itself, only the account owner can actually choose a new one. **Block…** signs the person out immediately and stops them signing in again; their bookings stay. **Unblock** reverses it. Unconfirmed sign-ups are cleared after 7 days.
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
- **Back up `DATA_DIR` carefully:** with accounts on, `db.json` and its daily backups contain email addresses, password hashes and the key that signs sessions.
- **Calendar feeds** (`/ics/…`) do not need the code. Their addresses contain a long random key (the admin feed's is derived from the admin password), so treat those links as private.
- **Help site** (`/help/…`) is intentionally reachable without the access code or an account, same as the sign-in screen itself -- it's general usage help, not visitor data, so there's nothing there to protect.
- **Use HTTPS.** Without it the codes travel in clear text. The hosts listed below, or Caddy, provide it.
- Uploads are limited to PNG/JPEG/WebP of about 2.5 MB after in-browser resizing; file names are generated by the server and path tricks are rejected.
- Limits: this is a shared-password gate, not per-user accounts. It stops strangers, not someone you've given the code to.

## Run
```bash
npm install   # optional: adds sharp for thumbnails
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

Booking data is one JSON file written atomically; a dated copy goes to `data/backups/` once per day. Single process only (writes are synchronous, so no booking races).

## Hosting options
- **Docker anywhere**: `docker build -t visits . && docker run -d -p 3000:3000 -v visits:/data -v visit-photos:/pictures -e ADMIN_PASSWORD=… -e RESEND_API_KEY=… -e MAIL_FROM=… visits` (add `-e ACCESS_CODE=…` for an extra shared password). This builds the help site automatically (see **Help site**).
- **Fly.io / Railway / Render**: deploy the Dockerfile and attach small persistent volumes at `/data` and `/pictures`.
- **Home box / Raspberry Pi**: run it and expose with a Cloudflare Tunnel or Tailscale Funnel, which gives you HTTPS with no port-forwarding.
- **Running `node server.js` directly, without Docker:** build the help site yourself first (`cd help && npm install && npm run build`) -- the Dockerfile does this step for you, a bare `node server.js` doesn't.
- Put it behind HTTPS (the platforms above or Caddy do this), since the admin password travels in a header.

## Ideas if you want to extend
- Per-person codes or links, so one person's access can be revoked without changing everyone's.
