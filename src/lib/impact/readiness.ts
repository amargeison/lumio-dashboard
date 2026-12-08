// School readiness for the PE & School Sport Partnerships Network. One engine for
// every portal: live orgs reach it through evidenceFromRows(), the demo through
// fictional evidence (src/data/impact/readiness-demo.ts). The scores are an
// indicative framework, not DfE criteria.
//
// Each criterion is in one of three states:
//   met       evidenced and on track     full weight
//   progress  evidenced but weak         half weight
//   gap       no evidence recorded       nothing, labelled as missing, not as bad
//
// A school with evidence in fewer than 3 areas gets no band at all: it reads "Not
// enough evidence yet", so a new org doesn't open to a page of schools at risk.
//
// The demo's scores were hand-written, with no stated weights or bands. These are
// set so the engine reproduces its verdicts. Partnership and continuity counts
// most, and an unfunded school can't be On track however good its delivery.

export type PesspnStatus = 'met' | 'progress' | 'gap'
export type PesspnVerdict = 'on-track' | 'nearly' | 'at-risk' | 'needs-evidence'
export type ReadinessFunding = 'funded' | 'fundraising' | 'unfunded' | 'unknown'

export const READINESS_WEIGHTS: Record<string, number> = {
  data: 15, regular: 15, priority: 10, cpd: 10, broader: 10, wholeschool: 10, impact: 10, partner: 20,
}
export const READINESS_BANDS = { onTrack: 80, nearly: 50 }
export const VERDICT_LABEL: Record<PesspnVerdict, string> = {
  'on-track': 'On track to qualify', nearly: 'Nearly there', 'at-risk': 'At risk', 'needs-evidence': 'Not enough evidence yet',
}
const NOT_FUNDED_CAP = 79
const MIN_EVIDENCED = 3
export const CAP_NOTE = 'Capped at Nearly there — no secure funding recorded.'
// The demo's own targets where it states one, plain thresholds where it doesn't.
const ATTENDANCE_TARGET = 85
const WEEKS_FOR_CONTINUITY = 4
const REGISTER_COVERAGE = 90
const FAMILY_TARGET = 80
const RESPONSES_NEEDED = 5
const POSITIVE_TARGET = 80
const PRIORITY_RECORDED = 80

export interface SchoolEvidence {
  id: string
  name: string
  status: string                        // tp_schools.status
  stage: 'none' | 'planned' | 'confirmed' | 'running' | 'complete'
  children: number                      // children linked to the school
  registeredChildren: number            // of those, on at least one register
  sessions: number
  weeks: number                         // distinct weeks with a session
  attendancePct: number | null
  yearGroups: number
  sendRecordedPct: number | null        // children with SEND status recorded
  // Live only. Share of children with each flag recorded, and priority reach among those recorded.
  flagsRecordedPct?: { send: number; fsm: number; pupil_premium: number }
  priorityRecorded?: number             // children with any flag recorded
  priorityChildren?: number             // of those, children with any flag true
  familyContactPct: number | null       // children whose family has contact consent
  /** Of this school's children: signed up for weekends, and marked present at a weekend session (weekendMeasures). Live only. */
  weekend?: WeekendMeasure
  weekendSessions: number
  venueLinked: boolean
  events: number
  cpdRecords: number
  cpdPeople: number
  responses: number
  positivePct: number | null
  funding: ReadinessFunding
  fundedPct: number | null              // campaign progress
  safeguardingLead: boolean
}

export interface ReadinessItem { status: PesspnStatus; note: string; action: string }
export interface SchoolReadiness {
  verdict: PesspnVerdict
  score: number
  summary: string
  items: Record<string, ReadinessItem>
  biggestGap: string | null             // criterion id
}

