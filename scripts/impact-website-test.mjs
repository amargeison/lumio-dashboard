// The Website editor, end to end against a running app: two throwaway orgs (A with the
// website module on, B), A's website editor, coach and an outsider. Checks cross-org
// access, roles, block and link validation (app and database), publish atomicity,
// restore, switch back, the 10-release cap, "Withdraw photo", Download site and the
// per-site contact form. Everything is deleted at the end (rows, files, folders).
//
// Run the server with a scratch folder for the sites:
//   IMPACT_SITES_ROOT=/tmp/…/sites DEV_ACCESS_PIN= npx next start -p 3077
// then:  SITES_ROOT=/tmp/…/sites BASE=http://localhost:3077 node scripts/impact-website-test.mjs

import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { readFileSync, existsSync, readlinkSync, readdirSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

try {
  const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  for (const line of env.split('\n')) { const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '') }
} catch { /* ignore */ }
const sharp = createRequire(import.meta.url)('sharp')
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/+$/, '')
const ROOT = process.env.SITES_ROOT
if (!SB || !KEY || !ANON) { console.error('Missing Supabase env'); process.exit(2) }
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('Run this against a local server only.'); process.exit(2) }
if (!ROOT) { console.error('Set SITES_ROOT to the IMPACT_SITES_ROOT the server was started with.'); process.exit(2) }
const DEV = process.env.DEV_ACCESS_PIN ? `lumio_dev_access=${process.env.DEV_ACCESS_PIN}` : ''

const admin = createClient(SB, KEY, { auth: { persistSession: false } })
const tag = `webtest-${Date.now()}`
let pass = 0, fail = 0
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗ FAIL:', name, detail) } }
const users = [], orgs = [], siteSlugs = []
const json = async r => r.json().catch(() => ({}))

async function signIn(email) {
  const jar = new Map()
  const db = createServerClient(SB, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: all => all.forEach(c => jar.set(c.name, c.value)) } })
  const { data: link, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (error) throw error
  const { error: otpError } = await db.auth.verifyOtp({ email, token: link.properties.email_otp, type: 'email' })
  if (otpError) throw otpError
  const cookie = () => [DEV, ...[...jar].map(([k, v]) => `${k}=${v}`)].filter(Boolean).join('; ')
  const api = (path, init = {}) => fetch(`${BASE}${path}`, { redirect: 'manual', ...init, headers: { ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), cookie: cookie(), ...init.headers } })
  return { db, api }
}
async function user(letter) {
  const email = `${tag}_${letter}@lumio.test`
  const { data: { user: u }, error } = await admin.auth.admin.createUser({ email, email_confirm: true })
  if (error) throw error
  users.push(u.id)
  return { id: u.id, email, ...(await signIn(email)) }
}
async function hq(letter, settings = {}) {
  const u = await user(letter)
  const slug = `${tag}-${letter}`
  await admin.from('sports_profiles').upsert({ id: u.id, sport: 'impact', display_name: slug, portal_slug: slug })
  const o = await admin.from('impact_orgs').insert({ slug, hq_id: u.id, settings: { org: `Org ${letter.toUpperCase()}`, ...settings } })
  if (o.error) throw o.error
  orgs.push(u.id)
  return { ...u, slug }
}
async function makeSite(owner, letter, o = {}) {
  const slug = `${tag}-${letter}`.slice(0, 41)
  siteSlugs.push(slug)
  const { data, error } = await admin.from('impact_sites').insert({ hq_id: owner.id, slug, name: `Site ${letter.toUpperCase()}`, colour: '#1F6FB2', note: 'a test site', public_url: `https://www.lumiosports.com/site-preview/${slug}/`, noindex: true,
    design: { colours: { primary: '#1F6FB2' }, footer: 'Registered charity 000' }, contact_to: owner.email, contact_from: 'impact@lumiosports.com', contact_fallback: '01234 567890', blocked_hosts: ['tenproject.org.uk'], portal_links: false, ...o }).select('*').single()
  if (error) throw error
  return data
}
const post = (who, body) => who.api('/api/impact/website', { method: 'POST', body: JSON.stringify(body) })
const live = slug => { try { return readFileSync(join(ROOT, slug, 'current', 'index.html'), 'utf8') } catch { return null } }
const liveFile = (slug, f) => { try { return readFileSync(join(ROOT, slug, 'current', f), 'utf8') } catch { return null } }
const releases = slug => { try { return readdirSync(join(ROOT, slug, 'releases')).sort() } catch { return [] } }

