# Visit booker: what it is and who it is for

Visit booker lets friends and family book visiting slots for one person (a patient on a ward), and has grown to include
games and a live communication board for people who cannot speak. Everything here is used by ordinary visitors, carers and
sometimes by someone who is paralysed and using only their eyes. Build for that person first.

## Who uses it

- **Visitors and family:** phones, mostly. Plain language, big targets, nothing that needs training.
- **The admin:** manages the schedule, accounts and settings at `/admin`.
- **Patients on the Talk board:** an iPad Air, pointing with the app's own head pointer and pressing with its face gestures or
  Dwell click (or a finger, or a single switch sending Space or Enter). Others (carers, family) watch and help from their own devices in real time.

## Accessibility rules (not optional)

- Targets are large and spaced apart so a stray glance does not hit the neighbour. Never make something small to save room.
- Anything that can be triggered by dwell needs a guard against double-fire (a short "quiet" or "settle" period after a screen
  change; destructive actions need two deliberate presses). Look at how the Talk board's Close and Invite, and the word game's
  New game key, do it before adding another.
- Everything must work with a finger, a pointer, a keyboard and a screen reader: real `<button>` elements, sensible
  `aria-label`s, no hover-only behaviour, no information carried by colour alone (state it in text or the label too).
- Never rely on typing where tapping a tile or button will do.
- Sound and speech are extras. The screen must work without them, and the real speech engine can fail silently.
- Plain, warm, short wording. UK English in everything a person reads (colour, realise, licence, organise). **Never use em dashes** (see `writing-style.md`).

## Decisions already made (do not undo without asking)

- **Talk board:** the server owns the draft and every edit goes through one reducer, so everyone sees the same thing.
  Patients and everyone in the conversation must be able to see each other's messages. Live updates use Server-Sent Events
  with a polling fallback. Camera gestures use the in-page MediaPipe model (WebAssembly) vendored under `public/vendor`, not a CDN.
  Tongue-out and nose-wrinkle were dropped because the model cannot detect them.
  **The app does not use or rely on any iPad accessibility feature** (Head Tracking, Eye Tracking, Dwell Control, Switch Control),
  and no Help page, README text or screen text may say it works with them or depends on them. Its head and face tracking is its own,
  built in: an AI face model (MediaPipe Face Landmarker, WebAssembly) running on the device, and the Help says so plainly. The only
  mention of iPad features is the warning that iPadOS Head Tracking or Eye Tracking, if switched on, takes the camera.
  Only one thing can use the iPad's front camera, so iPadOS Head Tracking or Eye Tracking stops the app's camera: it says
  "Camera in use elsewhere", keeps the choice and retries by itself.
  The history always starts closed when a board is opened, on every screen; History opens it, and
  it is not remembered between visits. Watch-only people always see it, because they have no keys.
