// Weekend registers, "We're here", walk-ins and the Add/Edit forms, end to end against the
// database (migrations 245 and 246), as each kind of person signs in. A throwaway org set up like
// Ten Project (QR check-in OFF, Volunteers OFF); everything is deleted at the end.
//   node scripts/impact-registers-test.mjs

import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { readFileSync } from 'node:fs'

try {
  for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) { const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '') }
} catch { /* ignore */ }
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
if (!SB || !KEY || !ANON) { console.error('Missing Supabase env'); process.exit(2) }
const admin = createClient(SB, KEY, { auth: { persistSession: false } })
const tag = `reg-${Date.now()}`
let pass = 0, fail = 0
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗ FAIL:', name, detail) } }
const users = []

async function signIn(email) {
  const jar = new Map()
  const db = createServerClient(SB, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: all => all.forEach(c => jar.set(c.name, c.value)) } })
  const { data: link, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (error) throw error
  const { error: e2 } = await db.auth.verifyOtp({ email, token: link.properties.email_otp, type: 'email' })
  if (e2) throw e2
  return db
}
async function user(letter) {
  const email = `${tag}_${letter}@lumio.test`
  const { data: { user: u }, error } = await admin.auth.admin.createUser({ email, email_confirm: true })
  if (error) throw error
  users.push(u.id)
  return { id: u.id, email, db: await signIn(email) }
}
const msg = e => (e?.message ?? '').replace(/^.*?: /, '')

await import('../tests/impact/brackenmoor.mjs')
const R = await import('../src/lib/impact/record-edit.ts')
const T = await import('../src/lib/impact/session-time.ts')
const { loadHqData } = await import('../src/lib/impact/hq-load.ts')