const met = (note: string, action = 'Keep this up to date.'): ReadinessItem => ({ status: 'met', note, action })
const weak = (note: string, action: string): ReadinessItem => ({ status: 'progress', note, action })
const none = (add: string, action: string): ReadinessItem => ({ status: 'gap', note: `No evidence recorded yet — add ${add}`, action })
const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`
const childCount = (n: number) => n === 1 ? '1 child' : `${n} children`

function assess(e: SchoolEvidence): Record<string, ReadinessItem> {
  const coverage = e.children ? Math.round(e.registeredChildren / e.children * 100) : null
  const data = e.sessions === 0 ? none('registers', 'Take a register at each session, or import past registers.')
    : coverage === null ? weak(`${plural(e.sessions, 'session')} on register, but no children linked to this school`, 'Link children to this school so the registers count.')
    : coverage >= REGISTER_COVERAGE ? met(`Named registers for ${coverage}% of children across ${plural(e.sessions, 'session')}`)
    : weak(`Registers cover ${coverage}% of children`, `Get every child on a register, aiming for ${REGISTER_COVERAGE}%.`)

  const regular = e.attendancePct === null ? none('attendance', 'Attendance comes from registers, so take one at each session.')
    : e.attendancePct < ATTENDANCE_TARGET ? weak(`${e.attendancePct}% attendance`, `Follow up absences to reach ${ATTENDANCE_TARGET}%.`)
    : e.weeks < WEEKS_FOR_CONTINUITY ? weak(`${e.attendancePct}% attendance across ${plural(e.weeks, 'week')}`, `Good so far: keep it going to ${WEEKS_FOR_CONTINUITY} weeks to show it’s sustained.`)
    : met(`${e.attendancePct}% attendance across ${e.weeks} weeks`)

  const send = e.sendRecordedPct ?? 0
  const priority = e.children === 0 ? none('children', 'Add the children taking part, with year group and SEND status.')
    : e.flagsRecordedPct ? priorityReach(e, e.flagsRecordedPct)
    : e.yearGroups >= 3 && send >= 80 ? met(`${childCount(e.children)} across ${e.yearGroups} year groups, SEND recorded for ${send}%`)
    : weak(`${childCount(e.children)} across ${plural(e.yearGroups, 'year group')}, SEND recorded for ${send}%`,
      send < 80 ? 'Record SEND status for each child so priority-group reach can be shown.' : 'Extend the programme to more year groups.')

  const cpd = e.cpdRecords === 0 ? none('staff CPD', 'Record any training school staff have done with you.')
    : e.cpdPeople >= 2 ? met(`${e.cpdPeople} staff with CPD on record`)
    : weak('1 member of staff with CPD on record', 'Train a second member of staff so delivery outlasts one person.')

  const offers = [e.weekendSessions > 0 && plural(e.weekendSessions, 'weekend session'), e.venueLinked && 'linked venue', e.events > 0 && plural(e.events, 'event')].filter((x): x is string => !!x)
  const broader = offers.length === 0 ? none('a weekend venue, session or event', 'Link a weekend venue or add an event for this school.')
    : offers.length >= 2 ? met(offers.join(', '))
    : weak(offers[0], 'Add a second route beyond the core sessions, such as a weekend session or event.')

  // Weekend sign-ups and visits are evidence of family engagement beyond the school day.
  const w = e.weekend
  const atWeekends = w && (w.signedUp || w.attended)
    ? `; of ${plural(w.children, 'child', 'children')}, ${w.signedUp} signed up for weekends and ${w.attended} attended a weekend session` : ''
  const wholeschool = e.familyContactPct === null ? none('families', 'Link each child to their family, with contact consent.')
    : e.familyContactPct >= FAMILY_TARGET ? met(`${e.familyContactPct}% of children’s families have contact consent${atWeekends}`)
    : weak(`${e.familyContactPct}% of children’s families have contact consent${atWeekends}`, `Collect consent to reach ${FAMILY_TARGET}%.`)

  const impact = e.responses === 0 ? none('feedback responses', 'Collect or import feedback from families and staff.')
    : e.responses < RESPONSES_NEEDED ? weak(`${plural(e.responses, 'feedback response')} so far`, `Collect at least ${RESPONSES_NEEDED} to show a pattern.`)
    : (e.positivePct ?? 0) >= POSITIVE_TARGET ? met(`${e.responses} feedback responses, ${e.positivePct}% positive`)
    : weak(`${e.responses} feedback responses, ${e.positivePct ?? 0}% positive`, 'Follow up on what families and staff said.')

  return { data, regular, priority, cpd, broader, wholeschool, impact, partner: partnership(e) }
}

const FLAG_NAMES = { send: 'SEND', fsm: 'FSM', pupil_premium: 'pupil premium' }
const listed = (items: string[]) => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`

