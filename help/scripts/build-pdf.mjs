// build-pdf.mjs: renders the whole built Help site into one PDF.
//
// This is the same method as the OKR Manager help site (vonage-okr-manager,
// src/help/scripts/build-pdf.mjs): headless Chrome, driven by Puppeteer.
//
// WHY THIS FILE EXISTS
// People want a single, offline, printable copy of the Help. The site is split
// across many pages, so this script stitches them together in sidebar order and
// prints the result with headless Chrome. The PDF is written into the built
// site (dist/visit-booker-help.pdf), so server.js serves it with the rest of
// /help/, and the search box links to it (see src/components/SearchWithPdf.astro).
//
// HOW IT WORKS
//   1. Serve the already-built site (dist/) from a throwaway local HTTP server
//      under the same /help base path the real site uses, so every absolute
//      asset URL in the built HTML resolves.
//   2. Open a docs page in headless Chrome and read the sidebar to get the page
//      list and its group order. The sidebar is the single source of truth for
//      ordering, so a page added to astro.config.mjs appears in the PDF with no
//      change here.
//   3. In the browser, fetch every page, lift out its .sl-markdown-content, and
//      assemble one document: cover, contents list, then each sidebar group as
//      a "part" containing its pages. Element ids are namespaced per page and
//      internal links are rewritten to point at them, so cross-references work
//      as in-PDF links. Heading levels are shifted down so parts are h1 and
//      pages are h2, which becomes the PDF outline (bookmarks).
//   4. Print to PDF with page numbers in the footer.
//
// WHY RE-USE THE SITE'S OWN CSS
// Starlight's stylesheet already styles asides, steps, tables and screenshots.
// Re-using it (in its light form) keeps the PDF looking like the site; only
// layout concerns (page breaks, cover, contents) are added here.
//
// USAGE
//   node scripts/build-pdf.mjs [site-dir] [output-file]
// Defaults: site-dir = dist, output-file = <site-dir>/visit-booker-help.pdf
// Exit code is 0 on success and 1 on any failure. Run after `astro build`
// (`npm run build` does both).
//
// CHROME
// Puppeteer downloads its own Chrome when `npm install` runs. To use another
// one (the Docker build does), set PUPPETEER_EXECUTABLE_PATH. When running as
// root (a container), or when CI is set, Chrome is started without its sandbox,
// which cannot start as root.

