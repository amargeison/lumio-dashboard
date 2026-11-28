// Website pages as static files: everything escaped, no script from content, relative
// links (so the folder works anywhere), noindex on preview sites, sitemap and robots.
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'

const R = await import('../../src/lib/impact/site-render.ts')
const P1 = '11111111-1111-4111-8111-111111111111', P2 = '22222222-2222-4222-8222-222222222222', IMG = '33333333-3333-4333-8333-333333333333'
const site = (o = {}) => ({ name: 'Brackenmoor <Trust>', publicUrl: 'https://www.lumiosports.com/site-preview/brackenmoor/', noindex: true, design: { colours: { primary: '#123456' }, logo: 'javascript:alert(1)' }, blockedHosts: ['blocked.example'], portal: null, formEndpoint: 'https://www.lumiosports.com/api/impact/site-form/brackenmoor', fallbackPhone: '01234 567890', ...o })
const ctx = (o = {}) => ({ pages: [{ id: P1, path: '', title: 'Home', inMenu: true }, { id: P2, path: 'about', title: 'About', inMenu: true }], images: { [IMG]: { src: 'media/x.webp', width: 800, height: 600 } }, sessions: [], social: { facebook: 'https://facebook.com/x', instagram: 'javascript:alert(1)' }, today: '2026-11-28', mode: 'publish', ...o })
const page = (blocks, o = {}) => ({ id: P2, path: 'about', title: 'About <us>', seoTitle: '', seoDescription: 'Who "we" are', blocks, ...o })

test('escaped everywhere; no script or unsafe link gets through from content or design', () => {
  const html = R.renderPage(site(), page([
    { id: 'a', type: 'heading', text: '<img src=x onerror=alert(1)>', level: 2 },
    { id: 'b', type: 'text', text: '**Bold** and _italic_ <script>alert(1)</script> [ok](https://example.org/?a=1&b=2) [bad](javascript:alert(1)) [blocked](https://blocked.example/)\n\n- one\n- two' },
  ]), ctx())
  assert.ok(!html.includes('<script>alert') && !/<img[^>]*onerror/i.test(html) && !/href="javascript:/i.test(html) && !html.includes('src="javascript'))
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.ok(html.includes('<strong>Bold</strong>') && html.includes('<em>italic</em>'))
  assert.ok(html.includes('<a href="https://example.org/?a=1&amp;b=2" rel="noopener">ok</a>'))
  assert.ok(html.includes('bad') && !html.includes('href="https://blocked.example'), 'unsafe links show as words')
  assert.ok(html.includes('<ul><li>one</li><li>two</li></ul>'))
  assert.ok(html.includes('About &lt;us&gt;') && html.includes('Brackenmoor &lt;Trust&gt;') && html.includes('Who &quot;we&quot; are'))
  assert.ok(html.includes('>Facebook<') && !html.includes('>Instagram<'), 'social links: https only')
  const scripts = html.match(/<script[^>]*>/g) ?? []
  assert.deepEqual(scripts, ['<script src="../assets/site.js" defer>'], 'only our own script file')
})

test('links between pages are relative; images from the release; noindex and canonical', () => {
  const html = R.renderPage(site(), page([{ id: 'c', type: 'button', label: 'Home', link: { kind: 'page', page: P1 } }, { id: 'i', type: 'image', media: IMG, alt: 'A court', caption: '' }], { path: 'about' }), ctx({ images: { [IMG]: { src: '../media/x.webp', width: 800, height: 600 } } }))
  assert.ok(html.includes('href="../assets/site.css"') && html.includes('<a class="btn" href="../">Home</a>'))
  assert.ok(html.includes('src="../media/x.webp" alt="A court"'))
  assert.ok(html.includes('<meta name="robots" content="noindex,nofollow">'))
  assert.ok(html.includes('<link rel="canonical" href="https://www.lumiosports.com/site-preview/brackenmoor/about/">'))
  assert.ok(html.includes('aria-current="page"'))
  const home = R.renderPage(site({ noindex: false }), page([{ id: 'c', type: 'button', label: 'About', link: { kind: 'page', page: P2 } }], { id: P1, path: '' }), ctx())
  assert.ok(home.includes('href="assets/site.css"') && home.includes('href="about/">About</a>') && !home.includes('noindex'))
  assert.equal(R.pageFile(''), 'index.html'); assert.equal(R.pageFile('about'), 'about/index.html')
})

test('notice hides after its last day; form posts to the site’s endpoint with the fallback phone; sessions from Venues', () => {
  const html = R.renderPage(site(), page([
    { id: 'n1', type: 'notice', text: 'Old', until: '2026-11-27' },
    { id: 'n2', type: 'notice', text: 'Current', until: '2026-11-28' },
    { id: 'f', type: 'form', form: 'contact', intro: '' },
    { id: 's', type: 'sessions', intro: '' },
    { id: 'h', type: 'text', text: 'Hidden', hidden: true },
  ]), ctx({ sessions: [{ name: 'Alpha Courts', town: 'Leeds', day: 'Saturday', time: '10am', bookingUrl: 'https://book.example/a', status: 'running' }, { name: 'Gamma', town: 'York', day: null, time: null, bookingUrl: null, status: 'coming_soon' }] }))
  assert.ok(!html.includes('Old') && html.includes('data-until="2026-11-28"'))
  assert.ok(html.includes('data-endpoint="https://www.lumiosports.com/api/impact/site-form/brackenmoor"') && html.includes('data-fallback="01234 567890"'))
  assert.ok(html.includes('name="website"') && html.includes('name="startedAt"'), 'the spam trap and timer')
  assert.ok(html.includes('<strong>Alpha Courts</strong> · Saturday, 10am <a href="https://book.example/a" rel="noopener">Book</a>') && html.includes('Coming soon'))
  assert.ok(!html.includes('Hidden'))
  assert.match(R.SITE_JS, /call us on/)
})

test('sitemap and robots: a preview site is kept out of search engines', () => {
  assert.equal(R.robotsTxt(site()), 'User-agent: *\nDisallow: /\n')
  assert.match(R.robotsTxt(site({ noindex: false })), /Sitemap: https:\/\/www\.lumiosports\.com\/site-preview\/brackenmoor\/sitemap\.xml/)
  const sm = R.sitemapXml(site(), [{ path: '', lastmod: '2026-11-28T10:00:00Z' }, { path: 'about', lastmod: '2026-11-27T10:00:00Z' }])
  assert.ok(sm.includes('<loc>https://www.lumiosports.com/site-preview/brackenmoor/</loc><lastmod>2026-11-28</lastmod>') && sm.includes('/brackenmoor/about/</loc>'))
})

test('preview mode: styles inline, no script, links stay in the preview', () => {
  const html = R.renderPage(site(), page([{ id: 'c', type: 'button', label: 'Home', link: { kind: 'page', page: P1 } }]), ctx({ mode: 'preview' }))
  assert.ok(html.includes('<style>') && !html.includes('<script') && html.includes('href="#page-home"') && html.includes('noindex'))
})