// Reach is a share of the children with a flag recorded: a blank is unknown, not a no.
function priorityReach(e: SchoolEvidence, recorded: NonNullable<SchoolEvidence['flagsRecordedPct']>): ReadinessItem {
  const missing = (Object.keys(FLAG_NAMES) as (keyof typeof FLAG_NAMES)[]).filter(f => recorded[f] < PRIORITY_RECORDED).map(f => FLAG_NAMES[f])
  const who = `${childCount(e.children)} across ${plural(e.yearGroups, 'year group')}`
  const known = e.priorityRecorded ?? 0, reached = e.priorityChildren ?? 0
  const note = known ? `${who}, ${reached} of ${known} with a flag recorded in a priority group (${pct(reached, known)}%)` : `${who}, no priority flags recorded yet`
  if (missing.length) return weak(note, `Record ${listed(missing)} status so priority reach can be shown.`)
  return e.yearGroups >= 3 ? met(note) : weak(note, 'Extend the programme to more year groups.')
}

function partnership(e: SchoolEvidence): ReadinessItem {
  const progress = e.fundedPct === null ? '' : `, ${e.fundedPct}% of the target raised`
  if (e.funding === 'fundraising') return weak(`Fundraising for this school${progress}`, 'Reach the target to secure the programme.')
  if (e.funding === 'unfunded') return weak('Continuity at risk: no funding recorded for what comes next', 'Agree funding or start a fundraising campaign.')
  if (e.funding === 'unknown') return { status: 'gap', note: 'No evidence recorded yet — record this school’s funding status', action: 'Add how this school’s programme is funded.' }
  if (e.stage === 'none') return weak(`School is at ${e.status} stage, with no programme yet`, 'Add a programme once it’s agreed.')
  if (e.stage === 'planned') return weak('Programme planned, not yet confirmed', 'Confirm the programme with the school.')
  if (!e.safeguardingLead) return weak(`Programme ${e.stage}, but no safeguarding lead recorded`, 'Add the school’s safeguarding lead.')
  return met(`Programme ${e.stage}, safeguarding lead recorded`)
}

const verdictFor = (score: number): PesspnVerdict =>
  score >= READINESS_BANDS.onTrack ? 'on-track' : score >= READINESS_BANDS.nearly ? 'nearly' : 'at-risk'

export function scoreSchool(e: SchoolEvidence): SchoolReadiness {
  const items = assess(e)
  const earned = (id: string) => READINESS_WEIGHTS[id] * (items[id].status === 'met' ? 1 : items[id].status === 'progress' ? 0.5 : 0)
  const notFunded = e.funding === 'fundraising' || e.funding === 'unfunded'
  const raw = Math.round(Object.keys(READINESS_WEIGHTS).reduce((n, id) => n + earned(id), 0))
  const score = notFunded ? Math.min(raw, NOT_FUNDED_CAP) : raw
  // The most points still to win; on a tie, the earlier criterion.
  const open = Object.keys(READINESS_WEIGHTS).filter(id => items[id].status !== 'met')
  const biggestGap = open.reduce<string | null>((best, id) =>
    best === null || READINESS_WEIGHTS[id] - earned(id) > READINESS_WEIGHTS[best] - earned(best) ? id : best, null)
  const evidenced = Object.values(items).filter(i => i.status !== 'gap').length
  const on = Object.values(items).filter(i => i.status === 'met').length
  return {
    score, items, biggestGap,
    verdict: evidenced < MIN_EVIDENCED ? 'needs-evidence' : verdictFor(score),
    summary: `${evidenced} of 8 areas have evidence, ${on} on track.${notFunded && raw > NOT_FUNDED_CAP ? ` ${CAP_NOTE}` : ''}`,
  }
}

export const scoreSchools = (all: SchoolEvidence[]): Record<string, SchoolReadiness> =>
  Object.fromEntries(all.map(e => [e.id, scoreSchool(e)]))

