'use strict';
// The quick tour video in the Help (recorded by tests/videos/walkthrough.js into docs/video/, copied into help/dist by help/scripts/tour-video.mjs
// when the Help is built). The file: served at /help/visit-booker-tour.mp4 as video, byte for byte, checked by ETag, not compressed again. The copy step:
// copies the video when there is one and does nothing (and says so) when there is not. The link, in a real browser (Chrome and WebKit): beside the PDF
// link, on the same line, a plain download with a visible label, a tooltip that says what the file is on hover and on keyboard focus (and for a screen
// reader), Escape hides it, a big enough target on a phone, in dark mode too, the PDF link still works beside it, and pressing it really downloads the
// file. Needs the Help built first (cd help && npm run build) with a video recorded.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { suite, startApp, launch, wait } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const NAME = 'visit-booker-tour.mp4';
const SOURCE = path.join(ROOT, 'docs', 'video', NAME);
const BUILT = path.join(ROOT, 'help', 'dist', NAME);
const TIP = /short video tour of the main features/;

async function run(t, S, browser, kind) {
  const open = async (url, { width = 1180, height = 800, scheme = 'light' } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, acceptDownloads: true });
    const page = await ctx.newPage();
    page.ctx = ctx; page.errs = [];
    page.on('pageerror', e => page.errs.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errs.push(m.text()); });
    await page.goto(S.base + url);
    await page.waitForSelector('.video-download');
    return page;
  };
  const vis = (p, sel) => p.$eval(sel, e => getComputedStyle(e).visibility);

  // ---------- a computer
  let p = await open('/help/');
  const link = p.locator('.video-download'), pdf = p.locator('.pdf-download'), search = p.locator('button[data-open-modal]'), tip = p.locator('#video-download-tip');
  const lb = await link.boundingBox(), pb = await pdf.boundingBox(), sb = await search.boundingBox();
  t.ok(lb && pb && sb && lb.x >= pb.x + pb.width - 1 && Math.abs((lb.y + lb.height / 2) - (pb.y + pb.height / 2)) < 4, `${kind}: the video link is to the right of the PDF link, on the same line (PDF ends at ${Math.round(pb.x + pb.width)}, video starts at ${Math.round(lb.x)})`);
  t.ok(pb.x >= sb.x + sb.width - 1, `${kind}: and the PDF link is still to the right of the search box`);
  t.ok(await link.getAttribute('href') === '/help/' + NAME && await link.getAttribute('download') === NAME, `${kind}: it is a plain download of /help/${NAME}`);
  t.ok(/Video/.test(await link.innerText()) && await link.locator('svg').count() === 1, `${kind}: it says Video in words, with a picture, not only the picture (${JSON.stringify((await link.innerText()).trim())})`);
  t.ok(await link.getAttribute('aria-label') === 'Download the video tour' && await link.getAttribute('aria-describedby') === 'video-download-tip' && TIP.test(await tip.textContent()), `${kind}: a screen reader gets its name and the explanation`);
  t.ok(lb.height >= 44 && lb.width >= 44, `${kind}: it is a big enough target (${Math.round(lb.width)} x ${Math.round(lb.height)})`);
  t.ok(await vis(p, '#video-download-tip') === 'hidden', `${kind}: the explanation is not in the way until it is wanted`);
  await link.hover(); await wait(300);
  const text = (await tip.textContent()).trim();
  t.ok(await vis(p, '#video-download-tip') === 'visible' && TIP.test(text), `${kind}: hovering shows what it is: ${JSON.stringify(text)}`);
  t.ok(/captions and no sound/.test(text) && /about \d+ MB/.test(text) && !text.includes('\u2014'), `${kind}: and that it has captions and no sound, and how big it is, with no em dash`);
  t.ok(await vis(p, '#pdf-download-tip') === 'hidden', `${kind}: the PDF's explanation does not show at the same time`);
  const tb = await tip.boundingBox();
  t.ok(tb.x >= 0 && tb.x + tb.width <= 1180 && tb.y >= lb.y + lb.height, `${kind}: the tooltip is under the link and inside the window`);
  await p.keyboard.press('Escape'); await wait(200);
  t.ok(await vis(p, '#video-download-tip') === 'hidden', `${kind}: Escape hides it while the pointer is still there`);
  await p.mouse.move(5, 400); await wait(300);
  const landed = cls => p.evaluate(c => document.activeElement && document.activeElement.classList.contains(c), cls);
  await p.focus('.pdf-download'); await p.keyboard.press('Tab'); await wait(300);
  // Safari (and so WebKit) leaves links out of Tab unless its setting "Press Tab to highlight each item" is on; the link is still a real link, so focus it directly there.
  if (kind === 'WebKit' && !await landed('video-download')) await link.focus();
  t.ok(await landed('video-download'), `${kind}: ${kind === 'WebKit' ? 'the link can be focused' : 'Tab from the PDF link lands on the video link'}`);
  t.ok(await vis(p, '#video-download-tip') === 'visible', `${kind}: keyboard focus shows the explanation too`);
  await p.keyboard.press('Escape'); await wait(200);
  t.ok(await vis(p, '#video-download-tip') === 'hidden', `${kind}: and Escape hides it`);
  await p.mouse.move(5, 400); await p.evaluate(() => document.activeElement && document.activeElement.blur()); await wait(300);
  await pdf.hover(); await wait(300);
  t.ok(await vis(p, '#pdf-download-tip') === 'visible' && await vis(p, '#video-download-tip') === 'hidden', `${kind}: the PDF link still shows its own explanation, not the video's`);
  await p.mouse.move(5, 400); await wait(200);
  await search.click(); await wait(500);
  t.ok(await p.locator('dialog[open]').count() === 1, `${kind}: the search box itself still opens`);
  await p.keyboard.press('Escape'); await wait(300);

  // the download is the real file
  const [dl] = await Promise.all([p.waitForEvent('download'), link.click()]);
  const saved = path.join(os.tmpdir(), `vb-help-video-${process.pid}-${kind}.mp4`);
  await dl.saveAs(saved);
  const got = fs.readFileSync(saved); fs.rmSync(saved, { force: true });
  t.ok(dl.suggestedFilename() === NAME && got.equals(fs.readFileSync(SOURCE)) && got.subarray(4, 8).toString() === 'ftyp', `${kind}: pressing it downloads ${NAME}, the same file as the one recorded (${(got.length / 1048576).toFixed(1)} MiB)`);
  t.ok(p.errs.length === 0, `${kind}: no page errors ${p.errs.join(' | ')}`);
  await p.ctx.close();

  // ---------- every page of the Help has it
  p = await open('/help/admin-settings/');
  t.ok(await p.locator('.video-download').count() === 1 && await p.locator('.video-download').isVisible(), `${kind}: another Help page has it too`);
  await p.ctx.close();

  // ---------- a phone, light and dark
  for (const scheme of ['light', 'dark']) {
    p = await open('/help/booking-a-visit/', { width: 430, height: 900, scheme });
    const b = await p.locator('.video-download').boundingBox(), pp = await p.locator('.pdf-download').boundingBox(), sbp = await p.locator('button[data-open-modal]').boundingBox();
    t.ok(b && b.x >= pp.x + pp.width - 1 && b.x + b.width <= 430 && b.width >= 44 && b.height >= 44 && pp.x >= sbp.x + sbp.width - 1, `${kind} phone (${scheme}): it is beside the PDF link, inside the window and a big enough target (${Math.round(b.x)}, ${Math.round(b.width)} x ${Math.round(b.height)}), and the search button is still on the left`);
    const icon = await p.locator('.video-download svg').isVisible(), said = (await p.locator('.video-download').innerText()).trim();
    t.ok(icon && said === '' && await p.locator('.video-download').getAttribute('aria-label') === 'Download the video tour', `${kind} phone (${scheme}): on a phone it shows just its picture, and still has its name for a screen reader`);
    t.ok(/PDF/.test(await p.locator('.pdf-download').innerText()), `${kind} phone (${scheme}): the PDF link keeps its word`);
    const before = sbp.width;
    await p.evaluate(() => document.querySelector('.video-wrap').remove()); await wait(200);
    t.ok(Math.abs((await p.locator('button[data-open-modal]').boundingBox()).width - before) < 1, `${kind} phone (${scheme}): the search button is no narrower than it was without the video link (${Math.round(before)} px)`);
    await p.reload(); await p.waitForSelector('.video-download');
    const colours = await p.$eval('.video-download', e => { const s = getComputedStyle(e); return [s.color, s.backgroundColor]; });
    t.ok(colours[0] !== colours[1], `${kind} phone (${scheme}): its text is not the colour of its background (${colours[0]} on ${colours[1]})`);
    await p.locator('.video-download').focus(); await wait(300);
    const tp = await p.locator('#video-download-tip').boundingBox();
    t.ok(tp.x >= 0 && tp.x + tp.width <= 430 && await vis(p, '#video-download-tip') === 'visible', `${kind} phone (${scheme}): focus shows the explanation, inside the window (${Math.round(tp.x)} to ${Math.round(tp.x + tp.width)})`);
    t.ok(p.errs.length === 0, `${kind} phone (${scheme}): no page errors ${p.errs.join(' | ')}`);
    await p.ctx.close();
  }

  // ---------- smaller phones: the video link must not squeeze the Help's title (it was cut to "Visit booker H" before the links were made smaller there)
  for (const width of [390, 375, 360]) {
    p = await open('/help/booking-a-visit/', { width, height: 800 });
    const room = await p.$eval('.site-title', e => { const r = document.createRange(); r.selectNodeContents(e); return [e.getBoundingClientRect().width, r.getBoundingClientRect().width]; });
    t.ok(room[0] >= room[1] - 4, `${kind} phone (${width} px): the whole title "Visit booker Help" still fits (${Math.round(room[0])} px of ${Math.round(room[1])})`);
    const b = await p.locator('.video-download').boundingBox(), pp = await p.locator('.pdf-download').boundingBox();
    t.ok(b.x + b.width <= width && b.x >= pp.x + pp.width - 1 && b.width >= (width <= 384 ? 36 : 44) && b.height >= 44, `${kind} phone (${width} px): the video link is inside the window, beside the PDF link, and a big enough target (${Math.round(b.width)} x ${Math.round(b.height)})`);
    await p.ctx.close();
  }
}

