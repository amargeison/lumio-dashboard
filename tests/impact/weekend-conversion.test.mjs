// School → weekend conversion as two measures (8 Dec 2026), and imported families never counted or
// welcomed as new sign-ups:
//   signed up   a child whose family has a weekend venue, signed up on /join, or ticked "weekends too"
//   attended    a child marked present on a weekend register
//   joined      first visit, or the file's sign-up date; never the day of an import
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'   // registers the @/ import hooks

const R = await import('../../src/lib/impact/readiness.ts')
const { weekendConversion } = await import('../../src/lib/impact/insights.ts')
const C = await import('../../src/lib/impact/community.ts')
const A = await import('../../src/lib/impact/audiences.ts')
const M = await import('../../src/lib/impact/automations.ts')
const B = await import('./brackenmoor.mjs')

// Lumio Test's Fernhollow Primary: Isla and Noah Penhaligon (one family, weekend venue set), Zara, Leo.
const kid = (id, family_id, school_id = 'fern') => ({ id, family_id, school_id, programme_id: 'p', year_group: 'Y3', send: null, fsm: null, pupil_premium: null })
const fern = (extra = {}) => ({
  schools: [{ id: 'fern', name: 'Fernhollow Primary', status: 'running', funding_source: 'School budget', safeguarding_lead: 'J' }],
  programmes: [{ id: 'p', school_id: 'fern', status: 'running' }], campaigns: [], events: [], donations: [], checkins: [],
  children: [kid('isla', 'pen'), kid('noah', 'pen'), kid('zara', 'rah'), kid('leo', 'oko')],
  families: [{ id: 'pen', consent_data: true, community_venue_id: 'v' }, { id: 'rah', consent_data: true }, { id: 'oko', consent_data: true }],
  sessions: [{ id: 's1', kind: 'school', programme_id: 'p', venue_id: null, session_date: '2026-11-24' }, { id: 'w1', kind: 'weekend', programme_id: null, venue_id: 'v', session_date: '2026-11-28' }],
  attendance: [
    { session_id: 's1', child_id: 'isla', present: true }, { session_id: 's1', child_id: 'noah', present: true },
    { session_id: 's1', child_id: 'zara', present: true }, { session_id: 's1', child_id: 'leo', present: false },
    { session_id: 'w1', child_id: 'isla', present: true },
  ],
  signups: [],
  ...extra,
})

test('Fernhollow: signed up 2 of 4 (50%, Isla and Noah), attended 1 of 4 (25%, Isla), 1 to chase', () => {
  const c = weekendConversion(fern())
  assert.equal(c.need, null)
  assert.deepEqual(c.rows, [{ school: 'Fernhollow Primary', children: 4, signedUp: 2, noVenue: 0, attended: 1, gap: 1, signedUpPct: 50, attendedPct: 25 }])
  assert.deepEqual(c.total, { children: 4, signedUp: 2, noVenue: 0, attended: 1, gap: 1, signedUpPct: 50, attendedPct: 25 })
})

test('signed up: "weekends too" with no venue counts, shown as no venue yet; a /join sign-up counts; an import or HQ row alone doesn’t', () => {
  const base = fern()
  const families = [...base.families.filter(f => f.id !== 'rah' && f.id !== 'oko'), { id: 'rah', consent_data: true, weekend_too: true }, { id: 'oko', consent_data: true }]
  const m = R.weekendMeasures({ ...base, families, signups: [{ family_id: 'oko', channel: 'form' }] }, 'fern')
  assert.deepEqual([m.signedUp, m.noVenue, m.attended, m.gap, m.signedUpPct], [4, 2, 1, 3, 100])
  const viaImport = R.weekendMeasures({ ...base, signups: [{ family_id: 'oko', channel: 'import' }, { family_id: 'rah', channel: 'hq' }] }, 'fern')
  assert.equal(viaImport.signedUp, 2)
})

test('attended needs the child on a weekend register: a brother or sister, or an absent mark, doesn’t count', () => {
  const m = R.weekendMeasures(fern({ attendance: [...fern().attendance, { session_id: 'w1', child_id: 'leo', present: false }] }), 'fern')
  assert.equal(m.attended, 1)
})

test('both measures share the denominator: the school’s children, attended or not in school', () => {
  const m = R.weekendMeasures(fern({ children: [...fern().children, kid('new', 'pen')] }), 'fern')
  assert.deepEqual([m.children, m.signedUp, m.attended, m.signedUpPct, m.attendedPct], [5, 3, 1, 60, 20])
})

