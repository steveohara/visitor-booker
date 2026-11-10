# Visit booker: what it is and who it is for

Visit booker lets friends and family book visiting slots for one person (a patient on a ward), and has grown to include
games and a live communication board for people who cannot speak. Everything here is used by ordinary visitors, carers and
sometimes by someone who is paralysed and using only their eyes. Build for that person first.

## Who uses it

- **Visitors and family:** phones, mostly. Plain language, big targets, nothing that needs training.
- **The admin:** manages the schedule, accounts and settings at `/admin`.
- **Patients on the Talk board:** an iPad Air, using iPadOS **Eye Tracking, Dwell Control or Switch Control**, sometimes the
  front camera for face gestures. Others (carers, family) watch and help from their own devices in real time.

## Accessibility rules (not optional)

- Targets are large and spaced apart so a stray glance does not hit the neighbour. Never make something small to save room.
- Anything that can be triggered by dwell needs a guard against double-fire (a short "quiet" or "settle" period after a screen
  change; destructive actions need two deliberate presses). Look at how the Talk board's Close and Invite, and the word game's
  New game key, do it before adding another.
- Everything must work with a finger, a pointer, a keyboard and Switch Control: real `<button>` elements, sensible
  `aria-label`s, no hover-only behaviour, no information carried by colour alone (state it in text or the label too).
- Never rely on typing where tapping a tile or button will do.
- Sound and speech are extras. The screen must work without them, and the real speech engine can fail silently.
- Plain, warm, short wording. UK English in everything a person reads (colour, realise, licence, organise). **Never use em dashes** (see `writing-style.md`).

## Decisions already made (do not undo without asking)

- **Talk board:** the server owns the draft and every edit goes through one reducer, so everyone sees the same thing.
  Patients and everyone in the conversation must be able to see each other's messages. Live updates use Server-Sent Events
  with a polling fallback. Camera gestures use the in-page MediaPipe model (WebAssembly) vendored under `public/vendor`, not a CDN.
  Tongue-out and nose-wrinkle were dropped because the model cannot detect them; the iPad's own Head Tracking can do those.
  Only one thing can use the iPad's front camera, so iPadOS Head Tracking or Eye Tracking stops the app's camera: it says
  "Camera in use elsewhere", keeps the choice and retries by itself.
  The history always starts closed when a board is opened, on every screen (developer's decision, October 2026); History opens it, and
  it is not remembered between visits. Watch-only people always see it, because they have no keys.
- **Face gestures and the head pointer** (developer's decision, October 2026): they belong to the **whole app on a device**, not to a
  board or a game. They are set up in **Settings** and kept in `localStorage`. The actions are general purpose only: Tap, the Enter,
  Space, Delete and Escape keys, Back, Forward, scroll up and down, and park the head pointer. Each screen gives the keys their meaning
  through its ordinary keyboard handling; do not add board-specific gesture actions. The head pointer (a ring moved by the head, used in
  place of iPadOS Head Tracking) defaults to "Look to steer" (look away and it travels, look ahead and it stops); "Follows your head" is
  the other. Sensitivity and the movement method must stay adjustable by the user. **Tracking speed** (Settings → Gestures, developer's decision, October 2026) is Automatic, Lighter or Smoother: 15 looks a second by default, 30 when the ring follows the head, a few while nobody is in view. Do not remove a gesture or the head pointer to save CPU; lower the look rate instead. Tap never presses a red button, and key gestures are
  never sent to a focused button.
- **Word game:** the alphabet board is the default way to play, with an explicit opt-out. Key colours follow the best result
  per letter and never go backwards. When a round ends, one big New game key replaces Delete/Guess/Clear.
- **Letters and Numbers games:** played by everyone at once for 60 seconds, started by the host from a lobby. Answers stay hidden
  until the round ends. The server judges everything. Each game has its own league and scoring (see the README and the Help).
- **Leagues:** only winners score in Letters and Numbers; everyone in the round counts as played. Clearing the leagues takes a copy
  of the data first.
- **Accounts:** deleting an account removes everything it owns and takes it off everything shared. Its messages on other
  people's boards stay as "Former member". The saved daily backups are scrubbed too unless the admin opts out.
- **Admins** (developer's decision, October 2026): with `MASTER_ACCOUNT` set, only admin accounts open the admin section. The master account
  is always an admin and cannot be un-made, blocked or deleted from the app. Admins choose admins in Admin → Users, never for themselves. Every
  admin except the one acting is emailed when a visit is booked or cancelled.
- **Visit pictures:** stored as files in the tenant's `booking-photos` folder (`DATA_DIR/tenants/<id>/booking-photos`); the booking record points to them.
- **Tenants** (developer's decision, 1 November 2026, see `docs/multi-tenant-plan.md`): one tenant is one person being visited and owns all its data in its own
  folder. Accounts will belong to a tenant, with no platform-wide users table. Phase 1 (storage, migration, signing key), the server side of phase 2 (board addresses, join codes, roles, making a board), of phase 3 (leaving, deleting and downloading a board, erasing or exporting a person across every board) and of phase 5 (text allowances and budget, picture cap, visit picture expiry, the operator) are built, with their browser screens (sign-in links, Admin, Board, leaving a board, erasing or exporting everywhere) and Help pages.

## Scope

- Do what was asked. Do not add features, settings or refactors that were not requested. If something nearby is wrong or
  would help, say so and offer it.
- When a request leaves a real choice open (scoring, wording, who can see what), pick the sensible default, build it, and
  **state the assumption clearly** in the summary so it is easy to change.
- Ask first when the choice is consequential or hard to reverse (deleting data, changing who can see something, changing
  how the app is deployed).