// ─── Live rows → evidence ────────────────────────────────────────────────────
export interface ReadinessRows {
  schools: { id: string; name: string; status: string; funding_source: string | null; safeguarding_lead: string | null }[]
  programmes: { id: string; school_id: string; status: string }[]
  programmeLinks?: { id: string; venue_id: string | null }[]
  campaigns: { id: string; school_id: string | null; target_pence: number; status: string }[]
  events: { campaign_id: string }[]
  donations: { campaign_id: string; amount_pence: number }[]
  children?: { id: string; family_id: string | null; school_id: string | null; year_group: string | null; send?: boolean | null; fsm?: boolean | null; pupil_premium?: boolean | null; name?: string }[]
  families?: { id: string; consent_data: boolean | null; community_venue_id?: string | null; weekend_too?: boolean | null; erased_at?: string | null }[]
  /** Weekend sign-ups (237): channel form / qr is the /join page. */
  signups?: { family_id: string; channel: string }[]
  sessions?: { id: string; kind: string; programme_id: string | null; session_date: string }[]
  attendance?: { session_id: string; child_id: string; present: boolean }[]
  responses?: { school_id: string | null; would_recommend: boolean | null; satisfaction: number | null }[]
  cpd?: { school_id: string; staff_name: string }[]
}

export const pct = (part: number, whole: number) => whole ? Math.round(part / whole * 100) : null
// Monday of the date's week, so two sessions in one week count once.
const weekOf = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7)
  return d.toISOString().slice(0, 10)
}
const STAGES = ['none', 'planned', 'confirmed', 'complete', 'running'] as const
const stageOf = (status: string): SchoolEvidence['stage'] =>
  status === 'running' || status === 'complete' || status === 'confirmed' ? status : 'planned'

// A register belongs to the programme's school, or else to the child's.
export function registerOwner(rows: Pick<ReadinessRows, 'programmes' | 'children' | 'sessions'>) {
  const childSchool = new Map((rows.children ?? []).map(c => [c.id, c.school_id]))
  const programmeSchool = new Map(rows.programmes.map(p => [p.id, p.school_id]))
  const sessionById = new Map((rows.sessions ?? []).map(s => [s.id, s]))
  return (a: { session_id: string; child_id: string }) => {
    const s = sessionById.get(a.session_id)
    const owner = s?.programme_id ? programmeSchool.get(s.programme_id) : undefined
    return owner ?? childSchool.get(a.child_id)
  }
}

// ── School → weekend: two measures, one denominator ──────────────────────────
//   signed up  (the headline) a child whose family has signed up for weekends: a weekend venue chosen,
//              a sign-up through the /join page, or "Coming at weekends too" ticked. Counts from the
//              day they sign up; no attendance needed. noVenue: of those, the family has no venue yet.
//   attended   a child marked present on at least one weekend register themselves.
//   gap        signed up, not yet attended: the families HQ can chase.
// Both are out of the school's children (the CHILDREN figure on the school page).
export interface WeekendMeasure { children: number; signedUp: number; noVenue: number; attended: number; gap: number; signedUpPct: number | null; attendedPct: number | null }
export const WEEKEND_DEFINITIONS = {
  signedUp: 'Children whose family has signed up for weekend sessions: a weekend venue chosen, signed up on the sign-up page, or “Coming at weekends too” ticked. No visit needed.',
  attended: 'Children marked present on at least one weekend session register.',
  gap: 'Signed up for weekends but not yet marked present at one: worth a follow-up.',
} as const
export const WEEKEND_LABELS = { signedUp: 'Weekend conversion (signed up)', attended: 'Attended a weekend session', gap: 'Signed up, not yet attended' } as const

/** Families signed up for weekends (venue, /join, or "weekends too"), and of those, the ones with no venue yet.
 *  An erased family (GDPR) is never counted: its anonymous children stay in the totals and in "attended". */
export function weekendFamilies(rows: Pick<ReadinessRows, 'families' | 'signups'>): { signedUp: Set<string>; noVenue: Set<string> } {
  const joined = new Set((rows.signups ?? []).filter(x => x.channel === 'form' || x.channel === 'qr').map(x => x.family_id))
  const signedUp = new Set<string>(), noVenue = new Set<string>()
  for (const f of rows.families ?? []) {
    if (f.erased_at) continue
    if (!f.community_venue_id && !f.weekend_too && !joined.has(f.id)) continue
    signedUp.add(f.id)
    if (!f.community_venue_id) noVenue.add(f.id)
  }
  return { signedUp, noVenue }
}

