'use strict';
// The front page: what someone sees at the site's own address when they are not signed in, with the sign-in screen at /signin.
// The server decides who sees it (signed out, at the root, with nothing in the address meant for the app, and only on a site that lets people make boards),
// serves its pictures and script, robots.txt and sitemap.xml, keeps the app out of search engines, and the page itself must be sound (headings, pictures, structured data).
// In real browsers (Chrome, and WebKit for iPad/iPhone): the page, Sign in, Make a board, invitation and join links, signing out, and a phone and a wide screen in light and dark.
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const { suite, startApp, call, makeUsers, launch, openAs, wait } = require('./helpers');

const t = suite('Front page');
const MAIL = 'sohara@pivotal-solutions.co.uk';

async function get(S, url, headers = {}, method = 'GET') {
  const r = await fetch(S.base + url, { method, headers, redirect: 'manual' });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, headers: r.headers, text: buf.toString('utf8'), buf };
}
// A link that leaves the page opens a second tab. Returns that tab, once it has started loading, and what the first tab did (it stays where it was).
async function inNewTab(page, link) {
  const [tab] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
  await tab.waitForLoadState('domcontentloaded');
  return tab;
}

// A request with a chosen Host header (fetch will not let a test set one).
const getHost = (S, host, url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port: S.port, path: url, method, headers: { host, ...headers } }, res => {
    const chunks = []; res.on('data', c => chunks.push(c));
    res.on('end', () => { const buf = Buffer.concat(chunks); resolve({ status: res.statusCode, headers: { get: k => res.headers[k.toLowerCase()] || null }, buf, text: buf.toString('utf8') }); });
  });
  r.on('error', reject); r.end();
});
const isLanding = r => r.status === 200 && /<title>Visiting Time: /.test(r.text);
const isApp = r => r.status === 200 && /id="app"/.test(r.text) && !isLanding(r);

