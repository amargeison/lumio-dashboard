// The weekly newsletter and the image pipeline, end to end against a running app, with
// real sessions. Two throwaway orgs (A and B), a coach of A; everything is deleted at the
// end, files included. Touches no real org. Email is never sent: run the server with
//   IMPACT_COMMS_DRY=on IMPACT_COMMS_DRY_USAGE='{"daily":74,"monthly":10}' IMPACT_SENDING_OFF=weeklytest-off
// (74 used: one email left today for bulk email after the 25 kept back, and one org with
// sending switched off), then:
//   BASE=http://localhost:3077 node scripts/impact-weekly-test.mjs
// With AI=on it also makes one real "Weekly newsletter (full)" AI call (a few pence).

import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

try {
  const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  for (const line of env.split('\n')) { const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '') }
} catch { /* ignore */ }
const sharp = createRequire(import.meta.url)('sharp')
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/+$/, '')
if (!SB || !KEY || !ANON) { console.error('Missing Supabase env'); process.exit(2) }
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('Run this against a local server only.'); process.exit(2) }
const DEV = process.env.DEV_ACCESS_PIN ? `lumio_dev_access=${process.env.DEV_ACCESS_PIN}` : ''

const admin = createClient(SB, KEY, { auth: { persistSession: false } })
const tag = `weeklytest-${Date.now()}`
let pass = 0, fail = 0
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗ FAIL:', name, detail) } }
const users = [], orgs = []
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
async function hq(letter, settings = {}, fixedSlug = null) {
  const u = await user(letter)
  const slug = fixedSlug ?? `${tag}-${letter}`
  await admin.from('sports_profiles').upsert({ id: u.id, sport: 'impact', display_name: slug, portal_slug: slug })
  const o = await admin.from('impact_orgs').insert({ slug, hq_id: u.id, settings: { org: `Org ${letter.toUpperCase()}`, ...settings } })
  if (o.error) throw o.error
  orgs.push(u.id)
  return { ...u, slug }
}
const upload = async (who, buf, { alt = 'Two adults rallying on an empty court', consent = 'yes', name = 'p.jpg', type = 'image/jpeg' } = {}) => {
  const f = new FormData()
  f.append('file', new Blob([buf], { type }), name)
  if (alt !== null) f.append('alt', alt)
  if (consent !== null) f.append('consent', consent)
  return who.api('/api/impact/media', { method: 'POST', body: f })
}
const gpsJpeg = () => sharp({ create: { width: 2600, height: 1400, channels: 3, background: { r: 30, g: 120, b: 60 } } }).jpeg({ quality: 85 })
  .withExif({ IFD0: { Make: 'SecretCam', Model: 'Model X', ImageDescription: 'Sam at the park' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 24/1 1234/100', GPSLongitudeRef: 'W', GPSLongitude: '0/1 11/1 3000/100' } })
  .toBuffer()

async function main() {
  const A = await hq('a', {
    newsletter: { registerUrl: 'https://example.org/register', whyCome: ['All abilities welcome'], colour: '#D7262C', optInReason: 'You signed up.' },
    social: { facebook: 'https://www.facebook.com/example/' },
  })
  const B = await hq('b')
  const C = await user('c')
  const { data: staff } = await admin.from('tp_staff').insert({ hq_id: A.id, name: 'Coach C', role: 'coach' }).select('id').single()
  await admin.from('impact_members').insert({ user_id: C.id, hq_id: A.id, role: 'coach', staff_id: staff.id, accepted_at: new Date().toISOString() })
  const { data: partner } = await admin.from('impact_partners').insert({ hq_id: A.id, name: 'Test Partner', url: 'https://partner.example/', description: 'Helps with inclusive sessions.' }).select('id').single()
  const { data: spot } = await admin.from('impact_partners').insert({ hq_id: A.id, name: 'Spot Partner', url: 'https://spot.example/', description: 'Funds our weekend sessions.' }).select('id').single()
  const { data: vs, error: vErr } = await admin.from('tp_venues').insert([
    { hq_id: A.id, name: 'Alpha Courts', town: 'Leeds', session_day: 'Saturday', session_time: '10am-11am', status: 'running', external_url: 'https://book.example/alpha', inclusive: false, partner_id: null },
    { hq_id: A.id, name: 'Beta Park', town: 'Leeds', session_day: 'Sunday', session_time: '1pm-2pm', status: 'running', partner_id: partner.id, inclusive: true, external_url: null },
    { hq_id: A.id, name: 'Gamma Club', town: 'Oxford', session_day: null, session_time: null, status: 'coming_soon', external_url: null, inclusive: false, partner_id: null },
    // No day set: always listed (as "no session this week"), so its partner's note is always shown.
    { hq_id: A.id, name: 'Delta Hall', town: 'York', session_day: null, session_time: null, status: 'running', partner_id: partner.id, inclusive: true, external_url: null },
  ]).select('id, name')
  if (!vs) throw new Error(`venues: ${vErr?.message}`)
  await admin.from('tp_venues').insert({ hq_id: B.id, name: 'B Secret Venue', town: 'York', session_day: 'Saturday', status: 'running' })
  const { data: review } = await admin.from('impact_reviews').insert({ hq_id: A.id, quote: 'Brilliant fun for all of us!', first_name: 'Sarah', venue_id: vs[1].id, permission: true }).select('id').single()
  await admin.from('tp_families').insert({ hq_id: A.id, guardian_name: `Fam ${tag}`, email: `fam-${tag}@lumio.test`, consent_data: true, consent_at: new Date().toISOString(), opt_in_email: true, community_venue_id: vs[1].id })

  console.log('Image upload: consent, alt text, real images only, metadata stripped')
  const jpg = await gpsJpeg()
  ok('input photo carries GPS and camera data', (await sharp(jpg).metadata()).exif?.toString('latin1').includes('SecretCam'))
  let r = await upload(A, jpg, { consent: null })
  ok('no consent tick: refused', r.status === 400 && (await json(r)).field === 'consent')
  r = await upload(A, jpg, { alt: '   ' })
  ok('no alt text: refused', r.status === 400 && (await json(r)).field === 'alt')
  r = await upload(A, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), { name: 'x.jpg' })
  ok('an SVG named .jpg: refused', r.status === 415)
  r = await upload(C, jpg)
  ok('a coach can’t upload', r.status === 403)
  r = await upload(A, jpg)
  const up = await json(r)
  ok('HQ uploads with alt and consent', r.status === 200 && !!up.image?.id, JSON.stringify(up))
  const IMG = up.image.id
  const { data: row } = await admin.from('impact_media').select('*').eq('id', IMG).single()
  ok('recorded: who uploaded it and the consent tick', row.uploaded_by === A.id && row.consent_confirmed === true && row.site_id === null)
  ok('stored at most 2,000 px wide', row.width === 2000 && up.image.width === 2000)
  const stored = Buffer.from(await (await admin.storage.from('impact-media').download(row.path)).data.arrayBuffer())
  const sm = await sharp(stored).metadata()
  ok('stored as WebP', sm.format === 'webp')
  ok('stored file: no EXIF, no GPS, no XMP, no ICC', sm.exif === undefined && sm.xmp === undefined && sm.icc === undefined && sm.iptc === undefined)
  ok('stored file: no camera or description text anywhere', !['SecretCam', 'Model X', 'Sam at the park', 'Exif'].some(s => stored.toString('latin1').includes(s)))
  ok('stored path is fixed names only', row.path === `${A.id}/${IMG}.webp`)

  console.log('Library: per org and role')
  const libA = await json(await A.api('/api/impact/media'))
  ok('A’s library lists it with a preview link', libA.images?.some(m => m.id === IMG && m.preview))
  const libB = await json(await B.api('/api/impact/media'))
  ok('B’s library doesn’t', Array.isArray(libB.images) && !libB.images.some(m => m.id === IMG))
  ok('a coach can’t see the library', (await C.api('/api/impact/media')).status === 403)
  const prev = libA.images.find(m => m.id === IMG).preview
  const pr = await fetch(`${BASE}${prev}`, { headers: { cookie: DEV } })
  ok('signed preview works without a login', pr.status === 200 && pr.headers.get('content-type') === 'image/webp')
  ok('tampered preview link: 404', (await fetch(`${BASE}${prev.replace(/s=./, 's=X')}`, { headers: { cookie: DEV } })).status === 404)
  ok('B can’t change A’s alt text', ((await B.db.from('impact_media').update({ alt: 'hacked' }).eq('id', IMG).select('id')).data ?? []).length === 0)
  ok('B can’t withdraw A’s photo', (await B.api(`/api/impact/media/${IMG}/withdraw`, { method: 'POST' })).status === 404)
  ok('a coach can’t withdraw it', (await C.api(`/api/impact/media/${IMG}/withdraw`, { method: 'POST' })).status === 403)

  console.log('Weekly newsletter: records, preview, test and send (dry)')
  const wd = await json(await A.api('/api/impact/comms/weekly', { method: 'POST', body: JSON.stringify({ content: { hero: { media: IMG } } }) }))
  ok('A’s builder data: its venues, partners and review', wd.data?.venues?.length === 4 && wd.data.partners.length === 2 && wd.data.reviews.length === 1)
  ok('builder data is as of now: UK date and time', /^\d{4}-\d{2}-\d{2}$/.test(wd.data?.today ?? '') && /^\d{2}:\d{2}$/.test(wd.data?.time ?? ''))
  ok('builder says A may send to families', wd.sending === true)
  const later = new Date(Date.now() + 3 * 86_400_000)
  const wdLater = await json(await A.api('/api/impact/comms/weekly', { method: 'POST', body: JSON.stringify({ content: {}, sendAt: later.toISOString() }) }))
  ok('scheduled: the builder works it out for the send time', wdLater.data?.today === new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(later))
  ok('builder data never includes B’s venues', !JSON.stringify(wd).includes('B Secret Venue'))
  ok('builder gets a preview link for the hero photo', !!wd.data?.images?.[IMG]?.url?.startsWith(`/api/impact/media/${IMG}?`))
  const wdB = await json(await B.api('/api/impact/comms/weekly', { method: 'POST', body: JSON.stringify({ content: { hero: { media: IMG } } }) }))
  ok('B naming A’s photo gets nothing', !wdB.data?.images?.[IMG] && !JSON.stringify(wdB).includes('Alpha Courts'))
  ok('a coach can’t load it', (await C.api('/api/impact/comms/weekly', { method: 'POST', body: '{}' })).status === 403)

  const content = { hero: { media: IMG }, heroHeadline: 'Your community. Your court.', intro: 'Come and play.', highlights: [{ media: IMG }], reviewId: review.id, partnerId: spot.id, spotlightHeadline: 'Meet Spot Partner', closing: 'See you there!', subjects: [] }
  const { data: camp, error: cErr } = await A.db.from('impact_campaigns').insert({ hq_id: A.id, kind: 'newsletter', name: 'Weekly', subject: 'JOIN THE FAMILY FUN! 🎾', preheader: 'Free family tennis', layout: 'weekly', content, sections: [], audience: { kind: 'all', id: null }, channels: ['email'], status: 'draft' }).select('id').single()
  ok('HQ saves a weekly draft', !cErr && !!camp?.id, cErr?.message)
  ok('B can’t read it', ((await B.db.from('impact_campaigns').select('id').eq('id', camp.id)).data ?? []).length === 0)
  r = await A.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'test', id: camp.id, previewVenue: vs[1].id }) })
  const t = await json(r)
  ok('"Send me a test" works (dry server: nothing really sent)', r.status === 200 && t.ok === true, JSON.stringify(t))
  const { data: afterTest } = await admin.from('impact_media').select('public_path').eq('id', IMG).single()
  ok('the email used a public copy, under a random name', /^[0-9a-f-]{36}\/[0-9a-f]{32}\.webp$/.test(afterTest.public_path ?? '') && !afterTest.public_path.includes(IMG))
  const pubUrl = `${SB}/storage/v1/object/public/impact-media-public/${afterTest.public_path}`
  const pubRes = await fetch(pubUrl)
  ok('public copy loads without a login (as an email needs)', pubRes.status === 200)
  ok('public copy is cached for 5 minutes at most', /max-age=300\b/.test(pubRes.headers.get('cache-control') ?? ''), pubRes.headers.get('cache-control'))
  r = await A.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'send', id: camp.id }) })
  const s = await json(r)
  ok('Send now: the family gets it (dry)', r.status === 200 && s.sent === 1, JSON.stringify(s))
  // An empty intro can't be sent.
  const { data: bad } = await A.db.from('impact_campaigns').insert({ hq_id: A.id, kind: 'newsletter', name: 'Bad', subject: 'X', layout: 'weekly', content: { intro: '' }, sections: [], audience: { kind: 'all', id: null }, channels: ['email'], status: 'draft' }).select('id').single()
  const br = await A.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'test', id: bad.id }) })
  ok('a weekly newsletter with no intro is refused', br.status === 400 && /intro/.test((await json(br)).error ?? ''))

  console.log('Words that don’t fit the send time; spotlight already shown as the note')
  const uk = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]))
  const wrong = uk.weekday === 'Sunday' && +uk.hour >= 17 ? 'this weekend' : 'next weekend'
  const mk = async (o) => (await A.db.from('impact_campaigns').insert({ hq_id: A.id, kind: 'newsletter', name: 'Check', subject: 'FUN 🎾', layout: 'weekly', content: { ...content, ...o }, sections: [], audience: { kind: 'all', id: null }, channels: ['email'], status: 'draft' }).select('id').single()).data
  const timing = await mk({ intro: `Free family tennis ${wrong}!` })
  r = await A.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'test', id: timing.id }) })
  let e = (await json(r)).error ?? ''
  ok(`an intro saying “${wrong}” now is refused, with why`, r.status === 400 && e.includes(`The intro says “${wrong}”`), e)
  const dup = await mk({ partnerId: partner.id, spotlightHeadline: 'Meet Test Partner' })
  r = await A.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'send', id: dup.id }) })
  e = (await json(r)).error ?? ''
  ok('a spotlight on the partner already shown as the * note is refused', r.status === 400 && /already shown as the \* note/.test(e), e)
  ok('…and stays a draft', (await admin.from('impact_campaigns').select('status').eq('id', dup.id).single()).data.status === 'draft')

  console.log('Email allowance (simulated: 74 of 100 used, 25 kept back, so 1 left for bulk) and the sending switch')
  const started = new Date(Date.now() - 60_000).toISOString()
  const st = await json(await A.api('/api/impact/settings/status'))
  ok('Integrations shows the account’s allowance', st.allowance?.daily?.used === 74 && st.reserve?.daily === 25 && st.reserve?.monthly === 300 && st.allowance.daily.limit === 100 && st.allowance.monthly.limit === 3000, JSON.stringify(st.allowance))
  ok('Integrations says A may send', st.newsletterSending === true)
  const E = await hq('e', { newsletter: { registerUrl: 'https://example.org/register' } })
  await admin.from('tp_families').insert([1, 2].map(n => ({ hq_id: E.id, guardian_name: `E${n} ${tag}`, email: `e${n}-${tag}@lumio.test`, consent_data: true, consent_at: new Date().toISOString(), opt_in_email: true })))
  const au = await json(await E.api('/api/impact/comms/audience', { method: 'POST', body: JSON.stringify({ audience: { kind: 'all', id: null } }) }))
  ok('the wizard knows how many emails are left', au.reachable === 2 && au.emailsLeft === 1 && au.sending === true, JSON.stringify({ r: au.reachable, l: au.emailsLeft, s: au.sending }))
  const { data: big } = await E.db.from('impact_campaigns').insert({ hq_id: E.id, kind: 'newsletter', name: 'Big', subject: 'FUN 🎾', layout: 'weekly', content: { intro: 'Come and play.' }, sections: [], audience: { kind: 'all', id: null }, channels: ['email'], status: 'draft' }).select('id').single()
  r = await E.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'send', id: big.id }) })
  e = (await json(r)).error ?? ''
  ok('2 families with 1 email left: refused whole, with a clear message', r.status === 429 && e.startsWith('Not sent: this newsletter would go to 2 families, but only 1 of today’s 100 emails are left for newsletters') && e.includes('kept for sign-in codes') && e.includes('Nothing was sent'), e)
  ok('…nothing queued or sent, still a draft', (await admin.from('impact_campaign_recipients').select('id').eq('campaign_id', big.id)).data.length === 0 && (await admin.from('impact_campaigns').select('status').eq('id', big.id).single()).data.status === 'draft')
  r = await E.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'test', id: big.id }) })
  ok('a test (1 email) still fits', r.status === 200, JSON.stringify(await json(r)))

  const D = await hq('d', { newsletter: { registerUrl: 'https://example.org/register' } }, 'weeklytest-off')
  await admin.from('tp_families').insert({ hq_id: D.id, guardian_name: `D ${tag}`, email: `d-${tag}@lumio.test`, consent_data: true, consent_at: new Date().toISOString(), opt_in_email: true })
  const { data: dc } = await D.db.from('impact_campaigns').insert({ hq_id: D.id, kind: 'newsletter', name: 'Off', subject: 'FUN 🎾', layout: 'weekly', content: { intro: 'Come and play.' }, sections: [], audience: { kind: 'all', id: null }, channels: ['email'], status: 'draft' }).select('id').single()
  r = await D.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'test', id: dc.id }) })
  ok('sending switched off: the HQ can still send itself a test', r.status === 200, JSON.stringify(await json(r)))
  r = await D.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'send', id: dc.id }) })
  e = (await json(r)).error ?? ''
  ok('…but Send now is refused, with why', r.status === 403 && /switched off for this organisation/.test(e), e)
  ok('…nothing queued, still a draft', (await admin.from('impact_campaign_recipients').select('id').eq('campaign_id', dc.id)).data.length === 0 && (await admin.from('impact_campaigns').select('status').eq('id', dc.id).single()).data.status === 'draft')
  ok('…the builder, wizard and Integrations all say so', (await json(await D.api('/api/impact/comms/weekly', { method: 'POST', body: '{}' }))).sending === false
    && (await json(await D.api('/api/impact/comms/audience', { method: 'POST', body: JSON.stringify({ audience: { kind: 'all', id: null } }) }))).sending === false
    && (await json(await D.api('/api/impact/settings/status'))).newsletterSending === false)
  // The switch can't be flipped from the portal: it isn't in the org's settings at all.
  await D.db.from('impact_orgs').update({ settings: { newsletter: { registerUrl: 'https://example.org/register' }, sending: true, newsletterSending: true } }).eq('hq_id', D.id)
  r = await D.api('/api/impact/comms/campaign', { method: 'POST', body: JSON.stringify({ action: 'send', id: dc.id }) })
  ok('…and writing settings from the browser doesn’t switch it on', r.status === 403)

  // The scheduler's send path (continueSend), called directly with the same rules (never the live cron route).
  process.env.IMPACT_COMMS_DRY = 'on'
  process.env.IMPACT_SENDING_OFF = 'weeklytest-off'
  process.env.IMPACT_COMMS_DRY_USAGE = '{"daily":74,"monthly":10}'
  await import('../tests/impact/brackenmoor.mjs')
  const CS = await import('../src/lib/impact/comms-server.ts')
  const orgOf = async h => (await admin.from('impact_orgs').select('hq_id, slug, settings').eq('hq_id', h).single()).data
  let claimed = await CS.claimCampaign(admin, D.id, dc.id, ['draft'])
  let res = await CS.continueSend(admin, await orgOf(D.id), claimed)
  ok('scheduler path: switched-off org refused, nothing sent', res.sent === 0 && /switched off/.test(res.error ?? '') && (await admin.from('impact_campaign_recipients').select('id').eq('campaign_id', dc.id)).data.length === 0, JSON.stringify(res))
  claimed = await CS.claimCampaign(admin, E.id, big.id, ['draft'])
  res = await CS.continueSend(admin, await orgOf(E.id), claimed)
  ok('scheduler path: over the allowance refused whole, nothing queued', res.sent === 0 && /^Not sent: this newsletter would go to 2 families/.test(res.error ?? '') && (await admin.from('impact_campaign_recipients').select('id').eq('campaign_id', big.id)).data.length === 0, JSON.stringify(res))
  ok('…the newsletter shows why', /^Not sent/.test((await admin.from('impact_campaigns').select('error').eq('id', big.id).single()).data.error ?? ''))

  console.log('Automations: the same allowance check, whole runs only, retried next day')
  const AS = await import('../src/lib/impact/automation-server.ts')
  await admin.from('impact_automations').insert({ hq_id: E.id, kind: 'welcome', enabled: true, config: { since: started } })
  const dryRun = await AS.runAutomations(admin, await orgOf(E.id), { dry: true })
  ok('dry run: 2 welcomes due, and it says they’d be held', dryRun.would?.length === 2 && /^Held: 2 automation emails due, but only 1/.test(dryRun.held?.reason ?? ''), JSON.stringify(dryRun))
  let run = await AS.runAutomations(admin, await orgOf(E.id), { dry: false })
  ok('over the allowance: none sent, held with why and until when', run.sent === 0 && run.failed === 0 && /kept for sign-in codes/.test(run.held?.reason ?? '') && !!run.held?.until && Date.parse(run.held.until) > Date.now(), JSON.stringify(run))
  ok('…nothing claimed or logged as sent (never a partial batch)', (await admin.from('impact_automation_sends').select('id').eq('hq_id', E.id).neq('status', 'skipped')).data.length === 0 && (await admin.from('impact_messages').select('id').eq('hq_id', E.id)).data.length === 0)
  process.env.IMPACT_COMMS_DRY_USAGE = '{"daily":0,"monthly":0}'
  run = await AS.runAutomations(admin, await orgOf(E.id), { dry: false })
  ok('…and stays held until the next day, even if the count drops', run.sent === 0 && !!run.held, JSON.stringify(run))
  const F = await hq('f', {})
  await admin.from('tp_families').insert({ hq_id: F.id, guardian_name: `F ${tag}`, email: `f-${tag}@lumio.test`, consent_data: true, consent_at: new Date().toISOString(), opt_in_email: true })
  await admin.from('impact_automations').insert({ hq_id: F.id, kind: 'welcome', enabled: true, config: { since: started } })
  process.env.IMPACT_COMMS_DRY_USAGE = '{"daily":74,"monthly":10}'
  run = await AS.runAutomations(admin, await orgOf(F.id), { dry: false })
  ok('a run that fits (1 due, 1 left) goes as normal (dry server: nothing really sent)', run.sent === 1 && !run.held, JSON.stringify(run))

  console.log('Automations: the sending switch (IMPACT_SENDING_OFF) covers them too')
  await admin.from('tp_families').insert({ hq_id: D.id, guardian_name: `D2 ${tag}`, email: `d2-${tag}@lumio.test`, consent_data: true, consent_at: new Date().toISOString(), opt_in_email: true })
  await admin.from('impact_automations').insert({ hq_id: D.id, kind: 'welcome', enabled: true, config: { since: started } })
  run = await AS.runAutomations(admin, await orgOf(D.id), { dry: false })
  ok('switched-off org: automations send nothing and record nothing, and say why', run.sendingOff === true && run.sent === 0 && /switched off/.test(run.held?.reason ?? '') && (await admin.from('impact_automation_sends').select('id').eq('hq_id', D.id)).data.length === 0, JSON.stringify(run))
  ok('…its dry run says so too', (await AS.runAutomations(admin, await orgOf(D.id), { dry: true })).sendingOff === true)
  r = await D.api('/api/impact/comms/automations', { method: 'POST', body: JSON.stringify({ action: 'test', kind: 'welcome', step: 'instant' }) })
  const at = await json(r)
  ok('…but "Send me a test" for an automation still works, to the HQ only', r.status === 200 && at.to === D.email, JSON.stringify(at))
  ok('a coach can’t send an automation test', (await C.api('/api/impact/comms/automations', { method: 'POST', body: JSON.stringify({ action: 'test', kind: 'welcome' }) })).status === 403)

  if (process.env.AI === 'on') {
    console.log('AI: Weekly newsletter (full)')
    const ai = await json(await A.api('/api/ai/impact', { method: 'POST', body: JSON.stringify({ feature: 'newsletter', angle: 'weekly_full' }) }))
    ok('AI returns subjects in capitals ending 🎾', ai.weekly?.subjects?.length > 0 && ai.weekly.subjects.every(x => x === x.toUpperCase() && x.endsWith('🎾')), JSON.stringify(ai))
    ok('AI may only pick A’s own review and partner', [null, review.id].includes(ai.weekly?.reviewId) && [null, partner.id].includes(ai.weekly?.partnerId))
    ok('AI wrote an intro', (ai.weekly?.intro ?? '').length > 20)
    ok('a coach can’t use it', (await C.api('/api/ai/impact', { method: 'POST', body: JSON.stringify({ feature: 'newsletter', angle: 'weekly_full' }) })).status === 403)
  }

  console.log('Withdraw photo')
  r = await A.api(`/api/impact/media/${IMG}/withdraw`, { method: 'POST' })
  const w = await json(r)
  ok('HQ withdraws it', r.status === 200 && w.removed?.includes('library') && w.removed?.includes('email copy'), JSON.stringify(w))
  // Checked at the source: the CDN may serve its cached copy for up to 5 minutes (cache time set on upload).
  const inFolder = async (bucket, path) => ((await admin.storage.from(bucket).list(path.split('/')[0], { limit: 1000 })).data ?? []).some(f => f.name === path.split('/')[1])
  ok('the email copy is deleted', !(await inFolder('impact-media-public', afterTest.public_path)))
  ok('the email copy no longer loads from the source', (await fetch(`${pubUrl}?check=${Date.now()}`)).status >= 400)
  ok('the library file is deleted', !(await inFolder('impact-media', row.path)))
  ok('the preview link stops working', (await fetch(`${BASE}${prev}`, { headers: { cookie: DEV } })).status === 404)
  const { data: c2 } = await admin.from('impact_campaigns').select('content').eq('id', camp.id).single()
  ok('the sent newsletter now has the placeholder', !JSON.stringify(c2.content).includes(IMG) && c2.content.hero.photoRemoved === true)
  const { data: log } = await admin.from('impact_redactions').select('kind, by_user, counts, media_id').eq('hq_id', A.id)
  ok('logged with who, not the image', log?.length === 1 && log[0].by_user === A.id && log[0].counts.publicCopy === true && !JSON.stringify(log).includes('.webp'))
  ok('the library shows it as withdrawn, with no picture', (await json(await A.api('/api/impact/media'))).images.some(m => m.id === IMG && m.withdrawn_at && m.preview === null))
}

try { await main() }
catch (e) { fail++; console.log('  ✗ FAIL: the script stopped:', e?.message ?? e) }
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
  const left = ((await admin.from('impact_orgs').select('slug').like('slug', `${tag}%`)).data?.length ?? 0) + ((await admin.from('impact_orgs').select('slug').eq('slug', 'weeklytest-off')).data?.length ?? 0)
  console.log(`\nCleaned up (${left} test orgs left).`)
  console.log(`${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}