/** Children marked present on a weekend register. */
export function weekendAttenders(rows: Pick<ReadinessRows, 'sessions' | 'attendance'>): Set<string> {
  const weekend = new Set((rows.sessions ?? []).filter(s => s.kind === 'weekend').map(s => s.id))
  return new Set((rows.attendance ?? []).filter(a => a.present && weekend.has(a.session_id)).map(a => a.child_id))
}

/** The gap, family by family, for Community's "Signed up, not yet attended": each signed-up family's school
 *  children who haven't been marked present at a weekend session (the children the gap figures count). */
export function weekendChase(rows: Pick<ReadinessRows, 'children' | 'families' | 'signups' | 'sessions' | 'attendance'>): Map<string, { id: string; name: string }[]> {
  const fam = weekendFamilies(rows), came = weekendAttenders(rows)
  const out = new Map<string, { id: string; name: string }[]>()
  for (const c of rows.children ?? []) {
    if (!c.school_id || !c.family_id || !fam.signedUp.has(c.family_id) || came.has(c.id)) continue
    out.set(c.family_id, [...(out.get(c.family_id) ?? []), { id: c.id, name: c.name ?? '' }])
  }
  return out
}

export function weekendMeasures(rows: Pick<ReadinessRows, 'children' | 'families' | 'signups' | 'sessions' | 'attendance'>, schoolId: string): WeekendMeasure {
  const kids = (rows.children ?? []).filter(c => c.school_id === schoolId)
  const fam = weekendFamilies(rows), came = weekendAttenders(rows)
  const signed = kids.filter(c => !!c.family_id && fam.signedUp.has(c.family_id))
  const attended = kids.filter(c => came.has(c.id))
  return {
    children: kids.length, signedUp: signed.length,
    noVenue: signed.filter(c => fam.noVenue.has(c.family_id!)).length,
    attended: attended.length, gap: signed.filter(c => !came.has(c.id)).length,
    signedUpPct: pct(signed.length, kids.length), attendedPct: pct(attended.length, kids.length),
  }
}

/** A school's own registers: its school (curriculum) sessions. A weekend register belongs to a child's
 *  school through registerOwner, for conversion, but isn't the school programme's attendance. */
export function schoolMarks<A extends { session_id: string; child_id: string }>(rows: Pick<ReadinessRows, 'programmes' | 'children' | 'sessions'>, marks: A[], schoolId: string): A[] {
  const ownerOf = registerOwner(rows)
  const weekend = new Set((rows.sessions ?? []).filter(s => s.kind === 'weekend').map(s => s.id))
  return marks.filter(a => !weekend.has(a.session_id) && ownerOf(a) === schoolId)
}

/** School-session attendance % per session, oldest first. A session with no register has no rate, so it's left out rather than read as 0%. */
export function attendanceBySession(rows: ReadinessRows, schoolId: string): { date: string; pct: number }[] {
  return sessionRates(rows.sessions ?? [], schoolMarks(rows, rows.attendance ?? [], schoolId))
}

export function sessionRates(sessions: NonNullable<ReadinessRows['sessions']>, marks: NonNullable<ReadinessRows['attendance']>): { date: string; pct: number }[] {
  return sessions
    .filter(s => marks.some(a => a.session_id === s.id))
    .sort((a, b) => a.session_date.localeCompare(b.session_date))
    .map(s => {
      const mine = marks.filter(a => a.session_id === s.id)
      return { date: s.session_date, pct: pct(mine.filter(a => a.present).length, mine.length) as number }
    })
}

