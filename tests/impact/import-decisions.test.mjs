// The 8 Dec fix round, from Arron's Drive import test on Lumio Test (files in "LUMIO TEST – Drive
// import test"): close venue / school / child names are HQ's decision, never silently added; new
// families with no data consent are left out unless ticked; undo puts updated rows back and isn't
// blocked by the import's own links; the history counts what was written; a coach's grid register
// is read with no AI; "Unsubscribed = Yes" is news-only.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as B from './brackenmoor.mjs'

const { planImport, cleanForPlan, emptyExisting, writtenBy } = B.plan
const { planRestore, selfLinks, restoreList, writtenLine } = await import('../../src/lib/impact/import-run.ts')
const { readGridRegister, splitTabs } = await import('../../src/lib/impact/import-read.ts')
const { venueCandidates, childCandidates, schoolCandidates, readDayMonth, yearFor } = await import('../../src/lib/impact/import-match.ts')

// Lumio Test as it was after the template file (the parts these tests need).
function lumioTest() {
  const ex = emptyExisting()
  ex.venues = [
    { id: 'v-courts', name: 'Wendreda Park Courts', session_day: 'Sunday', session_time: '10:30', postcode: 'FH1 9TT' },
    { id: 'v-rec', name: 'Fernhollow Recreation Ground', session_day: 'Saturday', session_time: '10:00', postcode: 'FH3 2PB' },
  ]
  ex.schools = [{ id: 's-fern', name: 'Fernhollow Primary', postcode: 'FH2 4QA' }]
  ex.programmes = [{ id: 'p-aut', school_id: 's-fern', term_label: 'Autumn 2026', start_date: '2026-09-15', end_date: '2026-12-08' }]
  ex.families = [
    { id: 'f-aisha', guardian_name: 'Aisha Rahman', email: 'aisha.rahman@example.com', consent_data: true, community_venue_id: null, opt_in_email: false, unsubscribed_at: null },
    { id: 'f-ben', guardian_name: 'Ben Okoro', email: 'ben.okoro@example.com', consent_data: true, opt_in_email: true, unsubscribed_at: null, marketing_unsubscribed_at: null },
  ]
  const kid = (id, name, dob) => ({ id, name, date_of_birth: dob, year_group: 'Y3', school_id: 's-fern', programme_id: 'p-aut', family_id: null })
  ex.children = [kid('c-isla', 'Isla Penhaligon', '2018-05-14'), kid('c-noah', 'Noah Penhaligon', '2017-02-02'), { ...kid('c-zara', 'Zara Rahman', '2018-09-30'), family_id: 'f-aisha' }, kid('c-leo', 'Leo Okoro', '2017-11-11')]
  ex.sessions = [{ id: 'se-24', kind: 'school', session_date: '2026-11-24', programme_id: 'p-aut', venue_id: null }]
  ex.attendance = [
    { id: 'a-isla', session_id: 'se-24', child_id: 'c-isla', present: true },
    { id: 'a-leo', session_id: 'se-24', child_id: 'c-leo', present: false },
  ]
  return ex
}
const plan = (records, extra = {}, existing = lumioTest()) => planImport(cleanForPlan(records), existing, B.ctx({ today: '2026-12-08', ...extra }))
const inserts = (p, t) => p.ops.filter(o => o.kind === 'insert' && o.table === t).map(o => o.row)
const updates = (p, t) => p.ops.filter(o => o.kind === 'update' && o.table === t)
const decision = (p, key) => p.decisions.find(d => d.key === key)

