'use strict';
// The "stage" for the walkthrough video (see walkthrough.js and tests/videos/README.md).
//
// One 1920 x 1080 page that holds up to three devices as frames: an admin's laptop, a visitor's laptop and a visitor's phone. Each is an
// <iframe> onto its own host name (owner.demo.test, visitor.demo.test, phone.demo.test), all pointing at the same throwaway app, so each
// has its own cookies and can be a different person. The page also draws what a recording needs and the app does not have: a visible mouse
// pointer, a click ripple, captions, labels saying who is on which device, and title cards. Everything is on ONE page, so one recording
// holds the whole timeline and nothing has to be lined up afterwards.
//
// The app refuses to be put in a frame (X-Frame-Options and frame-ancestors). That is left alone in the app: only this browser, only for
// the pages it loads, has those two headers taken off on the way in (see allowFraming).

const HOSTS = { stage: 'tour.demo.test', owner: 'owner.demo.test', visitor: 'visitor.demo.test', phone: 'phone.demo.test' };
const W = 1920, H = 1080;
const PACE = Number(process.env.PACE || 1);   // 1 for the real recording; lower (not under 0.5) to rehearse faster
const wait = ms => new Promise(r => setTimeout(r, ms * PACE));

// Chrome's start-up options for the recording browser: the .demo.test names all point at this machine, and the pages on them count as
// secure (otherwise Chrome refuses a page on a made-up name to talk to a server on this machine).
const launchArgs = port => [
  '--host-resolver-rules=MAP *.demo.test 127.0.0.1',
  '--unsafely-treat-insecure-origin-as-secure=' + Object.values(HOSTS).map(h => `http://${h}:${port}`).join(','),
  '--hide-scrollbars',
];