import {createServer} from 'node:http'
import {existsSync, readFileSync, renameSync, statSync, writeFileSync} from 'node:fs'
import {dirname, extname, join, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'

import puppeteer from 'puppeteer'

import {PDF_FILENAME, PDF_TITLE} from '../pdf.config.mjs'

// -- Configuration --

/** BASE must match the `base` option in astro.config.mjs. */
const BASE = '/help'

/**
 * SIDEBAR_PAGE is the page the sidebar is read from. Any page that shows the
 * sidebar will do; the Welcome page is one.
 */
const SIDEBAR_PAGE = `${BASE}/`

/**
 * IMAGE_MAX_HEIGHT_PX caps how tall a screenshot is printed. A phone screenshot
 * is about 700 px tall, which is most of a page; scaled down, two lines of text
 * and a picture fit together and fewer pages are left part empty.
 */
const IMAGE_MAX_HEIGHT_PX = 520

/** JPEG_QUALITY is the quality (0 to 1) the screenshots are re-encoded at; see assemble(). */
const JPEG_QUALITY = 0.9

const here = dirname(fileURLToPath(import.meta.url))
const siteDir = resolve(process.argv[2] ?? join(here, '..', 'dist'))
const outFile = resolve(process.argv[3] ?? join(siteDir, PDF_FILENAME))

/** MIME maps the file extensions the built site contains to content types. */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

// -- Print stylesheet --

/**
 * PRINT_CSS adds only what the site's own stylesheet does not provide: page
 * breaks, the cover page, the contents list and sizing tweaks so wide content
 * wraps instead of being clipped by the page edge.
 */
const PRINT_CSS = `
  html { font-size: 87.5%; }
  html, body { background: #fff !important; color: #17181c; }
  body { margin: 0; }
  #pdf-root { max-width: none; }

  /* Cover */
  .pdf-cover { break-after: page; display: flex; flex-direction: column;
    align-items: flex-start; justify-content: center; min-height: 230mm; }
  .pdf-cover img { width: 90px; height: auto; margin-bottom: 2rem; }
  .pdf-cover .pdf-cover-title { font-size: 2.6rem; font-weight: 700; line-height: 1.1; margin: 0; }
  .pdf-cover .pdf-cover-sub { font-size: 1.2rem; margin: 0.75rem 0 0; color: #555962; }
  .pdf-cover .pdf-cover-date { margin-top: 3rem; color: #555962; }

  /* Contents */
  .pdf-toc { break-after: page; }
  .pdf-toc h1 { font-size: 1.8rem; margin: 0 0 1rem; }
  .pdf-toc ol, .pdf-toc ul { list-style: none; margin: 0; padding: 0; }
  .pdf-toc > ol > li { margin-top: 0.9rem; font-weight: 700; }
  .pdf-toc ul { margin: 0.2rem 0 0 1rem; font-weight: 400; }
  .pdf-toc li li { margin-top: 0.1rem; }
  .pdf-toc a { color: inherit; text-decoration: none; }

  /* Parts (sidebar groups) and pages */
  .pdf-part { break-before: page; }
  .pdf-part > h1 { font-size: 2rem; margin: 0 0 1.25rem; padding-bottom: 0.4rem;
    border-bottom: 3px solid var(--sl-color-accent, #2a78d6); }
  .pdf-page { break-before: page; }
  .pdf-part > .pdf-page:first-of-type { break-before: auto; }
  .pdf-page > h2 { font-size: 1.6rem; margin: 0 0 1rem; }

  /* Flow */
  h1, h2, h3, h4, h5, h6 { break-after: avoid; }
  img, figure, table, pre, blockquote, .starlight-aside { break-inside: avoid; }
  img { max-width: 100%; height: auto; }
  /* A shadow that is split across two pages leaves a stray line at the foot of the first. */
  img, figure { box-shadow: none !important; }
  /* Starlight makes tables display:block so they scroll on screen; a PDF cannot
     scroll, and a block table is sized to its content and squeezes columns. */
  table { display: table !important; width: 100%; table-layout: auto; font-size: 0.9em; }
  th, td { overflow-wrap: break-word; }
  pre, pre code { white-space: pre-wrap !important; word-break: break-word; }
`

// -- Static file server --

/**
 * serveSite starts a loopback HTTP server that serves siteDir under BASE and
 * resolves with the server and its origin. Directory URLs map to index.html,
 * mirroring how server.js and Starlight's output behave.
 */
function serveSite() {
  const root = resolve(siteDir)
  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (urlPath !== BASE && !urlPath.startsWith(BASE + '/')) {
      res.writeHead(404).end('not found')
      return
    }
    let file = resolve(root, '.' + urlPath.slice(BASE.length))
    // Refuse anything that escapes the site directory.
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403).end('forbidden')
      return
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!existsSync(file)) {
      res.writeHead(404).end('not found')
      return
    }
    res.writeHead(200, {'Content-Type': MIME[extname(file)] ?? 'application/octet-stream'})
    res.end(readFileSync(file))
  })
  return new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => ok({server, origin: `http://127.0.0.1:${server.address().port}`}))
  })
}

// -- In-browser assembly --

/**
 * assemble runs inside the page (serialised by Puppeteer, so it must not
 * reference anything from the surrounding module). It reads the sidebar from
 * the loaded docs page, fetches every listed page and replaces the document
 * body with the combined PDF layout. It returns diagnostics for the caller.
 */
