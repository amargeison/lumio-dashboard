// The Website editor across organisations, end to end against a running app (throwaway
// orgs only): the editor's own address for every kind of visitor, the site switcher
// reaching another org's site only for its members, each org's data kept from the other,
// imported photos (consent pending, confirmed by the org's HQ only) and the rules that
// keep unconfirmed photos and figures off a public site. Everything is deleted at the end.
//
// Run the server with a scratch folder for the sites:
//   IMPACT_SITES_ROOT=/tmp/…/sites DEV_ACCESS_PIN= npx next start -p 3077
// then:  SITES_ROOT=/tmp/…/sites BASE=http://localhost:3077 node scripts/impact-website-orgs-test.mjs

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
const tag = `weborgs-${Date.now()}`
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

await import('../tests/impact/brackenmoor.mjs')
const M = await import('../src/lib/impact/media-server.ts')

async function main() {
  // A: an org like Ten Project. F: one like the Foundation (Website module only). X: a Lumio
  // admin of both. A's HQ is not a member of F. C/P: A's coach and parent. W: F's website editor.
  const A = await hq('a', { modules: { website: true } })
  const F = await hq('f', { modules: { website: true, schools: false, families: false, comms: false } })
  const Off = await hq('o')
  const X = await user('x'), W = await user('w'), C = await user('c'), P = await user('p')
  const now = new Date().toISOString()
  await admin.from('impact_members').insert([{ user_id: X.id, hq_id: A.id, role: 'admin', accepted_at: now }, { user_id: X.id, hq_id: F.id, role: 'admin', accepted_at: now }, { user_id: W.id, hq_id: F.id, role: 'website', accepted_at: now }])
  const { data: staff } = await admin.from('tp_staff').insert({ hq_id: A.id, name: 'Coach C', role: 'coach' }).select('id').single()
  const { data: fam } = await admin.from('tp_families').insert({ hq_id: A.id, guardian_name: `Fam ${tag}`, email: `fam-${tag}@lumio.test`, consent_data: true, opt_in_email: true }).select('id').single()
  await admin.from('impact_members').insert([{ user_id: C.id, hq_id: A.id, role: 'coach', staff_id: staff.id, accepted_at: now }, { user_id: P.id, hq_id: A.id, role: 'parent', family_id: fam.id, accepted_at: now }])
  await admin.from('tp_venues').insert({ hq_id: A.id, name: 'A Secret Venue', town: 'Leeds', session_day: 'Saturday', status: 'running', inclusive: false, partner_id: null, external_url: null })
  const SA = await makeSite(A, 'a', { portal_links: true })
  const SF = await makeSite(F, 'f', { note: 'a separate charity', blocked_hosts: ['tenproject.org.uk', 'lumiosports.com'] })
  await makeSite(Off, 'o')

  console.log('The editor’s own address: /impact/<org>/editor')
  const acc = (who, org) => (who ? who.api(`/api/impact/website/access?org=${org}`) : fetch(`${BASE}/api/impact/website/access?org=${org}`, { headers: { cookie: DEV } }))
  ok('signed out: asked to sign in (401), nothing about the org', (await acc(null, A.slug)).status === 401)
  ok('signed out, an org that doesn’t exist: the same 401', (await acc(null, `${tag}-nope`)).status === 401)
  for (const [who, name] of [[C, 'A’s coach'], [P, 'A’s parent'], [F, 'another org’s HQ'], [W, 'another org’s website editor']]) {
    const r = await acc(who, A.slug)
    ok(`${name}: the same not-found as for an org that doesn’t exist`, r.status === 404 && (await acc(who, `${tag}-nope`)).status === 404)
  }
  let r = await acc(A, A.slug)
  ok('A’s HQ: in, starting on A’s own site', r.status === 200 && (await json(r)).site === SA.slug)
  ok('a Lumio admin of both: in, at either org', (await acc(X, A.slug)).status === 200 && (await acc(X, F.slug)).status === 200)
  r = await acc(W, F.slug)
  ok('F’s website editor: in at F, starting on F’s site', r.status === 200 && (await json(r)).site === SF.slug)
  ok('module off: its own HQ gets the same not-found', (await acc(Off, Off.slug)).status === 404)
  r = await fetch(`${BASE}/impact/${A.slug}/editor/${SA.slug}/about`, { headers: { cookie: DEV } })
  const shell = await r.text()
  ok('signed out, the page itself: the generic title, no org name', r.status === 200 && /<title>Lumio Impact<\/title>/.test(shell) && !shell.includes('Org A'))

  console.log('The switcher: other orgs’ sites only for their members')
  const list = async who => ((await json(await who.api('/api/impact/website'))).sites ?? []).map(s => s.slug).sort()
  ok('A’s HQ sees only A’s site (not F’s)', JSON.stringify(await list(A)) === JSON.stringify([SA.slug]))
  ok('the admin of both sees both', JSON.stringify(await list(X)) === JSON.stringify([SA.slug, SF.slug].sort()))
  ok('F’s website editor sees only F’s', JSON.stringify(await list(W)) === JSON.stringify([SF.slug]))
  r = await X.api(`/api/impact/website?site=${SF.id}`)
  const sf = await json(r)
  ok('switching to F: F’s strip and note, F’s blocked links', r.status === 200 && sf.site.note === 'a separate charity' && sf.site.blockedHosts.includes('tenproject.org.uk'))
  ok('…and F’s page has no Join / Parent app buttons', sf.site.portalLinks === false)

  console.log('Each org’s data kept from the other')
  ok('A’s HQ can’t open F’s site', (await A.api(`/api/impact/website?site=${SF.id}`)).status === 404)
  ok('F’s HQ can’t open A’s site', (await F.api(`/api/impact/website?site=${SA.id}`)).status === 404)
  ok('F can’t read A’s families or venues', ((await F.db.from('tp_families').select('id').eq('hq_id', A.id)).data ?? []).length === 0 && ((await F.db.from('tp_venues').select('id').eq('hq_id', A.id)).data ?? []).length === 0)
  ok('F’s website editor can’t read A’s families, venues or pages', ((await W.db.from('tp_families').select('id')).data ?? []).length === 0 && ((await W.db.from('tp_venues').select('id')).data ?? []).length === 0 && ((await W.db.from('impact_site_pages').select('id').eq('site_id', SA.id)).data ?? []).length === 0)
  ok('A can’t read F’s pages or photos', ((await A.db.from('impact_site_pages').select('id').eq('site_id', SF.id)).data ?? []).length === 0 && ((await A.db.from('impact_media').select('id').eq('hq_id', F.id)).data ?? []).length === 0)
  r = await post(W, { site: SF.id, action: 'create', title: 'Home', path: '' })
  const fHome = (await json(r)).page
  ok('F’s website editor makes F’s home page', r.status === 200)
  const sessionsF = (await json(await W.api(`/api/impact/website?site=${SF.id}`))).sessions
  ok('F’s Sessions block gets none of A’s venues', Array.isArray(sessionsF) && !JSON.stringify(sessionsF).includes('A Secret Venue'))
  ok('F’s page can’t link to tenproject.org.uk or the portal', /can’t link to/.test((await json(await post(W, { site: SF.id, action: 'save', page: fHome.id, blocks: [{ id: 'b', type: 'button', label: 'Go', link: { kind: 'url', url: 'https://www.lumiosports.com/impact/x' } }], details: { path: '', title: 'Home' } }))).error ?? ''))

  console.log('Imported photos: consent pending, confirmed by the org’s HQ only')
  const jpg = await sharp({ create: { width: 1200, height: 600, channels: 3, background: { r: 40, g: 120, b: 200 } } }).jpeg().withExif({ IFD0: { Make: 'SecretCam' } }).toBuffer()
  const saved = await M.saveImage(admin, { hqId: F.id, siteId: SF.id, by: X.id, alt: 'Children at a session', consent: false, image: await M.processImage(new Uint8Array(jpg)), imported: { from: 'https://www.lumiosports.com/tenprojectfoundation/', people: true, note: 'Harry to confirm photo consent' } })
  const lib = await json(await W.api(`/api/impact/website/media?site=${SF.id}`))
  const im = lib.images?.find(i => i.id === saved.id)
  ok('the library shows it as imported, consent pending, with the note', im?.source === 'import' && im.consent_pending === true && im.consent_note === 'Harry to confirm photo consent' && im.imported_from?.startsWith('https://'))
  const { data: row } = await admin.from('impact_media').select('uploaded_by, consent_confirmed, path').eq('id', saved.id).single()
  ok('…recorded with the importer as uploader, not as consented', row.uploaded_by === X.id && row.consent_confirmed === false)
  const stored = Buffer.from(await (await admin.storage.from('impact-media').download(row.path)).data.arrayBuffer())
  ok('…metadata stripped as usual', !stored.toString('latin1').includes('SecretCam'))
  await post(W, { site: SF.id, action: 'save', page: fHome.id, blocks: [{ id: 'h', type: 'hero', title: 'Hello', media: saved.id, alt: 'Children at a session', buttons: [], size: 'large' }, { id: 's', type: 'stats', items: [{ value: '13,000+', label: 'families', url: '', unconfirmed: true, note: 'Check with Harry' }] }], details: { path: '', title: 'Home' } })
  r = await post(W, { site: SF.id, action: 'publish' })
  ok('a private (noindex) preview site publishes with them (shown “to be confirmed”)', r.status === 200 && (await json(r)).ok)
  await admin.from('impact_sites').update({ noindex: false }).eq('id', SF.id)
  r = await post(W, { site: SF.id, action: 'publish' })
  let e = (await json(r)).error ?? ''
  ok('a public site won’t publish an unconfirmed figure', r.status === 400 && /to be confirmed/.test(e), e)
  await post(W, { site: SF.id, action: 'save', page: fHome.id, blocks: [{ id: 'h', type: 'hero', title: 'Hello', media: saved.id, alt: 'Children at a session', buttons: [], size: 'large' }], details: { path: '', title: 'Home' } })
  r = await post(W, { site: SF.id, action: 'publish' })
  e = (await json(r)).error ?? ''
  ok('…nor a photo whose consent isn’t confirmed', r.status === 400 && /photo consent confirming/.test(e), e)
  const confirm = who => who.api('/api/impact/website/media', { method: 'PATCH', body: JSON.stringify({ site: SF.id, id: saved.id, action: 'confirm-consent' }) })
  ok('F’s website editor can’t confirm consent', (await confirm(W)).status === 403)
  ok('A’s HQ can’t either (not F’s)', (await confirm(A)).status === 404)
  ok('the org’s admin confirms it, recorded with who and when', (await confirm(X)).status === 200 && await admin.from('impact_media').select('consent_confirmed, consent_pending, consent_confirmed_by, consent_confirmed_at').eq('id', saved.id).single().then(x => x.data.consent_confirmed && !x.data.consent_pending && x.data.consent_confirmed_by === X.id && !!x.data.consent_confirmed_at))
  r = await post(W, { site: SF.id, action: 'publish' })
  ok('…and now the public site publishes', r.status === 200)
  await admin.from('impact_sites').update({ noindex: true }).eq('id', SF.id)
  r = await X.api(`/api/impact/media/${saved.id}/withdraw`, { method: 'POST', headers: { 'x-impact-hq': F.id } })
  ok('withdraw from the editor while the portal is another org’s: goes to the photo’s own org', r.status === 200 && (await json(r)).counts?.sitesRepublished === 1)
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