const CSS = `
*{box-sizing:border-box}
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:#0b1220;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#fff}
#bg{position:absolute;inset:0;background:radial-gradient(1200px 700px at 20% 0%,#1d3a63 0%,rgba(29,58,99,0) 60%),radial-gradient(1000px 700px at 100% 100%,#3b2a63 0%,rgba(59,42,99,0) 60%),#0b1220}
#top{position:absolute;left:48px;right:48px;top:22px;height:44px;display:flex;align-items:center;justify-content:space-between;font-size:22px;letter-spacing:.2px;color:#cbd5e1}
#top b{color:#fff;font-weight:700}
#chapter{font-weight:600;color:#e2e8f0}
.dev{position:absolute;left:0;top:0;transform-origin:0 0;opacity:1;transition:opacity .35s}
.dev.off{opacity:0;pointer-events:none;visibility:hidden}
.dev .tag{position:absolute;left:0;top:-40px;height:32px;padding:0 16px;border-radius:16px;font-size:18px;font-weight:700;line-height:32px;white-space:nowrap}
.tag.admin{background:#f59e0b;color:#1b1203}
.tag.visitor{background:#14b8a6;color:#03211e}
.laptop .lid{background:#e5e7eb;border-radius:14px 14px 0 0;padding:0;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.55)}
.laptop .bar{height:44px;background:#dfe3ea;display:flex;align-items:center;gap:8px;padding:0 16px}
.laptop .bar i{width:12px;height:12px;border-radius:50%;display:block}
.laptop .url{margin-left:14px;flex:1;height:28px;border-radius:14px;background:#fff;color:#334155;font-size:15px;line-height:28px;padding:0 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.laptop .base{height:16px;background:linear-gradient(#cfd4dc,#aab1bd);border-radius:0 0 18px 18px;margin:0 -28px}
.phone .shell{background:#111827;border-radius:46px;padding:14px;box-shadow:0 24px 60px rgba(0,0,0,.55),inset 0 0 0 3px #374151}
.phone .glass{border-radius:34px;overflow:hidden;background:#fff}
iframe{display:block;border:0;background:#fff}
#caption{position:absolute;left:0;right:0;bottom:0;height:150px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:0 120px;text-align:center;background:linear-gradient(rgba(11,18,32,0),rgba(11,18,32,.92) 38%);opacity:0;transition:opacity .3s}
#caption.on{opacity:1}
#caption .t{font-size:40px;font-weight:700;line-height:1.2;text-shadow:0 2px 12px rgba(0,0,0,.6)}
#caption .s{font-size:25px;color:#cbd5e1;line-height:1.3}
#card{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;background:radial-gradient(1200px 800px at 30% 20%,#1e3a8a 0%,#0b1220 70%);opacity:0;visibility:hidden;transition:opacity .5s,visibility .5s;text-align:center;padding:0 200px}
#card.on{opacity:1;visibility:visible}
#card .k{font-size:26px;letter-spacing:4px;text-transform:uppercase;color:#93c5fd;font-weight:700}
#card .h{font-size:78px;font-weight:800;line-height:1.1}
#card .p{font-size:34px;color:#cbd5e1;line-height:1.4;max-width:1300px}
#card ul{list-style:none;margin:6px 0 0;padding:0;font-size:34px;line-height:1.7;text-align:left}
#card li::before{content:"";display:inline-block;width:14px;height:14px;border-radius:50%;background:#38bdf8;margin-right:20px}
#card .who{display:flex;gap:28px;margin-top:10px}
#card .who div{border-radius:20px;padding:22px 30px;font-size:30px;line-height:1.5;text-align:left;min-width:520px}
#card .who .a{background:rgba(245,158,11,.16);border:2px solid #f59e0b}
#card .who .v{background:rgba(20,184,166,.16);border:2px solid #14b8a6}
#card .who b{display:block;font-size:34px;margin-bottom:6px}
#mail{position:absolute;right:70px;top:110px;width:560px;background:#fff;color:#0f172a;border-radius:18px;padding:22px 26px;box-shadow:0 20px 60px rgba(0,0,0,.6);transform:translateY(-30px);opacity:0;visibility:hidden;transition:all .45s}
#mail.on{transform:none;opacity:1;visibility:visible}
#mail .f{font-size:16px;color:#64748b}#mail .s{font-size:24px;font-weight:700;margin:6px 0 8px}#mail .b{font-size:18px;color:#334155;line-height:1.4}
#mail .go{display:inline-block;margin-top:12px;background:#2563eb;color:#fff;border-radius:10px;padding:10px 20px;font-size:18px;font-weight:600}
#cursor{position:absolute;left:0;top:0;width:34px;height:34px;pointer-events:none;z-index:50;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55));transition:none}
#ripple{position:absolute;left:0;top:0;width:60px;height:60px;margin:-30px 0 0 -30px;border-radius:50%;border:5px solid rgba(250,204,21,.95);pointer-events:none;z-index:49;opacity:0}
#ripple.go{animation:rp .55s ease-out}
@keyframes rp{0%{opacity:1;transform:scale(.25)}100%{opacity:0;transform:scale(1.25)}}
`;