// UK clock: a session that is on right now (so "We're here" is open), on today's weekday.
const today = T.ukToday()
const now = T.ukMinutes()
const DAY = T.DAYS[(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7]
const OTHER_DAY = T.DAYS[(new Date(`${today}T12:00:00Z`).getUTCDay() + 4) % 7]   // two days ago's weekday
const startNow = T.hhmm(Math.max(0, now - 10)), endNow = T.hhmm(Math.min(23 * 60 + 59, now + 50))

try {
  console.log('\nSet-up: an org like Ten Project (QR check-in off, Volunteers off)')
  const HQ = await user('hq')
  const slug = `${tag}-org`
  await admin.from('sports_profiles').upsert({ id: HQ.id, sport: 'impact', display_name: slug, portal_slug: slug })
  { const { error } = await admin.from('impact_orgs').insert({ slug, hq_id: HQ.id, settings: { org: 'Register Test', modules: { qr_checkin: false, tenors: false } } }); if (error) throw error }
  const OTHER = await user('other')
  await admin.from('impact_orgs').insert({ slug: `${tag}-b`, hq_id: OTHER.id, settings: { org: 'Other Org' } })

  // ── Blocker 1: Add / Edit as HQ, the importer's checks, logged ──
  console.log('\nAdd and edit on a live portal (HQ)')
  const school = await R.saveRecord(HQ.db, HQ.id, 'schools', null, { ...R.formValues('schools', null), name: 'st mary primary', status: 'confirmed', funding_source: 'PE premium', safeguarding_lead: 'Dee Lead', contact_email: 'office@stmary.sch.uk' })
  ok('HQ adds a school (status, funding, contacts, safeguarding lead)', school.ok, JSON.stringify(school))
  const badSchool = await R.saveRecord(HQ.db, HQ.id, 'schools', null, { ...R.formValues('schools', null), name: 'Bad School', contact_email: 'nope' })
  ok('…an unreadable email is refused, as the importer would', !badSchool.ok && /Can’t read/.test(badSchool.errors.join()))
  const venue = await R.saveRecord(HQ.db, HQ.id, 'venues', null, { ...R.formValues('venues', null), name: 'Netherby Green', session_day: DAY, session_time: `${startNow}-${endNow}`, session_minutes: '60', capacity: '30', status: 'running', external_url: 'https://book.example.org/n', inclusive: 'true' })
  ok('HQ adds a venue (day, time, length, capacity, status, booking link, inclusive)', venue.ok, JSON.stringify(venue))
  const venue2 = await R.saveRecord(HQ.db, HQ.id, 'venues', null, { ...R.formValues('venues', null), name: 'Kingsmead', session_day: OTHER_DAY, session_time: '10:00' })
  ok('HQ adds a second venue on another day', venue2.ok, JSON.stringify(venue2))
  const soon = await R.saveRecord(HQ.db, HQ.id, 'venues', null, { ...R.formValues('venues', null), name: 'Soon Park', session_day: DAY, session_time: `${startNow}-${endNow}`, status: 'coming_soon' })
  const coach = await R.saveRecord(HQ.db, HQ.id, 'coaches', null, { ...R.formValues('coaches', null), name: 'Sam Porter', email: `${tag}_coach@lumio.test`, role: 'lead', dbs_status: 'valid', dbs_expiry: '2028-01-01', first_aid_expiry: '2027-06-01', safeguarding_date: '2027-02-01' })
  ok('HQ adds a coach with email and certificate dates', coach.ok, JSON.stringify(coach))
  const fam = await R.saveRecord(HQ.db, HQ.id, 'families', null, { ...R.formValues('families', null), guardian_name: 'Ada Here', email: `${tag}_parent@lumio.test`, consent_data: 'yes', community_venue_id: venue.id })
  ok('HQ adds a family at the venue', fam.ok, JSON.stringify(fam))
  const kidA = await R.saveRecord(HQ.db, HQ.id, 'children', null, { ...R.formValues('children', null), name: 'Alfie Here', year_group: 'Y3', family_id: fam.id })
  const kidB = await R.saveRecord(HQ.db, HQ.id, 'children', null, { ...R.formValues('children', null), name: 'Bea Here', year_group: 'Y1', family_id: fam.id })
  ok('HQ adds two children to it', kidA.ok && kidB.ok)
  const famB = await R.saveRecord(HQ.db, HQ.id, 'families', null, { ...R.formValues('families', null), guardian_name: 'Ben Elsewhere', email: `${tag}_ben@lumio.test`, phone: '07700 900123', consent_data: 'yes', community_venue_id: venue2.id })
  await R.saveRecord(HQ.db, HQ.id, 'children', null, { ...R.formValues('children', null), name: 'Bo Elsewhere', year_group: 'Y2', family_id: famB.id })
  const edit = await R.saveRecord(HQ.db, HQ.id, 'schools', school.id, { ...R.formValues('schools', (await admin.from('tp_schools').select('*').eq('id', school.id).single()).data), status: 'running' })
  ok('HQ edits the school: only the changed field', edit.ok && edit.changed.join() === 'status', JSON.stringify(edit))
  const { data: logs } = await admin.from('impact_settings_log').select('section, diff, actor_id').eq('hq_id', HQ.id)
  ok('every add and edit is logged, as HQ', logs.length >= 9 && logs.every(l => l.actor_id === HQ.id), String(logs.length))
  ok('…with field names, never the values (no names, emails or notes in the log)', !JSON.stringify(logs).match(/Ada Here|Alfie|office@|lumio\.test|Dee Lead/))
  ok('…in the right sections', ['schools', 'venues', 'coaches', 'families'].every(s => logs.some(l => l.section === s)))
  const peek = await R.saveRecord(OTHER.db, OTHER.id, 'schools', school.id, { ...R.formValues('schools', null), name: 'Hijack' })
  ok('another org can’t edit it', !peek.ok)

  // Coach login + assignment.
  const C = await user('coach')
  await admin.from('impact_members').insert({ user_id: C.id, hq_id: HQ.id, role: 'coach', staff_id: coach.id, accepted_at: new Date().toISOString() })
  ok('HQ assigns the coach to the venue', (await R.setCoachVenues(HQ.db, HQ.id, coach.id, [venue.id])).ok)
  ok('the coach can’t read venue rows (HQ’s notes stay private)', !(await C.db.from('tp_venues').select('id')).data?.length)
  const cv = (await C.db.rpc('impact_weekend_venues', { p_hq: HQ.id })).data ?? []
  ok('the coach gets their weekend venue (and only it) from impact_weekend_venues (246)', cv.length === 1 && cv[0].id === venue.id && !('notes' in cv[0]), JSON.stringify(cv.map(x => x.name)))
  const C2 = await user('coach2')
  const coach2 = await R.saveRecord(HQ.db, HQ.id, 'coaches', null, { ...R.formValues('coaches', null), name: 'Una Assigned' })
  await admin.from('impact_members').insert({ user_id: C2.id, hq_id: HQ.id, role: 'coach', staff_id: coach2.id, accepted_at: new Date().toISOString() })

  // Parent login.
  const P = await user('parent')
  await admin.from('impact_members').insert({ user_id: P.id, hq_id: HQ.id, role: 'parent', family_id: fam.id, accepted_at: new Date().toISOString() })

  // ── Blocker 2 + addendum: the coach's register (QR and Volunteers off) ──
  console.log('\nThe weekend register (coach, QR off, Volunteers off)')
  const reg = await C.db.rpc('impact_weekend_register', { p_venue: venue.id, p_date: today })
  ok('the coach opens today’s register', !reg.error, msg(reg.error))
  const names = (reg.data?.families ?? []).map(f => f.guardian_name)
  ok('it lists that venue’s families only (not Ben, at another venue)', names.includes('Ada Here') && !names.includes('Ben Elsewhere'), names.join())
  ok('an unassigned coach can’t open it', !!(await C2.db.rpc('impact_weekend_register', { p_venue: venue.id, p_date: today })).error)
  ok('no register at a coming-soon venue', !!(await HQ.db.rpc('impact_weekend_register', { p_venue: soon.id, p_date: today })).error)
  const sid = reg.data?.session_id

  // ── Addendum 2: "We're here" ──
  console.log('\n“We’re here” (family app), confirmed by the coach')
  ok('no "We’re here" at another venue', !!(await P.db.rpc('impact_weekend_here', { p_venue: venue2.id, p_children: [kidA.id] })).error)
  ok('no "We’re here" at a coming-soon venue', !!(await P.db.rpc('impact_weekend_here', { p_venue: soon.id, p_children: [kidA.id] })).error)
  await admin.from('tp_venue_exceptions').insert({ hq_id: HQ.id, venue_id: venue.id, on_date: today, kind: 'no_session' })
  ok('no "We’re here" on a "no session" date', /no session/i.test(msg((await P.db.rpc('impact_weekend_here', { p_venue: venue.id, p_children: [kidA.id] })).error)))
  await admin.from('tp_venue_exceptions').delete().eq('venue_id', venue.id).eq('on_date', today)
  await admin.from('tp_venues').update({ session_time: T.hhmm((now + 90) % 1440) }).eq('id', venue.id)
  ok('no "We’re here" outside the time window (starts in 90 minutes)', /30 minutes before/.test(msg((await P.db.rpc('impact_weekend_here', { p_venue: venue.id, p_children: [kidA.id] })).error)))
  await admin.from('tp_venues').update({ session_time: `${startNow}-${endNow}` }).eq('id', venue.id)
  const tap = await P.db.rpc('impact_weekend_here', { p_venue: venue.id, p_children: [kidA.id, kidB.id] })
  ok('the family taps "We’re here" for both children', !tap.error, msg(tap.error))
  ok('one tap per session', !!(await P.db.rpc('impact_weekend_here', { p_venue: venue.id, p_children: [kidA.id] })).error)
  const reg2 = (await C.db.rpc('impact_weekend_register', { p_venue: venue.id, p_date: today })).data
  const ada = reg2.families.find(f => f.id === fam.id)
  ok('the coach sees "Says they’re here" with the time, nobody marked', !!ada.here_at && ada.children.every(c => c.says_here && c.present === null))
  ok('the coach confirms Alfie only', !(await C.db.rpc('impact_weekend_mark', { p_session: sid, p_child: kidA.id, p_present: true })).error)

  // ── Walk-ins ──
  console.log('\nWalk-ins')
  const wNew = await C.db.rpc('impact_weekend_walk_in', { p_session: sid, p_guardian: 'Eve Walkin', p_email: `${tag}_eve@lumio.test`, p_children: ['Finn Walkin'] })
  ok('a new walk-in family is saved and marked present', !wNew.error && wNew.data?.matched === false, msg(wNew.error))
  const benKids = (await admin.from('tp_children').select('id').eq('family_id', famB.id)).data.length
  const wBen = await C.db.rpc('impact_weekend_walk_in', { p_session: sid, p_guardian: 'Someone', p_email: `${tag}_ben@lumio.test`, p_children: ['New Kid'] })
  ok('typing another family’s email adds nothing to that family', !wBen.error && (await admin.from('tp_children').select('id').eq('family_id', famB.id)).data.length === benKids)
  ok('…and the coach gets none of their details back', !/Ben|07700|ben@|guardian|phone|email/i.test(JSON.stringify(wBen.data)), JSON.stringify(wBen.data))
  ok('…nor can read them', !(await C.db.from('tp_families').select('phone').eq('id', famB.id)).data?.length)
  const pending = (await HQ.db.from('tp_walk_ins').select('id, status').eq('hq_id', HQ.id)).data
  ok('…it waits for HQ to check', pending?.length === 1 && pending[0].status === 'pending')
  ok('HQ saves it as a new family', !(await HQ.db.rpc('impact_walk_in_resolve', { p_walk_in: pending[0].id, p_action: 'new' })).error)

  // ── The figures ──
  console.log('\nThe figures update (only confirmed children count)')
  const load = await loadHqData(HQ.db, HQ.id, today)
  const v = load.data.VENUES.find(x => x.id === venue.id)
  ok('Last register counts the confirmed child and the walk-ins, not Bea’s unconfirmed tap', v?.lastCount === 3, String(v?.lastCount))
  ok('Last register has today’s date', v?.lastDate === today)
  ok('Families registered counts families who joined (Ada, Eve, the new one)', load.data.VENUE_DETAILS[venue.id]?.familiesRegistered === 3, String(load.data.VENUE_DETAILS[venue.id]?.familiesRegistered))
  ok('Kingsmead counts Ben, who joined there but hasn’t been to a register', load.data.VENUE_DETAILS[venue2.id]?.familiesRegistered === 1)
  const visits = load.people?.community?.visits ?? []
  ok('Community visits: Ada’s family counted once (Alfie), Bea’s tap isn’t a visit on its own', visits.filter(x => x.familyId === fam.id).length === 1)
  const { data: att } = await admin.from('tp_attendance').select('child_id, present').eq('session_id', sid)
  ok('Bea has no attendance row: not confirmed, not absent', !att.some(a => a.child_id === kidB.id))
  const { data: rlog } = await admin.from('tp_register_log').select('action, by_user, by_staff').eq('session_id', sid)
  ok('every change is logged with who', rlog.some(l => l.action === 'confirmed' && l.by_user === C.id && l.by_staff === coach.id) && rlog.some(l => l.action === 'walk_in') && rlog.some(l => l.action === 'walk_in_pending'))
  const home = (await C.db.rpc('impact_coach_home', { p_hq: HQ.id })).data
  ok('the coach’s own sessions now include the weekend one (Coach view)', (home?.sessions ?? []).some(x => x.id === sid && x.kind === 'weekend'))

  // ── Item 11/12: an office user ('hq') ──
  console.log('\nOffice users (People and access)')
  const O = await user('office')
  await admin.from('impact_members').insert({ user_id: O.id, hq_id: HQ.id, role: 'hq', invited_email: O.email, accepted_at: new Date().toISOString() })
  const { resolvePortal } = await import('../src/lib/impact/portal-access.ts')
  const acc = await resolvePortal(O.db, slug)
  ok('an office user opens the org as its HQ (no role picker: admin false)', acc.kind === 'hq' && acc.admin === false && acc.org.hqId === HQ.id, JSON.stringify({ kind: acc.kind }))
  const os = await R.saveRecord(O.db, HQ.id, 'schools', null, { ...R.formValues('schools', null), name: 'Office Added School' })
  ok('…and can add records, logged as themselves', os.ok && (await admin.from('impact_settings_log').select('actor_id').eq('hq_id', HQ.id).eq('section', 'schools').order('at', { ascending: false }).limit(1)).data?.[0]?.actor_id === O.id)
  ok('…and take registers', !(await O.db.rpc('impact_weekend_register', { p_venue: venue.id, p_date: today })).error)
  ok('…but not another org’s', (await resolvePortal(O.db, `${tag}-b`)).kind === 'private')
  await admin.from('impact_members').update({ revoked_at: new Date().toISOString() }).eq('user_id', O.id).eq('hq_id', HQ.id)
  ok('revoked, they’re out', (await resolvePortal(O.db, slug)).kind === 'private')
  ok('the org owner still lands straight in as HQ', (await resolvePortal(HQ.db, slug)).kind === 'hq')

  // ── 7 days ──
  console.log('\nChanging a register later')
  const past = T.recentSessionDates(OTHER_DAY, today, 7)[0]
  await R.setCoachVenues(HQ.db, HQ.id, coach.id, [venue.id, venue2.id])
  const r2 = await C.db.rpc('impact_weekend_register', { p_venue: venue2.id, p_date: past })
  ok('a coach can take a register from earlier this week', !r2.error && r2.data?.editable === true, msg(r2.error))
  const old = new Date(`${today}T12:00:00Z`); old.setUTCDate(old.getUTCDate() - 9)
  const nine = T.recentSessionDates(OTHER_DAY, old.toISOString().slice(0, 10), 7)[0]
  ok('…but not one from over 7 days ago', /7 days/.test(msg((await C.db.rpc('impact_weekend_register', { p_venue: venue2.id, p_date: nine })).error)))
  ok('…HQ can', !(await HQ.db.rpc('impact_weekend_register', { p_venue: venue2.id, p_date: nine })).error)
} catch (e) {
  fail++; console.error('  ✗ FAIL: the test stopped:', e?.message ?? e)
} finally {
  for (const id of users) {
    await admin.from('impact_orgs').delete().eq('hq_id', id)
    await admin.from('sports_profiles').delete().eq('id', id)
    await admin.auth.admin.deleteUser(id)
  }
  const left = await admin.from('impact_orgs').select('slug').like('slug', `${tag}%`)
  console.log(`\nCleaned up (orgs left: ${left.data?.length ?? '?'}).`)
  console.log(`${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}