async function main() {
  const A = await hq('a', { modules: { website: true }, social: { facebook: 'https://www.facebook.com/example/' } })
  const B = await hq('b', { modules: { website: true } })
  const Off = await hq('o')   // website module off
  const W = await user('w'), C = await user('c'), X = await user('x')
  await admin.from('impact_members').insert({ user_id: W.id, hq_id: A.id, role: 'website', accepted_at: new Date().toISOString() })
  const { data: staff } = await admin.from('tp_staff').insert({ hq_id: A.id, name: 'Coach C', role: 'coach' }).select('id').single()
  await admin.from('impact_members').insert({ user_id: C.id, hq_id: A.id, role: 'coach', staff_id: staff.id, accepted_at: new Date().toISOString() })
  const SA = await makeSite(A, 'a')
  const SB2 = await makeSite(B, 'b')
  const SO = await makeSite(Off, 'o')
  await admin.from('tp_venues').insert({ hq_id: A.id, name: 'Alpha Courts', town: 'Leeds', session_day: 'Saturday', session_time: '10am-11am', status: 'running', external_url: null, inclusive: false, partner_id: null })

  console.log('Who can see a site')
  const la = await json(await A.api('/api/impact/website'))
  ok('A’s HQ sees exactly A’s site in the switcher', la.sites?.length === 1 && la.sites[0].id === SA.id, JSON.stringify(la))
  const lw = await json(await W.api('/api/impact/website'))
  ok('A’s website editor sees A’s site', lw.sites?.length === 1 && lw.sites[0].id === SA.id)
  ok('B’s HQ sees only B’s', (await json(await B.api('/api/impact/website'))).sites?.map(s => s.id).join() === SB2.id)
  ok('a coach of A sees no sites', (await json(await C.api('/api/impact/website'))).sites?.length === 0)
  ok('a stranger sees no sites', (await json(await X.api('/api/impact/website'))).sites?.length === 0)
  ok('module off: its own HQ sees no site', (await json(await Off.api('/api/impact/website'))).sites?.length === 0)
  ok('module off: its site can’t be opened', (await Off.api(`/api/impact/website?site=${SO.id}`)).status === 404)
  for (const [who, name] of [[B, 'B’s HQ'], [C, 'a coach of A'], [X, 'a stranger']]) {
    ok(`${name} can’t open A’s site`, (await who.api(`/api/impact/website?site=${SA.id}`)).status === 404)
    ok(`${name} can’t publish A’s site`, (await post(who, { site: SA.id, action: 'publish' })).status === 404)
    ok(`${name} can’t download or preview A’s site`, (await who.api(`/api/impact/website/download?site=${SA.id}`)).status === 404 && (await who.api(`/api/impact/website/preview?site=${SA.id}`)).status === 404)
  }
  ok('signed out: refused', (await fetch(`${BASE}/api/impact/website?site=${SA.id}`, { headers: { cookie: DEV } })).status === 401)

  console.log('Pages: create, save, validation (app and database)')
  let r = await post(W, { site: SA.id, action: 'create', title: 'Home', path: '' })
  const home = (await json(r)).page
  ok('the website editor adds the home page', r.status === 200 && home?.path === '')
  r = await post(A, { site: SA.id, action: 'create', title: 'About us', path: 'about' })
  const about = (await json(r)).page
  ok('the HQ adds About', r.status === 200 && about?.path === 'about')
  ok('the same address twice is refused', (await json(await post(A, { site: SA.id, action: 'create', title: 'Again', path: 'about' }))).error === 'Another page already has that address.')
  ok('a path that isn’t a slug is refused', (await post(A, { site: SA.id, action: 'create', title: 'X', path: '../etc' })).status === 400)
  ok('a reserved address is refused', /kept for the site/.test((await json(await post(A, { site: SA.id, action: 'create', title: 'X', path: 'media' }))).error ?? ''))
  const details = p => ({ path: p.path, title: p.title, seoTitle: '', seoDescription: 'Free family tennis', inMenu: true, hidden: false })
  const homeBlocks = [
    { id: 'h1', type: 'heading', text: 'Welcome to Site A', level: 2 },
    { id: 't1', type: 'text', text: 'We run **free** sessions. [About us](https://example.org/about)' },
    { id: 'b1', type: 'button', label: 'About us', link: { kind: 'page', page: about.id } },
    { id: 's1', type: 'sessions', intro: '' },
    { id: 'f1', type: 'form', form: 'contact', intro: 'Get in touch' },
  ]
  r = await post(W, { site: SA.id, action: 'save', page: home.id, blocks: homeBlocks, details: details(home) })
  ok('the website editor saves the home page', r.status === 200, JSON.stringify(await json(r)))
  const bad = [
    [{ id: 'x', type: 'text', text: '[click](javascript:alert(1))' }, /Links must start/],
    [{ id: 'x', type: 'button', label: 'Go', link: { kind: 'url', url: 'data:text/html,hi' } }, /Links must start/],
    [{ id: 'x', type: 'button', label: 'Go', link: { kind: 'url', url: 'https://www.tenproject.org.uk/book' } }, /can’t link to tenproject\.org\.uk/],
    [{ id: 'x', type: 'button', label: 'Join', link: { kind: 'join' } }, /can’t have Join/],
    [{ id: 'x', type: 'button', label: 'Go', link: { kind: 'page', page: home.id.replace(/.$/, '0') } }, /page on this site/],
    [{ id: 'x', type: 'image', media: '00000000-0000-4000-8000-000000000000', alt: 'x' }, /this site’s library/],
  ]
  for (const [b, re] of bad) {
    const j = await json(await post(A, { site: SA.id, action: 'save', page: about.id, blocks: [b], details: details(about) }))
    ok(`refused: ${JSON.stringify(b).slice(0, 70)}`, re.test(j.error ?? ''), j.error)
  }
  // Straight to the database with the person's own session: the database checks again.
  let d = await A.db.from('impact_site_pages').update({ draft: [{ id: 'x', type: 'text', text: '[x](javascript:alert(1))' }] }).eq('id', about.id).select('id')
  ok('database: a javascript: link is refused', d.error?.code === '23514', d.error?.message)
  d = await A.db.from('impact_site_pages').update({ draft: [{ id: 'x', type: 'button', label: 'x', url: 'https://shop.tenproject.org.uk/' }] }).eq('id', about.id).select('id')
  ok('database: a blocked address is refused (subdomains too)', d.error?.code === '23514', d.error?.message)
  d = await A.db.from('impact_site_pages').update({ draft: [{ id: 'x', type: 'script', src: 'x' }] }).eq('id', about.id).select('id')
  ok('database: an unknown block is refused', !!d.error)
  d = await A.db.from('impact_site_pages').update({ published_version_id: null }).eq('id', about.id).select('id')
  ok('database: the published version is the server’s to set', !!d.error)
  d = await W.db.from('impact_sites').update({ contact_to: 'evil@example.org', blocked_hosts: [] }).eq('id', SA.id).select('id')
  ok('database: an editor can’t change the site’s inbox or blocked list', !!d.error || (d.data ?? []).length === 0)
  d = await A.db.from('impact_site_publishes').insert({ hq_id: A.id, site_id: SA.id, kind: 'publish', ok: true })
  ok('database: nobody but the server writes the publish log', !!d.error)
  d = await A.db.from('impact_site_versions').insert({ hq_id: A.id, site_id: SA.id, page_id: home.id, kind: 'publish', path: '', title: 'Fake', blocks: [] })
  ok('database: a browser can’t write a "publish" version', !!d.error)
  d = await B.db.from('impact_site_pages').select('id').eq('site_id', SA.id)
  ok('database: B can’t read A’s pages', (d.data ?? []).length === 0)
  d = await B.db.from('impact_site_pages').insert({ hq_id: A.id, site_id: SA.id, path: 'evil', title: 'Evil' })
  ok('database: B can’t add a page to A’s site', !!d.error)
  d = await C.db.from('impact_site_pages').select('id').eq('site_id', SA.id)
  ok('database: A’s coach can’t read A’s pages', (d.data ?? []).length === 0)
  r = await post(A, { site: SA.id, action: 'save', page: about.id, blocks: [{ id: 'a1', type: 'text', text: 'About version 1' }], details: { ...details(about), seoTitle: 'x'.repeat(61) } })
  ok('a search title over 60 characters is refused', r.status === 400)
  r = await post(A, { site: SA.id, action: 'save', page: about.id, blocks: [{ id: 'a1', type: 'text', text: 'About version 1' }], details: details(about) })
  ok('About saved', r.status === 200)

  console.log('Preview (signed in only, noindex, no scripts)')
  r = await W.api(`/api/impact/website/preview?site=${SA.id}&page=${home.id}`)
  const prevHtml = await r.text()
  ok('the editor previews the draft', r.status === 200 && prevHtml.includes('Welcome to Site A'))
  ok('…not indexed, no scripts allowed', r.headers.get('x-robots-tag')?.includes('noindex') && /script-src|default-src 'none'/.test(r.headers.get('content-security-policy') ?? '') && !prevHtml.includes('<script'))

  console.log('Publish: a full release, then an atomic switch')
  ok('nothing live before the first publish', live(SA.slug) === null)
  r = await post(W, { site: SA.id, action: 'publish', note: 'First' })
  const p1 = await json(r)
  ok('the website editor publishes', r.status === 200 && p1.ok && /^\d{8}T\d{6}Z-[a-z0-9]{6}$/.test(p1.release ?? ''), JSON.stringify(p1))
  ok('current points at that release', readlinkSync(join(ROOT, SA.slug, 'current')) === join('releases', p1.release))
  const h1 = live(SA.slug)
  ok('the live home page has the content', h1?.includes('Welcome to Site A') && h1.includes('<strong>free</strong>') && h1.includes('Alpha Courts'))
  ok('…relative links, noindex, the form posting to the site’s endpoint', h1.includes('href="about/"') && h1.includes('noindex') && h1.includes(`/api/impact/site-form/${SA.slug}`) && h1.includes('data-fallback="01234 567890"'))
  ok('about/index.html, assets, sitemap and robots written', liveFile(SA.slug, 'about/index.html')?.includes('About version 1') && !!liveFile(SA.slug, 'assets/site.css') && !!liveFile(SA.slug, 'assets/site.js') && liveFile(SA.slug, 'sitemap.xml')?.includes(`${SA.slug}/about/`) && liveFile(SA.slug, 'robots.txt') === 'User-agent: *\nDisallow: /\n')
  const { data: log1 } = await admin.from('impact_site_publishes').select('*').eq('id', p1.publishId).single()
  ok('logged: who, which pages, the release', log1.ok && log1.by_user === W.id && log1.pages.length === 2 && log1.release === p1.release && log1.note === 'First')
  const { data: pages1 } = await admin.from('impact_site_pages').select('id, published_version_id').eq('site_id', SA.id)
  ok('each page records its published version', pages1.every(p => !!p.published_version_id))
  // A publish that fails half way leaves the live site alone.
  r = await post(A, { site: SA.id, action: 'create', title: 'Broken', path: 'broken' })
  const broken = (await json(r)).page
  await admin.from('impact_site_pages').update({ draft: [{ id: 'z', type: 'image', media: null, alt: '' }] }).eq('id', broken.id)
  r = await post(A, { site: SA.id, action: 'publish' })
  const pf = await json(r)
  ok('a page with problems stops the whole publish', r.status === 400 && /needs fixing/.test(pf.error ?? ''), JSON.stringify(pf))
  ok('…the live site is untouched and no new release was written', readlinkSync(join(ROOT, SA.slug, 'current')) === join('releases', p1.release) && releases(SA.slug).length === 1)
  ok('…and the failure is logged', !!(await admin.from('impact_site_publishes').select('id').eq('site_id', SA.id).eq('ok', false)).data?.length)
  await post(A, { site: SA.id, action: 'archive', page: broken.id })
  ok('the home page can’t be removed', /can’t be removed/.test((await json(await post(A, { site: SA.id, action: 'archive', page: home.id }))).error ?? ''))

  console.log('History and restore')
  r = await post(A, { site: SA.id, action: 'save', page: about.id, blocks: [{ id: 'a1', type: 'text', text: 'About version 2' }], details: details(about) })
  r = await post(A, { site: SA.id, action: 'publish' })
  const p2 = await json(r)
  ok('second publish: a new release, About version 2 live', p2.ok && p2.release !== p1.release && liveFile(SA.slug, 'about/index.html')?.includes('About version 2'))
  ok('…unchanged pages reuse their published version', p2.pages.find(x => x.page === home.id).version === p1.pages.find(x => x.page === home.id).version)
  const hist = await json(await A.api(`/api/impact/website/history?site=${SA.id}&page=${about.id}`))
  const v1 = hist.versions?.find(v => v.kind === 'publish' && JSON.stringify(v.blocks).includes('About version 1'))
  ok('History lists saved and published versions, with who', hist.versions?.length >= 4 && hist.versions.some(v => v.kind === 'save') && !!v1 && v1.by === W.email, JSON.stringify(hist).slice(0, 300))
  ok('B can’t read A’s history', (await B.api(`/api/impact/website/history?site=${SA.id}&page=${about.id}`)).status === 404)
  r = await post(W, { site: SA.id, action: 'restore', version: v1.id })
  const pr = await json(r)
  ok('Restore this version: published at once', r.status === 200 && pr.ok && liveFile(SA.slug, 'about/index.html')?.includes('About version 1'), JSON.stringify(pr))
  const { data: rv } = await admin.from('impact_site_versions').select('kind, restored_from, created_by').eq('page_id', about.id).eq('kind', 'restore').single()
  ok('…as a new "restore" version pointing at the old one (history never rewritten)', rv.restored_from === v1.id && rv.created_by === W.id)
  ok('…logged as a restore', (await admin.from('impact_site_publishes').select('kind').eq('id', pr.publishId).single()).data.kind === 'restore')
  ok('…the page’s draft is that version too', JSON.stringify((await admin.from('impact_site_pages').select('draft').eq('id', about.id).single()).data.draft).includes('About version 1'))
  ok('versions can’t be edited, even with the service key', !!(await admin.from('impact_site_versions').update({ title: 'Hacked' }).eq('id', v1.id)).error)
  ok('the publish log can’t be deleted, even with the service key', !!(await admin.from('impact_site_publishes').delete().eq('id', p1.publishId)).error)
  r = await post(A, { site: SA.id, action: 'rollback', publish: p2.publishId })
  ok('Switch back to an earlier copy: the pointer moves', r.status === 200 && liveFile(SA.slug, 'about/index.html')?.includes('About version 2') && readlinkSync(join(ROOT, SA.slug, 'current')) === join('releases', p2.release))

  console.log('Download site')
  r = await A.api(`/api/impact/website/download?site=${SA.id}`)
  const zipPath = join(mkdtempSync(join(tmpdir(), 'webzip-')), 'site.zip')
  writeFileSync(zipPath, Buffer.from(await r.arrayBuffer()))
  const listed = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' })
  ok('a ZIP of the live site', r.status === 200 && r.headers.get('content-type') === 'application/zip' && ['index.html', 'about/index.html', 'assets/site.css', 'sitemap.xml', 'robots.txt'].every(f => listed.split('\n').includes(f)), listed)

  console.log('Photos and Withdraw photo')
  const jpg = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: { r: 40, g: 120, b: 200 } } }).jpeg().withExif({ IFD0: { Make: 'SecretCam' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 24/1 1234/100', GPSLongitudeRef: 'W', GPSLongitude: '0/1 11/1 3000/100' } }).toBuffer()
  const up = (who, o = {}) => { const f = new FormData(); f.append('site', o.site ?? SA.id); f.append('file', new Blob([jpg], { type: 'image/jpeg' }), 'p.jpg'); if (o.alt !== null) f.append('alt', o.alt ?? 'An empty court'); if (o.consent !== null) f.append('consent', 'yes'); return who.api('/api/impact/website/media', { method: 'POST', body: f }) }
  ok('no consent tick: refused', (await up(W, { consent: null })).status === 400)
  ok('no alt text: refused', (await up(W, { alt: null })).status === 400)
  ok('B can’t upload to A’s site', (await up(B)).status === 404)
  r = await up(W)
  const img = (await json(r)).image
  ok('the website editor uploads (consent and alt recorded)', r.status === 200 && img?.width === 2000)
  const { data: mrow } = await admin.from('impact_media').select('site_id, uploaded_by, consent_confirmed, path').eq('id', img.id).single()
  ok('…stored for this site, by them, with consent', mrow.site_id === SA.id && mrow.uploaded_by === W.id && mrow.consent_confirmed)
  const stored = Buffer.from(await (await admin.storage.from('impact-media').download(mrow.path)).data.arrayBuffer())
  ok('…WebP with no metadata at all', (await sharp(stored).metadata()).format === 'webp' && (await sharp(stored).metadata()).exif === undefined && !stored.toString('latin1').includes('SecretCam'))
  ok('B’s library doesn’t show it', !JSON.stringify(await json(await B.api(`/api/impact/website/media?site=${SB2.id}`))).includes(img.id))
  ok('B can’t use A’s photo on B’s site', /this site’s library/.test((await json(await post(B, { site: SB2.id, action: 'create', title: 'Home', path: '' }).then(async x => { const pg = (await json(x)).page; return post(B, { site: SB2.id, action: 'save', page: pg.id, blocks: [{ id: 'i', type: 'image', media: img.id, alt: 'x' }], details: { path: '', title: 'Home' } }) }))).error ?? ''))
  await post(A, { site: SA.id, action: 'save', page: home.id, blocks: [...homeBlocks, { id: 'i1', type: 'image', media: img.id, alt: 'An empty court', caption: '' }], details: details(home) })
  r = await post(A, { site: SA.id, action: 'publish' })
  const p3 = await json(r)
  ok('published with the photo: it’s in the release', p3.ok && existsSync(join(ROOT, SA.slug, 'current', 'media', `${img.id}.webp`)) && live(SA.slug).includes(`media/${img.id}.webp`))
  // One more publish so two kept releases hold the photo.
  await post(A, { site: SA.id, action: 'save', page: about.id, blocks: [{ id: 'a1', type: 'text', text: 'About version 3' }], details: details(about) })
  const p4 = await json(await post(A, { site: SA.id, action: 'publish' }))
  const withPhoto = releases(SA.slug).filter(rl => existsSync(join(ROOT, SA.slug, 'releases', rl, 'media', `${img.id}.webp`)))
  ok('two kept releases hold the photo', withPhoto.length === 2, JSON.stringify(withPhoto))
  ok('a website editor can’t withdraw a photo (HQ only)', (await W.api(`/api/impact/media/${img.id}/withdraw`, { method: 'POST' })).status >= 400)
  r = await A.api(`/api/impact/media/${img.id}/withdraw`, { method: 'POST' })
  const wd = await json(r)
  ok('the HQ withdraws it', r.status === 200 && wd.counts?.websiteCopies === 2 && wd.counts?.sitesRepublished === 1, JSON.stringify(wd))
  ok('…gone from every kept release', !releases(SA.slug).some(rl => existsSync(join(ROOT, SA.slug, 'releases', rl, 'media', `${img.id}.webp`))))
  ok('…the live site was republished without it', p4.release !== readlinkSync(join(ROOT, SA.slug, 'current')).split('/').pop() && !live(SA.slug).includes(img.id))
  ok('…the page draft and every version hold the placeholder, not the photo', !JSON.stringify((await admin.from('impact_site_pages').select('draft').eq('id', home.id).single()).data.draft).includes(img.id)
    && !(await admin.from('impact_site_versions').select('blocks').eq('page_id', home.id)).data.some(v => JSON.stringify(v.blocks).includes(img.id)))
  ok('…the library file is deleted', !(await admin.storage.from('impact-media').list(mrow.path.split('/')[0])).data?.some(f => f.name === mrow.path.split('/')[1]))
  ok('…the republish is logged', (await admin.from('impact_site_publishes').select('note').eq('site_id', SA.id).order('at', { ascending: false }).limit(1).single()).data.note === 'Photo withdrawn')

  console.log('The release cap: the last 10 kept')
  for (let i = 0; i < 10; i++) {
    await post(A, { site: SA.id, action: 'save', page: about.id, blocks: [{ id: 'a1', type: 'text', text: `About run ${i}` }], details: details(about) })
    await post(A, { site: SA.id, action: 'publish' })
  }
  const kept = releases(SA.slug)
  ok('10 releases kept after 16 publishes', kept.length === 10, String(kept.length))
  ok('…the newest is live', readlinkSync(join(ROOT, SA.slug, 'current')) === join('releases', kept.at(-1)) && liveFile(SA.slug, 'about/index.html')?.includes('About run 9'))
  r = await post(A, { site: SA.id, action: 'rollback', publish: p1.publishId })
  ok('switching back to a copy no longer kept is refused, live site untouched', r.status === 400 && /no longer kept/.test((await json(r)).error ?? '') && liveFile(SA.slug, 'about/index.html')?.includes('About run 9'))

  console.log('The contact form: per-site settings')
  const form = (slug, body, origin) => fetch(`${BASE}/api/impact/site-form/${slug}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: DEV, ...(origin ? { origin } : {}) }, body: JSON.stringify(body) })
  r = await form(SA.slug, { name: 'Bot', email: 'bot@example.org', message: 'hi', website: 'spam', startedAt: Date.now() }, 'https://www.lumiosports.com')
  ok('a site from impact_sites is accepted (a bot gets the quiet "ok", nothing sent)', r.status === 200 && (await json(r)).ok === true)
  ok('…its own address may post (CORS)', r.headers.get('access-control-allow-origin') === 'https://www.lumiosports.com')
  r = await form('no-such-site-here', { name: 'X' })
  ok('an unknown site: the "Sorry, that didn’t send" message, never "email us"', r.status === 404 && /^Sorry, that didn’t send/.test((await json(r)).error ?? ''))
}

try { await main() }
catch (e) { fail++; console.log('  ✗ FAIL: the script stopped:', e?.stack ?? e) }
finally {
  for (const h of orgs) {
    for (const bucket of ['impact-media', 'impact-media-public']) {
      const { data: files } = await admin.storage.from(bucket).list(h, { limit: 1000 })
      if (files?.length) await admin.storage.from(bucket).remove(files.map(f => `${h}/${f.name}`))
    }
    await admin.from('impact_orgs').delete().eq('hq_id', h)
    await admin.from('sports_profiles').delete().eq('id', h)
  }
  for (const u of users) await admin.auth.admin.deleteUser(u)
  for (const s of siteSlugs) rmSync(join(ROOT, s), { recursive: true, force: true })
  const left = (await admin.from('impact_orgs').select('slug').like('slug', `${tag}%`)).data?.length ?? 0
  const sitesLeft = (await admin.from('impact_sites').select('slug').like('slug', `${tag}%`)).data?.length ?? 0
  console.log(`\nCleaned up (${left} test orgs, ${sitesLeft} test sites left).`)
  console.log(`${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}