// The Wendreda Park sign-ups Doc, as the AI read it.
const signups = {
  venues: [{ name: 'Wendreda Park', session_day: 'Sunday', session_time: '10:30-11:30', notes: 'courts by the bandstand' }],
  families: [
    { guardian_name: 'Aisha Rahman', email: 'aisha.rahman@example.com', consent_data: 'Yes', weekend_venue: 'Wendreda Park' },
    { guardian_name: 'Hannah Wood', email: 'hannah.wood@example.com', consent_data: 'Yes', weekend_venue: 'Wendreda Park', opt_in_email: 'Yes' },
    { guardian_name: 'Josh', weekend_venue: 'Wendreda Park', notes: 'Didn’t fill in the consent box' },
  ],
  children: [
    { name: 'Sam Wood', date_of_birth: '2019-02-04', guardian_name: 'Hannah Wood', guardian_email: 'hannah.wood@example.com', photo_consent: 'Yes' },
    { name: 'Kai', guardian_name: 'Josh' },
  ],
  registers: [
    { child_name: 'Sam Wood', session_date: '2026-12-06', present: 'Yes', kind: 'weekend', venue_name: 'Wendreda Park' },
    { child_name: 'Kai', session_date: '2026-12-06', present: 'Yes', kind: 'weekend', venue_name: 'Wendreda Park' },
  ],
}

// ── 1. Venue and school matching ────────────────────────────────────────────
test('1. "Wendreda Park" (Sunday 10:30) is offered as Wendreda Park Courts, never silently added', () => {
  const c = venueCandidates('Wendreda Park', lumioTest().venues, { day: 'Sunday', time: '10:30' })
  assert.equal(c[0].row.id, 'v-courts')
  assert.deepEqual(c[0].why, ['same day (Sunday)', 'same time (10:30)'])

  const p = plan(signups, { aiRead: true })
  assert.equal(inserts(p, 'tp_venues').length, 0, 'no venue created')
  const d = decision(p, 'venue:wendreda park')
  assert.equal(d.kind, 'venue'); assert.equal(d.suggested, 'v-courts'); assert.equal(d.value, 'v-courts')
  assert.ok(d.options.some(o => o.value === 'new'), 'adding it is offered')
  assert.match(d.why, /Closest: Wendreda Park Courts \(same day \(Sunday\), same time \(10:30\)\)/)
  // The venue row is in needs review and only links: the courts' own details aren't rewritten.
  const vrow = p.tables.find(t => t.key === 'venues').rows.review[0]
  assert.equal(vrow.writes, false); assert.match(vrow.match, /Linked to Wendreda Park Courts \(Lumio’s suggestion\)/)
  assert.equal(updates(p, 'tp_venues').length, 0)
  // Register entries at the matched venue are new, not review (the venue has its own decision).
  assert.equal(p.tables.find(t => t.key === 'registers').counts.new, 1)
  // Aisha and Hannah link to the existing courts.
  assert.equal(updates(p, 'tp_families').find(o => o.id === 'f-aisha').patch.community_venue_id, 'v-courts')
  assert.equal(inserts(p, 'tp_families').find(f => f.guardian_name === 'Hannah Wood').community_venue_id, 'v-courts')
})

test('1. choosing "Add as a new venue" adds it, and links to it', () => {
  const p = plan(signups, { aiRead: true, decisions: { 'venue:wendreda park': 'new' } })
  const [v] = inserts(p, 'tp_venues')
  assert.equal(v.name, 'Wendreda Park')
  assert.equal(updates(p, 'tp_families').find(o => o.id === 'f-aisha').patch.community_venue_id, v.id)
})

test('1. an unknown answer falls back to the suggestion; a template venue with no close match is added as before', () => {
  assert.equal(decision(plan(signups, { aiRead: true, decisions: { 'venue:wendreda park': 'v-nope' } }), 'venue:wendreda park').value, 'v-courts')
  const t = plan({ venues: [{ name: 'Millbrook Leisure Centre' }] })
  assert.equal(inserts(t, 'tp_venues').length, 1); assert.equal(t.decisions.length, 0)
})

test('1. an AI read with no close venue is simply new: no decision (22 Dec)', () => {
  const a = plan({ venues: [{ name: 'Millbrook Leisure Centre' }] }, { aiRead: true })
  assert.equal(a.decisions.length, 0)
  assert.deepEqual(a.tables.find(t => t.key === 'venues').counts, { new: 1, updated: 0, skipped: 0, review: 0 })
  assert.equal(inserts(a, 'tp_venues').length, 1)
})

