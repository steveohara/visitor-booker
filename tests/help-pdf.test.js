'use strict';
// The Help as one PDF (made by help/scripts/build-pdf.mjs as the last step of `cd help && npm run build`, same method as the OKR Manager help site).
// The file: served at /help/visit-booker-help.pdf as a PDF, cached by ETag, and holding every page and group of the Help (read from its bookmarks) in the
// order of the menu. The link, in a real browser (Chrome and WebKit): to the right of the search box on every Help page, a plain download with a visible
// label, a tooltip that says what the file is on hover and on keyboard focus (and for a screen reader), Escape hides it, a big enough target on a phone,
// in dark mode too, and pressing it really downloads the file. Needs the Help built first.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { suite, startApp, launch, wait } = require('./helpers');

const HELP = path.join(__dirname, '..', 'help', 'dist');
const PDF = path.join(HELP, 'visit-booker-help.pdf');
const NAME = 'visit-booker-help.pdf';
const TIP = /whole Help as one PDF file/;
const html = f => fs.readFileSync(path.join(HELP, f), 'utf8');
const plain = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

// The groups and pages of the menu, in order, as the built Help lists them.
function menu() {
  const nav = html('index.html'), top = nav.slice(nav.indexOf('<ul class="top-level'), nav.indexOf('</nav>', nav.indexOf('<ul class="top-level')));
  const groups = [];
  for (const g of top.split('<details').slice(1)) {
    const label = plain((g.match(/<span class="large[^"]*">(.*?)<\/span>/) || [])[1] || '');
    // A page's bookmark is its own title, which can be longer than its label in the menu.
    const pages = [...g.matchAll(/<a href="(\/help\/[^"]*)"/g)].map(m => {
      const file = m[1].replace(/^\/help\//, '') + 'index.html';
      return plain((html(file).match(/<h1 id="_top"[^>]*>(.*?)<\/h1>/) || [])[1] || m[1]);
    });
    groups.push({ label, pages });
  }
  return groups;
}
// The bookmark titles of the PDF in the order a reader sees them, found by following the outline's own links (first child, then next sibling), because
// Chrome writes the items to the file children first. A title is plain text, or UTF-16 in hex when it is not plain ASCII.
function titles(buf) {
  const s = buf.toString('latin1'), items = new Map();
  for (const m of s.matchAll(/(\d+) 0 obj\s*<<(.*?)>>\s*endobj/gs)) {
    const d = m[2], ti = d.match(/\/Title\s*(\((?:\\.|[^)\\])*\)|<[0-9A-Fa-f]+>)/), root = /\/Type\s*\/Outlines/.test(d);
    if (!ti && !root) continue;
    let title = null;
    if (ti) title = ti[1][0] === '<' ? Buffer.from(ti[1].slice(1, -1), 'hex').swap16().toString('utf16le').replace(/^\ufeff/, '') : ti[1].slice(1, -1).replace(/\\([()\\])/g, '$1');
    const ref = k => (d.match(new RegExp('/' + k + '\\s+(\\d+) 0 R')) || [])[1];
    items.set(m[1], { title, first: ref('First'), next: ref('Next'), root });
  }
  const out = [], walk = id => { for (let n = items.get(id); n; n = items.get(n.next)) { if (n.title !== null) out.push(n.title); if (n.first) walk(n.first); if (!n.next) break; } };
  const outlines = [...items.values()].find(x => x.root);
  if (outlines && outlines.first) walk(outlines.first);
  return out;
}

