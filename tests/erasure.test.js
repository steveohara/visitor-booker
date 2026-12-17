'use strict';
// One person can be erased from every board, and nothing of them is left on disk.
// A person with accounts on four boards (visits and their pictures, a Talk board they own, sentences on someone else's, a game, saved daily
// copies) asks to be erased with an emailed code. The app is killed hard while the job runs; it carries on after the restart. Then every file
// in the data folder is searched for any trace of them, and everyone else is checked to be exactly as before.
const fs = require('fs');
const path = require('path');
const { suite, startApp, wait, until, approveBoard } = require('./helpers');

const t = suite('Erasure: one person, every board');

async function req(S, url, { body, headers = {}, method } = {}) {
  try {
    const r = await fetch(S.base + url, { method: method || (body === undefined ? 'GET' : 'POST'), redirect: 'manual',
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch {}
    const setCookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
    return { status: r.status, ok: r.ok, j, text, cookie: setCookie.split(';')[0] };
  } catch (e) { return { status: 0, ok: false, j: {}, text: '', cookie: '' }; }
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const walk = d => { try { return fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]); } catch { return []; } };

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' } });
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const recOf = slug => Object.values(plat().tenants).find(r => r.slug === slug);
    const dirOf = slug => path.join(S.DATA, 'tenants', recOf(slug).id);
    const dbOf = slug => JSON.parse(fs.readFileSync(path.join(dirOf(slug), 'db.json'), 'utf8'));
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const ME = { name: 'Quentin Zebrowski', email: 'quentin.z@example.com', phone: '07700900123', pw: 'quentin-pass-123' };

    const makeBoard = async (email, name, boardName) => {
      const m = await req(S, '/api/platform/boards/create', { body: { email, name, boardName, password: 'board-owner-pw-1' } });
      await wait(150);
      const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { body: { email, code: S.mail.code() } });
      await approveBoard(S, m.j.slug);
      return { slug: m.j.slug, owner: { cookie: v.cookie }, ownerId: v.j.user && v.j.user.id, ok: m.ok && v.ok };
    };
    const join = async (b, name, email, password) => {
      const inv = await req(S, `/b/${b.slug}/api/admin/board`, { headers: b.owner });
      await req(S, `/b/${b.slug}/api/auth/signup`, { body: { name, email, password, accessCode: inv.j.joinCode } });
      await wait(150);
      const v = await req(S, `/b/${b.slug}/api/auth/verify`, { body: { email, code: S.mail.code() } });
      return { cookie: v.cookie, id: v.j.user && v.j.user.id };
    };

    // ---------- four boards; the person is on all of them, as a visitor on three and the only owner of one ----------
    const boards = [await makeBoard('o1@example.com', 'Olive One', 'Ward One'), await makeBoard('o2@example.com', 'Otto Two', 'Ward Two'), await makeBoard('o3@example.com', 'Ola Three', 'Ward Three')];
    const solo = await makeBoard(ME.email, ME.name, 'Quentin Solo');
    t.ok(boards.every(b => b.ok) && solo.ok, 'boards are made, one of them owned only by the person');
    const me = []; const other = [];
    for (const [i, b] of boards.entries()) {
      me.push(await join(b, ME.name, ME.email, ME.pw));
      other.push(await join(b, `Friend ${i + 1}`, `friend${i + 1}@example.com`, 'friend-pass-123'));
    }
    const everyone = [...boards, solo];
    t.ok(me.every(m => m.id) && other.every(o => o.id), 'the person and a friend join each of the three boards');

    // The person's footprint on each board: a visit with a contact number and a picture, a Talk board of their own, a sentence on the owner's
    // Talk board, and a game. The friend has visits and a sentence too, to be checked afterwards.
    const ownerTalks = [];
    const phoneLabel = ME.phone;
    for (const [i, b] of boards.entries()) {
      const bk = await req(S, `/b/${b.slug}/api/book`, { body: { name: ME.name, date: day, start: '15:00', contact: phoneLabel, note: 'Quentin note ' + i }, headers: { cookie: me[i].cookie } });
      const mine = await req(S, `/b/${b.slug}/api/mine`, { headers: { cookie: me[i].cookie } });
      const id = ((mine.j.bookings || mine.j.mine || [])[0] || {}).id;
      await req(S, `/b/${b.slug}/api/photo/add`, { body: { id, photo: PNG }, headers: { cookie: me[i].cookie } });
      await req(S, `/b/${b.slug}/api/book`, { body: { name: `Friend ${i + 1}`, date: day, start: '16:00' }, headers: { cookie: other[i].cookie } });
      const mineTalk = await req(S, `/b/${b.slug}/api/talk/create`, { body: {}, headers: { cookie: me[i].cookie } });
      for (const ch of 'ok') await req(S, `/b/${b.slug}/api/talk/act`, { body: { id: mineTalk.j.id, a: 'letter', ch }, headers: { cookie: me[i].cookie } });
      const ownerTalk = await req(S, `/b/${b.slug}/api/talk/create`, { body: {}, headers: b.owner });
      ownerTalks[i] = ownerTalk.j.id;
      await req(S, `/b/${b.slug}/api/talk/invite`, { body: { id: ownerTalk.j.id, userId: me[i].id, role: 'edit' }, headers: b.owner });
      await req(S, `/b/${b.slug}/api/talk/invite`, { body: { id: ownerTalk.j.id, userId: other[i].id, role: 'edit' }, headers: b.owner });
      for (const who of [me[i], other[i]]) {
        for (const ch of 'hi') await req(S, `/b/${b.slug}/api/talk/act`, { body: { id: ownerTalk.j.id, a: 'letter', ch }, headers: { cookie: who.cookie } });
        await req(S, `/b/${b.slug}/api/talk/act`, { body: { id: ownerTalk.j.id, a: 'speak' }, headers: { cookie: who.cookie } });
      }
      await req(S, `/b/${b.slug}/api/game/create`, { body: { type: 'numbers' }, headers: { cookie: me[i].cookie } });
      void bk;
    }
    // The solo board has a visit and a picture of the person's own.
    const sb = await req(S, `/b/${solo.slug}/api/book`, { body: { name: ME.name, date: day, start: '15:00', contact: phoneLabel }, headers: solo.owner });
    const smine = await req(S, `/b/${solo.slug}/api/mine`, { headers: solo.owner });
    await req(S, `/b/${solo.slug}/api/photo/add`, { body: { id: ((smine.j.bookings || smine.j.mine || [])[0] || {}).id, photo: PNG }, headers: solo.owner });
    void sb;
    // Saved daily copies on every board that still hold the person (an old copy is a copy of the data as it was).
    for (const b of everyone) {
      const bak = path.join(dirOf(b.slug), 'backups'); fs.mkdirSync(bak, { recursive: true });
      fs.copyFileSync(path.join(dirOf(b.slug), 'db.json'), path.join(bak, 'db-2020-01-01.json'));   // an old plain copy
      fs.writeFileSync(path.join(bak, 'db-2020-01-02.json.gz'), require('zlib').gzipSync(fs.readFileSync(path.join(dirOf(b.slug), 'db.json'))));   // and a gzipped one
    }
    const traces = () => {
      // Anything that names the person: email, full name, surname, phone number, any of their account numbers or picture file names.
      const ids = me.map(m => m.id).concat(solo.ownerId);
      const needles = [ME.email, 'Zebrowski', ME.phone, 'Quentin note', ...ids];
      const found = [];
      for (const f of walk(S.DATA)) {
        if (/\.(png|jpg|webp)$/.test(f)) continue;   // pictures are checked by name below
        let txt; try { const raw = fs.readFileSync(f); txt = (f.endsWith('.gz') ? require('zlib').gunzipSync(raw) : raw).toString('utf8'); } catch { continue; }
        for (const n of needles) if (txt.toLowerCase().includes(String(n).toLowerCase())) found.push(`${path.relative(S.DATA, f)} has ${n}`);
      }
      return found;
    };
    const before = traces();
    t.ok(before.length >= 8, `before erasing, the person's details are found in ${before.length} places in the data folder (so the search later means something)`);
    const filesOf = b => ['pictures', 'booking-photos'].flatMap(d => walk(path.join(dirOf(b.slug), d)));
    const soloDir = dirOf(solo.slug);
    const photosBefore = everyone.map(b => filesOf(b).length);
    t.ok(photosBefore.every(n => n >= 1), 'and each board has a visit picture of theirs on disk');

    // What everyone else has now, to compare after.
    const snap = i => { const d = dbOf(boards[i].slug); return { users: d.users.filter(u => u.id !== me[i].id).map(u => u.email).sort(), bookings: d.bookings.filter(x => x.name !== ME.name).length, ownerTalk: (d.talk || []).filter(x => x.ownerId === boards[i].ownerId).length, friendBooking: d.bookings.some(x => x.name === `Friend ${i + 1}`) }; };
    const othersBefore = boards.map((_, i) => snap(i));
    const sentencesBefore = boards.map(b => (dbOf(b.slug).talk || []).flatMap(x => x.history || []).length);

    // ---------- what they can ask for first: everything, as a download ----------
    const ask = async purpose => {
      const n = S.mail.mails.length;
      await req(S, '/api/platform/me/code', { body: { email: ME.email, purpose } });
      await until(() => S.mail.mails.length > n, 4000, 50);
      return (S.mail.mails[S.mail.mails.length - 1].text.match(/\b(\d{6})\b/) || [])[1];
    };
    const exp = await req(S, '/api/platform/export/data', { body: { email: ME.email, code: await ask('export') } });
    t.ok(exp.ok && exp.j && JSON.stringify(exp.j).includes(ME.name) && !/hash|password/i.test(exp.text), 'they can download everything first, with no password hash in it');
    const exported = JSON.stringify(exp.j);
    t.ok(boards.every((b, i) => exported.includes('Quentin note ' + i)) , 'and it has their visits from every board');

    // ---------- erase, and kill the app hard while it works ----------
    const code = await ask('erase');
    const sum = await req(S, '/api/platform/erase/summary', { body: { email: ME.email, code } });
    t.ok(sum.ok && sum.j.ticket && !JSON.stringify(sum.j).match(/Ward (One|Two|Three)|Friend|Olive|Otto|Ola/), 'the summary shows numbers only, no board or person names');
    const go = await req(S, '/api/platform/erase/confirm', { body: { ticket: sum.j.ticket, confirm: 'ERASE' } });
    t.ok(go.ok && go.j.requestId, 'confirming starts the job');
    await S.restart(true);   // killed at once, with no chance to save, like a crash or a power cut
    const fin = await until(async () => { const s = await req(S, '/api/platform/erase/status?id=' + go.j.requestId); return s.j.state === 'finished' ? s.j : null; }, 20000, 150);
    t.ok(fin, 'after the crash the app carries on and the job finishes');
    await wait(300);

    // ---------- nothing of them is left ----------
    const left = traces().filter(x => !/erasure|mail/i.test(x));
    t.ok(left.length === 0, 'no file in the data folder holds their email, name, number, notes or account numbers' + (left.length ? ': ' + left.slice(0, 6).join('; ') : ''));
    t.ok(!fs.existsSync(soloDir) && !recOf(solo.slug), 'the board only they owned is gone, folder and registry entry');
    t.ok(boards.every((b, i) => dbOf(b.slug).bookings.every(x => x.name !== ME.name && !x.contact)), 'their visits are gone from the other three');
    const orphans = boards.map(b => { const d = dbOf(b.slug); const used = new Set(d.bookings.flatMap(x => x.photos || [])); return walk(path.join(dirOf(b.slug), 'booking-photos')).filter(f => !used.has(path.basename(f)) && !/thumbs/.test(f)); });
    t.ok(orphans.every(o => o.length === 0), 'and so are their visit pictures on disk (no file is left that no visit points to)');
    const reLogin = await Promise.all(boards.map(b => req(S, `/b/${b.slug}/api/auth/login`, { body: { email: ME.email, password: ME.pw } })));
    t.ok(reLogin.every(r => r.status === 400 || r.status === 401 || r.status === 403 || !r.j.user), 'they cannot sign in to any board any more');
    t.ok((await Promise.all(me.map((m, i) => req(S, `/b/${boards[i].slug}/api/auth/me`, { headers: { cookie: m.cookie } })))).every(r => !r.j.user), 'and their old sign-ins stop working');

    // ---------- everyone else is as they were ----------
    const othersAfter = boards.map((_, i) => snap(i));
    t.ok(JSON.stringify(othersAfter) === JSON.stringify(othersBefore), 'every other person, visit and Talk board on the three boards is as it was' + (JSON.stringify(othersAfter) === JSON.stringify(othersBefore) ? '' : ': ' + JSON.stringify(othersBefore) + ' became ' + JSON.stringify(othersAfter)));
    const sentencesAfter = boards.map(b => (dbOf(b.slug).talk || []).flatMap(x => x.history || []).length);
    t.ok(sentencesAfter.every((n, i) => n === sentencesBefore[i]), 'the sentences others read are kept');
    const formers = await Promise.all(boards.map(async (b, k) => JSON.stringify((await req(S, `/b/${b.slug}/api/talk/state?id=${ownerTalks[k]}`, { headers: b.owner })).j)));
    t.ok(formers.every(x => x.includes('Former member') && !x.includes('Quentin')), "their sentences on the owners' Talk boards stay, as \"Former member\"");
    t.ok(other.every((o, i) => dbOf(boards[i].slug).users.some(u => u.id === o.id)) && (await Promise.all(other.map((o, i) => req(S, `/b/${boards[i].slug}/api/auth/me`, { headers: { cookie: o.cookie } })))).every(r => r.j.user), 'the friends are still signed in');
    t.ok((await Promise.all(boards.map(b => req(S, `/b/${b.slug}/api/auth/me`, { headers: b.owner })))).every(r => r.j.user && r.j.user.role === 'owner'), 'and each board\'s owner still owns it');

    // ---------- the paper trail ----------
    const p = plat();
    const entry = p.erasureLog.find(e => e.id === go.j.requestId);
    t.ok(entry && entry.boardsRemovedFrom === 4 && entry.boardsDeleted === 1, 'the log says the person was removed from four boards and one was deleted');
    t.ok(!JSON.stringify(p).includes(ME.email) && !Object.keys(p.erasureJobs).length && !JSON.stringify(p).includes('@'), 'the registry holds no email address, and no job is left over');
    const fm = S.mail.mails.filter(m => m.to[0] === ME.email).pop();
    t.ok(fm && /erased/i.test(fm.subject + fm.text) && !/Ward (One|Two|Three)|Friend|Olive|Otto|Ola/.test(fm.text), 'they get an email that it is done, without any other person\'s name');
    t.ok(!fs.existsSync(path.join(S.DATA, 'deleted-boards')) || walk(path.join(S.DATA, 'deleted-boards')).every(f => !fs.readFileSync(f, 'utf8').includes(ME.email)), 'no kept copy of a deleted board holds them');
    const hasEmailInLogs = /quentin\.z@example\.com|Zebrowski/.test(S.log);
    t.ok(!hasEmailInLogs, 'and the server\'s own log never wrote their email or name');
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
