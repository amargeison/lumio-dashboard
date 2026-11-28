// Per-org tab title, icons and install manifest on /impact/<slug>, end to end against a
// running app. Two throwaway orgs (A with an uploaded logo, B without); everything is
// deleted at the end. Touches no real org.
//
//   BASE=http://localhost:3077 node scripts/impact-icons-test.mjs

import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { readFileSync } from 'node:fs'

try {
  const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  for (const line of env.split('\n')) { const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '') }
} catch { /* ignore */ }

const SB = process.env.NEXT_PUBLIC_SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/+$/, '')
if (!SB || !KEY || !ANON) { console.error('Missing Supabase env'); process.exit(2) }
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('Run this against a local server only.'); process.exit(2) }
const DEV = process.env.DEV_ACCESS_PIN ? `lumio_dev_access=${process.env.DEV_ACCESS_PIN}` : ''

const admin = createClient(SB, KEY, { auth: { persistSession: false } })
const tag = `icontest-${Date.now()}`
let pass = 0, fail = 0
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗ FAIL:', name, detail) } }
const users = [], orgs = [], files = []

async function signIn(email) {
  const jar = new Map()
  const db = createServerClient(SB, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: all => all.forEach(c => jar.set(c.name, c.value)) } })
  const { data: link, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (error) throw error
  const { error: otpError } = await db.auth.verifyOtp({ email, token: link.properties.email_otp, type: 'email' })
  if (otpError) throw otpError
  return () => [DEV, ...[...jar].map(([k, v]) => `${k}=${v}`)].filter(Boolean).join('; ')
}
async function hq(letter, settings) {
  const email = `${tag}_${letter}@lumio.test`
  const { data: { user: u }, error } = await admin.auth.admin.createUser({ email, email_confirm: true })
  if (error) throw error
  users.push(u.id)
  const slug = `${tag}-${letter}`
  await admin.from('sports_profiles').upsert({ id: u.id, sport: 'impact', display_name: slug, portal_slug: slug })
  const o = await admin.from('impact_orgs').insert({ slug, hq_id: u.id, settings: settings(u.id) })
  if (o.error) throw o.error
  orgs.push(u.id)
  return { id: u.id, slug, cookie: await signIn(email) }
}
const jarOf = c => typeof c === 'function' ? c() : (c ?? DEV)
const head = async (path, cookie) => {
  const html = await (await fetch(`${BASE}${path}`, { redirect: 'manual', headers: { cookie: jarOf(cookie) } })).text()
  return {
    title: html.match(/<title[^>]*>([^<]*)<\/title>/)?.[1] ?? null,
    icons: [...html.matchAll(/<link rel="icon" href="([^"]+)"/g)].map(m => m[1].replace(/&amp;/g, '&')),
    apple: html.match(/<link rel="apple-touch-icon" href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&') ?? null,
    manifest: html.match(/<link rel="manifest" href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&') ?? null,
  }
}
const get = (path, cookie) => fetch(`${BASE}${path}`, { headers: { cookie: jarOf(cookie) } })

async function main() {
  // A wide logo, so the icon is the logo centred on a square.
  const sharp = (await import('sharp')).default
  const logo = await sharp({ create: { width: 400, height: 100, channels: 3, background: '#1a6b3c' } }).png().toBuffer()
  const A = await hq('a', id => ({ org: 'Icon Org A', logoPath: `${id}/logo-1.png` }))
  const up = await admin.storage.from('impact-org-assets').upload(`${A.id}/logo-1.png`, logo, { contentType: 'image/png' })
  if (up.error) throw up.error
  files.push(`${A.id}/logo-1.png`)
  const B = await hq('b', () => ({ org: 'Icon Org B' }))

  console.log('Signed out: Lumio’s, the same for a real org and a made-up one')
  const anonA = await head(`/impact/${A.slug}`), anonX = await head(`/impact/${tag}-nobody`)
  ok('title is Lumio Impact', anonA.title === 'Lumio Impact' && anonX.title === 'Lumio Impact', JSON.stringify(anonA))
  ok('icons are Lumio’s', anonA.icons.every(i => i.startsWith('/lumio')) && anonA.manifest === '/manifest.json')
  ok('nothing tells the two apart', JSON.stringify(anonA) === JSON.stringify(anonX))

  console.log('Signed in as A’s HQ')
  const a = await head(`/impact/${A.slug}`, A.cookie)
  ok('title is the org’s name', a.title === 'Icon Org A', a.title)
  ok('tab icons are the org’s', a.icons.length === 3 && a.icons.every(i => i.startsWith(`/api/impact/icon/${A.slug}/`)), JSON.stringify(a.icons))
  ok('apple-touch-icon is the org’s', !!a.apple?.startsWith(`/api/impact/icon/${A.slug}/180`))
  ok('manifest is the org’s, signed', !!a.manifest?.startsWith(`/impact/${A.slug}/manifest.webmanifest?k=`))
  const m = await (await get(a.manifest)).json().catch(() => ({}))
  ok('manifest names the org and opens its portal', m.name === 'Icon Org A' && m.start_url === `/impact/${A.slug}` && m.icons?.length === 3, JSON.stringify(m))
  const icon = Buffer.from(await (await get(a.apple)).arrayBuffer())
  const meta = await sharp(icon).metadata()
  ok('apple icon is a 180 px square PNG', meta.format === 'png' && meta.width === 180 && meta.height === 180)
  const { data: px } = await sharp(icon).raw().toBuffer({ resolveWithObject: true })
  const mid = (90 * 180 + 90) * meta.channels
  ok('it is the logo (green in the middle, white padding at the corner)', px[mid + 1] > px[mid] && px[0] === 255 && px[1] === 255)
  ok('manifest refused with another org’s key', (await get(`/impact/${B.slug}/manifest.webmanifest?k=${a.manifest.split('k=')[1]}`)).status === 404)
  ok('manifest refused with no key', (await get(`/impact/${A.slug}/manifest.webmanifest`)).status === 404)

  console.log('Signed in as B’s HQ, visiting A')
  const ba = await head(`/impact/${A.slug}`, B.cookie)
  ok('B sees Lumio’s on A’s address', ba.title === 'Lumio Impact' && ba.manifest === '/manifest.json', JSON.stringify(ba))
  const b = await head(`/impact/${B.slug}`, B.cookie)
  ok('B’s own portal has B’s name', b.title === 'Icon Org B')
  const lumio = Buffer.from(await (await get(`/api/impact/icon/${B.slug}/32`)).arrayBuffer())
  const nobody = Buffer.from(await (await get(`/api/impact/icon/${tag}-nobody/32`)).arrayBuffer())
  ok('an org with no logo falls back to Lumio’s icon', lumio.equals(nobody))
}

try {
  await main()
} catch (e) {
  fail++
  console.error('  ✗ ERROR:', e)
} finally {
  if (files.length) await admin.storage.from('impact-org-assets').remove(files)
  for (const id of orgs) await admin.from('impact_orgs').delete().eq('hq_id', id)
  for (const id of users) { await admin.from('sports_profiles').delete().eq('id', id); await admin.auth.admin.deleteUser(id) }
  console.log(`\n${pass} passed, ${fail} failed (throwaway orgs removed)`)
  process.exit(fail ? 1 : 0)
}