async function run(t, S, browser, kind) {
  const open = async (url, { width = 1180, height = 800, scheme = 'light' } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, acceptDownloads: true });
    const page = await ctx.newPage();
    page.ctx = ctx; page.errs = [];
    page.on('pageerror', e => page.errs.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errs.push(m.text()); });
    await page.goto(S.base + url);
    await page.waitForSelector('.pdf-download');
    return page;
  };
  const vis = (p, sel) => p.$eval(sel, e => getComputedStyle(e).visibility);

  // ---------- a computer
  let p = await open('/help/');
  const link = p.locator('.pdf-download'), search = p.locator('button[data-open-modal]'), tip = p.locator('#pdf-download-tip');
  const lb = await link.boundingBox(), sb = await search.boundingBox();
  t.ok(lb && sb && lb.x >= sb.x + sb.width - 1 && Math.abs((lb.y + lb.height / 2) - (sb.y + sb.height / 2)) < 4, `${kind}: the link is to the right of the search box, on the same line (search ends at ${Math.round(sb.x + sb.width)}, link starts at ${Math.round(lb.x)})`);
  t.ok(await link.getAttribute('href') === '/help/' + NAME && await link.getAttribute('download') === NAME, `${kind}: it is a plain download of /help/${NAME}`);
  t.ok(/PDF/.test(await link.innerText()), `${kind}: it says PDF in words, not only with a picture (${JSON.stringify((await link.innerText()).trim())})`);
  t.ok(await link.getAttribute('aria-label') === 'Download the whole Help as a PDF' && await link.getAttribute('aria-describedby') === 'pdf-download-tip' && TIP.test(await tip.textContent()), `${kind}: a screen reader gets its name and the explanation`);
  t.ok(lb.height >= 44 && lb.width >= 44, `${kind}: it is a big enough target (${Math.round(lb.width)} x ${Math.round(lb.height)})`);
  t.ok(await vis(p, '#pdf-download-tip') === 'hidden', `${kind}: the explanation is not in the way until it is wanted`);
  await link.hover(); await wait(300);
  const text = (await tip.textContent()).trim();
  t.ok(await vis(p, '#pdf-download-tip') === 'visible' && TIP.test(text), `${kind}: hovering shows what it is: ${JSON.stringify(text)}`);
  t.ok(/every page and picture/.test(text) && /read it without the internet or print it/.test(text) && !text.includes('\u2014'), `${kind}: and why you would want it, with no em dash`);
  const tb = await tip.boundingBox();
  t.ok(tb.x >= 0 && tb.x + tb.width <= 1180 && tb.y >= lb.y + lb.height, `${kind}: the tooltip is under the link and inside the window`);
  await p.keyboard.press('Escape'); await wait(200);
  t.ok(await vis(p, '#pdf-download-tip') === 'hidden', `${kind}: Escape hides it while the pointer is still there`);
  await p.mouse.move(5, 400); await wait(300);
  await p.focus('button[data-open-modal]'); await p.keyboard.press('Tab'); await wait(300);
  const landed = () => p.evaluate(() => document.activeElement && document.activeElement.classList.contains('pdf-download'));
  // Safari (and so WebKit) leaves links out of Tab unless its setting "Press Tab to highlight each item" is on; the link is still a real link, so focus it directly there.
  if (kind === 'WebKit' && !await landed()) await link.focus();
  t.ok(await landed(), `${kind}: ${kind === 'WebKit' ? 'the link can be focused' : 'Tab from the search box lands on the link'}`);
  t.ok(await vis(p, '#pdf-download-tip') === 'visible', `${kind}: keyboard focus shows the explanation too`);
  await p.keyboard.press('Escape'); await wait(200);
  t.ok(await vis(p, '#pdf-download-tip') === 'hidden', `${kind}: and Escape hides it`);
  await search.click(); await wait(500);
  t.ok(await p.locator('dialog[open]').count() === 1, `${kind}: the search box itself still opens`);
  await p.keyboard.press('Escape'); await wait(300);

  // the download is the real file
  const [dl] = await Promise.all([p.waitForEvent('download'), link.click()]);
  const saved = path.join(os.tmpdir(), `vb-help-pdf-${process.pid}-${kind}.pdf`);
  await dl.saveAs(saved);
  const got = fs.readFileSync(saved); fs.rmSync(saved, { force: true });
  t.ok(dl.suggestedFilename() === NAME && got.equals(fs.readFileSync(PDF)) && got.subarray(0, 5).toString() === '%PDF-', `${kind}: pressing it downloads ${NAME}, the same file as the build made (${(got.length / 1048576).toFixed(1)} MiB)`);
  t.ok(p.errs.length === 0, `${kind}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();

  // ---------- every page of the Help has it, and it is in the page not the file
  p = await open('/help/admin-settings/');
  t.ok(await p.locator('.pdf-download').count() === 1 && await p.locator('.pdf-download').isVisible(), `${kind}: another Help page has it too`);
  await p.ctx.close();

  // ---------- a phone, light and dark
  for (const scheme of ['light', 'dark']) {
    p = await open('/help/booking-a-visit/', { width: 430, height: 900, scheme });
    const b = await p.locator('.pdf-download').boundingBox(), sbp = await p.locator('button[data-open-modal]').boundingBox();
    t.ok(b && b.x >= sbp.x + sbp.width - 1 && b.x + b.width <= 430 && b.width >= 44 && b.height >= 44, `${kind} phone (${scheme}): it is beside the search button, inside the window and a big enough target (${Math.round(b.x)}, ${Math.round(b.width)} x ${Math.round(b.height)})`);
    t.ok(/PDF/.test(await p.locator('.pdf-download').innerText()), `${kind} phone (${scheme}): and still says PDF`);
    const colours = await p.$eval('.pdf-download', e => { const s = getComputedStyle(e); return [s.color, s.backgroundColor]; });
    t.ok(colours[0] !== colours[1], `${kind} phone (${scheme}): its text is not the colour of its background (${colours[0]} on ${colours[1]})`);
    await p.locator('.pdf-download').focus(); await wait(300);
    const tp = await p.locator('#pdf-download-tip').boundingBox();
    t.ok(tp.x >= 0 && tp.x + tp.width <= 430 && await vis(p, '#pdf-download-tip') === 'visible', `${kind} phone (${scheme}): focus shows the explanation, inside the window (${Math.round(tp.x)} to ${Math.round(tp.x + tp.width)})`);
    t.ok(p.errs.length === 0, `${kind} phone (${scheme}): no page errors ${p.errs.join(' | ')}`);
    await p.ctx.close();
  }
}

(async () => {
  const t = suite('Help as a PDF');
  const S = await startApp();
  const browsers = [];
  try {
    if (!fs.existsSync(PDF)) { t.ok(false, `${PDF} is missing: build the Help first (cd help && npm run build)`); throw new Error('no PDF'); }
    const buf = fs.readFileSync(PDF);

    // ---------- the file as the server gives it
    const r = await fetch(S.base + '/help/' + NAME, { redirect: 'manual' });
    const body = Buffer.from(await r.arrayBuffer());
    t.ok(r.status === 200 && r.headers.get('content-type') === 'application/pdf' && body.equals(buf), `/help/${NAME} is served as a PDF, byte for byte (${(body.length / 1048576).toFixed(1)} MiB)`);
    const etag = r.headers.get('etag');
    t.ok(!!etag && /no-cache/.test(r.headers.get('cache-control') || '') && !r.headers.get('content-encoding'), 'it is checked again each time but costs nothing when unchanged, and is not compressed a second time');
    t.ok((await fetch(S.base + '/help/' + NAME, { headers: { 'if-none-match': etag } })).status === 304, 'asking again with the ETag gets a 304');
    t.ok((await fetch(S.base + '/' + NAME)).status !== 200, 'it is only under /help/');

    // ---------- what is in it
    t.ok(buf.subarray(0, 5).toString() === '%PDF-' && buf.subarray(-6).toString().includes('%%EOF'), 'it is a complete PDF file (starts with the PDF marker, ends with its end marker)');
    const pages = (buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
    const docs = fs.readdirSync(path.join(__dirname, '..', 'help', 'src', 'content', 'docs')).filter(f => /\.mdx?$/.test(f)).length;
    const groups = menu(), wanted = groups.flatMap(g => g.pages);
    t.ok(groups.length >= 7 && wanted.length === docs, `the menu lists every Help page (${wanted.length} pages in ${groups.length} groups, ${docs} page files)`);
    t.ok(pages >= wanted.length + 2, `it has a page for each, plus the cover and contents (${pages} pages)`);
    const marks = titles(buf);
    const pos = x => marks.indexOf(x);
    t.ok(/\/Title \(Visit booker Help\)/.test(buf.toString('latin1')) && marks[0] === 'Contents', 'it is titled Visit booker Help, and its first bookmark is the contents');
    const missing = [...groups.map(g => g.label), ...wanted].filter(x => pos(x) < 0);
    t.ok(missing.length === 0, `every group and page of the Help has a bookmark${missing.length ? ' (missing: ' + missing.join(', ') + ')' : ''}`);
    let at = 0, ordered = true, brokeAt = '';
    for (const g of groups) { for (const x of [g.label, ...g.pages]) { const i = marks.indexOf(x, at); if (i < 0) { ordered = false; brokeAt = x; break; } at = i + 1; } if (!ordered) break; }
    t.ok(ordered, `in the same order as the menu${brokeAt ? ' (out of place: ' + brokeAt + ')' : ''}`);
    t.ok(marks.length > wanted.length + groups.length + 50, `and the sections inside each page are bookmarks too (${marks.length} in all)`);
    t.ok(pos('The RNOH theme and its picture') > 0, 'it holds what was written most recently (the RNOH theme section)');
    // The three bytes of an em dash can turn up by chance inside a compressed picture (about one in 16 million places, in a file of 10 MiB), so only what lies outside the binary streams is looked at.
    const outsideStreams = buf.toString('latin1').replace(/stream\r?\n[\s\S]*?endstream/g, '');
    t.ok(!outsideStreams.includes('\u00e2\u0080\u0094') && !marks.some(x => x.includes('\u2014')), 'with no em dash in its titles');

    // ---------- the link
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, wk, 'WebKit'); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { if (e.message !== 'no PDF') { console.error(e); t.ok(false, 'unexpected error: ' + e.message); } }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
