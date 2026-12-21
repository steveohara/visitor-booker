'use strict';
// node server.js --clean: for development only. It empties the data folder and starts with one board called Test and one owner account that always
// works (sohara@pivotal-solutions.co.uk / password). It keeps a copy of real data the first time, deletes what an earlier --clean left, and refuses
// to run in production or away from this machine. Everything here uses a temporary data folder and its own port.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { suite, call, freePort, until, wait, launch, ROOT } = require('./helpers');

(async () => {
  const t = suite('node server.js --clean');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-clean-'));
  const DATA = path.join(tmp, 'data'), copies = () => fs.readdirSync(tmp).filter(x => x.startsWith('data.before-clean-'));
  const live = [];
  // Starts the server with the given extra arguments and settings; resolves when it answers, or with the exit code if it stops.
  const start = async (args, env = {}) => {
    const port = await freePort();
    const srv = spawn('node', [path.join(ROOT, 'server.js'), ...args], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PORT: String(port), DATA_DIR: DATA, PICTURES_DIR: path.join(DATA, 'pictures'), SESSION_SECRET: 'test-secret', ADMIN_PASSWORD: '', MASTER_ACCOUNT: 'master@example.com', MIN_FREE_DISK_MB: '0',
        RESEND_API_KEY: 'fake', RESEND_API_URL: 'http://127.0.0.1:9', PUBLIC_URL: 'http://localhost:' + port, MAIL_FROM: 'Visits <visits@example.org>',
        VONAGE_API_KEY: '', VONAGE_API_SECRET: '', TWILIO_ACCOUNT_SID: '', DO_INFERENCE_API_KEY: '', NODE_ENV: '', ALLOW_NEW_BOARDS: '1', ...env } });
    let out = ''; srv.stdout.on('data', d => out += d); srv.stderr.on('data', d => out += d);
    const S = { base: `http://127.0.0.1:${port}`, srv, out: () => out };
    S.exited = new Promise(r => srv.once('exit', code => r(code)));
    live.push(srv);
    const up = await until(async () => (await fetch(S.base + '/healthz')).ok, 8000, 50).catch(() => false);
    S.up = !!up;
    S.stop = async () => { if (srv.exitCode === null) { srv.kill('SIGTERM'); await S.exited; } };
    return S;
  };
  try {
    // ---- real-looking data is already there (made the way the app makes it: a first run, then a change)
    let S = await start([]);
    t.ok(S.up, 'the app starts normally without --clean');
    const first = JSON.parse(fs.readFileSync(path.join(DATA, 'platform.json'), 'utf8'));
    await S.stop();
    const tenantDir = path.join(DATA, 'tenants', first.defaultTenant);
    const dbFile = path.join(tenantDir, 'db.json'), real = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    real.config.title = 'My real ward'; fs.writeFileSync(dbFile, JSON.stringify(real));
    fs.mkdirSync(path.join(tenantDir, 'pictures'), { recursive: true }); fs.writeFileSync(path.join(tenantDir, 'pictures', 'photo-real.jpg'), 'x');

    // ---- refused where it could do harm; nothing is touched
    S = await start(['--clean'], { NODE_ENV: 'production' });
    t.ok(await S.exited === 1 && /--clean refused/.test(S.out()), 'with NODE_ENV=production it refuses and stops');
    S = await start(['--clean'], { PUBLIC_URL: 'https://visits.example.org' });
    t.ok(await S.exited === 1 && /--clean refused/.test(S.out()), 'with a PUBLIC_URL that is not on this machine it refuses and stops');
    t.ok(fs.existsSync(path.join(tenantDir, 'pictures', 'photo-real.jpg')) && JSON.parse(fs.readFileSync(dbFile, 'utf8')).config.title === 'My real ward' && !copies().length, 'and nothing was removed or moved');

    // ---- the first --clean: a copy of what was there is kept, then the new board exists
    S = await start(['--clean']);
    t.ok(S.up, 'with --clean the app starts');
    t.ok(copies().length === 1 && fs.existsSync(path.join(tmp, copies()[0], 'tenants', first.defaultTenant, 'pictures', 'photo-real.jpg')), 'the first time, what was there is moved to data.before-clean-<time>, pictures and all');
    t.ok(/--clean: board "Test"/.test(S.out()) && /sohara@pivotal-solutions\.co\.uk \/ password/.test(S.out()), 'the log says the board and the sign-in to use');
    const plat = JSON.parse(fs.readFileSync(path.join(DATA, 'platform.json'), 'utf8'));
    t.ok(Object.keys(plat.tenants).length === 1 && plat.defaultTenant !== first.defaultTenant && plat.cleanSeed === true, 'there is exactly one board, a new one, marked as made by --clean');
    t.ok(!fs.existsSync(path.join(DATA, 'tenants', first.defaultTenant)), 'the old board is not in the data folder any more');
    let r = await call(S, '/api/auth/login', { email: 'sohara@pivotal-solutions.co.uk', password: 'password' });
    t.ok(r.ok && r.cookie, 'sohara@pivotal-solutions.co.uk with the password "password" signs in');
    const cookie = { cookie: r.cookie };
    t.ok(r.j.user && r.j.user.admin === true && r.j.user.role === 'owner', 'the account is an owner and an admin');
    t.ok((await call(S, '/api/admin/check', undefined, cookie)).ok, 'and can use the admin section');
    t.ok((await call(S, '/api/auth/login', { email: 'sohara@pivotal-solutions.co.uk', password: 'wrong-one' })).status === 401 || !(await call(S, '/api/auth/login', { email: 'sohara@pivotal-solutions.co.uk', password: 'wrong-one' })).cookie, 'a different password does not');
    const week = await call(S, '/api/week', undefined, cookie);
    t.ok(week.j.config.title === 'Test' && week.j.config.personName === 'Test', 'the board is called Test');
    t.ok(!(await call(S, '/api/auth/login', { email: 'someone@example.com', password: 'password' })).cookie, 'no other account exists');

    // ---- the sign-in screen at the root address (with new boards allowed, as in development) shows this board, with its address filled in
    const me = await call(S, '/api/auth/me');
    t.ok(me.j.generic === undefined && me.j.title === 'Test' && me.j.slug === plat.tenants[plat.defaultTenant].slug, 'the root address is the Test board, not the plain "which board?" screen');
    const browser = await launch('chrome');
    try {
      const ctx = await browser.newContext({ viewport: { width: 430, height: 900 } });
      await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('vboard', 'staleboard1'); } });   // a board remembered from an earlier run
      const page = await ctx.newPage();
      await page.goto(S.base + '/signin'); await page.waitForSelector('input[name=board]');
      t.ok(await page.inputValue('input[name=board]') === plat.tenants[plat.defaultTenant].slug, 'the Board box is already filled in with this board, even if the browser remembered another');
      await wait(500);   // the sign-in box puts the cursor in its first box a moment after it is drawn
      await page.fill('input[type=email], input[name=email]', 'sohara@pivotal-solutions.co.uk'); await page.fill('input[name=password]', 'password');
      await page.click('button[type=submit]');
      t.ok(await until(async () => (await page.$('.tabs')) !== null, 10000), 'typing the email and password and pressing Sign in gets into the app');
      await ctx.close();
    } finally { await browser.close(); }

    // ---- something is added, then the next --clean starts empty again, with no new copy (it was only test data)
    await call(S, '/api/admin/config', { config: { location: 'Added during the session' } }, cookie);
    await S.stop();
    fs.writeFileSync(path.join(DATA, 'leftover.txt'), 'x');
    S = await start(['--clean']);
    t.ok(S.up && copies().length === 1, 'a second --clean starts, and keeps only the first copy (what an earlier --clean left is deleted, not kept)');
    t.ok(!fs.existsSync(path.join(DATA, 'leftover.txt')), 'everything in the data folder was removed');
    r = await call(S, '/api/auth/login', { email: 'sohara@pivotal-solutions.co.uk', password: 'password' });
    t.ok(r.ok && r.cookie && (await call(S, '/api/week', undefined, { cookie: r.cookie })).j.config.location === '', 'the account works again and the board is back to new');
    await S.stop();

    // ---- without --clean the data is left alone
    S = await start([]);
    t.ok(S.up && (await call(S, '/api/auth/login', { email: 'sohara@pivotal-solutions.co.uk', password: 'password' })).ok && copies().length === 1, 'starting again without --clean keeps what is there');
    await S.stop();
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { for (const s of live) try { s.kill(); } catch {} await wait(200); fs.rmSync(tmp, { recursive: true, force: true }); }
  t.done();
})();
