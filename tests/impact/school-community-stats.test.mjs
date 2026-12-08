// Fix round from the Drive import test on Lumio Test (8 Dec 2026):
//   5. Community "new": an imported family joined when it first came, not on the day of the import.
//   6. School page: programme attendance from school sessions only; weekend conversion counts a child
//      marked present on a weekend register (the FAQ), not a family that only has a weekend venue.
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'   // registers the @/ import hooks

const C = await import('../../src/lib/impact/community.ts')
const { evidenceFromRows, attendanceBySession } = await import('../../src/lib/impact/readiness.ts')
const { weekendConversion } = await import('../../src/lib/impact/insights.ts')

// ── 5. Community: joined = first visit or sign-up, whichever came first ──
const TODAY = '2026-12-08'
const TERM = { start: '2026-09-01', end: '2026-12-18' }
const fam = (id, extra = {}) => ({ id, source: 'community', community_venue_id: 'v', signed_up_at: null, lapsed_at: null, waitlisted_at: null, created_at: null, hasSchoolChild: false, ...extra })
// Gemma Hartley: first came on 10 Oct, then most Saturdays; imported in December (sign-up and created = import day).
const gemma = fam('gemma', { signed_up_at: '2026-12-07T10:00:00Z', created_at: '2026-12-07T10:00:00Z' })
const gemmaVisits = ['2026-10-10', '2026-10-17', '2026-11-28', '2026-12-05'].map(date => ({ familyId: 'gemma', date, venueId: 'v' }))

test('community: an imported family who first came on 10 Oct joined then, not on the import day', () => {
  const by = C.visitsBy(gemmaVisits)
  assert.equal(C.joinedOn(gemma, by.get('gemma')), '2026-10-10')
  assert.equal(C.statusOf(gemma, by.get('gemma'), TODAY), 'active')
  assert.equal(C.communityTiles([gemma], gemmaVisits, TERM, TODAY).newThisMonth, 0)
})
test('community: a family who signed up this month and hasn’t come yet is new this month', () => {
  const f = fam('new', { signed_up_at: '2026-12-02T18:00:00Z', created_at: '2026-12-02T18:00:00Z' })
  assert.equal(C.joinedOn(f, undefined), '2026-12-02')
  assert.equal(C.statusOf(f, undefined, TODAY), 'new')
  assert.equal(C.communityTiles([f], [], TERM, TODAY).newThisMonth, 1)
})
test('community: a sign-up before the first visit dates the family from the sign-up', () => {
  const f = fam('sept', { signed_up_at: '2026-09-20T09:00:00Z' })
  const v = [{ familyId: 'sept', date: '2026-12-05', venueId: 'v' }]
  assert.equal(C.joinedOn(f, C.visitsBy(v).get('sept')), '2026-09-20')
  assert.equal(C.communityTiles([f], v, TERM, TODAY).newThisMonth, 0)
})
test('community: no sign-up and no visit falls back to when the record was made', () => {
  assert.equal(C.joinedOn(fam('x', { created_at: '2026-12-01T08:00:00Z' }), undefined), '2026-12-01')
  assert.equal(C.joinedOn(fam('y'), undefined), null)
})

// ── 6. School stats: Fernhollow Primary ──
const kid = (id, family_id) => ({ id, family_id, school_id: 'fern', programme_id: 'p', year_group: 'Y3', send: null, fsm: null, pupil_premium: null })
const rows = {
  schools: [{ id: 'fern', name: 'Fernhollow Primary', status: 'running', funding_source: null, safeguarding_lead: null }],
  programmes: [{ id: 'p', school_id: 'fern', status: 'running' }],
  campaigns: [], events: [], donations: [],
  // Noah's family has a weekend venue but nobody from it has been to a weekend session.
  families: [{ id: 'f-isla', consent_data: true, community_venue_id: 'v' }, { id: 'f-noah', consent_data: true, community_venue_id: 'v' }, { id: 'f-amir', consent_data: true }, { id: 'f-ruby', consent_data: true }],
  children: [kid('isla', 'f-isla'), kid('noah', 'f-noah'), kid('amir', 'f-amir'), kid('ruby', 'f-ruby')],
  sessions: [
    { id: 's1', kind: 'school', programme_id: 'p', venue_id: null, session_date: '2026-11-03' },
    { id: 's2', kind: 'school', programme_id: 'p', venue_id: null, session_date: '2026-11-10' },
    { id: 'w1', kind: 'weekend', programme_id: null, venue_id: 'v', session_date: '2026-11-14' },
  ],
  attendance: [
    // School: 8 marks, 6 present.
    ['s1', 'isla', true], ['s1', 'noah', true], ['s1', 'amir', true], ['s1', 'ruby', false],
    ['s2', 'isla', true], ['s2', 'noah', true], ['s2', 'amir', false], ['s2', 'ruby', true],
    // Weekend: Isla came.
    ['w1', 'isla', true],
  ].map(([session_id, child_id, present]) => ({ session_id, child_id, present })),
}

test('school stats: programme attendance is 6/8 = 75% from school sessions, not 7/9 with the weekend register', () => {
  const e = evidenceFromRows(rows)[0]
  assert.equal(e.attendancePct, 75)
  assert.equal(e.sessions, 2)
  assert.equal(e.weekendSessions, 1, 'the weekend session still counts as a second route')
})
test('school stats: the per-session bars are school sessions only', () => {
  assert.deepEqual(attendanceBySession(rows, 'fern'), [{ date: '2026-11-03', pct: 75 }, { date: '2026-11-10', pct: 75 }])
})
test('school stats: signed up 2 of 4 (50%: Isla and Noah’s families have a weekend venue), attended 1 of 4 (25%: Isla)', () => {
  assert.deepEqual(weekendConversion(rows).rows, [{ school: 'Fernhollow Primary', children: 4, signedUp: 2, noVenue: 0, attended: 1, gap: 1, signedUpPct: 50, attendedPct: 25 }])
})