const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Visit booker tour</title><style>${CSS}</style></head><body>
<div id="bg"></div>
<div id="top"><div><b>Visit booker</b> &nbsp;·&nbsp; a quick tour</div><div id="chapter"></div></div>
<div class="dev laptop off" id="owner"><div class="tag admin">Admin on a laptop</div><div class="lid"><div class="bar"><i style="background:#ef4444"></i><i style="background:#f59e0b"></i><i style="background:#22c55e"></i><div class="url"></div></div><iframe name="owner" allow="camera"></iframe></div><div class="base"></div></div>
<div class="dev laptop off" id="visitor"><div class="tag visitor">Visitor on a laptop</div><div class="lid"><div class="bar"><i style="background:#ef4444"></i><i style="background:#f59e0b"></i><i style="background:#22c55e"></i><div class="url"></div></div><iframe name="visitor" allow="camera"></iframe></div><div class="base"></div></div>
<div class="dev phone off" id="phone"><div class="tag visitor">Visitor on a phone</div><div class="shell"><div class="glass"><iframe name="phone" allow="camera"></iframe></div></div></div>
<div id="mail"><div class="f"></div><div class="s"></div><div class="b"></div><div class="go"></div></div>
<div id="caption"><div class="t"></div><div class="s"></div></div>
<div id="card"></div>
<div id="ripple"></div>
<svg id="cursor" viewBox="0 0 24 24"><path d="M3 2l7.5 19 2.6-8 8-2.6z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>
</body></html>`;

// Where each device sits (stage pixels) and how big it is drawn. `css` is the frame's own width and height as the app sees them, so the app
// lays itself out for that size; `s` is how much it is enlarged or reduced on the stage.
const DEVICES = {
  owner:   { kind: 'laptop', tag: 'admin',   css: [1280, 720], url: '' },
  visitor: { kind: 'laptop', tag: 'visitor', css: [1280, 720], url: '' },
  phone:   { kind: 'phone',  tag: 'visitor', css: [390, 760],  url: '' },
};
// Each layout lists the devices on show: [name, x, y, scale]. The laptop's lid is 44px of browser bar above the page, and its base is 16px below.
const LAYOUTS = {
  solo:        [["owner", 294, 112, 1.04]],
  soloVisitor: [["visitor", 294, 112, 1.04]],
  visitorPhone: [['visitor', 56, 150, 1.0], ['phone', 1400, 120, 1.0]],
  adminPhone:  [['owner', 56, 150, 1.0], ['phone', 1400, 120, 1.0]],
  twoLaptops:  [['owner', 40, 190, 0.9], ['visitor', 980, 190, 0.9]],
  phoneSolo:   [['phone', 740, 112, 1.05]],
};
// the two laptops side by side are drawn 1000 wide (still wide enough for the app's desktop layout, which starts at 900)
const TWO_UP_CSS = [1000, 640];

async function allowFraming(ctx) {
  await ctx.route(u => HOSTS && /\.demo\.test$/.test(new URL(u).hostname) && new URL(u).hostname !== HOSTS.stage, async route => {
    const req = route.request();
    if (req.resourceType() !== 'document') return route.fallback();
    // the fetch is made by Node, which does not know the .demo.test names (the browser is told to map them), so it goes to 127.0.0.1 directly
    const u = new URL(req.url());
    const res = await route.fetch({ url: `http://127.0.0.1:${u.port}${u.pathname}${u.search}`, headers: { ...req.headers(), host: u.host } });
    const headers = { ...res.headers() };
    delete headers['x-frame-options'];
    if (headers['content-security-policy']) headers['content-security-policy'] = headers['content-security-policy'].replace(/frame-ancestors[^;]*/, 'frame-ancestors *');
    await route.fulfill({ response: res, headers });
  });
}

// Opens the stage in a recording browser context. `base` is the app's address (http://127.0.0.1:PORT), `port` its port.
async function openStage(browser, { port, recordDir, extraInit }) {
  const ctx = await browser.newContext({
    viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: 'light', serviceWorkers: 'block', permissions: ['camera'],
    ...(recordDir ? { recordVideo: { dir: recordDir, size: { width: W, height: H } } } : {}),
  });
  await ctx.addInitScript(() => {   // the app's speech engine can freeze a page; the page works without it
    window.__said = [];
    Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, pending: false, paused: false, speak(u) { window.__said.push(u.text); setTimeout(() => { u.onstart && u.onstart({}); setTimeout(() => u.onend && u.onend({}), 80); }, 10); }, cancel() {}, resume() {}, getVoices() { return []; }, addEventListener() {} }, configurable: true });
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  });
  if (extraInit) await ctx.addInitScript(extraInit);
  await allowFraming(ctx);
  const origin = host => `http://${host}:${port}`;
  await ctx.route(origin(HOSTS.stage) + '/', r => r.fulfill({ contentType: 'text/html', body: HTML }));
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', e => page.errs.push(e.message));
  await page.goto(origin(HOSTS.stage) + '/');
  const stage = new Stage(ctx, page, port, origin);
  await stage.ready();
  return stage;
}

