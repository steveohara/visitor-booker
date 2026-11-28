'use strict';
// The privacy notice (help/src/content/docs/privacy.mdx) is linked from the sign-in screen and the access-code page, is in the Help sidebar, names the
// companies that receive people's information, and gives retention periods that match the ones the server really uses.
const fs = require('fs');
const path = require('path');
const { suite, startApp, ROOT } = require('./helpers');

const t = suite('Privacy notice');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

(async () => {
  const notice = read('help/src/content/docs/privacy.mdx'), server = read('server.js'), page = read('public/index.html');
  t.ok(/^title: Privacy notice$/m.test(notice), 'the notice is a Help page called Privacy notice');
  t.ok(/slug: 'privacy'/.test(read('help/astro.config.mjs')), 'and it is in the Help sidebar');
  t.ok(!/TO COMPLETE/.test(notice), 'no placeholder is left in it');
  t.ok(!notice.includes(String.fromCharCode(0x2014)), 'it has no long dashes, like the rest of the help');
  for (const word of ['Resend', 'Vonage', 'ICO', '0303 123 1113', 'Send me my information', 'Erase me from every board', 'legal reason'])
    t.ok(notice.includes(word), `it mentions ${word}`);
  for (const heading of ['## Who we are', '## What is held, and why', '## Who else receives your information', '## How long it is kept', '## Your rights', '## If you are not happy'])
    t.ok(notice.includes(heading), `it has the section "${heading.slice(3)}"`);

  // the periods in the notice are the ones the server uses
  const backupDays = +(/process\.env\.BACKUP_DAYS \|\| '(\d+)'/.exec(server) || [])[1], photoDays = +(/process\.env\.VISIT_PHOTO_DAYS \?\? '(\d+)'/.exec(server) || [])[1];
  t.ok(backupDays > 0 && photoDays > 0, `the server's defaults are found (copies ${backupDays} days, visit pictures ${photoDays} days)`);
  t.ok((notice.match(new RegExp(`\\b${backupDays} days`, 'g')) || []).length >= 3, `the notice says ${backupDays} days for the backup copies and the safety copy`);
  t.ok(new RegExp(`${photoDays} days after the visit`).test(notice), `and ${photoDays} days for visit pictures`);
  const helpFiles = ['help/src/content/docs/your-information.mdx', 'help/src/content/docs/running-your-board.mdx'].map(read).join('\n');
  t.ok(!/kept for 30 days/.test(helpFiles) && new RegExp(`kept for ${backupDays} days`).test(helpFiles), 'the help pages about keeping a copy agree with the notice');

  // links
  t.ok(page.includes("href: '/help/privacy/'"), 'the sign-in screen links to the notice');
  t.ok(!/for 30 days/.test(page) && /authInfo\.backupDays/.test(page), 'and its "keep a copy" tick boxes use the number of days the server reports, not a fixed 30');
  const S = await startApp({ env: { ACCESS_CODE: 'let-me-in' } });
  try {
    const gate = await (await fetch(S.base + '/', { redirect: 'manual' })).text();
    t.ok(/access code/i.test(gate) && gate.includes('/help/privacy/'), 'the access code page links to it as well');
    const notFound = await fetch(S.base + '/help/privacy/', { redirect: 'manual' });
    t.ok(notFound.status !== 401 && notFound.status !== 403, 'and the notice itself needs no access code or sign-in (status ' + notFound.status + ')');
  } finally { await S.close(); }
})().catch(e => { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }).finally(() => process.exit(t.done() ? 1 : 0));
