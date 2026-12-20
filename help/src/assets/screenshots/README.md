# Screenshots

Screenshots of the running app live here as PNG files and are shown in the help pages with the `Screenshot`
component (`src/components/Screenshot.astro`):

```mdx
import Screenshot from '../../components/Screenshot.astro';
import bookingForm from '../../assets/screenshots/book-sheet.png';

<Screenshot src={bookingForm} alt="The booking form, showing the name, phone number and party size fields"
  caption="The booking form." />
```

Put the `import` lines directly under the page's front matter, with a blank line after the last one.

- `width` is the size in CSS pixels the picture is shown at. The default (300) suits a phone screenshot; use
  `width={640}` for a tablet screenshot.
- `alt` should say what the screenshot shows, for screen readers. `caption` is optional.
- The component uses `astro:assets` (through `<Image>`), which resizes the picture, sets `width`/`height` to avoid
  layout shift and converts it to `.webp`. That needs the `sharp` package, which is already a dependency of this help site.

## Which screenshots are here

| Page | Screenshots |
|---|---|
| Booking a visit | `week-list-view`, `week-overview`, `book-sheet`, `header-collapsed`, `header-expanded` (the last two made by `tests/screenshots/header.js`), `header-map` (made by `tests/screenshots/map-link.js`), `timetable-day`, `timetable-switch`, `timetable-week`, `timetable-week-weekdays` (made by `tests/screenshots/timetable.js`) |
| Managing your visits | `my-visits`, `manage-visit` |
| Pictures and memories | `photos-tab`, `gallery-by-month`, `gallery-no-grouping` (the last two made by `tests/screenshots/gallery.js`) |
| Running your board (Who can see visit pictures) | `admin-visit-pictures`, `admin-visit-pictures-confirm` (made by `tests/screenshots/visit-pictures.js`) |
| SMS reminders | `book-sheet-sms-optin` |
| Accounts and email | `sign-in`, `create-account`, `confirm-code`, `account-settings` |
| Push notifications | `settings-notifications` (made by `tests/screenshots/settings.js`) |
| Admin: Schedule, visits and timetable (`admin-schedule`) | `admin-schedule`, `admin-slot-detail`, `admin-slot-message`, `admin-timetable`, `admin-timetable-drag`, `admin-timetable-handle`, `admin-timetable-weekdays`, `admin-timetable-add`, `admin-timetable-edit` (the timetable ones made by `tests/screenshots/timetable.js`), `admin-timetable-photo-button`, `admin-timetable-photo`, `admin-timetable-photo-camera`, `admin-timetable-photo-check` (made by `tests/screenshots/timetable-photo.js`) |
| Admin: Schedule settings and board details (`admin-settings`) | `admin-settings`, `admin-board-details`, `admin-map-location` (made by `tests/screenshots/map-link.js`), `admin-theme`, `admin-theme-card`, `theme-picture`, `theme-green`, `theme-rnoh`, `theme-rnoh-dark` (made by `tests/screenshots/theme.js`), `admin-check-messages`, `admin-check-messages-problem` |
| Admin: Users and insights (`admin-users`) | `admin-users`, `admin-make-admin`, `admin-delete-user`, `admin-message-user`, `admin-insights` |
| Admin: Resets and running the whole site (`admin-site`) | `admin-clear-league`, `operator-site`, `operator-boards`, `operator-space`, `operator-archive`, `operator-archives`, `operator-delete`, `operator-approvals`, `operator-approve`, `operator-turn-down` (all but the first made by `tests/screenshots/operator.js`), `operator-ai` (made by `tests/screenshots/timetable-photo.js`) |
| Word game | `play-games`, `league`, `new-game-sheet`, `game-screen`, `game-board`, `game-board-menu`, `game-board-newgame`, `game-finished`, `game-winner`, `game-loser` |
| Annagram | `annagram-new-game`, `annagram-playing`, `annagram-results`, `annagram-league` |
| Connections | `connections-new-game`, `connections-lobby`, `connections-board`, `connections-results`, `connections-league` |
| Wordcross | `wordcross-new-game`, `wordcross-turn-limit`, `wordcross-turn-clock`, `wordcross-lobby`, `wordcross-board`, `wordcross-rules`, `wordcross-blank`, `wordcross-lucky-dip` (made by `tests/screenshots/wordcross.js`) |
| Starting and joining games | `new-game-search`, `play-games`, `games-you-can-join`, `join-request`, `leave-game`, `game-invites`, `banter-bubble`, `banter-sheet` (made by `tests/screenshots/banter.js`) |
| Letters and Numbers | `countdown-new-game`, `countdown-lobby`, `letters-live`, `letters-results`, `numbers-live`, `numbers-results`, `countdown-league` |
| Wordz | `wordz-new-game`, `wordz-board`, `wordz-menu`, `wordz-board-phone`, `wordz-game-screen`, `wordz-results`, `wordz-league` |
| Talk board | `talk-tab`, `talk-board`, `talk-history`, `talk-invite`, `talk-invite-role`, `talk-menu` (made by `tests/screenshots/talk-menu.js`), `talk-helper-phone` |
| Settings (Accounts and email page) | `account-settings`, `settings-sounds` (made by `tests/screenshots/settings.js`) |
| Face gestures and head pointer | `settings-gestures`, `settings-camera-choice` (made by `tests/screenshots/camera-choice.js`), `talk-head-pointer`, `talk-head-pointer-parked` (made by `tests/screenshots/gestures.js`, which also retakes the word game's `game-board-menu`) |

## Retaking them

Scripts in `tests/screenshots/` take these pictures from a throwaway copy of the app, so they can be repeated. Run them from the
project root (Chrome and `npm install` needed). By default they write straight into this folder; set `OUT=/some/folder` to
write somewhere else first and look at the pictures before keeping them.

```bash
node tests/screenshots/wordz.js   # the Wordz pictures
node tests/screenshots/word-game.js # game-screen, game-board, game-board-newgame, game-finished, game-winner, game-loser
node tests/screenshots/games.js    # new-game-sheet, countdown-new-game, league, countdown-league, admin-clear-league
node tests/screenshots/messaging.js # admin-settings, admin-board-details, admin-check-messages, admin-check-messages-problem, admin-users, admin-message-user, admin-make-admin
node tests/screenshots/schedule.js  # admin-schedule, admin-slot-detail, admin-slot-message
node tests/screenshots/booking.js   # week-list-view, week-overview
node tests/screenshots/numbers.js   # numbers-live
node tests/screenshots/countdown.js # countdown-lobby, letters-live, letters-results, numbers-results
node tests/screenshots/annagram.js  # annagram-new-game, annagram-playing, annagram-results, annagram-league
node tests/screenshots/connections.js  # connections-new-game, connections-lobby, connections-board, connections-results, connections-league
node tests/screenshots/wordcross.js    # wordcross-new-game, wordcross-turn-limit, wordcross-turn-clock, wordcross-lobby, wordcross-board, wordcross-rules, wordcross-blank, wordcross-lucky-dip
node tests/screenshots/playing-together.js  # new-game-search, play-games, games-you-can-join, join-request, leave-game, game-invites
node tests/screenshots/banter.js    # banter-bubble, banter-sheet
node tests/screenshots/settings.js # account-settings, settings-sounds, settings-notifications
node tests/screenshots/header.js    # header-collapsed, header-expanded
node tests/screenshots/map-link.js  # admin-map-location, header-map
node tests/screenshots/theme.js     # admin-theme, admin-theme-card, theme-picture, theme-green, theme-rnoh, theme-rnoh-dark
node tests/screenshots/timetable.js # timetable-day, timetable-switch, timetable-week, timetable-week-weekdays, admin-timetable, admin-timetable-drag, admin-timetable-handle, admin-timetable-weekdays, admin-timetable-add, admin-timetable-edit
node tests/screenshots/talk-menu.js # talk-menu
node tests/screenshots/timetable-photo.js # admin-timetable-photo-button, admin-timetable-photo, admin-timetable-photo-camera, admin-timetable-photo-check, operator-ai (against the stand-in AI service)
```

The other pictures were taken earlier by scripts that are not in the repository yet.

## Taking consistent screenshots

The current set was taken from a throwaway copy of the app, run with its own `DATA_DIR` and made-up data (a patient
called Margaret, visitors Sam, Priya, Tom and Dev, and pictures drawn on a canvas), so it contains no real names,
phone numbers or photos. Never take them from a real site.

- Use a light-mode browser. Phone screenshots are a 430 px wide window at 2x (so 860 px wide files). The
  alphabet-board and Talk-board screenshots are a 1180 x 820 window (an iPad on its side) at 1.5x.
- Crop to the part that matters. The bottom sheets (booking form, slot details, settings) are cropped to the sheet itself.
- Save as PNG with no palette reduction: the app's gradients show banding if the colours are reduced.
- Keep file names descriptive and kebab-case, e.g. `admin-slot-detail.png`.
- When the app's look changes, retake the screenshots it affects, so the help keeps matching what people see.

Screenshots and other images in this folder are committed to git (they're source material for the help
site), but the compiled site under `help/dist/` is not (see `help/README.md`).

## Boards (taken by `tests/screenshots/boards.js`)

| File | Shows |
|---|---|
| `boards-signin.png` | The plain sign-in screen a first-time visitor sees on a phone (no board's name or photo), with the empty Board box and the + button |
| `boards-signin-desktop.png` | The sign-in screen on a computer, with the information and erase links beside Need help? |
| `boards-make.png` | The Make a new board sheet |
| `boards-waiting.png` | The sheet a new owner sees once their email is confirmed: the board waits for approval |
| `boards-waiting-page.png` | A board's address while it waits for approval |
| `operator-approvals.png` | Admin, Operator: the box Waiting for your approval, with Approve and Turn down |
| `operator-approve.png` | The Approve this board sheet |
| `operator-turn-down.png` | The Turn down this board sheet, with its reason box |
| `boards-about-board.png` | Admin, Board: the About this board card with every detail set |
| `boards-owner-invite.png` | Admin, Board: the Invite people card |
| `boards-signup-invited.png` | The Create your account screen for a person who opened an invitation link |
| `boards-owner-invite-email.png` | Admin, Board: the Email the invitation sheet |
| `boards-owner-space.png` | Admin, Board: the Space and texts card |
| `boards-delete-board.png` | The Delete this board sheet |
| `boards-leave.png` | The Delete my account sheet |
| `boards-erase-ask.png` | Erase me from every board, step one |
| `boards-erase-confirm.png` | Erase me from every board, what will happen and the ERASE box |

## Operator (taken by `tests/screenshots/operator.js`)

| File | Shows |
|---|---|
| `operator-site.png` | Admin, Operator: the site card (boards, texts, budget, pause all texts, the theme for new boards, months before the owners are emailed and before archiving) |
| `operator-boards.png` | Admin, Operator: the list of boards with their names, admins and controls |
| `operator-space.png` | The sheet that sets one board's space limit |
| `operator-archive.png` | The sheet that archives a board |
| `operator-archives.png` | Admin, Operator: the Archived boards card |
| `operator-delete.png` | The sheet that deletes a board |