(async () => {
  const t = suite('Help video link');
  const S = await startApp();
  const browsers = [];
  try {
    if (!fs.existsSync(SOURCE)) { t.ok(false, `${SOURCE} is missing: record it first (node tests/videos/walkthrough.js)`); throw new Error('no video'); }
    if (!fs.existsSync(BUILT)) { t.ok(false, `${BUILT} is missing: build the Help first (cd help && npm run build)`); throw new Error('no video'); }
    const buf = fs.readFileSync(SOURCE);

    // ---------- the file as the server gives it
    const r = await fetch(S.base + '/help/' + NAME, { redirect: 'manual', headers: { 'accept-encoding': 'gzip, br' } });
    const body = Buffer.from(await r.arrayBuffer());
    t.ok(r.status === 200 && r.headers.get('content-type') === 'video/mp4' && body.equals(buf), `/help/${NAME} is served as video, byte for byte (${(body.length / 1048576).toFixed(1)} MiB)`);
    t.ok(r.headers.get('content-length') === String(buf.length) && !r.headers.get('content-encoding'), 'with its length, and not compressed a second time');
    const etag = r.headers.get('etag');
    t.ok(!!etag && /no-cache/.test(r.headers.get('cache-control') || ''), 'it is checked again each time but costs nothing when unchanged');
    t.ok((await fetch(S.base + '/help/' + NAME, { headers: { 'if-none-match': etag } })).status === 304, 'asking again with the ETag gets a 304');
    t.ok((await fetch(S.base + '/' + NAME)).status !== 200, 'it is only under /help/');
    t.ok(buf.subarray(4, 8).toString() === 'ftyp', 'it is a real MP4 file (it starts with the MP4 marker)');

    // ---------- the copy step: copies when there is a video, says so and copies nothing when there is not
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-tour-video-'));
    try {
      const small = path.join(tmp, 'in.mp4'); fs.writeFileSync(small, 'not a real video');
      const copy = (source, dir) => spawnSync('node', ['--input-type=module', '-e', `import tv from './help/scripts/tour-video.mjs'; const say = []; tv().hooks['astro:build:done']({ dir: new URL('file://${dir}/'), logger: { info: m => say.push(m) } }); console.log(say.join('|'));`],
        { cwd: ROOT, env: { ...process.env, TOUR_VIDEO: source }, encoding: 'utf8' });
      const out1 = path.join(tmp, 'a'), out2 = path.join(tmp, 'b'); fs.mkdirSync(out1); fs.mkdirSync(out2);
      const a = copy(small, out1), b = copy(path.join(tmp, 'missing.mp4'), out2);
      t.ok(a.status === 0 && fs.readFileSync(path.join(out1, NAME), 'utf8') === 'not a real video', `the Help build copies the video into the built site (${(a.stdout + a.stderr).trim()})`);
      t.ok(b.status === 0 && !fs.existsSync(path.join(out2, NAME)) && /no visit-booker-tour\.mp4/.test(b.stdout), `with no video recorded it copies nothing and says so, and does not fail (${(b.stdout + b.stderr).trim().slice(0, 90)})`);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

    // ---------- the link
    const chrome = await launch('chrome'); browsers.push(chrome);
    await run(t, S, chrome, 'Chrome');
    try { const wk = await launch('webkit'); browsers.push(wk); await run(t, S, wk, 'WebKit'); }
    catch (e) { t.ok(false, 'WebKit run failed: ' + e.message + ' (install it with: npx playwright-core install webkit)'); }
  } catch (e) { if (e.message !== 'no video') { console.error(e); t.ok(false, 'unexpected error: ' + e.message); } }
  finally { for (const b of browsers) await b.close().catch(() => {}); await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