export function evidenceFromRows(rows: ReadinessRows): SchoolEvidence[] {
  const children = rows.children ?? [], sessions = rows.sessions ?? [], attendance = rows.attendance ?? []
  const families = new Map((rows.families ?? []).map(f => [f.id, f]))
  const childSchool = new Map(children.map(c => [c.id, c.school_id]))
  const sessionById = new Map(sessions.map(s => [s.id, s]))
  const ownerOf = registerOwner(rows)

  return rows.schools.map(school => {
    const progs = rows.programmes.filter(p => p.school_id === school.id)
    const kids = children.filter(c => c.school_id === school.id)
    // Programme figures (registers, weeks, attendance) come from school sessions only; weekend sessions the
    // school's children went to count as a second route (weekendSessions), not as programme attendance.
    const owned = attendance.filter(a => ownerOf(a) === school.id)
    const marks = schoolMarks(rows, owned, school.id)
    const sessionsOf = (m: typeof owned) => Array.from(new Set(m.map(a => a.session_id))).map(id => sessionById.get(id)).filter((s): s is NonNullable<typeof s> => !!s)
    const held = sessionsOf(marks)
    const campaigns = rows.campaigns.filter(c => c.school_id === school.id)
    const raised = rows.donations.filter(d => campaigns.some(c => c.id === d.campaign_id)).reduce((n, d) => n + d.amount_pence, 0)
    const target = campaigns.reduce((n, c) => n + c.target_pence, 0)
    const fundedPct = target ? Math.min(100, Math.round(raised / target * 100)) : null
    const stage = progs.reduce<SchoolEvidence['stage']>((best, p) => {
      const s = stageOf(p.status)
      return STAGES.indexOf(s) > STAGES.indexOf(best) ? s : best
    }, 'none')
    // Unfunded has to be recorded: a blank means unknown, whatever stage the school is at.
    const source = (school.funding_source ?? '').trim()
    const funding: ReadinessFunding = /^(none|nil|unfunded|no funding)\b/i.test(source) ? 'unfunded'
      : source || (target > 0 && raised >= target) ? 'funded'
      : target > 0 || school.status === 'fundraising' ? 'fundraising'
      : 'unknown'
    const feedback = (rows.responses ?? []).filter(r => r.school_id === school.id)
    const rated = feedback.filter(r => r.would_recommend !== null || r.satisfaction !== null)
    const cpd = (rows.cpd ?? []).filter(c => c.school_id === school.id)
    const linked = kids.filter(c => c.family_id)
    return {
      id: school.id, name: school.name, status: school.status, stage,
      children: kids.length,
      registeredChildren: new Set(marks.map(a => a.child_id).filter(id => childSchool.get(id) === school.id)).size,
      sessions: held.length,
      weeks: new Set(held.map(s => weekOf(s.session_date))).size,
      attendancePct: pct(marks.filter(a => a.present).length, marks.length),
      yearGroups: new Set(kids.map(c => c.year_group).filter(Boolean)).size,
      sendRecordedPct: pct(kids.filter(c => c.send === true || c.send === false).length, kids.length),
      flagsRecordedPct: {
        send: pct(kids.filter(c => typeof c.send === 'boolean').length, kids.length) ?? 0,
        fsm: pct(kids.filter(c => typeof c.fsm === 'boolean').length, kids.length) ?? 0,
        pupil_premium: pct(kids.filter(c => typeof c.pupil_premium === 'boolean').length, kids.length) ?? 0,
      },
      priorityRecorded: kids.filter(c => [c.send, c.fsm, c.pupil_premium].some(f => typeof f === 'boolean')).length,
      priorityChildren: kids.filter(c => c.send === true || c.fsm === true || c.pupil_premium === true).length,
      familyContactPct: linked.length ? pct(linked.filter(c => families.get(c.family_id as string)?.consent_data === true).length, kids.length) : null,
      weekend: weekendMeasures(rows, school.id),
      weekendSessions: sessionsOf(owned).filter(s => s.kind === 'weekend').length,
      venueLinked: (rows.programmeLinks ?? []).some(l => !!l.venue_id && progs.some(p => p.id === l.id)),
      events: rows.events.filter(ev => campaigns.some(c => c.id === ev.campaign_id)).length,
      cpdRecords: cpd.length,
      cpdPeople: new Set(cpd.map(c => c.staff_name.trim().toLowerCase())).size,
      responses: feedback.length,
      positivePct: pct(rated.filter(r => r.would_recommend === true || (r.satisfaction ?? 0) >= 4).length, rated.length),
      funding, fundedPct,
      safeguardingLead: !!(school.safeguarding_lead ?? '').trim(),
    }
  })
}
