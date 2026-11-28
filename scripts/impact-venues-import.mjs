// Venues, partners and newsletter settings for one org, from a venues CSV and a small
// JSON file. A DRY RUN unless --apply is given: it prints exactly what would be written
// and changes nothing.
//
//   node scripts/impact-venues-import.mjs --org <slug> --csv venues.csv --seed seed.json [--apply]
//
// CSV columns: venue,town,postcode,day,time,status,partner,partner_url,booking_url,inclusive_session,notes
//   (notes are for the person importing and are not stored)
//   status: running | coming_soon | paused. booking_url: https only (left empty if not).
// seed.json: { "partners": [{ "name", "url", "description" }], "social": { facebook, x, instagram, youtube, website },
//              "newsletter": { "registerUrl", "whyCome": [..], "optInReason" }, "icon": "/<square-mark>.png" (optional) }
// Partners are matched by name (any case); venues by name. --apply refuses to touch a venue
// or partner that already exists with different details: it reports them instead.

import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const arg = k => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null }
const APPLY = process.argv.includes('--apply')
const slug = arg('org'), csvPath = arg('csv'), seedPath = arg('seed')
if (!slug || !csvPath || !seedPath) { console.error('Usage: --org <slug> --csv <file> --seed <file> [--apply]'); process.exit(2) }
try {
  const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  for (const line of env.split('\n')) { const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '') }
} catch { /* ignore */ }
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch }
    else if (ch === '"') q = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  const [head, ...body] = rows.filter(r => r.some(c => c.trim()))
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])))
}
const https = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.toString() : null } catch { return null } }
const STATUSES = ['running', 'coming_soon', 'paused']
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const seed = JSON.parse(readFileSync(seedPath, 'utf8'))
const csv = parseCsv(readFileSync(csvPath, 'utf8'))
const problems = []
const venues = csv.map(r => {
  const status = STATUSES.includes(r.status) ? r.status : null
  if (!status) problems.push(`${r.venue}: unknown status "${r.status}"`)
  if (r.day && !DAYS.includes(r.day)) problems.push(`${r.venue}: unknown day "${r.day}"`)
  const booking = r.booking_url ? https(r.booking_url) : null
  if (r.booking_url && !booking) problems.push(`${r.venue}: booking link isn't https, left empty`)
  return { name: r.venue, town: r.town || null, postcode: r.postcode || null, session_day: r.day || null, session_time: r.time || null,
    status: status ?? 'paused', partner: r.partner || null, external_url: booking, inclusive: r.inclusive_session === 'yes' }
})
for (const p of new Set(venues.map(v => v.partner).filter(Boolean)))
  if (!seed.partners.some(s => s.name.toLowerCase() === p.toLowerCase())) problems.push(`Partner "${p}" is in the CSV but not in the seed file`)
for (const p of seed.partners) if (p.url && !https(p.url)) problems.push(`Partner "${p.name}": link isn't https`)

const { data: org, error } = await db.from('impact_orgs').select('hq_id, settings').eq('slug', slug).maybeSingle()
if (error || !org) { console.error(`No org "${slug}"`, error?.message ?? ''); process.exit(2) }
const { data: haveV } = await db.from('tp_venues').select('id, name').eq('hq_id', org.hq_id)
const { data: haveP, error: pErr } = await db.from('impact_partners').select('id, name').eq('hq_id', org.hq_id)
const partnersTable = !pErr
const vByName = new Map((haveV ?? []).map(v => [v.name.toLowerCase(), v]))
const pByName = new Map((haveP ?? []).map(p => [p.name.toLowerCase(), p]))

console.log(`\n${APPLY ? 'APPLYING' : 'DRY RUN (nothing written)'}: ${slug}${partnersTable ? '' : '  [migration 243 not applied yet: partners table missing]'}\n`)
console.log('PARTNERS')
for (const p of seed.partners) console.log(`  ${pByName.has(p.name.toLowerCase()) ? 'exists ' : 'add    '} ${p.name} | ${p.url ?? '(no link)'} | ${p.description ? p.description.slice(0, 90) + (p.description.length > 90 ? '…' : '') : '(no description)'}`)
console.log('\nVENUES')
const pad = (s, n) => String(s ?? '').padEnd(n).slice(0, n)
console.log('  ' + [pad('', 7), pad('Venue', 36), pad('Town', 16), pad('Postcode', 9), pad('Day', 9), pad('Time', 15), pad('Status', 12), pad('Partner', 27), pad('Incl', 4), 'Booking link'].join(' '))
for (const v of venues) console.log('  ' + [pad(vByName.has(v.name.toLowerCase()) ? 'exists' : 'add', 7), pad(v.name, 36), pad(v.town, 16), pad(v.postcode, 9), pad(v.session_day ?? '—', 9), pad(v.session_time ?? '—', 15), pad(v.status, 12), pad(v.partner ?? '—', 27), pad(v.inclusive ? 'yes' : '', 4), v.external_url ?? '—'].join(' '))
console.log('\nSETTINGS (merged into the org’s settings; logged by the database)')
console.log('  social:', JSON.stringify(seed.social))
console.log('  newsletter:', JSON.stringify(seed.newsletter))
if (seed.icon) console.log('  icon:', seed.icon)
if (seed.icon && !/^\/[a-z0-9][a-z0-9_-]{0,80}\.png$/i.test(seed.icon)) problems.push('icon must be a PNG in /public, e.g. /org-icon-512.png')
if (problems.length) { console.log('\nPROBLEMS'); for (const p of problems) console.log('  - ' + p) }

if (!APPLY) { console.log('\nNothing was written. Re-run with --apply to write it.'); process.exit(0) }
if (!partnersTable) { console.error('Apply migration 243 first.'); process.exit(2) }
const clash = venues.filter(v => vByName.has(v.name.toLowerCase())).map(v => v.name)
if (clash.length) { console.error(`Venues already exist, not touched: ${clash.join(', ')}. Nothing written.`); process.exit(1) }

const ids = new Map([...pByName].map(([k, p]) => [k, p.id]))
for (const p of seed.partners) {
  if (ids.has(p.name.toLowerCase())) continue
  const { data, error } = await db.from('impact_partners').insert({ hq_id: org.hq_id, name: p.name, url: p.url ? https(p.url) : null, description: p.description ?? '' }).select('id').single()
  if (error) { console.error(`Partner ${p.name}: ${error.message}`); process.exit(1) }
  ids.set(p.name.toLowerCase(), data.id)
}
const rows = venues.map(({ partner, ...v }) => ({ ...v, hq_id: org.hq_id, partner_id: partner ? ids.get(partner.toLowerCase()) ?? null : null }))
const ins = await db.from('tp_venues').insert(rows).select('id')
if (ins.error) { console.error(`Venues: ${ins.error.message}`); process.exit(1) }
const settings = { ...(org.settings ?? {}), social: seed.social, newsletter: { ...(org.settings?.newsletter ?? {}), ...seed.newsletter }, ...(seed.icon ? { icon: seed.icon } : {}) }
const up = await db.from('impact_orgs').update({ settings }).eq('hq_id', org.hq_id)
if (up.error) { console.error(`Settings: ${up.error.message}`); process.exit(1) }
console.log(`\nWritten: ${seed.partners.length} partners checked, ${ins.data.length} venues added, settings updated.`)
