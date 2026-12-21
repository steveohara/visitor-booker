'use strict';
// Records the "quick tour" video: a screen recording that walks a newcomer through the main features of Visit booker.
//   node tests/videos/walkthrough.js                  records, then writes docs/video/visit-booker-tour.mp4 (and chapters.txt)
//   OUT=/tmp/tour node tests/videos/walkthrough.js    writes somewhere else
//   PACE=0.6 node tests/videos/walkthrough.js         a quicker rehearsal (not for the real thing; the app's own animations take real time)
//   SHOTS=1 ...                                       also saves a picture of the stage at the end of each step, to look at
// The Help build copies docs/video/visit-booker-tour.mp4 into the built Help (the Video link beside the PDF link), so record again, then rebuild the Help.
// Everything is made up, in a throwaway copy of the app (its own DATA_DIR and port), with the email stood in for by a stub: no real email,
// text or photo goes anywhere, and the developer's own server is never touched. See tests/videos/README.md.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, startApp, call, launch, until } = require('../helpers');
const { launchArgs, openStage, HOSTS, wait } = require('./stage');

const OUT = process.env.OUT || path.join(__dirname, '../../docs/video');
const SHOTS = !!process.env.SHOTS;
fs.mkdirSync(OUT, { recursive: true });

const TEXT = 'input:not([type=file]):not([type=checkbox]):not([type=time]):not([type=number]):not([type=radio]):not([type=hidden])';   // the app's text boxes carry no type attribute
const MAIL_FROM = 'Visit booker';
const owner = { name: 'Olive Reid', email: 'olive@example.com', password: 'a-long-password' };
const visitorAccount = { name: 'Anna Brown', email: 'anna@example.com', password: 'anna-password-1' };

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1' } });
  const browser = await launch('chrome', launchArgs(S.port));
  const rec = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-video-'));
  const mp4 = path.join(OUT, 'visit-booker-tour.mp4');
  let st, ffStatus = null;
  const chapters = [];
  let t0 = 0;
  const mark = title => { chapters.push({ at: (Date.now() - t0) / 1000, title }); console.log('chapter', title); };
  const shot = async n => { if (SHOTS) { await wait(300); await st.page.screenshot({ path: path.join(rec, n + '.png') }); } };
  try {
    st = await openStage(browser, { port: S.port });
    await st.startCapture(mp4);
    t0 = Date.now();

    // ------------------------------------------------------------------------------------------------------------------------------
    // Opening
    // ------------------------------------------------------------------------------------------------------------------------------
    mark('Introduction');
    await st.card({ kicker: 'Visit booker', title: 'A quick tour', text: 'How a family keeps track of who is visiting, and when. About seven minutes.',
      bullets: ['Admins set up the board and run the schedule', 'Visitors sign up, book a slot and add photos', 'Games and the Talk board are there for everyone'], ms: 6500 });
    mark('Two kinds of people: admins and visitors');
    await st.card({ kicker: 'Before we start', title: 'Two kinds of people', who: {
      admin: { title: 'Admins', lines: ['Set up the board', 'Choose the visiting hours', 'See everyone\'s bookings and contact details', 'Invite people and manage accounts'] },
      visitor: { title: 'Visitors', lines: ['Book a visit', 'Look after their own visits and pictures', 'Play games', 'Use the Talk board'] } }, ms: 7500 });

    // ------------------------------------------------------------------------------------------------------------------------------
    // 1. Admin: make the board and set it up (laptop)
    // ------------------------------------------------------------------------------------------------------------------------------
    await st.show('solo', { chapter: '1 · Admin: set up the board' });
    mark('1 Admin: set up the board (laptop)');
    await st.open('owner', '/signin');   // the sign-in screen has its own address (the front page is at /)
    const o = st.frame('owner');
    await st.tell('Olive wants to organise visits for her mother, Margaret.', 'She starts on the sign-in screen and makes a new board.');
    await st.click(o.getByRole('button', { name: 'Make a new board' }));
    const sheet = () => o.locator('.scrim:not(.closing) .sheet').last();
    await st.say('A board is for one person being visited', 'Its own visits, pictures, games and accounts. Nothing is shared with other boards.');
    await st.type(sheet().locator('input[name=boardName]'), 'Margaret');
    await st.type(sheet().locator('input[name=name]'), owner.name);
    await st.type(sheet().locator('input[name=email]'), owner.email);
    await st.type(sheet().locator('input[name=password]'), owner.password);
    await st.tell('Whoever makes the board becomes its owner, and an admin.', '', 800);
    await st.click(sheet().getByRole('button', { name: /Make the board/ }));
    await until(() => S.mail.code(), 8000, 100);
    await st.mail({ from: MAIL_FROM, subject: 'Your confirmation code', body: `Your 6-digit code is ${S.mail.code()}. It works once and runs out soon.`, button: 'Open my board' });
    await st.tell('We email a 6-digit code to check it really is Olive.', '', 600);
    await st.type(o.locator('input[name=code]'), S.mail.code());
    await st.hideMail();
    await st.click(o.getByRole('button', { name: 'Open my board' }));
    await wait(1800); await shot('1-board-made');

    await st.tell('The board is open. Olive can see an Admin tab.', 'Visitors will not see this tab.');
    await st.point(o.getByRole('tab', { name: 'Admin' }), 700, 700);
    await st.click(o.getByRole('tab', { name: 'Admin' }));
    await st.tell('Admin has four parts: Schedule, Insights, Users and Board.', '', 400);

    // Board details: the person, the place, the notice
    const sub = name => o.getByRole('tab', { name, exact: true }).or(o.getByRole('button', { name, exact: true }));
    await st.click(sub('Board'));
    await st.say('First, the details of the person being visited.', 'Admin, then Board, then Edit board details.');
    await st.click(o.getByRole('button', { name: 'Edit board details…' }));
    const nameBox = sheet().locator(TEXT).nth(0);
    await st.click(nameBox, { pause: 200 });
    await st.page.keyboard.press('ControlOrMeta+a');
    await st.page.keyboard.type("Margaret's visits", { delay: 60 * Number(process.env.PACE || 1) });
    await wait(500);
    await st.say('A name for the board, and a photo of Margaret', 'Visitors see these at the top of every page.');
    const portrait = await drawPicture(st, 'portrait');
    await st.point(sheet().locator('input[type=file]').first(), 600, 300);
    await sheet().locator('input[type=file]').first().setInputFiles({ name: 'margaret.jpg', mimeType: 'image/jpeg', buffer: portrait });
    await wait(900);
    await st.say('Where to find her, and anything visitors should know', 'There is also an optional map pin, so people can find the ward.');
    await st.type(sheet().locator(TEXT).nth(2), "Rowan Ward, St Helen's Hospital");
    await st.type(sheet().locator('textarea'), 'Please use the hand gel on the way in.');
    await shot('1-details-filled');
    await wait(900);
    await st.click(sheet().getByRole('button', { name: 'Save' }));
    await wait(1200);
    await st.tell('Saved. The name, photo, place and notice are now on every page.', '', 400);

    // Visiting hours
    await st.click(sub('Schedule'));
    await st.say('Next, when visitors can come.', 'Schedule settings holds the length of a visit, how many people can come, and the hours for each day.');
    await st.click(o.getByRole('button', { name: 'Schedule settings' }));
    await wait(600);
    const hours = sheet().locator(TEXT);
    for (let i = 0; i < 5; i++) {
      await st.click(hours.nth(i), { pause: 100, ms: 450 });
      await st.page.keyboard.press('ControlOrMeta+a');
      await st.page.keyboard.type('14:00-18:00', { delay: 40 * Number(process.env.PACE || 1) });
      await wait(250);
    }
    await st.tell('Here Monday to Friday is 2pm to 6pm.', 'Weekends already have their own hours. Each visit is an hour long, one booking at a time.', 300);
    await shot('1-hours');
    await st.click(sheet().getByRole('button', { name: 'Save' }));
    await wait(1200);

    // The weekly timetable
    await st.say('Then Margaret\'s weekly timetable.', 'It tells visitors when she is busy, so they can choose a time that suits. It never stops anyone booking.');
    await st.click(o.getByRole('button', { name: 'Timetable', exact: true }));
    await wait(700);
    await st.click(o.locator('.ttg-cell[data-cell="1-660"]'));
    await st.type(sheet().locator('input[placeholder="e.g. Physiotherapy"]'), 'Physiotherapy');
    await st.click(sheet().locator('input[type=checkbox][value="3"]'), { pause: 300 });
    await st.click(sheet().locator('input[type=checkbox][value="5"]'), { pause: 300 });
    await sheet().locator('input[type=time]').nth(1).fill('12:00');
    await st.type(sheet().locator('input[placeholder="e.g. Gym, ground floor"]'), 'Gym, ground floor');
    await st.click(sheet().locator('input[name=ttcolour][value=green]'), { pause: 400 });
    await shot('1-timetable-form');
    await st.click(sheet().getByRole('button', { name: 'Save' }));
    await wait(900);
    // the rest of the week is added the same way; it is put in quietly so the video does not repeat itself
    const ownerCookie = (await st.ctx.cookies()).find(c => c.name === 'vs' && c.domain === HOSTS.owner);
    const slug = new URL(st.inner('owner').url()).pathname.split('/')[2];
    const A = { cookie: 'vs=' + ownerCookie.value };
    const add = item => call(S, `/b/${slug}/api/admin/timetable`, { item }, A);
    await add({ title: 'Occupational therapy', days: [1, 3], start: '09:30', end: '10:30', note: 'Kitchen skills room', color: 'green' });
    await add({ title: 'Lunch and rest', days: [0, 1, 2, 3, 4, 5, 6], start: '12:30', end: '14:00', color: 'orange', italic: true });
    await add({ title: 'Speech therapy', days: [2, 4], start: '15:00', end: '15:45', color: 'purple' });
    await st.page.evaluate(() => { /* nothing: the grid below is reopened so it shows what was added */ });
    await st.press('Escape', 700);
    await st.click(o.getByRole('button', { name: 'Timetable', exact: true }));
    await wait(900);
    await st.tell('The rest of the week is added the same way.', 'Colours and styles help visitors spot what matters.', 500);
    await st.press('Escape', 700);

    // Invite
    await st.click(sub('Board'));
    await st.say('Now Olive invites people.', 'Everyone needs an account, so the board knows who is who.');
    await st.click(o.getByRole('textbox', { name: 'Email address to invite' }));
    await st.page.keyboard.type(visitorAccount.email, { delay: 55 * Number(process.env.PACE || 1) });
    await wait(500);
    await st.click(o.getByRole('button', { name: 'Email the invitation' }));
    await wait(700);
    await shot('1-invite');
    await st.tell('The invitation is made for that email address only.', 'It works for 24 hours and needs no join code.', 300);
    await st.click(sheet().getByRole('button', { name: 'Send' }));
    await wait(1500);
    const invitation = await until(() => S.mail.mails.slice().reverse().find(m => /anna@example\.com/.test(JSON.stringify(m.to || '')) && /\?i=/.test((m.html || '') + (m.text || ''))), 8000, 100);
    const link = ((invitation.html || '') + ' ' + (invitation.text || '')).match(/https?:\/\/[^\s"'<>]+\?i=[^\s"'<>]+/)[0].replace(/&amp;/g, '&');
    const inviteUrl = new URL(link);

    // ------------------------------------------------------------------------------------------------------------------------------
    // 2. Visitor: join, sign in, book (laptop), then a photo (phone)
    // ------------------------------------------------------------------------------------------------------------------------------
    await st.mail({ from: MAIL_FROM, subject: "You are invited to Margaret's visits", body: 'Olive has invited you to book visits with Margaret. This link is only for you.', button: 'Create my account' });
    await st.show('soloVisitor', { chapter: '2 · Visitor: join and book' });
    mark('2 Visitor: join and book (laptop)');
    await st.tell('Anna gets the email, and opens the link on her laptop.', '', 800);
    await st.hideMail();
    await st.open('visitor', inviteUrl.pathname + inviteUrl.search);
    const v = st.frame('visitor');
    const vsheet = () => v.locator('.scrim:not(.closing) .sheet').last();
    await st.tell('The invitation takes her straight to Create your account.', 'Her email address is already filled in.', 300);
    await st.type(v.locator('input[name=name]'), visitorAccount.name);
    await st.type(v.locator('input[name=password]'), visitorAccount.password);
    await st.click(v.locator('.auth-card button[type=submit]'));
    await until(() => (S.mail.mails.slice(-1)[0].to + '').includes('anna') && S.mail.code(), 8000, 100);
    await st.mail({ from: MAIL_FROM, subject: 'Your confirmation code', body: `Your 6-digit code is ${S.mail.code()}.`, button: 'Confirm email' });
    await st.tell('She confirms the email with a 6-digit code.', 'Everyone does this once, so nobody can sign up as someone else.', 300);
    await st.type(v.locator('input[name=code]'), S.mail.code());
    await st.hideMail();
    await st.press('Enter', 2200);
    await shot('2-anna-in');
    await st.tell('Anna is in. Visitors see Book a visit, My visits, Photos, Play and Talk.', 'There is no Admin tab.', 600);

    // book
    await st.tell('Booking is one tap on a free slot.', 'The timetable lines show when Margaret is busy.', 200);
    const day2 = v.locator('section.day').nth(1);
    await st.click(day2.locator('.slot.free').nth(1));
    await wait(500);
    await st.say('Anna adds a note and says there will be two of them.', 'A phone number is optional, and only admins can ever see it.');
    await st.type(vsheet().locator('textarea'), 'Bringing some flowers');
    await vsheet().locator('select').first().selectOption('2');
    await wait(900);
    await shot('2-book-sheet');
    await st.click(vsheet().getByRole('button', { name: 'Book visit' }));
    await wait(1500);
    await st.tell('Booked. The slot now says You.', 'Every admin is emailed whenever a visit is booked or cancelled.', 300);
    await st.click(v.getByRole('tab', { name: 'My visits' }));
    await st.tell('My visits lists everything Anna has booked.', 'She can cancel or change a visit from here.', 300);

    // phone
    mark('2 Visitor: the same account on a phone');
    await st.show('visitorPhone', { chapter: '2 · Visitor: laptop and phone' });
    await st.open('phone', new URL(link).pathname);
    const p = st.frame('phone');
    const psheet = () => p.locator('.scrim:not(.closing) .sheet').last();
    await st.tell('Later, at the hospital, Anna uses her phone.', 'Same site, same account. This time she signs in.', 200);
    await st.type(p.locator('input[name=email]'), visitorAccount.email, { delay: 50 });
    await st.type(p.locator('input[name=password]'), visitorAccount.password, { delay: 50 });
    await st.press('Enter', 2200);
    await shot('2-phone-in');
    await st.say('The layout fits the phone.', 'Her visit is marked You, with an Add photo button.');
    const pill = p.locator('.pill.addpic').first();
    await st.click(pill);
    await wait(500);
    await st.say('She adds a picture of the visit.', 'On a phone, Take photo opens the camera. On a laptop it opens the laptop camera in a window.');
    const visitPic = await drawPicture(st, 'flowers');
    await st.point(psheet().getByRole('button', { name: /Add a picture/ }), 600, 500);
    await psheet().locator('input[type=file]').nth(1).setInputFiles({ name: 'visit.jpg', mimeType: 'image/jpeg', buffer: visitPic });
    await wait(2200);
    await shot('2-phone-photo');
    await st.tell('The picture is saved with the visit.', 'Up to four pictures for each visit.', 300);
    await st.click(p.getByRole('tab', { name: 'Photos' }));
    await st.tell('Her pictures also appear under Photos, as visit memories.', '', 400);

    // ------------------------------------------------------------------------------------------------------------------------------
    // 3. Admin and visitor, side by side
    // ------------------------------------------------------------------------------------------------------------------------------
    await st.show('twoLaptops', { chapter: '3 · Admins and visitors, side by side' });
    mark('3 Admins and visitors, side by side');
    await st.open('owner', `/b/${slug}/admin`);
    await st.open('visitor', `/b/${slug}/`);
    const o2 = st.frame('owner'), v2 = st.frame('visitor');
    await st.tell('Same board, same moment, two different views.', 'Admin on the left, Anna on the right.', 400);
    await st.say('Olive, the admin, sees every booking.', 'Names, notes, pictures and ways to get in touch. Visitors never see these.');
    await st.click(o2.locator('.slot', { hasText: 'Anna Brown' }), { at: [0.06, 0.5] });
    await wait(1200);
    await shot('3-slot-detail');
    await st.tell('She can cancel it, close the slot, or message Anna.', '', 500);
    await st.press('Escape', 600);
    await st.say('Now Anna tries to open the admin pages. The answer is no.', 'Only admin accounts can open them. Visitors only ever see their own visits.');
    await st.open('visitor', `/b/${slug}/admin`);
    await wait(3800);
    await shot('3-visitor-admin');
    await st.click(o2.getByRole('tab', { name: 'Admin' }));
    await st.click(o2.getByRole('tab', { name: 'Users', exact: true }).or(o2.getByRole('button', { name: 'Users', exact: true })));
    await st.say('Admins also manage people.', 'Make someone an admin, send them a message, block or delete an account.');
    await wait(3800);
    await shot('3-users');
    await st.card({ kicker: 'The difference', title: 'Admins run it. Visitors use it.', who: {
      admin: { title: 'Admins', lines: ['Schedule: block slots, cancel, book for others', 'Board: name, place, notice, theme, invitations', 'Users and insights', 'See contact details'] },
      visitor: { title: 'Visitors', lines: ['Book and manage their own visits', 'Add pictures to their visits', 'Games, Talk board, Settings', 'Never see other people\'s details'] } }, ms: 7500 });

    // ------------------------------------------------------------------------------------------------------------------------------
    // 4. Games
    // ------------------------------------------------------------------------------------------------------------------------------
    await st.show('soloVisitor', { chapter: '4 · Games' });
    mark('4 Games');
    await st.open('visitor', `/b/${slug}/`);
    await st.click(v.getByRole('tab', { name: 'Play' }));
    await st.tell('Play is for games everyone on the board can enjoy.', 'Word games, number games and puzzles. Scores go on a league table.', 300);
    await st.click(v.getByRole('button', { name: 'New game' }).first());
    await wait(700);
    await shot('4-new-game');
    for (const kind of ['Letters', 'Numbers', 'Wordz', 'Annagram', 'Connections', 'Wordcross', 'Word game']) {
      const b = vsheet().locator('.kind-seg button', { hasText: new RegExp('^' + kind + '$') });
      if (await b.count()) await st.click(b, { pause: 1100, ms: 450 });
    }
    await st.tell('Seven games, from a word guess to a numbers target.', 'Play alone, or invite other people on the board.', 300);
    // and a quick look at one: the word game, guessing a five-letter word
    try {
      await st.click(vsheet().locator('.kind-seg button', { hasText: /^Word game$/ }), { pause: 500, ms: 450 });
      await st.click(vsheet().getByRole('button', { name: 'Start game' }));
      await v.locator('.gk .tk-key[data-ch]').first().waitFor({ timeout: 8000 });
      await st.say('Here is the word game: guess a five-letter word.', 'Keys turn green, amber or grey as you learn more. The server checks every answer.');
      for (const ch of ['c', 'r', 'a', 'n', 'e']) await st.click(v.locator(`.gk .tk-key[data-ch="${ch}"]`), { pause: 550, ms: 400 });
      await st.click(v.locator('.gk .tk-key[data-act="enter"]'), { pause: 1800 });
      await shot('4-word-game');
      await st.tell('Each round is scored, and the league table keeps the totals.', '', 300);
    } catch (e) { console.log('note: the game was skipped:', e.message.split('\n')[0]); }

    // ------------------------------------------------------------------------------------------------------------------------------
    // 5. Talk board: admin laptop and Anna's phone
    // ------------------------------------------------------------------------------------------------------------------------------
    await st.show('adminPhone', { chapter: '5 · The Talk board' });
    mark('5 The Talk board');
    await st.open('owner', `/b/${slug}/`);
    await st.tell('The Talk board is an alphabet board for someone who cannot speak.', 'Everyone on it sees the sentence appear live, and can help.', 300);
    await st.click(o.getByRole('tab', { name: 'Talk' }));
    await st.click(o.getByRole('button', { name: /New board/ }));
    await wait(1200);
    await st.say('Margaret spells with her eyes, her head, or a single switch.', 'On a laptop it is just taps on big keys. Suggestions appear as she goes.');
    for (const ch of ['h', 'e', 'l', 'l', 'o']) await st.click(o.locator(`.tk-key[data-ch="${ch}"]`), { pause: 500, ms: 420 });
    await wait(500);
    await shot('5-talk-spelled');
    await st.click(o.getByRole('button', { name: /Invite/ }));
    await wait(900);
    await st.say('Olive invites Anna to the board.', 'Just watch, or Can type and help.');
    await st.click(o.getByText('Anna Brown').first());
    await wait(700);
    await shot('5-talk-invite-role');
    await st.click(o.getByText('Can type and help', { exact: true }));
    await wait(1500);
    await shot('5-talk-after-invite');
    await st.say('Anna can now see the board on her phone too.', 'She is emailed, and it appears in her Talk tab.');
    await wait(2200);
    await st.click(o.getByText('Done', { exact: true }));   // back to the board
    await wait(900);
    await st.open('phone', `/b/${slug}/talk`);
    await wait(500);
    await st.click(p.getByText("Olive Reid's board").first());
    await wait(1500);
    await shot('5-phone-talk');
    await st.say('The sentence is already there, live.', 'Anna can help: she adds the next word from her phone.');
    await wait(1800);
    await st.click(p.locator('.tk-key[data-act="space"]'), { pause: 500, ms: 450 });
    for (const ch of ['a', 'n', 'n', 'a']) await st.click(p.locator(`.tk-key[data-ch="${ch}"]`), { pause: 520, ms: 420 });
    await wait(900);
    await shot('5-talk-both');
    await st.tell('And it appears on the laptop as she types.', 'Everything said is kept in History, for anyone on the board to look back on.', 800);
    await st.click(o.getByRole('button', { name: /History/ }), { pause: 1800 });
    await shot('5-talk-history');
    await st.press('Escape', 600);

    mark('Where to go next');
    await st.card({ kicker: 'That is the tour', title: 'Where to go next', bullets: ['The Help site explains every screen, with pictures', 'Admins: Schedule, Insights, Users and Board', 'Visitors: Book, My visits, Photos, Play and Talk'], ms: 6500, keep: true });

    if (st.page.errs.length) console.log('page errors', st.page.errs);
    ffStatus = await st.stopCapture();
    await Promise.race([st.close(), wait(20000)]);
  } catch (e) {
    console.error('FAILED:', e && e.stack || e);
    try { await st.page.screenshot({ path: path.join(rec, 'failed.png') }); console.log('saved', path.join(rec, 'failed.png')); } catch {}
    process.exitCode = 1;
  } finally {
    await Promise.race([browser.close().catch(() => {}), wait(15000)]);
    await S.close();
  }

  if (!process.exitCode) {
    if (ffStatus !== 0) { console.error('ffmpeg failed', ffStatus); process.exitCode = 1; }
    else {
      const stamp = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
      fs.writeFileSync(path.join(OUT, 'chapters.txt'), chapters.map(c => `${stamp(c.at)} ${c.title}`).join('\n') + '\n');
      console.log('wrote', mp4);
    }
  } else { try { if (st) await st.stopCapture(0); } catch {} }
  if (SHOTS || process.exitCode) console.log('pictures are in', rec); else fs.rmSync(rec, { recursive: true, force: true });
  process.exit(process.exitCode || 0);
})();