class Stage {
  constructor(ctx, page, port, origin) {
    Object.assign(this, { ctx, page, port, origin, pos: { x: 960, y: 540 }, layout: null });
  }
  async ready() {
    await this.page.evaluate(() => { document.getElementById('cursor').style.transform = 'translate(960px,540px)'; });
    this.timer = setInterval(() => this.syncAll().catch(() => {}), 400);   // keeps the address bars up to date as the app moves around
  }

  // ---- frames -------------------------------------------------------------------------------------------------------------------
  frame(name) { return this.page.frameLocator(`iframe[name=${name}]`); }
  // The page inside a frame, for things only Playwright's Frame object can do (waiting for a load, reading the address).
  inner(name) { return this.page.frame({ name }); }
  // Opens an address in a device. `path` is on the app, for example '/b/abc/'.
  async open(name, path) {
    const host = HOSTS[name];
    await this.page.evaluate(([n, src, kind]) => { document.querySelector(`iframe[name=${n}]`).src = src; }, [name, `${this.origin(host)}${path}`, DEVICES[name].kind]);
    await this.inner(name).waitForURL(u => u.href.startsWith(this.origin(host)), { timeout: 15000 });
    await this.inner(name).waitForLoadState("load").catch(() => {});
    await this.syncUrl(name);
    await wait(500);
  }
  // Shows the frame's current address in the laptop's address bar (the app moves around with pushState, so this is read now and again).
  async syncUrl(name) {
    const f = this.inner(name); if (!f || DEVICES[name].kind !== 'laptop') return;
    if (f.url() === 'about:blank') { await this.page.evaluate(n => { document.querySelector(`#${n} .url`).textContent = ''; }, name); return; }
    const u = new URL(f.url()), shown = (u.pathname + u.search).replace(/^\/$/, '') || '';
    await this.page.evaluate(([n, t]) => { document.querySelector(`#${n} .url`).textContent = t; }, [name, 'https://visits.example.org' + (shown ? shown : '/')]);
  }

  // ---- layout and labels -----------------------------------------------------------------------------------------------------
  async show(layoutName, { chapter } = {}) {
    const spec = LAYOUTS[layoutName]; if (!spec) throw new Error('no layout ' + layoutName);
    const twoUp = layoutName === 'twoLaptops';
    await this.page.evaluate(([spec, devices, twoUp, twoCss, chapter]) => {
      const on = new Set(spec.map(s => s[0]));
      for (const n of Object.keys(devices)) {
        const el = document.getElementById(n), fr = el.querySelector('iframe'), d = devices[n];
        const [w, h] = d.kind === 'laptop' && twoUp ? twoCss : d.css;
        fr.style.width = w + 'px'; fr.style.height = h + 'px';
        const lid = el.querySelector('.lid'); if (lid) lid.style.width = w + 'px';
        const base = el.querySelector('.base'); if (base) base.style.width = (w + 56) + 'px';
        if (base) base.style.marginLeft = '-28px';
        el.classList.toggle('off', !on.has(n));
        const s = spec.find(x => x[0] === n);
        if (s) el.style.transform = `translate(${s[1]}px,${s[2]}px) scale(${s[3]})`;
      }
      if (chapter !== undefined) document.getElementById('chapter').textContent = chapter;
    }, [spec, DEVICES, twoUp, TWO_UP_CSS, chapter === undefined ? undefined : chapter]);
    this.layout = layoutName;
    await wait(450);
  }
  async chapter(text) { await this.page.evaluate(t => { document.getElementById('chapter').textContent = t; }, text); }