test('1. schools: "Fernhollow" on a child is offered as Fernhollow Primary, never guessed', () => {
  assert.equal(schoolCandidates('Fernhollow', lumioTest().schools)[0].row.id, 's-fern')
  const p = plan({ children: [{ name: 'Ada Lane', date_of_birth: '2018-01-01', school_name: 'Fernhollow' }] })
  const d = decision(p, 'school:fernhollow')
  assert.equal(d.suggested, 's-fern'); assert.ok(d.options.some(o => o.value === 'none'))
  assert.equal(inserts(p, 'tp_children')[0].school_id, 's-fern')
  const none = plan({ children: [{ name: 'Ada Lane', date_of_birth: '2018-01-01', school_name: 'Fernhollow' }] }, { decisions: { 'school:fernhollow': 'none' } })
  assert.equal(inserts(none, 'tp_children')[0].school_id, undefined)
})

// ── 2. Families with no data consent ────────────────────────────────────────
test('2. Josh (first name only, no email, no consent) and Kai are left out, with the reason, unless ticked', () => {
  const p = plan(signups, { aiRead: true })
  assert.ok(!inserts(p, 'tp_families').some(f => f.guardian_name === 'Josh'))
  assert.ok(!inserts(p, 'tp_children').some(k => k.name === 'Kai'))
  const d = decision(p, 'family:josh')
  assert.equal(d.kind, 'family'); assert.equal(d.value, 'skip')
  assert.equal(d.why, 'No data consent recorded; only a first name and no email')
  const fam = p.tables.find(t => t.key === 'families').rows.review.find(r => r.label === 'Josh')
  assert.equal(fam.writes, false); assert.match(fam.notes[0], /^Not imported: no data consent recorded/)
  const kid = p.tables.find(t => t.key === 'children').rows.review.find(r => r.label === 'Kai')
  assert.equal(kid.writes, false); assert.match(kid.notes[0], /their family \(Josh\) is left out/)
  const reg = p.tables.find(t => t.key === 'registers').rows.review.find(r => /Kai/.test(r.label))
  assert.equal(reg.writes, false)
  // Hannah (consent given) and Sam come in.
  assert.ok(inserts(p, 'tp_families').some(f => f.guardian_name === 'Hannah Wood'))
  assert.ok(inserts(p, 'tp_children').some(k => k.name === 'Sam Wood'))

  const ticked = plan(signups, { aiRead: true, decisions: { 'family:josh': 'import' } })
  assert.ok(inserts(ticked, 'tp_families').some(f => f.guardian_name === 'Josh'))
  assert.ok(inserts(ticked, 'tp_children').some(k => k.name === 'Kai'))
})

test('2. "No" in the consent column is left out too; an existing family is never held back', () => {
  const p = plan({ families: [{ guardian_name: 'Rita Moss', email: 'rita@example.com', consent_data: 'No' }, { guardian_name: 'Aisha Rahman', email: 'aisha.rahman@example.com', phone: '07700 900411' }] })
  assert.equal(inserts(p, 'tp_families').length, 0)
  assert.equal(decision(p, 'family:rita@example.com').why, 'The file says no data consent')
  assert.equal(updates(p, 'tp_families')[0].id, 'f-aisha')
})