test('no sign-ups and no weekend registers: the section says what it needs', () => {
  const c = weekendConversion(fern({ families: [], attendance: fern().attendance.filter(a => a.session_id !== 'w1') }))
  assert.equal(c.need, 'weekend sign-ups or weekend registers')
})

test('readiness wording names both measures', () => {
  const [e] = R.evidenceFromRows(fern())
  assert.deepEqual(e.weekend, { children: 4, signedUp: 2, noVenue: 0, attended: 1, gap: 1, signedUpPct: 50, attendedPct: 25 })
  const item = Object.values(R.scoreSchool(e).items).find(i => /families have contact consent/.test(i.note))
  assert.match(item.note, /of 4 children, 2 signed up for weekends and 1 attended a weekend session/)
})

test('Community: "Signed up, not yet attended" is a family signed up with no weekend visit', () => {
  const f = { id: 'pen', source: 'both', community_venue_id: 'v', signed_up_at: null, lapsed_at: null, waitlisted_at: null, hasSchoolChild: true }
  assert.equal(C.signedUpNotAttended(f, []), true)
  assert.equal(C.signedUpNotAttended(f, ['2026-11-28']), false)
  assert.equal(C.signedUpNotAttended({ ...f, community_venue_id: null, weekend_too: true }, undefined), true)
  assert.equal(C.signedUpNotAttended({ ...f, community_venue_id: null, joined_via_form: true }, undefined), true)
  assert.equal(C.signedUpNotAttended({ ...f, community_venue_id: null }, undefined), false)
})

// ── Imported families are never new sign-ups ─────────────────────────────────
const IMPORT = 'batch-1'
test('joined: an imported record is dated by its first visit, or the file’s earlier sign-up date; never the import day', () => {
  const imported = { created_at: '2026-12-07T23:41:24Z', signed_up_at: '2026-12-07T23:41:24Z', import_batch_id: IMPORT }
  assert.equal(C.joinedDate(imported), null, 'no visit, no date from the file: never new')
  assert.equal(C.joinedDate(imported, '2026-10-10'), '2026-10-10')
  assert.equal(C.joinedDate({ ...imported, signed_up_at: '2025-03-02' }), '2025-03-02', 'Mailchimp’s opt-in date')
  // Families who sign up themselves: as before.
  assert.equal(C.joinedDate({ created_at: '2026-12-07T10:00:00Z', signed_up_at: '2026-12-07T10:00:00Z' }), '2026-12-07')
  assert.equal(C.joinedDate({ created_at: '2026-12-07T10:00:00Z' }), '2026-12-07')
})

const fam = (id, x = {}) => ({ id, guardian_name: `Parent ${id}`, email: `${id}@example.com`, phone: null, consent_data: true, opt_in_email: true, opt_in_sms: false, opt_in_app: true, unsubscribed_at: null, email_bounced_at: null, source: 'community', community_venue_id: 'v', data_consent_self_at: null, signed_up_at: null, lapsed_at: null, waitlisted_at: null, import_batch_id: null, ...x })
const families = [
  fam('joined', { created_at: '2026-12-07T10:00:00Z', signed_up_at: '2026-12-07T10:00:00Z' }),                                   // signed up on /join
  fam('imported', { created_at: '2026-12-07T23:41:24Z', signed_up_at: '2026-12-07T23:41:24Z', import_batch_id: IMPORT }),       // a Mailchimp import, no visit
  fam('came', { created_at: '2026-12-07T23:41:24Z', import_batch_id: IMPORT }),                                                    // imported, first came 10 Oct
  fam('old', { created_at: '2026-12-07T23:41:24Z', signed_up_at: '2024-05-01', import_batch_id: IMPORT }),                       // the file's own sign-up date
]
const firstVisit = new Map([['came', '2026-10-10']])

test('Audiences "New this term": imported families only by their first visit or the file’s date', () => {
  const data = { families, children: [], loggedIn: new Set(), openedLast: new Set(), firstVisit }
  assert.deepEqual(A.audienceMembers({ kind: 'new_this_term' }, data, '2026-12-08').map(f => f.id).sort(), ['came', 'joined'])
})