(async () => {
  const help = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-booker-help-'));
  for (const f of ['index.html', 'boards/index.html', 'privacy/index.html', '_astro/x.js', 'pagefind/pagefind.js', '404.html']) {
    fs.mkdirSync(path.dirname(path.join(help, f)), { recursive: true }); fs.writeFileSync(path.join(help, f), '<p>x</p>');
  }
  const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', HELP_DIR: help } });
  const plain = await startApp({ accounts: true, env: { HELP_DIR: help } });   // a site that is one ward: no new boards
  const custom = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', CONTACT_EMAIL: 'hello@example.org' } });
  const browsers = [];
  try {
    // ---------- who sees the front page ----------
    const page = await get(S, '/');
    t.ok(isLanding(page), 'a signed-out visitor at / gets the front page');
    t.ok(/text\/html/.test(page.headers.get('content-type')) && /no-cache/.test(page.headers.get('cache-control')) && /Cookie/.test(page.headers.get('vary')), 'as HTML that is revalidated, and the cache is told it depends on the cookie');
    const csp = page.headers.get('content-security-policy') || '';
    t.ok(/default-src 'none'/.test(csp) && /script-src 'self'(?:;|$)/.test(csp) && !/unsafe-eval|script-src[^;]*unsafe-inline|https?:\/\//.test(csp) && /frame-ancestors 'none'/.test(csp), 'with its own strict policy: its own script only, nothing inline, nothing from another site');
    t.ok(!/\{\{/.test(page.text) && page.text.includes('<link rel="canonical" href="https://visits.example.org/">'), 'the canonical address comes from PUBLIC_URL and no placeholder is left');
    t.ok(!/noindex/i.test(page.headers.get('x-robots-tag') || '') && !/name="robots"/.test(page.text), 'and nothing tells search engines to stay away');
    for (const q of ['?i=x&e=a@b.co', '?j=ABCD-2345', '?code=ABCD-2345', '?me=abcdefghijklmnopqrstuvwx']) t.ok(isApp(await get(S, '/' + q)), `a link meant for the app (${q.split('=')[0]}) opens the app, not the front page`);
    t.ok(isLanding(await get(S, '/?utm_source=newsletter&fbclid=1')), 'tracking parameters on a shared link still show the front page');
    const signin = await get(S, '/signin');
    t.ok(isApp(signin) && /noindex/.test(signin.headers.get('x-robots-tag') || ''), '/signin is the app, and is kept out of search engines');
    t.ok(/noindex/.test((await get(S, '/play')).headers.get('x-robots-tag') || ''), 'so is every other app address');
    t.ok(isApp(await get(S, '/admin')), '/admin and the other app addresses are unchanged');
    t.ok((await get(S, '/b/zzzzzzzzzz/')).status === 404, 'an unknown board is still a 404');
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    t.ok(isApp(await get(S, '/', { cookie: users.sam.cookie })), 'someone signed in at / goes straight into the app');
    t.ok((await get(S, '/', {}, 'HEAD')).status === 200, 'HEAD works for crawlers');

    // ---------- the front-page host (www): always the front page, nothing else of the app ----------
    const WWW = 'www.visits.example.org';
    t.ok(isLanding(await getHost(S, WWW, '/')), 'www shows the front page to a signed-out visitor');
    t.ok(isLanding(await getHost(S, WWW, '/', { cookie: users.sam.cookie })), 'and to someone who is signed in (the same address on the real host goes into the app)');
    t.ok(isLanding(await getHost(S, WWW + ':443', '/?j=ABCD-2345', { cookie: users.sam.cookie })), 'whatever the address carries, and whatever port the Host header names');
    t.ok(isLanding(await getHost(S, WWW.toUpperCase(), '/')), 'in any letter case');
    t.ok((await getHost(S, WWW, '/', {}, 'HEAD')).status === 200, 'HEAD works');
    t.ok((await getHost(S, WWW, '/site/landing.js')).status === 200 && (await getHost(S, WWW, '/site/img/week-overview.webp')).status === 200, 'its pictures and script are served on www');
    t.ok((await getHost(S, WWW, '/robots.txt')).status === 200 && (await getHost(S, WWW, '/sitemap.xml')).status === 200 && (await getHost(S, WWW, '/help/')).status === 200, 'so are robots.txt, the sitemap and the Help');
    for (const [from, to] of [['/signin', '/signin'], ['/signin#new-board', '/signin'], ['/b/abcdefghij/', '/b/abcdefghij/'], ['/play?x=1', '/play?x=1'], ['/admin', '/admin'], ['//evil.example/x', '//evil.example/x']]) {
      const r = await getHost(S, WWW, from.split('#')[0], { cookie: users.sam.cookie });
      t.ok(r.status === 307 && r.headers.get('location') === 'https://visits.example.org' + to && !r.text.includes('id="app"'), `${from} on www goes to the real address (${r.status})`);
    }
    const apiW = await getHost(S, WWW, '/api/week', { cookie: users.sam.cookie });
    t.ok(apiW.status === 307 && !/"bookings"|"days"/.test(apiW.text), 'the calls never run on www');
    t.ok((await getHost(S, WWW, '/', {}, 'POST')).status === 307, 'a write to www is sent on, never handled');
    t.ok(isApp(await getHost(S, 'visits.example.org', '/signin')) && isApp(await get(S, '/', { cookie: users.sam.cookie })), 'the real address is unchanged');
    t.ok(isApp(await getHost(plain, 'www.visits.example.org', '/')) || (await getHost(plain, 'www.visits.example.org', '/')).status === 307, 'a site with no front page does not show one on www (it sends it on)');
    const off = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', FRONT_PAGE_HOST: 'off' } });
    try { t.ok(isApp(await getHost(off, WWW, '/signin')), 'FRONT_PAGE_HOST=off turns it off'); } finally { await off.close(); }
    const other = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com', FRONT_PAGE_HOST: 'welcome.example.org' } });
    try { t.ok(isLanding(await getHost(other, 'welcome.example.org', '/')) && (await getHost(other, WWW, '/signin')).status === 200, 'FRONT_PAGE_HOST names another host'); } finally { await other.close(); }

    // ---------- a site that is not open to new boards has no front page ----------
    t.ok(isApp(await get(plain, '/')), 'a one-ward site (no new boards) still shows its sign-in at /');
    t.ok((await get(plain, '/sitemap.xml')).status === 404 && (await get(plain, '/site/landing.js')).status !== 200, 'and has no sitemap or front-page files');
    t.ok(/^User-agent: \*\nDisallow: \/\n$/.test((await get(plain, '/robots.txt')).text), 'and asks search engines to stay away altogether');
    t.ok(/noindex/.test((await get(plain, '/')).headers.get('x-robots-tag') || ''), 'its pages carry noindex');

    // ---------- pictures and script ----------
    const js = await get(S, '/site/landing.js');
    t.ok(js.status === 200 && /javascript/.test(js.headers.get('content-type')) && /no-cache/.test(js.headers.get('cache-control')), 'the front page script is served');
    const img = await get(S, '/site/img/week-overview.webp');
    t.ok(img.status === 200 && img.headers.get('content-type') === 'image/webp' && /max-age/.test(img.headers.get('cache-control')) && img.buf.length > 5000, 'a picture is served as an image, to be kept for a while');
    const again = await get(S, '/site/img/week-overview.webp', { 'if-none-match': img.headers.get('etag') });
    t.ok(again.status === 304, 'and a browser that has it is told nothing changed');
    t.ok((await get(S, '/site/og-image.png')).headers.get('content-type') === 'image/png' && (await get(S, '/site/favicon.svg')).headers.get('content-type') === 'image/svg+xml', 'the share picture and the icon are served');
    // the poster: one A4 page, served as a PDF a browser can show or save
    const pdf = await get(S, '/site/visiting-time-poster.pdf');
    const pdfText = pdf.buf.toString('latin1');
    t.ok(pdf.status === 200 && pdf.headers.get('content-type') === 'application/pdf' && pdf.buf.subarray(0, 5).toString() === '%PDF-' && pdf.buf.length > 50_000 && pdf.buf.length < 3_000_000, `the poster is a PDF of a sensible size (${Math.round(pdf.buf.length / 1024)} KB)`);
    t.ok((pdfText.match(/\/Type \/Page\b(?!s)/g) || []).length === 1, 'of exactly one page');
    const box = (pdfText.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/) || []).map(Number);
    t.ok(Math.abs(box[1] - 595.28) < 1 && Math.abs(box[2] - 841.89) < 1, `which is A4 (${box[1]} x ${box[2]} points)`);
    t.ok(/inline; filename="visiting-time-poster.pdf"/.test(pdf.headers.get('content-disposition') || '') && !pdf.headers.get('content-security-policy'), 'it has a file name for saving, and no policy that could stop a browser showing it');
    t.ok(/\/Type \/Font\b/.test(pdfText) && /\/FontFile|\/Type3/.test(pdfText), 'with its fonts inside it, so it looks the same everywhere');
    t.ok((await get(S, '/site/visiting-time-poster.pdf', {}, 'HEAD')).status === 200 && (await get(plain, '/site/visiting-time-poster.pdf')).status !== 200, 'HEAD works, and a site with no front page does not serve it');
    t.ok(page.text.includes('href="/site/visiting-time-poster.pdf" download="visiting-time-poster.pdf" target="_blank"') && (page.text.match(/visiting-time-poster\.pdf/g) || []).length >= 4, 'the front page offers it near the end and in the footer, as a download');
    for (const bad of ['/site/index.html', '/site/img/nothing.webp', '/site/..%2fserver.js', '/site/%2e%2e/package.json', '/site/img/../../server.js', '/site/img/', '/site/server.js']) {
      const r = await get(S, bad);
      t.ok(r.status !== 200 && !/require\(|<title>Visiting Time/.test(r.text), `${bad} is not served (${r.status})`);
    }
    t.ok((await get(S, '/site/img/week-overview.webp', {}, 'HEAD')).status === 200, 'HEAD works for a picture');

    // ---------- compression and caching ----------
    const gz = await get(S, '/', { 'accept-encoding': 'gzip' });
    t.ok(gz.headers.get('content-encoding') === 'gzip' && gz.headers.get('etag'), 'the page is compressed when the browser accepts it, with an ETag');
    t.ok((await get(S, '/', { 'accept-encoding': 'gzip', 'if-none-match': gz.headers.get('etag') })).status === 304, 'and an unchanged page costs a 304');
    const app = await get(S, '/signin', { 'accept-encoding': 'gzip' });
    t.ok(isApp(app) && isLanding(gz) && app.headers.get('content-encoding') === 'gzip', 'the page and the app are compressed separately, and neither is mistaken for the other');

    // ---------- robots.txt and sitemap.xml ----------
    const robots = await get(S, '/robots.txt');
    t.ok(robots.status === 200 && /text\/plain/.test(robots.headers.get('content-type')) && /^User-agent: \*$/m.test(robots.text) && /^Allow: \/$/m.test(robots.text)
      && /^Disallow: \/api\/$/m.test(robots.text) && /^Disallow: \/b\/$/m.test(robots.text) && /^Sitemap: https:\/\/visits\.example\.org\/sitemap\.xml$/m.test(robots.text), 'robots.txt lets crawlers in, keeps them off the boards and the calls, and names the sitemap');
    const map = await get(S, '/sitemap.xml');
    const locs = [...map.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    t.ok(map.status === 200 && /xml/.test(map.headers.get('content-type')) && map.text.startsWith('<?xml'), 'sitemap.xml is XML');
    t.ok(locs.includes('https://visits.example.org/') && locs.includes('https://visits.example.org/help/') && locs.includes('https://visits.example.org/help/boards/') && locs.includes('https://visits.example.org/help/privacy/'), 'it lists the front page and every Help page: ' + locs.join(' '));
    t.ok(locs.length === 4 && /<lastmod>\d{4}-\d\d-\d\d<\/lastmod>/.test(map.text), 'and nothing else (no scripts, search files or error page), each with the day it changed');

    // ---------- the page itself ----------
    const html = page.text;
    const strip = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
    t.ok((html.match(/<h1[ >]/g) || []).length === 1 && /<html lang="en-GB">/.test(html), 'one h1 and a British English page');
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '', desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
    t.ok(title.length >= 20 && title.length <= 65, `the title is a sensible length (${title.length}): ${title}`);
    t.ok(desc.length >= 80 && desc.length <= 160, `the description is a sensible length (${desc.length})`);
    t.ok(['og:title', 'og:description', 'og:url', 'og:image', 'og:type', 'twitter:card', 'twitter:image'].every(k => html.includes(`"${k}"`)), 'it has the Open Graph and Twitter card tags');
    t.ok((await get(S, new URL((html.match(/property="og:image" content="([^"]+)"/) || [])[1]).pathname)).status === 200, 'the share picture it names exists');
    const ld = JSON.parse((html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1] || 'null');
    const graph = ld && ld['@graph'] || [];
    const sw = graph.find(x => x['@type'] === 'SoftwareApplication'), faq = graph.find(x => x['@type'] === 'FAQPage');
    t.ok(sw && sw.offers.price === '0' && sw.isAccessibleForFree === true && sw.url === 'https://visits.example.org/' && sw.sameAs[0] === 'https://github.com/steveohara/visitor-booker', 'the structured data says it is free software, with its address and its source');
    const summaries = [...html.matchAll(/<summary>([^<]*)<\/summary>/g)].map(m => strip(m[1]));
    t.ok(faq && faq.mainEntity.length === summaries.length && faq.mainEntity.every((q, i) => q.name === summaries[i] && q.acceptedAnswer.text.length > 40), `every question in the structured data is on the page, in the same order (${summaries.length})`);
    const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map(m => m[0]);
    t.ok(imgs.length >= 9 && imgs.every(i => /\salt="[^"]{12,}"/.test(i) && /\swidth="\d+"/.test(i) && /\sheight="\d+"/.test(i)), `all ${imgs.length} pictures have a description and a size`);
    const srcs = [...new Set([...html.matchAll(/(?:src|href)="(\/site\/[^"]+)"/g)].map(m => m[1]))];
    const missing = []; for (const s of srcs) if ((await get(S, s)).status !== 200) missing.push(s);
    t.ok(srcs.length >= 12 && !missing.length, `every file the page uses is there (${srcs.length})` + missing.join(' '));
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])), anchors = [...html.matchAll(/href="#([^"]+)"/g)].map(m => m[1]);
    t.ok(anchors.length > 6 && anchors.every(a => ids.has(a)), 'every link within the page goes somewhere');
    t.ok(html.includes('href="/signin"') && html.includes('href="/signin#new-board"') && html.includes('href="https://github.com/steveohara/visitor-booker"') && html.includes('href="/help/privacy/"'), 'it links to Sign in, Make a board, the source and the privacy notice');
    const anchors2 = [...html.matchAll(/<a\b[^>]*>/g)].map(m => m[0]).map(a => ({ a, href: (a.match(/\shref="([^"]*)"/) || [])[1] }));
    const leaving = anchors2.filter(x => !x.href.startsWith('#') && !x.href.startsWith('mailto:') && x.href !== '/');
    t.ok(leaving.length >= 15 && leaving.every(x => /\starget="_blank"/.test(x.a) && /\srel="noopener"/.test(x.a)), `every link that leaves the page opens in a new tab, with noopener (${leaving.length})`);
    t.ok(anchors2.filter(x => x.href.startsWith('#') || x.href.startsWith('mailto:') || x.href === '/').every(x => !/target=/.test(x.a)), 'links within the page, the mail link and the logo stay in the same tab');
    t.ok(leaving.length === (html.match(/\(opens in a new tab\)<\/span><\/a>/g) || []).length, 'and each one says so to a screen reader');
    t.ok(html.includes(`href="mailto:${MAIL}?subject=`) && html.includes(`class="addr">${MAIL}<`), 'feedback goes to the author by email, with the address shown for anyone without a mail app');
    t.ok((await get(custom, '/')).text.includes('mailto:hello@example.org?subject=') && !(await get(custom, '/')).text.includes(MAIL), 'CONTACT_EMAIL changes that address');
    t.ok(!/\u2014|\u2013| -- /.test(html) && !/<script>/.test(html) && !/\son[a-z]+="/.test(html), 'no dashes standing in for punctuation, no inline script, no inline event handler');
    t.ok(!/https?:\/\/(?!visits\.example\.org|github\.com\/steveohara|www\.gnu\.org|schema\.org|www\.w3\.org)/.test(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')), 'nothing is loaded from another site');
    for (const must of ['Is it really free?', 'Am I signing up for something?', 'Is it private and safe?', 'A personal invitation', 'join code', 'GNU Affero', 'Getting started']) t.ok(html.includes(must), `it says: ${must}`);

    // ---------- in real browsers ----------
    const inviteLink = (await call(S, '/api/admin/board/invite-link', { email: 'new@example.com' }, { ...S.adminHeaders, cookie: users.sam.cookie })).j.link;
    const invQs = new URL(inviteLink).search;
    const slug = (await call(S, '/api/auth/me', undefined, { cookie: users.sam.cookie })).j.slug;
    for (const kind of ['chrome', 'webkit']) {
      const b = await launch(kind); browsers.push(b);
      const tag = s => `${kind}: ${s}`;
      const path = p => new URL(p.url()).pathname;

      // the page, phone and wide, light and dark: no errors, nothing wider than the screen
      for (const [name, viewport, scheme] of [['phone', { width: 390, height: 844 }, 'light'], ['wide', { width: 1280, height: 900 }, 'light'], ['phone dark', { width: 390, height: 844 }, 'dark']]) {
        const p = await openAs(b, S, null, { viewport, scheme, scale: 1 });
        t.ok(await p.locator('h1').innerText().then(x => /Everybody wants to visit/.test(x)), tag(`${name}: the front page opens`));
        const m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, imgs: [...document.images].filter(i => i.complete && i.naturalWidth === 0).length, bg: getComputedStyle(document.body).backgroundColor, tight: [...document.querySelectorAll('a.btn, summary')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 44).length }));
        t.ok(m.over <= 1, tag(`${name}: nothing sticks out sideways (${m.over}px)`));
        t.ok(m.tight === 0, tag(`${name}: every button and question is at least 44px tall`));
        t.ok(scheme === 'dark' ? /rgb\(23, 17, 31\)/.test(m.bg) : /rgb\(255, 248, 236\)/.test(m.bg), tag(`${name}: the ${scheme} colours are used`));
        // read it as a person would: down the page a screen at a time, and along the rail of pictures
        await p.evaluate(async () => {
          const pause = ms => new Promise(r => setTimeout(r, ms));
          for (let y = 0; y < document.body.scrollHeight; y += innerHeight * 0.6) { scrollTo({ top: y, behavior: 'instant' }); await pause(90); }
          const rail = document.querySelector('.rail'); rail.scrollIntoView({ block: 'center', behavior: 'instant' }); await pause(200);
          for (let x = 0; x <= rail.scrollWidth; x += 250) { rail.scrollTo({ left: x, behavior: 'instant' }); await pause(60); }
          scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }); await pause(200);
        });
        await wait(900);
        t.ok(await p.evaluate(() => [...document.images].every(i => i.complete && i.naturalWidth > 0)), tag(`${name}: every picture loads`));
        t.ok(await p.evaluate(() => document.querySelectorAll('.reveal:not(.in)').length) < 3, tag(`${name}: the sections have faded in`));
        t.ok(p.errs.length === 0, tag(`${name}: no page errors or policy violations: ` + p.errs.join(' | ')));
        await p.ctx.close();
      }

      // the bar at the top stays one line (no wrapped words, nothing pushed out) at every width, with its links only where they fit
      for (const w of [360, 768, 1000, 1179, 1180, 1280]) {
        const hp = await openAs(b, S, null, { viewport: { width: w, height: 600 }, scale: 1 });
        const m = await hp.evaluate(() => { const wrap = document.querySelector('.top .wrap'); return { h: document.querySelector('.top').getBoundingClientRect().height, over: wrap.scrollWidth - wrap.clientWidth, nav: getComputedStyle(document.querySelector('.nav')).display }; });
        t.ok(m.h < 80 && m.over <= 0 && m.nav === (w >= 1180 ? 'flex' : 'none'), tag(`${w}px: the top bar is one line (${Math.round(m.h)}px, ${m.nav === 'flex' ? 'with' : 'without'} its links)`));
        await hp.ctx.close();
      }

      // a question opens and closes; the nav jumps to its section
      let p = await openAs(b, S, null, { viewport: { width: 1280, height: 900 }, scale: 1 });
      await p.locator('summary', { hasText: 'Is it really free?' }).click();
      t.ok(await p.locator('details', { hasText: 'Is it really free?' }).evaluate(d => d.open), tag('a question opens'));
      await p.locator('.nav a', { hasText: 'Get started' }).click(); await wait(900);
      t.ok(await p.evaluate(() => Math.abs(document.getElementById('start').getBoundingClientRect().top) < 140), tag('the nav takes you to its section'));
      t.ok(!(await p.locator('[data-board-link]').first().isVisible()), tag('a device that knows no board is not offered one'));
      await p.ctx.close();

      // Sign in
      const front = await openAs(b, S, null, { scale: 1 });
      p = await inNewTab(front, front.locator('header a', { hasText: 'Sign in' }).first());
      await p.waitForSelector('.auth-screen .auth-head h1', { timeout: 10000 }); await wait(300);
      t.ok(path(p) === '/signin' && /Book a visit/.test(await p.locator('.auth-head h1').innerText()), tag('Sign in opens /signin, the plain sign-in screen, in a new tab'));
      t.ok(path(front) === '/' && await front.locator('h1').innerText().then(x => /Everybody wants/.test(x)), tag('and the front page stays where it was'));
      t.ok(await p.locator('.auth-foot a', { hasText: 'About Visiting Time' }).getAttribute('href') === '/', tag('the sign-in screen has a way back to the front page'));
      await p.reload(); await p.waitForSelector('.auth-screen .auth-head h1', { timeout: 10000 });
      t.ok(path(p) === '/signin', tag('a reload stays on the sign-in screen'));
      await front.ctx.close();

      // Make a board
      const front2 = await openAs(b, S, null, { scale: 1 });
      p = await inNewTab(front2, front2.locator('a.btn-primary', { hasText: 'Make a board' }).first());
      await p.waitForSelector('.sheet input[name=boardName]', { timeout: 10000 });
      t.ok(path(p) === '/signin' && !new URL(p.url()).hash, tag('Make a board opens the sheet that makes one, over the sign-in screen, in a new tab'));
      await front2.ctx.close();

      // the Help, the source and the in-page links
      const front3 = await openAs(b, S, null, { viewport: { width: 1280, height: 900 }, scale: 1 });
      const help = await inNewTab(front3, front3.locator('footer a', { hasText: 'Help' }));
      t.ok(path(help) === '/help/' && path(front3) === '/', tag('the Help opens in a new tab'));
      await front3.locator('.nav a', { hasText: 'Questions' }).click(); await wait(500);
      t.ok(front3.context().pages().length === 2 && path(front3) === '/' && new URL(front3.url()).hash === '#questions', tag('a link within the page stays in the page'));
      await front3.ctx.close();

      // an invitation made for one person, and a join code link, go straight to sign-up
      p = await openAs(b, S, null, { path: '/' + invQs, scale: 1 });
      await p.waitForSelector('.auth-screen', { timeout: 10000 }); await wait(300);
      t.ok(/Create your account/.test(await p.locator('.auth-head h1').innerText()) && path(p) === '/signin' && await p.locator('input[name=email]').inputValue() === 'new@example.com', tag('an invitation opens Create your account with the email filled in, not the front page'));
      await p.reload(); await p.waitForSelector('.auth-screen', { timeout: 10000 }); await wait(300);
      t.ok(/Create your account/.test(await p.locator('.auth-head h1').innerText()), tag('and a reload keeps it'));
      await p.ctx.close();
      p = await openAs(b, S, null, { path: `/b/${slug}/?j=ABCD-2345`, scale: 1 });
      await p.waitForSelector('.auth-screen', { timeout: 10000 });
      t.ok(path(p) === `/b/${slug}/` && !(await p.locator('h1', { hasText: 'Everybody wants' }).count()), tag('a board address with a join code opens the board, not the front page'));
      await p.ctx.close();
      p = await openAs(b, S, null, { path: '/?j=ABCD-2345', scale: 1 });
      await p.waitForSelector('.auth-screen', { timeout: 10000 });
      t.ok(path(p) === '/signin', tag('a join code link at the site address opens the sign-in screen'));
      await p.ctx.close();

      // a device that has signed in to a board before is offered it
      p = await openAs(b, S, null, { scale: 1 });
      await p.evaluate(s => localStorage.setItem('vboard', s), slug); await p.reload(); await wait(500);
      t.ok(await p.locator('[data-board-link]').first().isVisible() && await p.locator('[data-board-link]').first().getAttribute('href') === `/b/${slug}/`, tag('a device that remembers a board gets a button back to it'));
      await p.ctx.close();

      // signing out comes back to the front page
      p = await openAs(b, S, users.sam, { scale: 1 });
      await p.waitForSelector('.tabs button, nav button', { timeout: 15000 });
      await p.evaluate(() => document.querySelector('.hero-out').click());
      await p.waitForSelector('h1', { timeout: 10000 }); await wait(500);
      t.ok(path(p) === '/' && /Everybody wants to visit/.test(await p.locator('h1').innerText()), tag('signing out goes to the front page'));
      const again = await inNewTab(p, p.locator('header a', { hasText: 'Sign in' }).first());
      await again.waitForSelector('.auth-screen input[name=email]', { timeout: 10000 });
      t.ok(path(again) === '/signin', tag('where Sign in is waiting'));
      await p.ctx.close();
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally {
    for (const b of browsers) await b.close().catch(() => {});
    await S.close(); await plain.close(); await custom.close();
    fs.rmSync(help, { recursive: true, force: true });
  }
  process.exit(t.done() ? 1 : 0);
})();