// ── 3. Undo ─────────────────────────────────────────────────────────────────
test('3. an update keeps what it replaced; undo puts it back unless edited since', () => {
  const p = plan(signups, { aiRead: true, decisions: { 'venue:wendreda park': 'new' } })
  const venueId = inserts(p, 'tp_venues')[0].id
  const restore = restoreList(p.ops)
  const aisha = restore.find(r => r.id === 'f-aisha')
  assert.deepEqual(aisha, { t: 'tp_families', id: 'f-aisha', prev: { community_venue_id: null }, next: { community_venue_id: venueId } })

  const now = new Map([['tp_families|f-aisha', { id: 'f-aisha', community_venue_id: venueId }]])
  const { back, kept } = planRestore(restore, now)
  assert.equal(back.length, 1); assert.equal(kept, 0)
  // Aisha pointing at the venue this import made doesn't block its undo: the restore lifts it.
  assert.deepEqual([...selfLinks(back, { tp_venues: { [venueId]: 'fp' } })], [['tp_families|tp_venues', 1]])
  assert.equal(selfLinks(back, { tp_venues: {} }).size, 0, 'a link to a row the import didn’t make is not its own')

  const edited = planRestore(restore, new Map([['tp_families|f-aisha', { id: 'f-aisha', community_venue_id: 'v-rec' }]]))
  assert.equal(edited.back.length, 0); assert.equal(edited.kept, 1)
})

test('3. the history counts what was written, as undo does (review rows that wrote included, updates apart)', () => {
  const p = plan(signups, { aiRead: true, decisions: { 'venue:wendreda park': 'new', 'family:josh': 'import' } })
  const w = writtenBy(p.ops)
  assert.deepEqual(w.tp_children, { created: 2, updated: 0 })
  assert.deepEqual(w.tp_families, { created: 2, updated: 1 })
  assert.equal(writtenLine({ tp_children: { created: 3, updated: 0 }, tp_families: { created: 2, updated: 1 } }), '3 children and 2 families added; 1 family updated')
})

// ── 4. Grid registers ───────────────────────────────────────────────────────
const grid = {
  name: 'Tues Y3-4',
  rows: [
    ['Fernhollow Primary — Year 3/4 tennis register (Tuesdays, Coach Imogen)', '', '', '', '', ''],
    ['', '', '', '', '', ''],
    ['Pupil', '03/11', '10/11', '17/11', '24/11', 'Comments'],
    ['Isla Penhaligon', '✓', '✓', '✓', '✓', ''],
    ['Noah Penhaligon', '✓', '✗', '✓', '✓', ''],
    ['Zara Rahmen', '✓', '✓', '✗', '✓', 'used inhaler 17/11'],
    ['Leo Okoro', '✓', '✓', '✓', '✓', ''],
    ['Oliver Grant', '', '', '✓', '✓', 'new — joined 17/11, no form yet'],
    ['', '', '', '', '', ''],
    ['✓ = here  ✗ = absent', '', '', '', '', ''],
  ],
}

test('4. a names-down, dates-across register is read with no AI: one entry per mark, blanks skipped', () => {
  const recs = readGridRegister(grid)
  assert.equal(recs.length, 18)
  assert.deepEqual(recs.filter(r => r.child_name === 'Oliver Grant').map(r => r.day_month), ['11-17', '11-24'])
  assert.deepEqual(recs.filter(r => r.child_name === 'Noah Penhaligon').map(r => r.present), [true, false, true, true])
  assert.ok(recs.every(r => r.kind === 'school' && !r.session_date))
  const { grids, forAi } = splitTabs([grid])
  assert.equal(grids.length, 18); assert.equal(forAi.length, 0)
  // Y/N/1/0 and full dates too; a sheet that isn't a register is left alone.
  const yn = readGridRegister({ name: 'x', rows: [['Name', '2026-11-03', '2026-11-10'], ['Amy Clark', 'Y', 'N'], ['Ben Hall', '1', '0']] })
  assert.deepEqual(yn.map(r => [r.session_date, r.present]), [['2026-11-03', true], ['2026-11-10', false], ['2026-11-03', true], ['2026-11-10', false]])
  assert.equal(readGridRegister({ name: 'x', rows: [['Name', 'Email'], ['Amy Clark', 'amy@example.com']] }), null)
})

test('4. dates with no year come from the programme term', () => {
  assert.equal(readDayMonth('03/11'), '11-03'); assert.equal(readDayMonth('3 Nov'), '11-03'); assert.equal(readDayMonth('31/02'), '02-31')
  assert.equal(yearFor('11-03', { start: '2026-09-15', end: '2026-12-08' }, '2027-03-01'), '2026-11-03')
  assert.equal(yearFor('01-12', { start: '2026-11-01', end: '2027-02-10' }, '2026-12-01'), '2027-01-12')
  assert.equal(yearFor('11-03', null, '2026-12-08'), '2026-11-03')
  assert.equal(yearFor('12-20', null, '2026-12-08'), '2025-12-20', 'never a date in the future')
})

