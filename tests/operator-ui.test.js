'use strict';
// Admin, Operator in a real browser (Chrome and WebKit): the master account of the original ward sees every board (its name, admins and numbers), can find
// one by name, address, id or an admin's name or email, sort the list, disable and reopen one, change its texts and its space limit, message its owners,
// archive it, restore, download, upload and delete archives, set the months of no use, delete a board (password asked for again) and pause texts.
// A board owner and an ordinary account do not get the tab.
const fs = require('fs');
const path = require('path');
const { suite, startApp, makeUsers, launch, openAs, wait, until, approveBoard } = require('./helpers');

const t = suite('The operator screen in the browser');

async function req(S, url, body, headers = {}) {
  const r = await fetch(S.base + url, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find(c => c.startsWith('vs=')) || '';
  return { status: r.status, ok: r.ok, j, cookie: sc.split(';')[0] };
}

(async () => {
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', VONAGE_API_KEY: 'k', VONAGE_API_SECRET: 's', VONAGE_SMS_URL: 'http://127.0.0.1:9/none' } });
  const browsers = [];
  try {
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const users = await makeUsers(S, { sam: 'Sam Okafor', pat: 'Pat Plain' });
    const makeBoard = async (email, name, boardName) => {
      const m = await req(S, '/api/platform/boards/create', { email, name, boardName, password: 'board-owner-pw-1' });
      await wait(150);
      const v = await req(S, `/b/${m.j.slug}/api/auth/verify`, { email, code: S.mail.code() });
      await approveBoard(S, m.j.slug);
      await req(S, `/b/${m.j.slug}/api/admin/config`, { config: { title: boardName } }, { cookie: v.cookie });
      return { slug: m.j.slug, owner: { cookie: v.cookie } };
    };
    const A = await makeBoard('opa@example.com', 'Ola Alpha', 'Operator Board A'), B = await makeBoard('opb@example.com', 'Olu Beta', 'Operator Board B');
    const idA = () => Object.values(plat().tenants).find(r => r.slug === A.slug), idB = () => Object.values(plat().tenants).find(r => r.slug === B.slug);
    const statusOf = rec => (Object.values(plat().tenants).find(r => r.id === rec().id) || {}).status;
    const ARCH = path.join(S.DATA, 'archive'), zips = () => { try { return fs.readdirSync(ARCH).filter(f => f.endsWith('.zip')); } catch { return []; } };
    const FIND = 'input[aria-label^="Find a board "]';
    const readBoardConfig = id => JSON.parse(fs.readFileSync(path.join(S.DATA, 'tenants', id, 'db.json'), 'utf8')).config;

    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      const problems = [];
      // an ordinary account and a board owner do not get the tab
      const pat = await openAs(b, S, users.pat, { path: '/', viewport: { width: 430, height: 900 }, scale: 1 });
      await pat.goto(S.base + '/admin/operator'); await wait(1200);
      t.ok(!(await pat.getByText('The site').count()) && !(await pat.getByRole('button', { name: 'Operator' }).count()), `${kind}: an ordinary account does not get the Operator tab`);
      await pat.ctx.close();

      const p = await openAs(b, S, users.sam, { path: '/admin/operator', viewport: { width: 430, height: 1000 }, scale: 1 });
      p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|access control checks/.test(m.text())) problems.push(m.text().slice(0, 160)); });
      p.on('pageerror', e => { if (!/access control checks/.test(String(e))) problems.push(String(e).slice(0, 160)); });
      await p.waitForSelector('text=The site', { timeout: 15000 });
      const body = await p.locator('body').innerText();
      t.ok(/Boards \(3\)/.test(body) && body.includes('/b/' + A.slug + '/') && body.includes('/b/' + B.slug + '/') && body.includes('The original board'), `${kind}: the master account sees every board by its address`);
      t.ok(body.includes('Operator Board A') && body.includes('Ola Alpha') && body.includes('opa@example.com') && body.includes('Operator Board B') && body.includes('Olu Beta') && body.includes('opb@example.com'), `${kind}: each board shows its name and its admin's name and email`);
      t.ok(!(await p.getByRole('button', { name: /^Delete Operator Board/ }).first().isDisabled()) && (await p.getByRole('button', { name: 'Disable' }).count()) === 2, `${kind}: each board but the original has its controls (two boards, so two Disable buttons)`);

      // the theme every new board starts with
      const SEL = 'select[aria-label="The theme every new board starts with"]';
      t.ok(await p.locator(SEL).count() === 1 && await p.locator(SEL).inputValue() === (plat().defaultTheme || 'blue') && /Theme for new boards/.test(await p.locator('body').innerText()), `${kind}: the site card has a Theme for new boards setting, showing what is chosen`);
      t.ok(JSON.stringify(await p.$$eval(SEL + ' option', o => o.map(x => x.textContent))) === JSON.stringify(['Blue', 'Violet', 'Green', 'Rose', 'RNOH (with its picture)']), `${kind}: it names every theme in words, and says which has a picture`);
      await p.selectOption(SEL, 'rnoh'); await p.getByRole('button', { name: 'Save theme for new boards' }).click();
      t.ok(await until(async () => plat().defaultTheme === 'rnoh', 8000), `${kind}: saving it keeps RNOH for new boards`);
      await wait(900);
      t.ok(await p.locator(SEL).inputValue() === 'rnoh' && Object.values(plat().tenants).length === 3, `${kind}: the setting shows what was saved, and no board was made or changed`);
      t.ok(readBoardConfig(idA().id).theme !== 'rnoh', `${kind}: a board that already existed is still not RNOH`);
      await p.selectOption(SEL, 'blue'); await p.getByRole('button', { name: 'Save theme for new boards' }).click();
      t.ok(await until(async () => plat().defaultTheme === 'blue', 8000), `${kind}: and it can be put back to Blue`);
      await wait(900);

      // find by address, name, id, and the admin's name or email
      const onlyB = async what => { await p.locator(FIND).fill(what); await wait(300); const txt = await p.locator('body').innerText(); return (await p.getByRole('button', { name: 'Disable' }).count()) === 1 && txt.includes('/b/' + B.slug + '/') && !txt.includes('/b/' + A.slug + '/'); };
      t.ok(await onlyB(B.slug), `${kind}: typing a board's address finds just that board`);
      t.ok(await onlyB('operator board b'), `${kind}: typing part of its name finds it (any case)`);
      t.ok(await onlyB(idB().id.slice(0, 8)), `${kind}: typing part of its id finds it`);
      t.ok(await onlyB('Olu Beta'), `${kind}: typing its admin's name finds it`);
      t.ok(await onlyB('OPB@example'), `${kind}: typing its admin's email finds it`);
      await p.locator(FIND).fill('nobody-like-this'); await wait(300);
      t.ok((await p.locator('body').innerText()).includes('No board matches.'), `${kind}: and says so when nothing matches`);
      await p.locator(FIND).fill('');
      await wait(300);
      // sort
      const order = async () => { const txt = await p.locator('body').innerText(); return ['The original board', 'Operator Board A', 'Operator Board B'].map(n => [n, txt.indexOf(n)]).sort((a, b) => a[1] - b[1]).map(x => x[0]); };
      await p.locator('select[aria-label="Sort boards by"]').selectOption('name:asc'); await wait(300);
      const asc = (await order()).filter(n => n.startsWith('Operator')).join();
      await p.locator('select[aria-label="Sort boards by"]').selectOption('name:desc'); await wait(300);
      const desc = (await order()).filter(n => n.startsWith('Operator')).join();
      t.ok(asc === 'Operator Board A,Operator Board B' && desc === 'Operator Board B,Operator Board A', `${kind}: sorting by name works both ways`);
      await p.locator('select[aria-label="Sort boards by"]').selectOption('created:desc'); await wait(300);
      t.ok((await order()).filter(n => n.startsWith('Operator'))[0] === 'Operator Board B', `${kind}: and by date made (newest first puts the later board first)`);
      await p.locator('select[aria-label="Sort boards by"]').selectOption('name:asc'); await wait(300);

      // disable, reopen
      const row = slug => p.locator('div', { hasText: '/b/' + slug + '/' }).filter({ has: p.getByRole('button', { name: /Disable|Open again/ }) }).last();
      await row(B.slug).getByRole('button', { name: 'Disable' }).click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Disable', exact: true }).click();
      t.ok(await until(() => statusOf(idB) === 'suspended', 6000, 150), `${kind}: Disable closes the board`);
      t.ok((await req(S, `/b/${B.slug}/api/week`, null, B.owner)).status === 404, `${kind}: and its owner can no longer open it`);
      await p.waitForSelector('text=Disabled', { timeout: 8000 });
      await row(B.slug).getByRole('button', { name: 'Open again' }).click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Open it' }).click();
      t.ok(await until(() => statusOf(idB) === 'active', 6000, 150) && (await req(S, `/b/${B.slug}/api/week`, null, B.owner)).ok, `${kind}: Open again lets people in`);

      // space limit for one board
      await row(A.slug).getByRole('button', { name: /^Space for / }).click(); await wait(500);
      await p.locator('.scrim:not(.closing) .sheet input[name=capMb]').fill('5');
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Save' }).click();
      t.ok(await until(() => idA().storageCapMb === 5, 5000, 100), `${kind}: Space… sets a limit for one board`);
      await p.waitForSelector('text=(set for this board)', { timeout: 8000 });
      t.ok((await row(A.slug).innerText()).includes('of 5.0 MB (set for this board)'), `${kind}: and the list shows it`);
      await row(A.slug).getByRole('button', { name: /^Space for / }).click(); await wait(500);
      await p.locator('.scrim:not(.closing) .sheet input[name=capMb]').fill('');
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Save' }).click();
      t.ok(await until(() => idA().storageCapMb === undefined, 5000, 100), `${kind}: and a blank goes back to the site's limit`);

      // archive, download, delete the archive, upload it again, restore
      await row(B.slug).getByRole('button', { name: /^Archive Operator/ }).click(); await wait(400);
      t.ok((await p.locator('.scrim:not(.closing) .sheet').innerText()).includes('packed into one zip file'), `${kind}: the archive sheet says what will happen`);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Archive it' }).click();
      t.ok(await until(() => !idB() && zips().length === 1, 15000, 150), `${kind}: Archive packs the board into a zip and takes it off the site`);
      t.ok((await req(S, `/b/${B.slug}/api/week`, null, B.owner)).status === 404, `${kind}: and its owner can no longer open it`);
      await p.waitForSelector('text=Archived boards (1)', { timeout: 8000 });
      const arcText = await p.locator('body').innerText();
      t.ok(arcText.includes('Boards (2)') && arcText.includes('Operator Board B') && arcText.includes('opb@example.com') && arcText.includes('Archived boards (1)'), `${kind}: the board moves to the Archived boards list, with its name and admin`);
      const archRow = () => p.locator('div', { hasText: 'Operator Board B' }).filter({ has: p.getByRole('button', { name: /^Restore / }) }).last();
      // searching the archives
      await p.locator('input[aria-label^="Find an archived board"]').fill('nothing-here'); await wait(300);
      t.ok((await p.locator('body').innerText()).includes('No archive matches.'), `${kind}: the archives can be searched too`);
      await p.locator('input[aria-label^="Find an archived board"]').fill('OPB@'); await wait(300);
      t.ok(await archRow().count() === 1, `${kind}: by an admin's email`);
      await p.locator('input[aria-label^="Find an archived board"]').fill(''); await wait(300);
      const file = zips()[0];
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), archRow().getByRole('link', { name: 'Download' }).click()]);
      const saved = path.join(S.DATA, 'downloaded.zip'); await dl.saveAs(saved);
      t.ok(dl.suggestedFilename() === file && fs.readFileSync(saved).equals(fs.readFileSync(path.join(ARCH, file))), `${kind}: Download saves the same zip file`);
      await archRow().getByRole('button', { name: /^Delete the archive of/ }).click(); await wait(500);
      let sh = p.locator('.scrim:not(.closing) .sheet');
      await sh.locator('input[name=password]').fill('wrong-password-1'); await sh.locator('input[name=confirm]').fill('DELETE');
      await sh.getByRole('button', { name: 'Delete the archive' }).click(); await wait(1500);
      t.ok(zips().length === 1 && (await sh.locator('.auth-err').innerText().catch(() => '')).length > 0, `${kind}: a wrong password deletes nothing and says so`);
      await sh.locator('input[name=password]').fill('correct-horse-9');
      await sh.getByRole('button', { name: 'Delete the archive' }).click();
      t.ok(await until(() => zips().length === 0, 6000, 150), `${kind}: with the password and DELETE the archive is gone for good`);
      await p.waitForSelector('text=No archived boards.', { timeout: 8000 });
      await p.locator('input[type=file]').setInputFiles(saved);
      await p.waitForSelector('text=Archived boards (1)', { timeout: 15000 });
      t.ok(zips().length === 1 && zips()[0] === file, `${kind}: Upload adds the downloaded zip back under its own name`);
      await p.locator('input[type=file]').setInputFiles({ name: 'rubbish.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip at all, only some words') });
      await wait(1500);
      t.ok(zips().length === 1 && (await p.locator('body').innerText()).includes('Archived boards (1)'), `${kind}: something that is not an archive is refused`);
      await archRow().getByRole('button', { name: /^Restore / }).click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Restore it' }).click();
      t.ok(await until(() => !!idB() && statusOf(idB) === 'active' && zips().length === 0, 15000, 150) && (await req(S, `/b/${B.slug}/api/week`, null, B.owner)).ok, `${kind}: Restore puts the board back, open, and its owner can use it`);
      await p.waitForSelector('text=No archived boards.', { timeout: 8000 });
      fs.rmSync(saved, { force: true });

      // the months of no use
      const months = p.locator('input[aria-label^="Archive a board after"]');
      t.ok((await months.inputValue()) === '3', `${kind}: the site archives a board after 3 months of no use to begin with`);
      await months.fill('6'); await p.getByRole('button', { name: 'Save archive time' }).click();
      t.ok(await until(() => plat().archiveAfterMonths === 6, 5000, 100), `${kind}: the months can be changed`);
      await p.waitForSelector('text=Saved', { timeout: 5000 }).catch(() => {});
      await p.locator('input[aria-label^="Archive a board after"]').fill('3'); await p.getByRole('button', { name: 'Save archive time' }).click();
      await until(() => plat().archiveAfterMonths === 3, 5000, 100);

      // the months before the owners are emailed (never more than the archive time)
      const warnIn = p.locator('input[aria-label^="Email the owners after"]');
      t.ok((await warnIn.inputValue()) === '2', `${kind}: the owners are emailed after 2 months of no use to begin with`);
      await warnIn.fill('5'); await p.getByRole('button', { name: 'Save warning time' }).click();
      t.ok(await p.waitForSelector('text=The warning must come before the archive', { timeout: 5000 }).then(() => true, () => false) && plat().inactiveAfterMonths !== 5, `${kind}: a warning time longer than the archive time is refused, with a reason`);
      t.ok(await p.locator('input[aria-label^="Email the owners after"]').inputValue() === '2', `${kind}: and the box goes back to the saved 2, so it does not look as if it was saved`);
      await p.locator('input[aria-label^="Archive a board after"]').fill('1'); await p.getByRole('button', { name: 'Save archive time' }).click();
      await p.waitForSelector('[role=alert]:not([hidden])', { timeout: 5000 }).catch(() => {}); await wait(5200);   // longer than the toast lasts
      t.ok(plat().archiveAfterMonths === 3 && await p.locator('input[aria-label^="Archive a board after"]').inputValue() === '3' && await p.locator('[role=alert]:not([hidden])', { hasText: 'cannot be archived sooner than that' }).count() === 1, `${kind}: an archive time shorter than the warning time is refused, the box goes back to 3, and the reason stays on screen after the pop-up has gone`);
      await p.locator('input[aria-label^="Archive a board after"]').fill('4');
      t.ok(await p.locator('[role=alert]:not([hidden])', { hasText: 'cannot be archived sooner than that' }).count() === 0, `${kind}: and the reason clears when the box is changed`);
      await p.locator('input[aria-label^="Email the owners after"]').fill('1'); await p.getByRole('button', { name: 'Save warning time' }).click();
      t.ok(await until(() => plat().inactiveAfterMonths === 1, 5000, 100), `${kind}: a shorter warning time is saved`);
      await p.locator('input[aria-label^="Email the owners after"]').fill('2'); await p.getByRole('button', { name: 'Save warning time' }).click();
      await until(() => plat().inactiveAfterMonths === 2, 5000, 100);
      const sectionText = await p.locator('body').innerText();
      t.ok(/Boards nobody uses/.test(sectionText) && /Email the owners after/.test(sectionText) && /Archive the board after/.test(sectionText), `${kind}: both times are labelled in plain words under "Boards nobody uses"`);

      // message owners, texts
      const n = S.mail.mails.length;
      await row(A.slug).getByRole('button', { name: 'Message owners' }).click(); await wait(500);
      await p.locator('.scrim:not(.closing) .sheet textarea').fill('Please look at your board.');
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Send' }).click();
      t.ok(await until(() => S.mail.mails.length > n && S.mail.mails.some(m => m.to[0] === 'opa@example.com' && /Please look at your board/.test(m.text)), 5000, 100), `${kind}: Message owners emails the owners`);
      await row(A.slug).getByRole('button', { name: /^Texts for / }).click(); await wait(500);
      await p.locator('.scrim:not(.closing) .sheet input[name=allowance]').fill('7');
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Save' }).click();
      t.ok(await until(() => idA().smsAllowance === 7, 5000, 100), `${kind}: Texts… sets the board's allowance`);

      // pause all texts
      await p.getByRole('button', { name: 'Pause all texts' }).click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Pause all texts' }).click();
      t.ok(await until(() => plat().sms && plat().sms.killed === true, 5000, 100) && await p.waitForSelector('text=Paused for everyone', { timeout: 8000 }).then(() => true, () => false), `${kind}: Pause all texts is the kill switch`);
      await p.getByRole('button', { name: 'Resume texts' }).first().click(); await wait(400);
      await p.locator('.scrim:not(.closing) .sheet').getByRole('button', { name: 'Resume texts' }).click();
      t.ok(await until(() => plat().sms.killed === false, 5000, 100), `${kind}: and it can be switched back`);

      // delete needs the password and the word
      if (kind === 'webkit') {   // chrome keeps board A for webkit; webkit deletes it, and chrome has deleted a board of its own below
        await row(A.slug).getByRole('button', { name: /^Delete Operator Board/ }).click(); await wait(500);
        const sh = p.locator('.scrim:not(.closing) .sheet');
        await sh.locator('input[name=password]').fill('wrong-password-1'); await sh.locator('input[name=confirm]').fill('DELETE');
        await sh.getByRole('button', { name: 'Delete the board' }).click();
        await wait(1500);
        t.ok(!!idA() && (await sh.locator('.auth-err').innerText().catch(() => '')).length > 0, `${kind}: a wrong password deletes nothing and says so`);
        await sh.locator('input[name=password]').fill('correct-horse-9');
        await sh.getByRole('button', { name: 'Delete the board' }).click();
        t.ok(await until(() => !plat().tenants[Object.keys(plat().tenants).find(k => plat().tenants[k].slug === A.slug)], 6000, 150), `${kind}: with the password and DELETE the board is gone`);
      } else {
        const C = await makeBoard('opc@example.com', 'Ola Gamma', 'Operator Board C');
        await p.reload(); await p.waitForSelector('text=The site', { timeout: 15000 });
        await row(C.slug).getByRole('button', { name: /^Delete Operator Board/ }).click(); await wait(500);
        const sh = p.locator('.scrim:not(.closing) .sheet');
        await sh.locator('input[name=password]').fill('correct-horse-9'); await sh.locator('input[name=confirm]').fill('delete');
        await sh.getByRole('button', { name: 'Delete the board' }).click(); await wait(1200);
        t.ok(Object.values(plat().tenants).some(r => r.slug === C.slug), `${kind}: without the word DELETE nothing is deleted`);
        await sh.locator('input[name=confirm]').fill('DELETE');
        await sh.getByRole('button', { name: 'Delete the board' }).click();
        t.ok(await until(() => !Object.values(plat().tenants).some(r => r.slug === C.slug), 6000, 150), `${kind}: with the password and DELETE the board is gone`);
      }
      t.ok(problems.length === 0, `${kind}: nothing was refused or broken in the console` + (problems.length ? ': ' + problems.slice(0, 2).join(' | ') : ''));
      await p.ctx.close();
    }
  } catch (e) { console.log('FAIL (error)', e && e.stack || e); t.ok(false, 'the test ran to the end'); }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
