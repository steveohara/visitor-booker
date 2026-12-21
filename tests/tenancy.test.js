'use strict';
// Boards cannot see each other.
// Two boards, A and B, each with data in every area. Signed in on A (as its owner and as a visitor), as an account on B that has the SAME email and
// password as an account on A, and signed out, every route in server.js is called with B's ids, and nothing of B's may come back or change.
// The route list is read from server.js, so a route added later is swept too. Also: files, live streams, cookies and headers.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { suite, startApp, wait, until, approveBoard } = require('./helpers');

const t = suite('Boards: tenants cannot see each other');

async function req(S, url, { body, headers = {}, method, ms = 0 } = {}) {
  const ctl = new AbortController(); let timer = null;
  if (ms) timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(S.base + url, { method: method || (body === undefined ? 'GET' : 'POST'), redirect: 'manual', signal: ctl.signal,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    let text = '';
    try { text = Buffer.from(await r.arrayBuffer()).toString('latin1'); } catch { /* a stream cut off on purpose */ }
    let j = {}; try { j = JSON.parse(text); } catch {}
    const setCookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
    return { status: r.status, ok: r.ok, j, text, headers: r.headers, setCookie, cookie: setCookie.split(';')[0] };
  } catch (e) { return { status: 0, ok: false, j: {}, text: '', headers: new Headers(), setCookie: '', cookie: '', error: String(e) }; }
  finally { if (timer) clearTimeout(timer); }
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' } });
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const recOf = slug => Object.values(plat().tenants).find(r => r.slug === slug);
    const dirOf = slug => path.join(S.DATA, 'tenants', recOf(slug).id);
    const dbFileOf = slug => path.join(dirOf(slug), 'db.json');
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const PW = 'shared-twin-pass-1';

    // ---------- set up two boards ----------
    const makeBoard = async (email, name, boardName) => {
      const m = await req(S, '/api/platform/boards/create', { body: { email, name, boardName, password: 'board-owner-pw-1' } });
      await wait(150);
      const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { body: { email, code: S.mail.code() } });
      await approveBoard(S, m.j.slug);
      return { slug: m.j.slug, owner: { cookie: v.cookie }, ownerId: v.j.user && v.j.user.id, ok: m.ok && v.ok };
    };
    const A = await makeBoard('owen@example.com', 'Owen Reid', 'Ward Nine');
    const B = await makeBoard('bob@example.com', 'Bob Hale', 'Ward Ten');
    t.ok(A.ok && B.ok && A.slug !== B.slug, 'two boards are made');
    const joinOn = async (b, name, email, password) => {
      const inv = await req(S, `/b/${b.slug}/api/admin/board`, { headers: b.owner });
      const s = await req(S, `/b/${b.slug}/api/auth/signup`, { body: { name, email, password, accessCode: inv.j.joinCode } });
      await wait(150);
      const v = await req(S, `/b/${b.slug}/api/auth/verify`, { body: { email, code: S.mail.code() } });
      return { cookie: v.cookie, id: v.j.user && v.j.user.id, joinCode: inv.j.joinCode, ok: s.ok && v.ok };
    };
    // "twin" has the same email and the same password on both boards; "ann" is only on A; "bea" is only on B.
    const twinA = await joinOn(A, 'Twin Person', 'twin@example.com', PW), twinB = await joinOn(B, 'Twin Person', 'twin@example.com', PW);
    const ann = await joinOn(A, 'Ann Visitor', 'ann@example.com', 'ann-pass-12345'), bea = await joinOn(B, 'Bea Visitor', 'bea@example.com', 'bea-pass-12345');
    t.ok(twinA.ok && twinB.ok && ann.ok && bea.ok, 'people join each board with its join code (twin has the same email and password on both)');
    t.ok(twinA.id && twinB.id && twinA.cookie !== twinB.cookie, 'twin is a separate account on each board, with a separate cookie');

    // ---------- data in every area, on both boards ----------
    const fill = async (b, who, label) => {
      const out = { label };
      const bk = await req(S, `/b/${b.slug}/api/book`, { body: { name: label + '-visitor', date: day, start: '15:00', note: label + '-note', contact: label + '@contact.example' }, headers: { cookie: who.cookie } });
      const mine = await req(S, `/b/${b.slug}/api/mine`, { headers: { cookie: who.cookie } });
      out.booking = ((mine.j.bookings || mine.j.mine || [])[0] || {}).id || null;
      const ph = await req(S, `/b/${b.slug}/api/photo/add`, { body: { id: out.booking, photo: PNG }, headers: { cookie: who.cookie } });
      out.visitPhoto = ph.j.photos && ph.j.photos[0];
      const pic = await req(S, `/b/${b.slug}/api/admin/pictures/add`, { body: { photo: PNG }, headers: b.owner });
      out.picture = pic.j.name;
      const talk = await req(S, `/b/${b.slug}/api/talk/create`, { body: {}, headers: b.owner });
      out.talk = talk.j.id;
      for (const ch of 'hi') await req(S, `/b/${b.slug}/api/talk/act`, { body: { id: out.talk, a: 'letter', ch }, headers: b.owner });
      await req(S, `/b/${b.slug}/api/talk/act`, { body: { id: out.talk, a: 'speak' }, headers: b.owner });
      const game = await req(S, `/b/${b.slug}/api/game/create`, { body: { type: 'numbers' }, headers: { cookie: who.cookie } });
      out.game = game.j.id;
      const chk = await req(S, `/b/${b.slug}/api/admin/check`, { headers: b.owner });
      out.feed = ((chk.j.icsPath || '').match(/all-([A-Za-z0-9_-]+)\.ics/) || [])[1];
      out.joinCode = who.joinCode;
      return out;
    };
    const dataA = await fill(A, ann, 'AMARK'), dataB = await fill(B, bea, 'BMARK');
    for (const [n, d] of [['A', dataA], ['B', dataB]]) if (process.env.DBG) console.log(n, JSON.stringify(d));
    for (const [n, d] of [['A', dataA], ['B', dataB]]) t.ok(d.booking && d.visitPhoto && d.picture && d.talk && d.game && d.feed, `board ${n} has a visit, a visit picture, a picture, a Talk board with a sentence, a game and a calendar feed`);
    await req(S, '/api/platform/find', { body: { label: B.slug } });
    // Everything that identifies something on B. None of it may ever reach a caller on A.
    const bRec = recOf(B.slug), aRec = recOf(A.slug);
    const SECRETS_OF_B = [dataB.booking, dataB.visitPhoto, dataB.picture, dataB.talk, dataB.game, dataB.feed, bea.id, twinB.id, B.ownerId, bRec.id, bRec.joinCode, 'BMARK', 'bob@example.com', 'bea@example.com'].filter(Boolean);
    const leakIn = text => SECRETS_OF_B.filter(s => text.includes(s));
    const snapB = () => fs.readFileSync(dbFileOf(B.slug), 'utf8');
    const bFiles = () => ['pictures', 'booking-photos'].map(d => { try { return fs.readdirSync(path.join(dirOf(B.slug), d)).sort().join(','); } catch { return ''; } }).join('|');

    // ---------- the same email and password on two boards: still two separate sign-ins ----------
    t.ok((await req(S, `/b/${A.slug}/api/auth/me`, { headers: { cookie: twinA.cookie } })).j.user.id === twinA.id
      && (await req(S, `/b/${B.slug}/api/auth/me`, { headers: { cookie: twinB.cookie } })).j.user.id === twinB.id, 'each twin cookie works on its own board');
    const crossMe = await Promise.all([
      req(S, `/b/${B.slug}/api/auth/me`, { headers: { cookie: twinA.cookie } }), req(S, `/b/${A.slug}/api/auth/me`, { headers: { cookie: twinB.cookie } }),
      req(S, `/b/${B.slug}/api/auth/me`, { headers: A.owner }), req(S, `/b/${A.slug}/api/auth/me`, { headers: B.owner }), req(S, `/api/auth/me`, { headers: A.owner })]);
    t.ok(crossMe.every(r => !r.j.user), 'a cookie from one board is not accepted by another board, nor by the original ward');
    // The server-made cookie names the account id; a forged cookie that swaps the board's key is also refused (a cookie signed for A, rewritten to B's account).
    const swapped = twinA.cookie.replace(twinA.id, twinB.id);
    t.ok(!(await req(S, `/b/${A.slug}/api/auth/me`, { headers: { cookie: swapped } })).j.user && !(await req(S, `/b/${B.slug}/api/auth/me`, { headers: { cookie: swapped } })).j.user, 'a cookie with the other twin\'s account number put in is refused on both boards');
    const login = await req(S, `/b/${B.slug}/api/auth/login`, { body: { email: 'twin@example.com', password: PW } });
    t.ok(login.ok && login.j.user.id === twinB.id && /Path=\/b\/[a-z0-9]+;/.test(login.setCookie) && login.setCookie.includes(`/b/${B.slug}`), 'signing in on B gives B\'s account and a cookie for B\'s path only');
    t.ok(/HttpOnly/.test(login.setCookie) && /SameSite=Lax/.test(login.setCookie), 'the cookie is HttpOnly and SameSite=Lax');
    const sec = await req(S, `/b/${B.slug}/api/auth/login`, { body: { email: 'twin@example.com', password: PW }, headers: { 'x-forwarded-proto': 'https' } });
    t.ok(/; Secure/.test(sec.setCookie), 'and Secure when the site is served over https');
    const aCookieKey = (await req(S, `/b/${A.slug}/api/auth/login`, { body: { email: 'twin@example.com', password: PW } })).setCookie.split(';')[0].split('=')[1].split('.');
    t.ok(aCookieKey.length >= 4, 'cookie values carry an account, a version, an expiry and a signature');

    // ---------- every route, from the server's source ----------
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const routes = new Map();
    for (const m of src.matchAll(/(?:req\.method === '([A-Z]+)' && )?\bp === '(\/[^']*)'/g)) {
      const key = m[2]; const methods = routes.get(key) || new Set();
      if (m[1]) methods.add(m[1]); else { methods.add('GET'); methods.add('POST'); }
      routes.set(key, methods);
    }
    // Routes that are not a board's: the platform's own, the health check, the Help, and the anonymous calendar feed (checked separately below).
    const NOT_A_BOARD = r => r.startsWith('/api/platform/') || r === '/healthz' || r === '/help';
    const sweep = [...routes.keys()].filter(r => !NOT_A_BOARD(r)).sort();
    t.ok(sweep.length >= 70, `${sweep.length} board routes were found in server.js to sweep (a route added later is swept too)`);
    // Some routes need a body that names things. Give each every kind of id B has, in every field name the app uses.
    const allIds = {
      id: dataB.booking, bookingId: dataB.booking, gameId: dataB.game, talkId: dataB.talk, userId: bea.id, uid: bea.id, file: dataB.visitPhoto,
      photo: dataB.visitPhoto, name: dataB.picture, picture: dataB.picture, seriesId: dataB.booking, key: bea.id, email: 'nobody@example.com',
      ids: [dataB.booking, dataB.game, bea.id], invited: [bea.id], date: day, start: '15:00', confirm: 'DELETE', currentPassword: 'x', code: dataB.joinCode || '000000',
      ch: 'a', a: 'letter', text: 'BMARK', message: 'BMARK', type: 'numbers',
    };
    const qs = '?' + new URLSearchParams({ id: dataB.talk, game: dataB.game, g: dataB.game, name: dataB.picture, file: dataB.visitPhoto, b: dataB.booking, date: day, user: bea.id }).toString();
    const callers = {
      'A owner': A.owner, 'A visitor': { cookie: ann.cookie }, 'A twin (same email and password as B twin)': { cookie: twinA.cookie }, 'signed out': {},
    };
    // Calls that must stay away from the rest of the test: they end the caller's own session or board (they need a password we do not send, so they refuse anyway).
    const before = { db: snapB(), files: bFiles() };
    const bad = [];
    let calls = 0;
    for (const [who, headers] of Object.entries(callers)) {
      for (const route of sweep) {
        for (const method of routes.get(route)) {
          const stream = /stream/.test(route);
          const r = await req(S, `/b/${A.slug}${route}${method === 'GET' ? qs : ''}`, { method, body: method === 'POST' ? allIds : undefined, headers, ms: stream ? 700 : 0 });
          calls++;
          const hit = leakIn(r.text);
          if (hit.length) bad.push(`${who} ${method} ${route} returned B's ${hit.join(', ')}`);
          if (r.status >= 500) bad.push(`${who} ${method} ${route} crashed (${r.status})`);
        }
      }
    }
    t.ok(bad.length === 0, `${calls} calls to every board route on A, with B's ids: nothing of B's came back and nothing crashed` + (bad.length ? ': ' + bad.slice(0, 5).join('; ') : ''));
    t.ok(snapB() === before.db && bFiles() === before.files, 'and B\'s data file and its picture folders are exactly as they were');
    // The reverse: A's people on B's addresses.
    const bad2 = [];
    for (const [who, headers] of Object.entries(callers)) {
      for (const route of sweep) {
        for (const method of routes.get(route)) {
          const r = await req(S, `/b/${B.slug}${route}${method === 'GET' ? qs : ''}`, { method, body: method === 'POST' ? allIds : undefined, headers, ms: /stream/.test(route) ? 700 : 0 });
          // Signed out or with a cookie from another board, the app may only say "sign in" (401), refuse (403), or not find it (404), or answer
          // with a page or a public fact. It must not hold a session for anyone.
          if (r.status === 200 && who !== 'signed out' && r.j && r.j.user) bad2.push(`${who} ${method} ${route} was treated as signed in on B`);
          if (leakIn(r.text).length && !(r.status === 404 || r.status === 401 || r.status === 403)) bad2.push(`${who} ${method} ${route} gave B's data (${r.status})`);
        }
      }
    }
    t.ok(bad2.length === 0, 'A\'s people (owner, visitor, the twin) and signed-out callers get no data and no session on B\'s addresses' + (bad2.length ? ': ' + bad2.slice(0, 5).join('; ') : ''));
    t.ok(snapB() === before.db && bFiles() === before.files, 'and B is still unchanged');

    // The guards against guessing (8 wrong codes or passwords, hourly limits) were fairly used up by the sweeps. A restart clears them.
    await S.restart();

    // ---------- the same as B's own people see: B really does answer to its owner (so the sweep above proves something) ----------
    const own = await Promise.all([
      req(S, `/b/${B.slug}/api/week`, { headers: B.owner }), req(S, `/b/${B.slug}/api/talk/state?id=${dataB.talk}`, { headers: B.owner }),
      req(S, `/b/${B.slug}/api/game/state?id=${dataB.game}`, { headers: { cookie: bea.cookie } }), req(S, `/b/${B.slug}/pictures/${dataB.picture}`, { headers: B.owner })]);
    t.ok(own[0].ok && own[1].ok && own[2].ok && own[3].ok, 'B\'s own owner and visitor can read B\'s week, Talk board, game and picture (so the sweep above is not passing because everything is broken)');
    t.ok(own[1].text.includes(dataB.talk), 'and the Talk board answers with its own data');
    const bUsers = await req(S, `/b/${B.slug}/api/admin/users`, { headers: B.owner });
    t.ok(leakIn(bUsers.text).length >= 2, 'and the leak check does catch B\'s details when they are really there (B\'s own Users list holds B\'s account numbers and addresses)');

    // ---------- B's ids on A's own address are "not found" ----------
    const asA = headers => ({ headers });
    t.ok((await req(S, `/b/${A.slug}/api/talk/state?id=${dataB.talk}`, asA(A.owner))).status === 404, 'B\'s Talk board id on A is not found');
    t.ok((await req(S, `/b/${A.slug}/api/game/state?id=${dataB.game}`, asA({ cookie: ann.cookie }))).status !== 200, 'B\'s game id on A is not found');
    t.ok((await req(S, `/b/${A.slug}/api/photo/add`, { body: { id: dataB.booking, photo: PNG }, headers: { cookie: ann.cookie } })).status === 404, 'adding a picture to B\'s visit from A is not found');
    t.ok((await req(S, `/b/${A.slug}/api/admin/cancel`, { body: { id: dataB.booking }, headers: A.owner })).status === 404, 'A\'s owner cancelling B\'s visit is not found');
    t.ok((await req(S, `/b/${A.slug}/api/admin/users/delete`, { body: { id: bea.id, confirm: 'DELETE' }, headers: A.owner })).status === 404, 'A\'s owner deleting B\'s account is not found');
    t.ok((await req(S, `/b/${A.slug}/api/admin/users/role`, { body: { id: bea.id, role: 'owner' }, headers: A.owner })).status === 404, 'A\'s owner making B\'s account an owner is not found');
    t.ok((await req(S, `/b/${A.slug}/api/talk/invite`, { body: { id: dataB.talk, userId: ann.id, role: 'edit' }, headers: A.owner })).status === 404, 'A\'s owner inviting themselves to B\'s Talk board is not found');
    t.ok(snapB() === before.db, 'B is still unchanged');

    // ---------- pictures, thumbnails, visit pictures, calendar feeds ----------
    const fileGets = [`/pictures/${dataB.picture}`, `/thumbs/${dataB.picture}`, `/booking-photos/${dataB.visitPhoto}`, `/booking-thumbs/${dataB.visitPhoto}`];
    const viaA = await Promise.all(fileGets.map(f => req(S, `/b/${A.slug}${f}`, { headers: A.owner })));
    t.ok(viaA.every(r => r.status === 404), 'B\'s pictures, thumbnails and visit pictures are not found under A\'s address, even for A\'s owner');
    const viaB = await Promise.all(fileGets.map(f => req(S, `/b/${B.slug}${f}`, { headers: B.owner })));
    t.ok(viaB[0].ok && viaB[2].ok, 'but B\'s owner gets them under B\'s address');
    const unsigned = await Promise.all(fileGets.map(f => req(S, `/b/${B.slug}${f}`)));
    t.ok(unsigned.every(r => r.status === 401 || r.status === 403 || r.status === 404), 'and a signed-out caller gets nothing from B\'s files');
    const traversal = ['/pictures/..%2f..%2f..%2fplatform.json', '/pictures/..%2f..%2fdb.json', '/booking-photos/..%2fdb.json', '/thumbs/..%2f..%2fplatform.json', `/pictures/..%2f..%2f${bRec.id}%2fdb.json`,
      '/tenants/' + bRec.id + '/db.json', '/data/platform.json', '/../platform.json', '/vendor/..%2f..%2fserver.js', '/vendor/%2e%2e/%2e%2e/server.js', '/db.json', '/platform.json'];
    const trav = [];
    for (const x of traversal) for (const pre of ['', `/b/${A.slug}`]) { const r = await req(S, pre + x, { headers: A.owner }); if (r.status === 200 && !/<!doctype html>/i.test(r.text)) trav.push(pre + x); if (leakIn(r.text).length || /"tenants"|"users"/.test(r.text)) trav.push('leak ' + pre + x); }
    t.ok(trav.length === 0, 'no way of writing a path reaches the data folder, another board or the server\'s own files' + (trav.length ? ': ' + trav.join(', ') : ''));
    const feedB = `/ics/all-${dataB.feed}.ics`;
    const feedOnB = await req(S, `/b/${B.slug}${feedB}`), feedBonA = await req(S, `/b/${A.slug}${feedB}`), feedAonA = await req(S, `/b/${A.slug}/ics/all-${dataA.feed}.ics`);
    t.ok(feedOnB.ok && feedOnB.text.includes('BMARK-visitor'), "B's calendar feed address lists B's visits on B");
    t.ok(!feedBonA.text.includes('VEVENT') && leakIn(feedBonA.text).length === 0, "and on A it is just an empty calendar (A treats it as anyone's unknown key), with none of B's visits");
    t.ok(feedAonA.ok && feedAonA.text.includes('AMARK-visitor') && !feedAonA.text.includes('BMARK'), "A's feed lists A's visits and none of B's");
    t.ok(dataA.feed !== dataB.feed && !fs.readFileSync(dbFileOf(B.slug), 'utf8').includes('test-admin'), 'each board has its own feed token, and the admin password is in no board file');

    // ---------- live streams ----------
    const readStream = async (url, headers, ms) => {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), ms); let got = '';
      try {
        const r = await fetch(S.base + url, { headers, signal: ctl.signal });
        if (!r.ok || !r.body) { clearTimeout(timer); return { status: r.status, text: await r.text().catch(() => '') }; }
        const rd = r.body.getReader();
        for (;;) { const { value, done } = await rd.read(); if (done) break; got += Buffer.from(value).toString('utf8'); }
      } catch { /* cut off after ms on purpose */ }
      clearTimeout(timer); return { status: 200, text: got };
    };
    const aStream = readStream(`/b/${A.slug}/api/talk/stream?id=${dataA.talk}`, A.owner, 2500);
    const bStream = readStream(`/b/${B.slug}/api/talk/stream?id=${dataB.talk}`, B.owner, 2500);
    const crossStream = readStream(`/b/${A.slug}/api/talk/stream?id=${dataB.talk}`, A.owner, 1500);
    await wait(600);
    for (const ch of 'zqx') await req(S, `/b/${B.slug}/api/talk/act`, { body: { id: dataB.talk, a: 'letter', ch }, headers: B.owner });
    await req(S, `/b/${A.slug}/api/talk/act`, { body: { id: dataA.talk, a: 'letter', ch: 'k' }, headers: A.owner });
    const [as, bs, cs] = await Promise.all([aStream, bStream, crossStream]);
    t.ok(as.status === 200 && bs.status === 200, 'both boards\' Talk streams connect');
    t.ok(bs.text.includes('"part":"zqx"'), "B's stream carries B's own typing (so the check below is not passing on an empty stream)");
    t.ok(as.text.includes('"part":"k"') && leakIn(as.text).length === 0 && !as.text.includes('zq'), "A's stream carries A's own typing and never anything from B");
    t.ok(cs.status !== 200 || (leakIn(cs.text).length === 0 && !cs.text.includes('zq')), "A's owner cannot open B's Talk board stream by its id");

    // ---------- board export and the platform files ----------
    const exA = await req(S, `/b/${A.slug}/api/admin/board/export`, { headers: A.owner });
    t.ok(exA.ok && leakIn(exA.text).length === 0, 'A\'s downloaded zip has none of B\'s data (the files are stored compressed, so this also checks the bytes are A\'s only)');
    t.ok((await req(S, `/b/${B.slug}/api/admin/board/export`, { headers: A.owner })).status !== 200 && (await req(S, `/b/${B.slug}/api/admin/board/summary`, { headers: A.owner })).status !== 200, 'A\'s owner cannot download or summarise B');
    const platText = fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8');
    t.ok(!/@/.test(platText) && !/scrypt|hash|passw/i.test(platText), 'platform.json holds no email address, hash or password');
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    const secretFiles = walk(S.DATA).filter(f => /\.(json|txt|log)$/.test(f) && /test-session-secret|test-admin\b|fake-api|RESEND/.test(fs.readFileSync(f, 'utf8')));
    t.ok(secretFiles.length === 0, 'the session secret, the admin password and the API key are in no file in the data folder' + (secretFiles.length ? ': ' + secretFiles.join(', ') : ''));
    const emailFiles = walk(path.join(S.DATA, 'tenants')).filter(f => f.endsWith('db.json'));
    const crossFiles = emailFiles.filter(f => f.includes(bRec.id) === false && /bea@example\.com|BMARK/.test(fs.readFileSync(f, 'utf8')));
    t.ok(crossFiles.length === 0, 'B\'s people and notes are in B\'s file only; no other board file holds them');

    // ---------- no leftover way to reach a board without a board ----------
    const noTenant = await req(S, '/api/platform/config');
    t.ok(noTenant.ok && leakIn(noTenant.text).length === 0 && !/@/.test(noTenant.text), 'the platform\'s own public answers say nothing about any board');
    t.ok((await req(S, `/b/${B.slug}`, {})).status === 302 && (await req(S, '/b/')).status === 404 && (await req(S, '/b/-/api/week')).status === 404 && (await req(S, '/b/ZZZ/api/week')).status === 404, 'odd board addresses are not found');
    t.ok((await req(S, `/b/${B.slug}/b/${A.slug}/api/week`, { headers: A.owner })).status !== 200, 'a board address inside a board address does not jump boards');
    t.ok((await req(S, `/b/${A.slug}/api/week?b=${B.slug}`, { headers: { ...A.owner, 'x-tenant': bRec.id } })).text.includes('BMARK') === false, 'a query or header naming another board changes nothing');

    // ---------- headers ----------
    const page = await req(S, `/signin`), pageA = await req(S, `/b/${A.slug}/`), json = await req(S, '/api/platform/config'), pic = viaB[0];
    for (const [what, r] of [['the app page', page], ['a board page', pageA], ['an answer from the API', json], ['a picture', pic]]) {
      t.ok(r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('referrer-policy') === 'no-referrer' && r.headers.get('x-frame-options') === 'DENY', `${what} says nosniff, no-referrer and no framing`);
    }
    const csp = page.headers.get('content-security-policy') || '';
    t.ok(/default-src 'none'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'none'/.test(csp) && /frame-ancestors 'none'/.test(csp) && /form-action 'self'/.test(csp), 'the app page has a strict content security policy');
    t.ok(!/(?<!wasm-)unsafe-eval/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp) && !/https?:\/\//.test(csp) && !/\*/.test(csp), 'it allows no eval, no inline script by blanket, no other site and no wildcard');
    const inline = page.text.match(/<script>([\s\S]*?)<\/script>/);
    const wantHash = "'sha256-" + crypto.createHash('sha256').update(Buffer.from(inline[1], 'latin1').toString('utf8').replace(/\r\n?/g, '\n')).digest('base64') + "'";
    t.ok(inline && csp.includes(wantHash), 'and names the page\'s one inline script by its hash, so the script is allowed and an injected one is not');
    t.ok((page.text.match(/<script\b/g) || []).length === 1 && !/\son[a-z]+\s*=\s*["']/i.test(page.text) && !/<script[^>]+src=["']https?:/i.test(page.text), 'the page has one script, no inline event handlers and nothing loaded from another site');
    t.ok(!/<iframe/i.test(page.text) && !/https?:\/\/(?!www\.w3\.org)/.test(page.text.replace(/<script>[\s\S]*?<\/script>/, '')), 'and no frames or links to other sites in its markup');
    t.ok(!!page.headers.get('content-security-policy') && !json.headers.get('content-security-policy'), 'the policy is on the page, not on the answers');
    const badHost = await req(S, '/', { headers: { host: 'evil.example' } });
    t.ok(!/evil\.example/.test(badHost.text), 'a made-up Host header is not repeated back in the page');
    t.ok(!/evil\.example/.test((await req(S, '/signin', { headers: { host: 'evil.example' } })).text), 'nor in the sign-in page');

    // ---------- the live data folder is untouched by all of this ----------
    t.ok(S.DATA.includes('visitor-booker-test-'), 'all of this ran on a throwaway data folder');
  } catch (e) { t.ok(false, 'unexpected error: ' + (e && e.stack || e)); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