test('4. the register: Zara Rahmen is a decision, Oliver needs review, Leo absent → present is an update', () => {
  assert.equal(childCandidates('Zara Rahmen', lumioTest().children)[0].row.id, 'c-zara')
  assert.equal(childCandidates('Sara Patel', lumioTest().children).length, 0)
  const p = plan({ registers: readGridRegister(grid) })
  const regs = p.tables.find(t => t.key === 'registers')
  const zara = decision(p, 'child:zara rahmen')
  // Only the name is similar, so she isn't picked for HQ (22 Dec); choosing her brings her entries in.
  assert.equal(zara.suggested, 'none'); assert.ok(zara.options.some(o => o.value === 'c-zara'))
  assert.ok(!inserts(p, 'tp_attendance').some(a => a.child_id === 'c-zara'))
  const picked = plan({ registers: readGridRegister(grid) }, { decisions: { 'child:zara rahmen': 'c-zara' } })
  assert.equal(inserts(picked, 'tp_attendance').filter(a => a.child_id === 'c-zara').length, 4)
  // Oliver: not in Lumio, so not imported, and shown.
  assert.ok(regs.rows.review.some(r => /Oliver Grant/.test(r.label) && !r.writes && /No child called “Oliver Grant”/.test(r.notes[0])))
  // Dates take the programme's year; 24/11 joins the existing session.
  assert.ok(inserts(p, 'tp_sessions').every(s => s.session_date.startsWith('2026-11-')))
  assert.ok(!inserts(p, 'tp_sessions').some(s => s.session_date === '2026-11-24'))
  const leo = updates(p, 'tp_attendance')
  assert.deepEqual(leo.map(o => [o.id, o.patch, o.prev]), [['a-leo', { present: true }, { present: false }]])
  assert.ok(regs.rows.updated.some(r => r.label === 'Leo Okoro · 2026-11-24' && r.changes[0] === 'absent → present'))
  assert.ok(regs.rows.skipped.some(r => /Isla Penhaligon/.test(r.label)), 'the same mark is left alone')
  assert.equal(regs.counts.updated, 1)
  // Choosing "not this child" leaves Zara's entries out.
  const none = plan({ registers: readGridRegister(grid) }, { decisions: { 'child:zara rahmen': 'none' } })
  assert.ok(!inserts(none, 'tp_attendance').some(a => a.child_id === 'c-zara'))
})

// ── 7. Unsubscribed = Yes is news-only ──────────────────────────────────────
test('7. "Unsubscribed = Yes" stops news only: session emails and the app stay on', () => {
  const p = plan({ families: [{ guardian_name: 'Cara Lee', email: 'cara@example.com', consent_data: 'Yes', unsubscribed: 'Yes', opt_in_email: 'Yes' }] })
  const [f] = inserts(p, 'tp_families')
  assert.equal(f.unsubscribed_at, null)
  assert.equal(f.marketing_unsubscribed_at, '2026-11-26T10:00:00.000Z')
  assert.equal(f.opt_in_email, false); assert.equal(f.opt_in_app, true)
  // Ben Okoro, already in Lumio: the same, as an update (and undo can put it back).
  const ben = plan({ families: [{ guardian_name: 'Ben Okoro', email: 'ben.okoro@example.com', consent_data: 'Yes', unsubscribed: 'Yes' }] })
  const [u] = updates(ben, 'tp_families')
  assert.equal(u.patch.marketing_unsubscribed_at, '2026-11-26T10:00:00.000Z')
  assert.equal(u.patch.opt_in_email, false)
  assert.ok(!('unsubscribed_at' in u.patch))
  assert.equal(u.prev.opt_in_email, true)
})