  // ---- words on the screen -----------------------------------------------------------------------------------------------------
  // A caption along the bottom. `title` is the sentence; `sub` an optional smaller line. With nothing, the caption is taken away.
  async say(title, sub = '') {
    await this.page.evaluate(([t, s]) => {
      const c = document.getElementById('caption');
      c.querySelector('.t').textContent = t || ''; c.querySelector('.s').textContent = s || '';
      c.classList.toggle('on', !!t);
    }, [title, sub]);
  }
  // Time to read a caption: a base plus a little for each character.
  readTime(...texts) { return Math.min(7500, 1500 + texts.join(' ').length * 42); }
  // Says it, then waits long enough to read it.
  async tell(title, sub = '', extra = 0) { await this.say(title, sub); await wait(this.readTime(title, sub) + extra); }
  // A full-screen title card. html is built here from plain pieces, escaped.
  async card({ kicker = '', title = '', text = '', bullets = [], who = null, ms = 4000, keep = false }) {
    await this.page.evaluate(([k, t, p, b, who]) => {
      const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      const el = document.getElementById('card');
      el.innerHTML = (k ? `<div class="k">${esc(k)}</div>` : '') + `<div class="h">${esc(t)}</div>` + (p ? `<div class="p">${esc(p)}</div>` : '')
        + (b.length ? `<ul>${b.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '')
        + (who ? `<div class="who"><div class="a"><b>${esc(who.admin.title)}</b>${who.admin.lines.map(esc).join('<br>')}</div><div class="v"><b>${esc(who.visitor.title)}</b>${who.visitor.lines.map(esc).join('<br>')}</div></div>` : '');
      el.classList.add('on');
      document.getElementById('cursor').style.opacity = '0';
    }, [kicker, title, text, bullets, who]);
    await wait(ms);
    if (keep) return;   // the closing card stays up to the end
    await this.page.evaluate(() => { document.getElementById('card').classList.remove('on'); document.getElementById('cursor').style.opacity = '1'; });
    await wait(600);
  }
  // A small "email arrived" window at the top right (the emails here are made up; nothing is sent).
  async mail({ from, subject, body, button }) {
    await this.page.evaluate(([f, s, b, g]) => {
      const m = document.getElementById('mail');
      m.querySelector('.f').textContent = f; m.querySelector('.s').textContent = s; m.querySelector('.b').textContent = b; m.querySelector('.go').textContent = g;
      m.classList.add('on');
    }, [from, subject, body, button]);
  }
  async hideMail() { await this.page.evaluate(() => document.getElementById('mail').classList.remove('on')); await wait(500); }

  // ---- hands -----------------------------------------------------------------------------------------------------------------------
  async #cursorTo(x, y) { this.pos = { x, y }; await this.page.evaluate(([x, y]) => { document.getElementById('cursor').style.transform = `translate(${x}px,${y}px)`; }, [x, y]); }
  // Glides the pointer to a point on the stage, the way a hand would (a little curve, slowing at the end).
  async glide(x, y, ms = 650) {
    const from = this.pos, n = Math.max(8, Math.round(ms / 22)), dx = x - from.x, dy = y - from.y, bow = Math.min(60, Math.hypot(dx, dy) / 8);
    for (let i = 1; i <= n; i++) {
      const t = i / n, e = 1 - Math.pow(1 - t, 3), cx = from.x + dx * e, cy = from.y + dy * e - Math.sin(Math.PI * e) * bow;
      await this.page.mouse.move(cx, cy); await this.#cursorTo(cx, cy); await wait(ms / n);
    }
  }
  async ripple() { await this.page.evaluate(([x, y]) => { const r = document.getElementById('ripple'); r.style.left = x + 'px'; r.style.top = y + 'px'; r.classList.remove('go'); void r.offsetWidth; r.classList.add('go'); }, [this.pos.x, this.pos.y]); }

  // Moves to an element, with a ripple, and clicks it. `loc` is a Playwright locator (in a frame or on the stage).
  async syncAll() { for (const n of ["owner", "visitor"]) if (this.layout && LAYOUTS[this.layout].some(s => s[0] === n)) await this.syncUrl(n).catch(() => {}); }
  async click(loc, { pause = 700, ms = 650, at = [0.5, 0.5] } = {}) {
    const el = loc.first();
    await el.waitFor({ state: 'visible', timeout: 15000 });
    await el.scrollIntoViewIfNeeded().catch(() => {});
    await wait(120);
    let box = await el.boundingBox(); if (!box) throw new Error('no box for ' + loc);
    await this.glide(box.x + box.width * at[0], box.y + box.height * at[1], ms);
    await this.ripple();
    await el.click({ timeout: 8000, position: { x: box.width * at[0], y: box.height * at[1] } });
    await wait(pause);
    await this.syncAll();
  }
  // Clicks into a box and types, a letter at a time.
  async type(loc, text, { delay = 65, pause = 500 } = {}) {
    await this.click(loc, { pause: 150 });
    await this.page.keyboard.type(text, { delay: delay * PACE });
    await wait(pause);
  }
  // Points at something without pressing it (to draw the eye).
  async point(loc, ms = 800, hold = 900) {
    const el = loc.first(); await el.waitFor({ state: 'visible', timeout: 15000 });
    await el.scrollIntoViewIfNeeded().catch(() => {});
    const box = await el.boundingBox(); await this.glide(box.x + Math.min(box.width * 0.5, 160), box.y + box.height / 2, ms); await wait(hold);
  }
  async press(key, pause = 500) { await this.page.keyboard.press(key); await wait(pause); }
  async scroll(loc, dy, ms = 700) {   // scrolls a frame's page by turning the wheel over it, so it looks like a hand did it
    const box = await loc.first().boundingBox();
    await this.glide(box.x + box.width / 2, box.y + box.height / 2, 400);
    const steps = 14; for (let i = 0; i < steps; i++) { await this.page.mouse.wheel(0, dy / steps); await wait(ms / steps); }
    await wait(300);
  }

  // ---- the recording -----------------------------------------------------------------------------------------------------------
  // Playwright's own recorder squeezes the picture hard (small writing goes soft), so the frames are taken straight from the browser as
  // high-quality JPEGs and fed to ffmpeg, which writes an H.264 file at a steady 30 pictures a second. A frame is only sent when
  // something changes on the page, so each one is held for as long as it was on screen.
  async startCapture(mp4, { fps = 30, crf = 19 } = {}) {
    const { spawn } = require('child_process');
    this.ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      '-vf', 'fade=t=in:st=0:d=0.6', '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { stdio: ['pipe', 'inherit', 'inherit'] });
    this.ffDone = new Promise(r => this.ff.on('close', code => r(code)));
    this.ff.stdin.on('error', () => {});
    const cap = this.cap = { fps, last: null, ts0: null, written: 0, chain: Promise.resolve() };
    const put = buf => new Promise(r => this.ff.stdin.write(buf, () => r()));
    this.cdp = await this.ctx.newCDPSession(this.page);
    this.cdp.on('Page.screencastFrame', ev => {
      this.cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
      const ts = ev.metadata.timestamp, buf = Buffer.from(ev.data, 'base64');
      cap.chain = cap.chain.then(async () => {
        if (cap.ts0 === null) cap.ts0 = ts;
        const target = Math.round((ts - cap.ts0) * fps);   // the picture number this new frame starts at
        while (cap.last && cap.written < target) { await put(cap.last); cap.written++; }
        cap.last = buf;
      });
    });
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  }
  async stopCapture(tailMs = 600) {
    if (!this.cap) return 0;
    await wait(tailMs / PACE);
    await this.cdp.send('Page.stopScreencast').catch(() => {});
    await this.cap.chain;
    const cap = this.cap;
    for (let i = 0; cap.last && i < Math.round(cap.fps * tailMs / 1000); i++) { this.ff.stdin.write(cap.last); }
    this.ff.stdin.end();
    return this.ffDone;
  }

  async close() { clearInterval(this.timer); await this.ctx.close(); }
}

module.exports = { launchArgs, openStage, Stage, HOSTS, W, H, wait };