// A picture drawn in the browser (nothing real: a made-up portrait, and a bunch of flowers), returned as JPEG bytes.
async function drawPicture(st, which) {
  const dataUrl = await st.page.evaluate(which => {
    const c = document.createElement('canvas'); c.width = 600; c.height = which === 'portrait' ? 600 : 450; const x = c.getContext('2d');
    if (which === 'portrait') {
      const g = x.createLinearGradient(0, 0, 600, 600); g.addColorStop(0, '#f6d7a8'); g.addColorStop(1, '#e8a87c'); x.fillStyle = g; x.fillRect(0, 0, 600, 600);
      x.fillStyle = '#7c9cc4'; x.beginPath(); x.ellipse(300, 640, 230, 190, 0, 0, 7); x.fill();
      x.fillStyle = '#f2c9a0'; x.beginPath(); x.arc(300, 270, 130, 0, 7); x.fill();
      x.fillStyle = '#d9d9de'; x.beginPath(); x.arc(300, 215, 135, Math.PI, 0); x.fill();
      x.fillStyle = '#5b4636'; x.beginPath(); x.arc(255, 280, 11, 0, 7); x.arc(345, 280, 11, 0, 7); x.fill();
      x.strokeStyle = '#a0524a'; x.lineWidth = 8; x.beginPath(); x.arc(300, 330, 48, 0.2, Math.PI - 0.2); x.stroke();
    } else {
      const g = x.createLinearGradient(0, 0, 0, 450); g.addColorStop(0, '#bfe3ff'); g.addColorStop(1, '#fff3d6'); x.fillStyle = g; x.fillRect(0, 0, 600, 450);
      x.fillStyle = '#ffd24d'; x.beginPath(); x.arc(500, 90, 55, 0, 7); x.fill();
      x.fillStyle = '#8ab46a'; x.fillRect(0, 380, 600, 70);
      x.fillStyle = '#6b8fb8'; x.fillRect(250, 300, 100, 110); x.fillStyle = '#4d6f95'; x.fillRect(250, 300, 100, 14);
      const cols = ['#e5484d', '#f59e0b', '#ec4899', '#8b5cf6', '#f97316'];
      [[300, 230], [250, 250], [350, 250], [275, 190], [325, 190], [300, 280]].forEach(([px, py], i) => {
        x.strokeStyle = '#4a7a3a'; x.lineWidth = 6; x.beginPath(); x.moveTo(px, py); x.lineTo(300, 305); x.stroke();
        x.fillStyle = cols[i % cols.length]; for (let k = 0; k < 6; k++) { x.beginPath(); x.arc(px + Math.cos(k * 1.05) * 20, py + Math.sin(k * 1.05) * 20, 17, 0, 7); x.fill(); }
        x.fillStyle = '#fde68a'; x.beginPath(); x.arc(px, py, 12, 0, 7); x.fill();
      });
    }
    return c.toDataURL('image/jpeg', 0.88);
  }, which);
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}