- **Face gestures and the head pointer**: they belong to the **whole app on a device**, not to a
  board or a game. They are set up in **Settings** and kept in `localStorage`. The actions are general purpose only: Tap, the Enter,
  Space, Delete and Escape keys, Back, Forward, scroll up and down, and park the head pointer. Each screen gives the keys their meaning
  through its ordinary keyboard handling; do not add board-specific gesture actions. The head pointer (a ring moved by the head, using the app's own face model) defaults to "Look to steer" (look away and it travels, look ahead and it stops); "Follows your head" is
  the other. Sensitivity and the movement method must stay adjustable by the user. **Tracking speed** (Settings → Gestures) is Automatic, Lighter or Smoother: 15 looks a second by default, 30 when the ring follows the head, a few while nobody is in view. Do not remove a gesture or the head pointer to save CPU; lower the look rate instead. Tap never presses a red button, and key gestures are
  never sent to a focused button.
- **New game sheet:** it has no game chooser of its own (the developer's instruction, December 2026). It makes the game picked in the row of games above the league table on **Play → League** (`S.leagueGame`), and its title names that game. Tests open it with `openNewGame(page, 'Wordz')` from `tests/helpers.js`.
- **Wordcross lucky dip** (the developer's instruction, December 2026): on their own turn a player can pay 20 points for a suggested move, shown on the board (dashed green) to that player only for the rest of that turn. It takes two deliberate presses, costs nothing if no move exists, and is found by searching the word list; with `DO_INFERENCE_API_KEY` set the AI is asked too and its answer is used only if it passes the same checks as a real move (never trusted) and is not a poor one, else the search stands. The turn-holder's name is in a pill and the leader has a crown.
- **The result of a game** (the developer's instruction, December 2026): when any game ends while a player is looking, a cup zooms out of the centre of the screen: gold with "Congratulations, Winner!" for a winner, a grey tipped cup with "You came 2nd" (3rd...) for the rest, both spoken. Nothing for a round nobody won. It is a `sheet()` with Continue.
- **Voice:** each person chooses their own voice and speed in Settings, Sounds (kept in `localStorage` per account on the device). `speak()` uses it. The default, until one is chosen, is "Google UK English Female" where the device has it (the developer's instruction), else the device's usual voice. A Talk board's own voice choice still wins on that board.
- **Word game:** every player sees the others' guess counts and how many letters they have right (a number, never which letters). The alphabet board is the default way to play, with an explicit opt-out. Key colours follow the best result
  per letter and never go backwards. When a round ends, one big New game key replaces Delete/Guess/Clear.
- **Wordcross:** turn-based, with a **time limit on each turn that starts at 2 minutes** on the New game sheet (the developer's instruction, December 2026; it was off by default before, because someone who can only act by looking or dwelling may need time to choose and place each tile). The person who starts a game may change the time or switch the limit off, for that game only; the server still treats a request with no `turnSeconds` as no limit. A turn that runs out counts as a pass **and costs that player 5 points** (the developer's instruction, December 2026; the score may go below nothing, and a whole round of passes and time-outs still ends a stuck round); the server judges it. Do not add a limit to a game whose host switched it off, and keep the switch easy to reach.
- **Banter** (the developer's instruction, December 2026): in any game with a second joined player, a Banter button in the game's header sends the others a short quip (tap one of a list, or write up to 60 characters) shown as a speech bubble with the sender's name that fades after a few seconds, and read out to them. **Nothing is saved on the server**: it relays a quip from memory for 15 seconds only (`BANTER` in `server.js`), never in `db.json`, a backup or a log. The one thing kept is on the device (the developer's later instruction): the last five lines a person typed themselves, in `localStorage` as `vbanter:<account id>`, shown first in the sheet in a different colour. Keep the button in the header rather than floating over the keys, and the quip buttons compact.
- **Letters and Numbers games:** played by everyone at once for 60 seconds, started by the host from a lobby. Answers stay hidden
  until the round ends. The server judges everything. Each game has its own league and scoring (see the README and the Help).
- **Leagues:** only winners score in Letters and Numbers; everyone in the round counts as played. Clearing the leagues takes a copy
  of the data first.
- **Accounts:** deleting an account removes everything it owns and takes it off everything shared. Its messages on other
  people's boards stay as "Former member". The saved daily backups are scrubbed too unless the admin opts out.
- **Admins**: with `MASTER_ACCOUNT` set, only admin accounts open the admin section. The master account
  is always an admin and cannot be un-made, blocked or deleted from the app. Admins choose admins in Admin → Users, never for themselves. Every
  admin except the one acting is emailed when a visit is booked or cancelled.
- **Visit pictures:** stored as files in the tenant's `booking-photos` folder (`DATA_DIR/tenants/<id>/booking-photos`); the booking record points to them.
- **Timetable from a photo** (optional, needs `DO_INFERENCE_API_KEY`): the camera button in the Timetable window takes or chooses a photo of the printed weekly sheet, the AI reads it, and a summary (what was found, assumed Monday-first days, handwriting marked, what was left out, what it would replace) comes before anything changes. Replacing takes a safety copy first; Keep what I have is the default. Every block with words is an entry (a name alone included), with times from the rows when none are written; touching cells of one shade are one block (Morning Care). Colours are chosen for what was read: Green for physio, Grey for the routine (every weekday at the same time, or the start of every weekday), Red for a one-off, else Standard. Teal is no longer a colour (shown and saved as Green). The model is chosen by the master account for the whole site in Admin → Operator, from the models found by testing the key, as in the sister project (stock-back-room).
- **Where admin settings live** (standing instruction): a screen's settings are only about that screen. **Schedule Settings** (Admin → Schedule) holds schedule settings only. The board's name (`config.title`, changeable at any time, never the board id or address), the person visited, the place, the notice and the website icon are in **Admin → Board → Edit board details**, with the email and text check. When adding a setting, put it where a person would look for it, not in the nearest dialog.
- **The operator approves every new board** (standing instruction from the developer, not optional and not a setting). Confirming the owner's email makes a board `awaiting`, closed to everyone, and emails the operator (the master account and `OPERATOR_EMAIL`) with a link to Admin, Operator, where the box *Waiting for your approval* has Approve and Turn down. A waiting board is never removed for waiting. With nobody able to approve, no board can be made. Any test or script that makes a board must approve it (`approveBoard` in `tests/helpers.js`). Details: README, Making a board and Approving new boards.
- **The front page** (the developer's instruction, December 2026): `https://visitingtime.org/` is called **Visiting Time** (its page title, headings, share picture and the sign-in screen's "About Visiting Time" link); the app, the Help and the emails still say Visit booker. It shows a soft, joyful, light-on-detail page to anyone who is not signed in: what it is, why it exists, a short Getting started (make a board, set the visiting times, invite people), invited versus join code, the nervous questions (free? signing up for something? private and safe?), free and open source with the GitHub link, and feedback by email to the author. It is not the Help: lighter, warmer and funnier, and it must stay correct. The sign-in screen has its own address, `/signin`, and signing out comes back to the front page. A link that carries an invitation or a join code goes straight to sign-up. Keep it truthful: a person approves every new board, there are limits on pictures and texts, and the camera never leaves the device. Every link on it that leaves the page opens in a new tab (`target="_blank" rel="noopener"` and a hidden "(opens in a new tab)"); links within the page, the `mailto:` link and the logo stay. Feedback is a `mailto:` link, not a form (a form would be a new public endpoint to defend).
- **Tenants** (see `docs/multi-tenant.md`): one tenant (a board) is one person being visited and owns all its data in its own folder. Accounts belong to a tenant; there is no
  platform-wide users table. The browser app, the owner's Board section, leaving or deleting a board, "Erase me from every board", the operator and the cost limits are all built.

## Scope

- Do what was asked. Do not add features, settings or refactors that were not requested. If something nearby is wrong or
  would help, say so and offer it.
- When a request leaves a real choice open (scoring, wording, who can see what), pick the sensible default, build it, and
  **state the assumption clearly** in the summary so it is easy to change.
- Ask first when the choice is consequential or hard to reverse (deleting data, changing who can see something, changing
  how the app is deployed).