async function assemble({base, title, generated, css, maxImageHeight, jpegQuality}) {
  // -- Page list from the sidebar --
  const normPath = (p) => (p.endsWith('/') ? p : p + '/')
  const slugOf = (pathname) =>
    normPath(pathname).slice(base.length).replace(/^\/|\/$/g, '').replace(/\//g, '-') || 'home'

  const groups = []
  for (const li of document.querySelectorAll('#starlight__sidebar ul.top-level > li')) {
    const label = li.querySelector('summary .large')?.textContent.trim() ?? ''
    const links = [...li.querySelectorAll('a[href]')].map((a) => {
      const pathname = normPath(new URL(a.getAttribute('href'), location.href).pathname)
      return {label: a.textContent.trim(), pathname, slug: slugOf(pathname)}
    })
    if (links.length) groups.push({label, links})
  }
  if (!groups.length) throw new Error(`No sidebar groups found on ${location.pathname}`)

  const pageSlugs = new Map()
  for (const g of groups) for (const l of g.links) pageSlugs.set(l.pathname, l.slug)

  // -- Fetch every page --
  const fetched = new Map()
  await Promise.all(
    [...pageSlugs.keys()].map(async (pathname) => {
      const res = await fetch(pathname)
      if (!res.ok) throw new Error(`Fetching ${pathname} failed: HTTP ${res.status}`)
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
      fetched.set(pathname, doc)
    }),
  )

  // -- Stylesheets used by any page --
  // Starlight emits the same few shared sheets for every page, but collect
  // from all of them so a page-specific sheet is never lost.
  const sheetLoads = []
  const known = new Set([...document.querySelectorAll('link[rel=stylesheet]')].map((l) => l.href))
  for (const doc of fetched.values()) {
    for (const l of doc.querySelectorAll('link[rel=stylesheet]')) {
      const href = new URL(l.getAttribute('href'), location.href).href
      if (known.has(href)) continue
      known.add(href)
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = href
      if (l.media) link.media = l.media
      sheetLoads.push(new Promise((ok, fail) => {
        link.onload = ok
        link.onerror = () => fail(new Error(`Stylesheet failed to load: ${href}`))
      }))
      document.head.append(link)
    }
  }
  await Promise.all(sheetLoads)

  // Astro also inlines small stylesheets as <style> tags in each page's head
  // (the Screenshot component's centring is one), so take those too. Identical
  // ones, such as Starlight's own, are only added once.
  const seenStyles = new Set([...document.querySelectorAll('style')].map((st) => st.textContent))
  for (const doc of fetched.values()) {
    for (const st of doc.head.querySelectorAll('style')) {
      if (seenStyles.has(st.textContent)) continue
      seenStyles.add(st.textContent)
      document.head.append(document.importNode(st, true))
    }
  }

  // -- Build one page section --
  const unlinked = []
  const el = (tag, cls, text) => {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (text !== undefined) e.textContent = text
    return e
  }

  function buildPage(link) {
    const doc = fetched.get(link.pathname)
    const slug = link.slug
    const src = doc.querySelector('.sl-markdown-content')
    if (!src) throw new Error(`No .sl-markdown-content in ${link.pathname}`)
    const pageTitle = doc.querySelector('h1#_top')?.textContent.trim() || link.label

    const body = el('div', 'sl-markdown-content')
    body.append(...[...document.importNode(src, true).childNodes])

    // Drop the "#" permalink icons and unwrap Starlight's heading wrappers.
    for (const a of body.querySelectorAll('.sl-anchor-link')) a.remove()
    for (const w of body.querySelectorAll('.sl-heading-wrapper')) w.replaceWith(...w.childNodes)

    // Namespace ids so identical headings on different pages cannot collide.
    for (const node of body.querySelectorAll('[id]')) node.id = `${slug}--${node.id}`

    // Rewrite internal links to in-document anchors.
    const pageUrl = new URL(link.pathname, location.origin)
    for (const a of body.querySelectorAll('a[href]')) {
      let url
      try {
        url = new URL(a.getAttribute('href'), pageUrl)
      } catch {
        continue
      }
      if (url.origin !== location.origin) continue // external, mailto:, tel:
      const target = pageSlugs.get(normPath(url.pathname))
      if (target) {
        const frag = url.hash.slice(1)
        a.setAttribute('href', frag && frag !== '_top' ? `#${target}--${frag}` : `#page-${target}`)
      } else if (!url.pathname.startsWith(base + '/')) {
        // An app address (not part of the Help) has no meaning inside a PDF.
        unlinked.push(`${link.pathname} -> ${url.pathname}`)
        a.replaceWith(...a.childNodes)
      }
    }

    // Shift headings down one level: parts are h1, pages h2, content h3+.
    for (const h of body.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
      const shifted = document.createElement('h' + Math.min(6, Number(h.tagName[1]) + 1))
      for (const attr of h.attributes) shifted.setAttribute(attr.name, attr.value)
      shifted.append(...h.childNodes)
      h.replaceWith(shifted)
    }

    for (const d of body.querySelectorAll('details')) d.open = true
    for (const img of body.querySelectorAll('img')) {
      img.loading = 'eager'
      img.decoding = 'sync'
      // The screenshots come in 1x, 1.5x and 2x sizes. A page printed headless
      // would pick the 1x file, which looks soft on paper. The 1.5x file is
      // about 144 dots an inch on the page, which reads well; the 2x file looks
      // the same on paper but makes the PDF about 60% bigger (Chrome stores
      // each picture without compressing it further), so it is not used.
      const sizes = (img.getAttribute('srcset') || '').split(',').map((s) => s.trim()).filter(Boolean)
      if (sizes.length) {
        const pick = sizes.find((s) => /\s1\.5x$/.test(s)) || sizes[sizes.length - 1]
        img.src = new URL(pick.split(/\s+/)[0], pageUrl).href
        img.removeAttribute('srcset')
      }
      // Scale a very tall picture down so it shares its page with some text.
      const w = Number(img.getAttribute('width'))
      const h = Number(img.getAttribute('height'))
      if (w && h && h > maxImageHeight) {
        img.setAttribute('width', String(Math.round((w * maxImageHeight) / h)))
        img.setAttribute('height', String(maxImageHeight))
      }
    }

    const section = el('section', 'pdf-page')
    const heading = el('h2', '', pageTitle)
    heading.id = `page-${slug}`
    section.append(heading, body)
    return section
  }

  // -- Assemble the document --
  const root = el('div')
  root.id = 'pdf-root'

  const cover = el('section', 'pdf-cover')
  const logo = document.createElement('img')
  logo.src = `${base}/favicon.svg`
  logo.alt = ''
  cover.append(
    logo,
    el('p', 'pdf-cover-title', title),
    el('p', 'pdf-cover-sub', 'The complete guide to Visit booker, in one file'),
    el('p', 'pdf-cover-date', `Made on ${generated}`),
  )

  const toc = el('nav', 'pdf-toc')
  toc.setAttribute('aria-label', 'Contents')
  toc.append(el('h1', '', 'Contents'))
  const tocList = el('ol')
  toc.append(tocList)

  root.append(cover, toc)
  groups.forEach((g, i) => {
    const partId = `part-${i + 1}`
    const part = el('section', 'pdf-part')
    const partHeading = el('h1', '', g.label)
    partHeading.id = partId
    part.append(partHeading)

    const tocItem = el('li')
    const tocPart = el('a', '', g.label)
    tocPart.href = `#${partId}`
    const tocPages = el('ul')
    tocItem.append(tocPart, tocPages)
    tocList.append(tocItem)

    for (const l of g.links) {
      part.append(buildPage(l))
      const li = el('li')
      const a = el('a', '', l.label)
      a.href = `#page-${l.slug}`
      li.append(a)
      tocPages.append(li)
    }
    root.append(part)
  })

  // -- Swap in the new body --
  document.title = title
  document.documentElement.dataset.theme = 'light'
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  document.body.className = ''
  document.body.replaceChildren(root)

  // -- Wait for images and fonts, and fail on any broken image --
  await document.fonts.ready
  const images = [...document.images]
  await Promise.all(images.map((img) => img.decode().catch(() => {})))
  const broken = images.filter((img) => !img.naturalWidth).map((img) => img.getAttribute('src'))

  // Chrome stores a WebP or PNG in a PDF as raw pixels, but passes a JPEG
  // through as it is, so re-encoding the screenshots as high quality JPEGs
  // makes the PDF several times smaller with no visible difference. The cover
  // mark (an SVG) is left alone.
  let jpegs = 0
  for (const img of images) {
    if (!img.naturalWidth || /\.svg(\?|$)/.test(img.src)) continue
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'   // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0)
    img.src = canvas.toDataURL('image/jpeg', jpegQuality)
    jpegs++
  }
  await Promise.all(images.map((img) => img.decode().catch(() => {})))
  broken.push(...images.filter((img) => !img.naturalWidth).map(() => '(a picture that could not be re-encoded)'))

  // An in-document link must land on something that exists.
  const dangling = [...root.querySelectorAll('a[href^="#"]')]
    .map((a) => a.getAttribute('href'))
    .filter((h) => h.length > 1 && !document.getElementById(decodeURIComponent(h.slice(1))))

  return {pages: pageSlugs.size, groups: groups.length, unlinked, broken, dangling, images: images.length, jpegs}
}

// -- Main --

async function main() {
  if (!existsSync(join(siteDir, 'index.html'))) {
    throw new Error(`No built Help site at ${siteDir}. Run \`astro build\` first (or use \`npm run build\`).`)
  }

  const {server, origin} = await serveSite()
  let browser
  try {
    try {
      browser = await puppeteer.launch({
        // Chrome's sandbox cannot start as root inside most containers.
        args: process.env.CI || process.getuid?.() === 0 ? ['--no-sandbox', '--disable-setuid-sandbox'] : [],
      })
    } catch (e) {
      throw new Error(
        `Could not launch Chrome for PDF generation (${e.message}). ` +
        'Install it with `npx puppeteer browsers install chrome` from the help folder, ' +
        'or set PUPPETEER_EXECUTABLE_PATH to a Chrome or Chromium you already have.',
      )
    }

    const page = await browser.newPage()
    await page.setViewport({width: 1200, height: 900})
    await page.goto(`${origin}${SIDEBAR_PAGE}`, {waitUntil: 'networkidle0'})

    const generated = new Date().toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'})
    const result = await page.evaluate(assemble, {
      base: BASE, title: PDF_TITLE, generated, css: PRINT_CSS, maxImageHeight: IMAGE_MAX_HEIGHT_PX, jpegQuality: JPEG_QUALITY,
    })

    if (result.broken.length) {
      throw new Error(`Images failed to load in the PDF:\n  ${result.broken.join('\n  ')}`)
    }
    if (result.dangling.length) {
      throw new Error(`Links in the PDF point at nothing:\n  ${[...new Set(result.dangling)].join('\n  ')}`)
    }
    for (const u of result.unlinked) console.warn(`  (non-fatal) link removed, not part of the Help: ${u}`)

    const footer = `
      <div style="width:100%;padding:0 16mm;font:8px Helvetica,Arial,sans-serif;color:#555962;
                  display:flex;justify-content:space-between;">
        <span>${PDF_TITLE}</span>
        <span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
      </div>`

    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: footer,
      margin: {top: '18mm', bottom: '18mm', left: '16mm', right: '16mm'},
      outline: true,
      tagged: true,
      timeout: 300_000,
    })
    // Write beside the target and rename, so a half-written file is never served.
    const tmp = `${outFile}.tmp`
    writeFileSync(tmp, pdf)
    renameSync(tmp, outFile)
    console.log(
      `Wrote ${outFile} (${result.pages} Help pages in ${result.groups} parts, ` +
      `${result.images} pictures, ${(pdf.length / 1048576).toFixed(1)} MiB)`,
    )
  } finally {
    await browser?.close()
    server.close()
  }
}

main().catch((e) => {
  console.error(`build-pdf: ${e.message}`)
  process.exit(1)
})