test('Welcome: an imported record never starts the sequence; a family who signs up does — and the preview says so', () => {
  const world = { today: '2026-12-08', weekday: 2, org: 'Lumio Test', families, firstVisit, children: [], programmes: [], schools: [], sessions: [], attendance: [], packIssues: [],
    venues: [{ id: 'v', name: 'Wendreda Park Courts', session_time: '10:30', session_day: 'Sunday', status: 'running', town: 'Fernhollow', external_url: null }],
    noSession: new Set(), whyCome: [], bookletWeeks: [], done: new Set(), usedToday: new Set() }
  const sel = M.selectAutomations([{ id: 'a-welcome', kind: 'welcome', enabled: true, config: { since: '2026-11-01T00:00:00Z' } }], world)
  assert.deepEqual(sel.send.map(c => `${c.familyId}:${c.step}`), ['joined:instant'])
  assert.deepEqual(sel.skipped, [])
  const [note] = M.welcomeImportNotes(world)
  assert.match(note, /^Not welcomed: 3 families added by an import in the last 9 days \(Parent came, Parent imported, Parent old\)/)
  assert.match(M.welcomeImportNotes({ ...world, families: [families[0]] })[0], /^Families added by an import never get the welcome/)
})

test('import: the file’s sign-up date is kept; with none, no sign-up date — never the import’s own time', () => {
  const { planImport, cleanForPlan, emptyExisting } = B.plan
  const found = { ...Object.fromEntries(Object.keys(B.payload(new Proxy({}, { get: () => [] }))).map(c => [c, []])), families: [
    { guardian_name: 'Mia Chimp', email: 'mia@example.com', consent_data: true, signed_up: '2025-03-02' },
    { guardian_name: 'Noel Date', email: 'noel@example.com', consent_data: true },
  ] }
  const p = planImport(cleanForPlan(B.payload(found)), emptyExisting(), B.ctx())
  const rows = p.ops.filter(o => o.kind === 'insert' && o.table === 'tp_families').map(o => [o.row.guardian_name, o.row.signed_up_at])
  assert.deepEqual(rows, [['Mia Chimp', '2025-03-02'], ['Noel Date', undefined]])
})

// ── 8 Dec, later: erased families, and the chase list child by child ─────────
test('an erased family is never signed up, no venue yet or in the gap; its anonymous children stay in the totals and attended', () => {
  const base = fern({ children: [...fern().children.map(c => ({ ...c, name: c.id[0].toUpperCase() + c.id.slice(1) }))] })
  const families = base.families.map(f => f.id === 'pen' ? { ...f, erased_at: '2026-11-30T21:45:29Z' } : f)
  const m = R.weekendMeasures({ ...base, families }, 'fern')
  assert.deepEqual([m.children, m.signedUp, m.noVenue, m.gap, m.attended], [4, 0, 0, 0, 1])
  const weekendToo = R.weekendMeasures({ ...base, families: [...families.filter(f => f.id !== 'rah'), { id: 'rah', consent_data: true, weekend_too: true, erased_at: '2026-12-01' }] }, 'fern')
  assert.deepEqual([weekendToo.signedUp, weekendToo.noVenue], [0, 0])
  assert.equal(R.weekendChase({ ...base, families }).size, 0)
  assert.equal(C.signedUpNotAttended({ id: 'x', source: 'community', community_venue_id: 'v', signed_up_at: null, lapsed_at: null, waitlisted_at: null, hasSchoolChild: false, erased: true }, []), false)
})

test('chase list, child by child: the Penhaligons show for Noah although Isla came; matches the gap', () => {
  const rows = fern({ children: fern().children.map(c => ({ ...c, name: c.id[0].toUpperCase() + c.id.slice(1) })) })
  const chase = R.weekendChase(rows)
  assert.deepEqual([...chase].map(([f, kids]) => [f, kids.map(k => k.name)]), [['pen', ['Noah']]])
  assert.equal([...chase.values()].flat().length, R.weekendMeasures(rows, 'fern').gap)
  // A child with no school isn't in the gap figures, so isn't chased either.
  const withSibling = R.weekendChase({ ...rows, children: [...rows.children, { ...kid('baby', 'pen', null), name: 'Baby' }] })
  assert.deepEqual(withSibling.get('pen').map(k => k.name), ['Noah'])
  // Community: the family's row (a weekend visit, so per family it wasn't "not yet") names Noah.
  const pen = { id: 'pen', source: 'both', community_venue_id: 'v', signed_up_at: null, lapsed_at: null, waitlisted_at: null, hasSchoolChild: true, not_yet_attended: ['Noah'] }
  assert.deepEqual(C.notYetAttended(pen, ['2026-11-28']), ['Noah'])
  assert.equal(C.notYetAttended({ ...pen, not_yet_attended: [] }, []), null, 'every school child has been')
})
