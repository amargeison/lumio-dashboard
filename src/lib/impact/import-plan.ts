// ─── LUMIO IMPACT — IMPORT PLAN ──────────────────────────────────────────────
// Works out, without writing anything, what an import will do: for every record
// in the file, whether it is new, updates an existing record, is skipped, or needs
// review — and the exact writes that follow. Pure: it is given the org's current
// rows and returns a plan, so "What will happen" and the import itself run the
// same code (the import plans again against fresh rows and refuses if the
// answer changed in between).
//
// Matching (a re-import updates instead of duplicating):
//   families  email, then phone, then the same name with no email on file
//   children  name + date of birth. Same name with a date missing on one side is
//             the same child only when the school or family agrees; otherwise it
//             is left for review, never guessed
//   schools   name + postcode (a school with no postcode yet matches on name)
//   others    as before: programme by school + term, venue/volunteer/event by
//             name, coach by email then name, donation by donor + amount + date
// An update only fills in or changes columns the file has a value for; it never
// clears one, never rewrites a name or notes, never re-opts anyone in to
// messages, and only fills an empty link (a child is never moved to another
// family by an import). A register entry already recorded is changed only when the
// file marks it the other way (shown as updated, old → new). Every update keeps the
// values it replaced (Op.prev) so an undo can put them back.
//
// Decisions (plan.decisions, answered in ctx.decisions and sent back by the review
// screen). Nothing below is ever guessed silently:
//   venue / school  a name that isn't an exact match but is close to one SAVED in Lumio.
//                   The default is a match only when something besides a similar name
//                   backs it (same postcode or email, or the same name once "Primary",
//                   "School", "Courts"… are set aside: "Wendreda Park" → Wendreda Park
//                   Courts). Otherwise it's added as new ("Kings Oak" is not Kingston).
//                   A name with nothing close is simply new, however the file was read
//   child           a register name close to a child saved in Lumio ("Zara Rahmen"): left
//                   out unless the register's school is that child's too, or HQ picks
//                   them. A name with no close match isn't imported
//   family          a NEW family with no data consent, or only a first name and no
//                   email: left out, with their children and registers, unless HQ
//                   ticks it
//
// New rows get their ids here, so later records link to earlier ones in memory. Those ids
// are different every time a file is planned, so a row this plan makes is never offered as
// a match: the answer couldn't be sent back, and the import would look changed every time.

import { cleanRecord, dedupeRecords, foldText, type Rec } from '@/lib/import-engine/records'
import { IMPACT_IMPORT_SCHEMA, IMPACT_SAVE_ORDER, IMPACT_CATEGORY_LABEL, type ImpactSaveCategory } from './import-schema'
import { readPackColumns, type PackItem } from './packs'
import { cleanDayTime, readDay } from './session-time'
import { childCandidates, maybeHeadings, MAYBE_HEADING, sameSchoolName, sameVenueName, schoolCandidates, venueCandidates, yearFor, type Candidate } from './import-match'

export const MAX_IMPORT_ROWS = 5000
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024

export type Row = Rec & { id: string }
export type Existing = {
  schools: Row[]; programmes: Row[]; venues: Row[]; staff: Row[]; families: Row[]; volunteers: Row[]; children: Row[]
  events: Row[]; donations: Rec[]; sessions: Row[]; attendance: Rec[]; responses: Rec[]; cpd: Rec[]
  packItems: PackItem[]; packSizes: Rec[]; packIssues: Rec[]; packPayments: Rec[]; campaignId: string | null
}
export const emptyExisting = (): Existing => ({
  schools: [], programmes: [], venues: [], staff: [], families: [], volunteers: [], children: [], events: [], donations: [], sessions: [],
  attendance: [], responses: [], cpd: [], packItems: [], packSizes: [], packIssues: [], packPayments: [], campaignId: null,
})

export type Op =
  | { kind: 'insert'; table: string; row: Rec }
  /** prev: the values the patch replaces, kept with the import so an undo can put them back. */
  | { kind: 'update'; table: string; id: string; patch: Rec; prev?: Rec }
  | { kind: 'size'; childId: string; itemId: string; size: string; prev?: string }
  | { kind: 'issue'; childId: string; itemId: string; size: string | null; issuedAt: string }

export type Action = 'new' | 'updated' | 'skipped' | 'review'
export const ACTIONS: Action[] = ['new', 'updated', 'skipped', 'review']
export type PlanRow = { label: string; action: Action; match?: string; changes?: string[]; notes?: string[]; writes: boolean }
/** What becomes of a record, whatever its action says about checking it. added + updated = what's written. */
export type Outcome = 'added' | 'updated' | 'linked' | 'unchanged' | 'left'
export type PlanTable = { key: string; label: string; counts: Record<Action, number>; outcome: Record<Outcome, number>; rows: Record<Action, PlanRow[]> }
/** A choice HQ makes on the review screen. value: what the plan used (their answer, or Lumio's suggestion). */
export type Decision = {
  key: string; kind: 'venue' | 'school' | 'child' | 'family'; name: string; why: string
  options: { value: string; label: string }[]; value: string; suggested: string
  /** HQ has answered it (value is their choice, not Lumio's suggestion). */
  answered: boolean
}
/** noEmailConsent: new families with no email opt-in recorded in the file (they won't get newsletters unless HQ confirms).
 *  written: per table, the rows the import will create and the rows it will update (what Undo deletes and puts back). */
export type ImportPlan = { tables: PlanTable[]; ops: Op[]; writes: number; records: number; noEmailConsent: number; decisions: Decision[]; written: Record<string, { created: number; updated: number }> }

/** The tables an import writes, in the order the rows are created (later ones link to earlier). */
export const INSERT_ORDER = [
  'tp_schools', 'tp_programmes', 'tp_venues', 'tp_staff', 'tp_families', 'tp_community_signups', 'tp_volunteers', 'tp_children', 'tp_pack_sizes', 'tp_pack_payments',
  'tp_fundraising_campaigns', 'tp_fundraising_events', 'tp_donations', 'tp_sessions', 'tp_attendance', 'tp_impact_responses', 'tp_cpd',
] as const

const SHOWN = 5
const fold = foldText
const str = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : null)
const pence = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) : null)
const bool = (v: unknown) => (typeof v === 'boolean' ? v : null)
const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const list = (v: unknown) => (v == null ? null : String(v).split(';').map(s => s.trim()).filter(Boolean))
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const postcode = (v: unknown) => String(v ?? '').toUpperCase().replace(/\s+/g, '')
/** "bk14pl" → "BK1 4PL"; anything that isn't a UK postcode is kept as written. */
export const tidyPostcode = (v: unknown) => {
  const s = str(v, 20)
  if (!s) return null
  const p = s.toUpperCase().replace(/\s+/g, '')
  return /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(p) ? `${p.slice(0, -3)} ${p.slice(-3)}` : s
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

type Col = [col: string, field: string, read: (v: unknown) => unknown]
const T = (max = 500) => (v: unknown) => str(v, max)
export const IMPORT_SPEC: Record<Exclude<ImpactSaveCategory, 'registers' | 'donations' | 'responses' | 'cpd'>, { table: string; cols: Col[]; defaults: Rec }> = {
  schools: { table: 'tp_schools', defaults: { status: 'enquiry' }, cols: [
    ['name', 'name', T(200)], ['borough', 'borough', T()], ['address', 'address', T()], ['postcode', 'postcode', tidyPostcode], ['head_name', 'head_name', T()],
    ['pe_lead_name', 'pe_lead_name', T()], ['safeguarding_lead', 'safeguarding_lead', T()], ['contact_email', 'contact_email', T()],
    ['contact_phone', 'contact_phone', T()], ['funding_source', 'funding_source', T()], ['status', 'status', T()], ['notes', 'notes', T(4000)]] },
  programmes: { table: 'tp_programmes', defaults: { term_label: 'Programme', current_week: 0, status: 'planned' }, cols: [
    ['term_label', 'term_label', T(120)], ['start_date', 'start_date', date], ['end_date', 'end_date', date], ['year_groups', 'year_groups', T()],
    ['current_week', 'current_week', num], ['status', 'status', T()], ['cost_pence', 'cost', pence], ['notes', 'notes', T(4000)]] },
  venues: { table: 'tp_venues', defaults: { inclusive: false }, cols: [
    ['name', 'name', T(200)], ['address', 'address', T()], ['postcode', 'postcode', tidyPostcode], ['courts', 'courts', T()], ['surface', 'surface', T()],
    ['access_notes', 'access_notes', T()], ['storage_notes', 'storage_notes', T()], ['session_day', 'session_day', v => (readDay(v) ?? T(40)(v))],
    ['session_time', 'session_time', v => (cleanDayTime(null, str(v, 40)).time || null)], ['inclusive', 'inclusive', bool], ['notes', 'notes', T(4000)]] },
  coaches: { table: 'tp_staff', defaults: { role: 'coach', dbs_status: 'missing', specialisms: [] }, cols: [
    ['name', 'name', T(200)], ['role', 'role', T()], ['qualification', 'qualification', T()], ['email', 'email', T()], ['phone', 'phone', T()],
    ['availability', 'availability', T()], ['specialisms', 'specialisms', list], ['dbs_status', 'dbs_status', T()], ['dbs_number', 'dbs_number', T(60)],
    ['dbs_expiry', 'dbs_expiry', date], ['safeguarding_date', 'safeguarding_date', date], ['first_aid_expiry', 'first_aid_expiry', date], ['notes', 'notes', T(4000)]] },
  families: { table: 'tp_families', defaults: {}, cols: [
    ['guardian_name', 'guardian_name', T(200)], ['guardian2_name', 'guardian2_name', T(200)], ['email', 'email', T()], ['phone', 'phone', T()],
    ['emergency_contact', 'emergency_contact', T()], ['consent_data', 'consent_data', bool], ['consent_photo', 'consent_photo', bool],
    // The file's own sign-up date only (never the import's): when the family joined (community.joinedDate).
    ['signed_up_at', 'signed_up', date], ['notes', 'notes', T(4000)]] },
  volunteers: { table: 'tp_volunteers', defaults: { inducted: false, dbs_status: 'n/a' }, cols: [
    ['name', 'name', T(200)], ['email', 'email', T()], ['phone', 'phone', T()], ['inducted', 'inducted', bool], ['induction_date', 'induction_date', date],
    ['dbs_status', 'dbs_status', T()], ['first_aid_expiry', 'first_aid_expiry', date], ['since', 'since', date], ['notes', 'notes', T(4000)]] },
  children: { table: 'tp_children', defaults: { fee_status: 'unknown' }, cols: [
    ['name', 'name', T(200)], ['date_of_birth', 'date_of_birth', date], ['year_group', 'year_group', T(4)], ['class_name', 'class_name', T(80)],
    ['photo_consent', 'photo_consent', bool], ['medical_notes', 'medical_notes', T(2000)], ['send', 'send', bool], ['gender', 'gender', T(20)],
    ['fsm', 'fsm', bool], ['pupil_premium', 'pupil_premium', bool], ['fee_status', 'fee_status', T()], ['fee_pence', 'fee_amount', pence], ['notes', 'notes', T(4000)]] },
  events: { table: 'tp_fundraising_events', defaults: { event_type: 'other', status: 'planned' }, cols: [
    ['name', 'name', T(200)], ['event_type', 'event_type', T()], ['event_date', 'event_date', date], ['status', 'status', T()], ['target_pence', 'target', pence]] },
}
// Never rewritten by an update: what the record was matched on, and free text someone may have edited.
const KEEP = new Set(['name', 'guardian_name', 'term_label', 'notes'])

const COL_LABEL: Record<string, string> = {
  contact_email: 'email', contact_phone: 'phone', cost_pence: 'cost', fee_pence: 'fee', target_pence: 'target', consent_data: 'data consent',
  consent_photo: 'photo consent', photo_consent: 'photo consent', date_of_birth: 'date of birth', school_id: 'school', programme_id: 'programme',
  family_id: 'family', venue_id: 'venue', unsubscribed_at: 'unsubscribed', marketing_unsubscribed_at: 'unsubscribed from news', fsm: 'FSM', send: 'SEND',
  community_venue_id: 'weekend venue',
}
const colLabel = (c: string) => COL_LABEL[c] ?? c.replace(/_/g, ' ')

/** How a record is named on screen. */
export function recordLabel(c: string, r: Rec): string {
  if (c === 'programmes') return `${r.school_name ?? ''} · ${r.term_label ?? 'Programme'}`
  if (c === 'registers') return `${r.child_name} · ${r.session_date ?? (r.day_month ? (r.day_month as string).split('-').reverse().join('/') : 'no date')}`
  if (c === 'donations') return `${r.donor_name ?? 'Anonymous'} · ${typeof r.amount === 'number' ? `£${r.amount}` : 'no amount'}`
  const f = (IMPACT_IMPORT_SCHEMA.labelField as Record<string, string>)[c]
  return String(r[f] ?? '(no name)')
}

/** The file's records, cleaned and de-duplicated again (never trusted as sent). */
export function cleanForPlan(records: Partial<Record<ImpactSaveCategory, Rec[]>>): Record<ImpactSaveCategory, Rec[]> {
  const out = {} as Record<ImpactSaveCategory, Rec[]>
  for (const c of IMPACT_SAVE_ORDER) {
    const rows = Array.isArray(records[c]) ? records[c]! : []
    const clean = rows.filter(r => r && typeof r === 'object').map(r => cleanRecord(IMPACT_IMPORT_SCHEMA, c, r)).filter((r): r is Rec => !!r)
    // "Saturday 10:00" in one column: the day goes to the day, the time to the time.
    if (c === 'venues') for (const r of clean) {
      const dt = cleanDayTime(r.session_day as string | null, r.session_time as string | null)
      if (dt.day) r.session_day = dt.day
      if (dt.time) r.session_time = dt.time
    }
    out[c] = dedupeRecords(IMPACT_IMPORT_SCHEMA, c, clean)
  }
  return out
}

export const countRecords = (records: Partial<Record<string, unknown[]>>) =>
  Object.values(records).reduce((n, v) => n + (Array.isArray(v) ? v.length : 0), 0)

type Ctx = { hqId: string; userId: string; newId: () => string; now: string; today: string
  /** The file's name, for where an opt-in came from. */
  fileName?: string
  /** HQ ticked "These families have already opted in to email (I can show this)". */
  confirmEmailOptIn?: boolean
  /** HQ's answers to plan.decisions, by key. */
  decisions?: Record<string, string>
  /** The records came from an AI read: a school that looks like a heading is flagged. */
  aiRead?: boolean }

export function planImport(records: Record<ImpactSaveCategory, Rec[]>, existing: Existing, ctx: Ctx): ImportPlan {
  // Working copies: rows created by this plan join them, so later records link to them.
  const pool = {
    schools: [...existing.schools], programmes: [...existing.programmes], venues: [...existing.venues], staff: [...existing.staff],
    families: [...existing.families], volunteers: [...existing.volunteers], children: [...existing.children], events: [...existing.events],
    sessions: [...existing.sessions], attendance: new Map(existing.attendance.map(a => [`${a.session_id}|${a.child_id}`, a])),
    sizes: new Map(existing.packSizes.map(s => [`${s.child_id}|${s.item_id}`, String(s.size ?? '')])),
    issues: new Set(existing.packIssues.map(s => `${s.child_id}|${s.item_id}`)), paid: new Set(existing.packPayments.map(s => `${s.child_id}|${s.item_id}`)),
  }
  const ops: Op[] = []
  const tables = new Map<string, PlanTable>()
  const table = (key: string, label: string) => {
    if (!tables.has(key)) tables.set(key, { key, label, counts: { new: 0, updated: 0, skipped: 0, review: 0 }, outcome: { added: 0, updated: 0, linked: 0, unchanged: 0, left: 0 }, rows: { new: [], updated: [], skipped: [], review: [] } })
    return tables.get(key)!
  }
  let writes = 0
  let noEmailConsent = 0
  // Every row written counts towards "Import N records", sessions and pack records included.
  const record = (key: string, label: string, row: PlanRow, outcome: Outcome = !row.writes ? (row.match ? 'unchanged' : 'left') : row.action === 'updated' ? 'updated' : 'added') => {
    const t = table(key, label)
    t.counts[row.action]++
    t.outcome[outcome]++
    if (t.rows[row.action].length < SHOWN) t.rows[row.action].push(row)
    if (row.writes) writes++
  }
  const catRow = (c: ImpactSaveCategory, row: PlanRow, outcome?: Outcome) => record(c, IMPACT_CATEGORY_LABEL[c], row, outcome)
  const flagsOf = (r: Rec) => (Array.isArray(r._review) ? (r._review as string[]) : [])

  // ── Decisions: one per name, used everywhere that name appears ──
  const decisions: Decision[] = []
  const decided = new Map<string, Decision>()
  const decide = (d: Omit<Decision, 'value' | 'answered'>): Decision => {
    const had = decided.get(d.key)
    if (had) return had
    const asked = ctx.decisions?.[d.key]
    const answered = asked !== undefined && d.options.some(o => o.value === asked)
    const made: Decision = { ...d, value: answered ? asked : d.suggested, answered }
    decisions.push(made)
    decided.set(d.key, made)
    return made
  }
  const whose = (d: Decision) => (d.answered ? 'your choice' : 'Lumio’s suggestion')
  const SEE = 'check under “Needs your decision”'

  // ── Linking, over existing rows and the ones this import makes ──
  const unique = <R extends Rec>(rows: R[]) => (rows.length === 1 ? rows[0] : null)
  const byName = (rows: Row[], name: unknown, field = 'name') => rows.filter(x => fold(x[field]) === fold(name))
  const venueLabel = (v: Row) => [v.name, [v.session_day, String(v.session_time ?? '').slice(0, 5)].filter(Boolean).join(' '), v.postcode].filter(Boolean).join(' · ')
  const schoolLabel = (v: Row) => [v.name, v.postcode].filter(Boolean).join(' · ')
  // Only rows saved in Lumio are ever offered as a match (see the note at the top).
  const savedIds = new Set([...existing.schools, ...existing.venues, ...existing.children].map(x => x.id))
  const saved = (rows: Row[]) => rows.filter(x => savedIds.has(x.id))
  /** decision: set when HQ was asked. note: what to say on the row. */
  type Choice = { id: string | null; create?: boolean; note?: string; decision?: Decision }
  /** A venue or school by name: exact, or HQ's decision among close ones. row: for a Venues/Schools record (which may add one), not a link. */
  function placeChoice(kind: 'venue' | 'school', name: unknown, rows: Row[], cands: Candidate<Row>[], row: boolean): Choice {
    const word = kind === 'venue' ? 'venue' : 'school'
    const exact = byName(rows, name)
    if (exact.length === 1) return { id: exact[0].id }
    if (exact.length > 1) return { id: null, note: `More than one ${word} called “${name}” — linked to none` }
    const best = cands[0]
    // The same name written another way in this file ("Kings Oak" on a child, "King's Oak Primary" on the Schools tab).
    const alike = rows.filter(x => !savedIds.has(x.id) && (kind === 'venue' ? sameVenueName : sameSchoolName)(name, x.name))
    if (!row && !best?.corroborated && alike.length === 1) return { id: alike[0].id, note: `“${name}” linked to ${alike[0].name}, from this file` }
    if (!best) {
      if (!row) return { id: null, note: `No ${word} called “${name}” — saved without a ${word}` }
      return { id: null, create: true, note: alike.length ? `Also in this file as “${alike[0].name}” — check they’re different ${word}s` : undefined }
    }
    const label = kind === 'venue' ? venueLabel : schoolLabel
    const ordered = [...cands.map(c => c.row), ...saved(rows).filter(v => !cands.some(c => c.row === v))].slice(0, 40)
    const because = best.why.length ? best.why.join(', ') : best.corroborated ? 'the same name, written differently' : 'only the name is similar'
    const d = decide({
      key: `${kind}:${fold(name)}`, kind, name: String(name),
      why: `Not an exact match for any ${word} in Lumio. Closest: ${best.row.name} (${because})`,
      options: [row ? { value: 'new', label: `Add “${name}” as a new ${word}` } : { value: 'none', label: `Don’t link a ${word}` }, ...ordered.map(v => ({ value: v.id, label: label(v) }))],
      suggested: best.corroborated ? best.row.id : row ? 'new' : 'none',
    })
    const see = d.answered ? '' : ` — ${SEE}`
    if (d.value === 'new') return row ? { id: null, create: true, decision: d, note: `Added as a new ${word} (${whose(d)})${see}` } : { id: null, decision: d, note: `No ${word} called “${name}” — saved without a ${word}` }
    if (d.value === 'none') return { id: null, decision: d, note: `“${name}” not linked to a ${word} (${whose(d)})${see}` }
    return { id: d.value, decision: d, note: `“${name}” matched to ${rows.find(v => v.id === d.value)?.name ?? `the chosen ${word}`} (${whose(d)})${see}` }
  }
  const schoolFor = (name: unknown, notes: string[]): string | null => {
    if (!name) return null
    const c = placeChoice('school', name, pool.schools, schoolCandidates(name, saved(pool.schools)), false)
    if (c.note) notes.push(c.note)
    return c.id
  }
  const venueFor = (name: unknown, notes: string[]): string | null => {
    if (!name) return null
    const c = placeChoice('venue', name, pool.venues, venueCandidates(name, saved(pool.venues)), false)
    if (c.note) notes.push(c.note)
    return c.id
  }
  /** A Venues or Schools record with no exact match: add it, or only link it to the one chosen. */
  function place(c: 'venues' | 'schools', r: Rec, choice: Choice, rows: Row[]) {
    const asks = !!choice.decision && !choice.decision.answered
    // Waiting for an answer: in needs review. Answered, or nothing close: simply new.
    if (choice.create) { put(c, asks ? { ...r, _review: [...flagsOf(r), choice.note!] } : r, null, '', {}, rows, !asks && choice.note ? [choice.note] : []); return }
    // A close match only links: the existing record's details aren't rewritten from a different name.
    const to = rows.find(x => x.id === choice.id)?.name
    if (!choice.decision || !to) { leave(c, r, 'review', choice.note ?? 'Not imported'); return }
    leave(c, r, asks ? 'review' : 'skipped', choice.note!, `Linked to ${to} (${whose(choice.decision)}) — its details are left as they are`, 'linked')
  }
  const familyMatch = (email: unknown, phone: unknown, name: unknown): { row: Row; how: string } | null => {
    const e = String(email ?? '').toLowerCase()
    if (e) { const f = pool.families.find(x => String(x.email ?? '').toLowerCase() === e); if (f) return { row: f, how: 'email' } }
    const p = digits(phone)
    if (p) { const f = pool.families.find(x => digits(x.phone) === p); if (f) return { row: f, how: 'phone' } }
    // A name alone only matches a family that has no email of its own to disagree with.
    if (name && !e) { const f = unique(byName(pool.families, name, 'guardian_name').filter(x => !x.email)); if (f) return { row: f, how: 'name' } }
    return null
  }

  // ── Write one record: update the match, or create it ──
  function put(c: keyof typeof IMPORT_SPEC, r: Rec, match: Row | null, how: string, links: Rec, pick: Row[], notes: string[]): string {
    const spec = IMPORT_SPEC[c]
    const vals: Rec = {}
    for (const [col, field, read] of spec.cols) { const v = read(r[field]); if (v !== null && v !== undefined) vals[col] = v }
    const flags = flagsOf(r)
    const label = recordLabel(c, r)
    if (match) {
      const patch: Rec = {}
      for (const [col, v] of Object.entries(vals)) if (!KEEP.has(col) && !same(v, match[col])) patch[col] = v
      // Links only fill a gap: an import never moves a record to another school or family.
      for (const [col, v] of Object.entries(links)) if (v && !match[col]) patch[col] = v
      if (c === 'families') {
        if ('consent_data' in patch || 'consent_photo' in patch) patch.consent_at = ctx.now
        // An unsubscribe in the file is honoured as the newsletter's unsubscribe is (and
        // Mailchimp's): news and promotions stop; session and cancellation emails still go.
        // An import never opts anyone back in.
        if (r.unsubscribed === true && !match.unsubscribed_at && !match.marketing_unsubscribed_at) {
          const off: Rec = { marketing_unsubscribed_at: ctx.now, opt_in_email: false, opt_in_sms: false, email_opt_in_at: null, email_opt_in_source: null }
          for (const [k, v] of Object.entries(off)) if (k === 'marketing_unsubscribed_at' || !same(v, match[k])) patch[k] = v
        }
        // An opt-in column is used as given, except that it never opts back in a family who
        // stopped emails or unsubscribed from news.
        else {
          const blocked = !!match.unsubscribed_at || !!match.marketing_unsubscribed_at
          if (typeof r.opt_in_email === 'boolean' && r.opt_in_email !== match.opt_in_email && (!r.opt_in_email || !blocked)) {
            Object.assign(patch, { opt_in_email: r.opt_in_email, email_opt_in_at: r.opt_in_email ? ctx.now : null, email_opt_in_source: r.opt_in_email ? `Import: the file’s opt-in column (${ctx.fileName ?? 'import'})` : null })
          }
          if (typeof r.opt_in_sms === 'boolean' && r.opt_in_sms !== match.opt_in_sms && (!r.opt_in_sms || !match.unsubscribed_at)) patch.opt_in_sms = r.opt_in_sms
        }
        // A placeholder name gives way to a real one.
        if (/^Parent\/carer of /.test(String(match.guardian_name)) && vals.guardian_name && !/^Parent\/carer of /.test(String(vals.guardian_name))) patch.guardian_name = vals.guardian_name
      }
      const changes = Object.keys(patch).filter(k => k !== 'consent_at' && !k.startsWith('opt_in_') && !k.startsWith('email_opt_in')).map(colLabel)
      const writesNow = Object.keys(patch).length > 0
      if (writesNow) {
        ops.push({ kind: 'update', table: spec.table, id: match.id, patch, prev: Object.fromEntries(Object.keys(patch).map(k => [k, match[k] ?? null])) })
        Object.assign(match, patch)
      }
      catRow(c, { label, action: flags.length ? 'review' : writesNow ? 'updated' : 'skipped', match: `Matches an existing record (${how})`,
        changes: changes.length ? changes : undefined, notes: [...flags, ...notes, ...(writesNow ? [] : ['Nothing to change'])], writes: writesNow }, writesNow ? 'updated' : 'unchanged')
      return match.id
    }
    const id = ctx.newId()
    const row: Rec = { id, hq_id: ctx.hqId, ...spec.defaults, ...vals, ...Object.fromEntries(Object.entries(links).filter(([, v]) => v)) }
    if (c === 'families') {
      // Opt-in, not opt-out: news by email or text only when the file says so (its opt-in
      // column, used as given) or HQ confirms the whole file's families have opted in.
      // Unsubscribed in the file: from news only (as above), so the app and session emails stay on.
      const unsub = r.unsubscribed === true
      const fromFile = typeof r.opt_in_email === 'boolean'
      const email = !unsub && (fromFile ? r.opt_in_email === true : !!ctx.confirmEmailOptIn)
      Object.assign(row, { opt_in_email: email, opt_in_sms: !unsub && r.opt_in_sms === true, opt_in_app: true, unsubscribed_at: null, marketing_unsubscribed_at: unsub ? ctx.now : null,
        email_opt_in_at: email ? ctx.now : null,
        email_opt_in_source: !email ? null : fromFile ? `Import: the file’s opt-in column (${ctx.fileName ?? 'import'})` : `Import: confirmed by HQ (${ctx.fileName ?? 'import'})`,
        consent_at: vals.consent_data !== undefined || vals.consent_photo !== undefined ? ctx.now : null })
      if (!unsub && !fromFile) noEmailConsent++
    }
    ops.push({ kind: 'insert', table: spec.table, row })
    pick.push(row as Row)
    catRow(c, { label, action: flags.length ? 'review' : 'new', notes: [...flags, ...notes], writes: true })
    return id
  }
  const leave = (c: ImpactSaveCategory, r: Rec, action: 'skipped' | 'review', why: string, match?: string, outcome: Outcome = action === 'skipped' && match ? 'unchanged' : 'left') =>
    catRow(c, { label: recordLabel(c, r), action, match, notes: [why, ...flagsOf(r)], writes: false }, outcome)

  // No school of this name in Lumio: a close one is HQ's choice.
  const newSchool = (r: Rec) => place('schools', r, placeChoice('school', r.name, pool.schools, schoolCandidates(r.name, saved(pool.schools), r.postcode, r.contact_email), true), pool.schools)
  // An AI read can take an area heading for a school: a row that looks like one is flagged.
  const headings = ctx.aiRead ? maybeHeadings(records.schools) : new Set<Rec>()
  for (const read of records.schools) {
    const r = headings.has(read) ? { ...read, _review: [...flagsOf(read), MAYBE_HEADING] } : read
    const names = byName(pool.schools, r.name)
    const pc = postcode(r.postcode)
    if (pc) {
      const exact = names.filter(s => postcode(s.postcode) === pc)
      const open = names.filter(s => !s.postcode)
      if (exact.length === 1) { put('schools', r, exact[0], 'name and postcode', {}, pool.schools, []); continue }
      if (!exact.length && open.length === 1) { put('schools', r, open[0], 'name — postcode added', {}, pool.schools, []); continue }
      if (exact.length > 1 || open.length > 1) { leave('schools', r, 'review', 'More than one school with this name in Lumio — not imported'); continue }
      if (names.length) { put('schools', { ...r, _review: [...flagsOf(r), `A school with this name is already in Lumio at ${names.map(s => s.postcode).join(', ')} — added as a different school; check`] }, null, '', {}, pool.schools, []); continue }
      newSchool(r); continue
    }
    if (names.length === 1) { put('schools', r, names[0], 'name', {}, pool.schools, []); continue }
    if (names.length > 1) { leave('schools', r, 'review', 'More than one school with this name — add the postcode to say which'); continue }
    newSchool(r)
  }

  for (const r of records.programmes) {
    const notes: string[] = []
    const sid = r.school_name ? schoolFor(r.school_name, notes) : null
    if (!sid) { leave('programmes', r, 'skipped', notes[0] ?? 'No school given — a programme needs one'); continue }
    const term = str(r.term_label, 120) ?? 'Programme'
    const match = pool.programmes.find(p => p.school_id === sid && fold(p.term_label) === fold(term)) ?? null
    put('programmes', { ...r, term_label: term }, match, 'school and term', { school_id: sid }, pool.programmes, [])
  }

  for (const r of records.venues) {
    const hits = byName(pool.venues, r.name)
    if (hits.length > 1) { leave('venues', r, 'review', 'More than one venue with this name in Lumio — not imported'); continue }
    if (hits.length) { put('venues', r, hits[0], 'name', {}, pool.venues, []); continue }
    const dt = cleanDayTime(r.session_day as string | null, r.session_time as string | null)
    place('venues', r, placeChoice('venue', r.name, pool.venues, venueCandidates(r.name, saved(pool.venues), { day: dt.day ?? r.session_day, time: dt.time ?? r.session_time, postcode: r.postcode }), true), pool.venues)
  }

  for (const r of records.coaches) {
    const e = String(r.email ?? '').toLowerCase()
    const byEmail = e ? pool.staff.find(s => String(s.email ?? '').toLowerCase() === e) : undefined
    const hits = byEmail ? [byEmail] : byName(pool.staff, r.name)
    if (hits.length > 1) { leave('coaches', r, 'review', 'More than one coach with this name — add their email'); continue }
    put('coaches', r, hits[0] ?? null, byEmail ? 'email' : 'name', {}, pool.staff, [])
  }

  // New families with no data consent (or only a first name and no email) wait for HQ's tick.
  const leftOut: { r: Rec; why: string }[] = []
  const leftOutKids = new Map<string, string>()
  const leftOutFamily = (email: unknown, phone: unknown, name: unknown) => leftOut.find(({ r: f }) =>
    (email && String(f.email ?? '').toLowerCase() === String(email).toLowerCase()) || (digits(phone) && digits(f.phone) === digits(phone)) || (!email && !!name && fold(f.guardian_name) === fold(name)))
  for (const r of records.families) {
    const m = familyMatch(r.email, r.phone, r.guardian_name)
    const notes: string[] = []
    if (!m) {
      const gname = String(r.guardian_name ?? '').trim()
      const firstOnly = /^Parent\/carer of /.test(gname) || gname.split(/\s+/).filter(Boolean).length < 2
      const why = [r.consent_data === false ? 'the file says no data consent' : r.consent_data !== true ? 'no data consent recorded' : '', firstOnly && !r.email ? 'only a first name and no email' : ''].filter(Boolean).join('; ')
      if (why) {
        const v = decide({ key: `family:${fold(r.email || r.phone || gname)}`, kind: 'family', name: gname || '(no name)', why: why[0].toUpperCase() + why.slice(1),
          options: [{ value: 'skip', label: 'Leave out' }, { value: 'import', label: 'Import' }], suggested: 'skip' }).value
        if (v === 'skip') { leftOut.push({ r, why }); leave('families', r, 'review', `Not imported: ${why} — tick it under “Needs your decision” to import`); continue }
        notes.push(`Imported with ${why} — your choice`)
      }
    }
    const venueId = venueFor(r.weekend_venue, notes)
    const id = put('families', r, m?.row ?? null, m?.how ?? '', { community_venue_id: venueId }, pool.families, notes)
    // A new family with a weekend venue joins Community through this import: marked so, with the audit row /join would make.
    // Its sign-up date is the file's (signed_up) or none, never the import's: an imported family isn't a new sign-up.
    if (!m && venueId) {
      const made = ops.find(o => o.kind === 'insert' && o.table === 'tp_families' && o.row.id === id)
      if (made?.kind === 'insert') Object.assign(made.row, { source: 'community' })
      // No id: the database makes it (HQ logins may only set these columns, migration 237).
      ops.push({ kind: 'insert', table: 'tp_community_signups', row: { hq_id: ctx.hqId, family_id: id, venue_id: venueId, channel: 'import' } })
    }
  }

  for (const r of records.volunteers) {
    const hits = byName(pool.volunteers, r.name)
    if (hits.length > 1) { leave('volunteers', r, 'review', 'More than one volunteer with this name — not imported'); continue }
    const notes: string[] = []
    const links = { venue_id: venueFor(r.venue_name, notes), family_id: familyMatch(r.email, r.phone, r.name)?.row.id ?? null }
    put('volunteers', r, hits[0] ?? null, 'name', links, pool.volunteers, notes)
  }

  // Children, and the pack columns on their rows.
  const packKey = 'pack', packLabel = 'Welcome pack records'
  for (const r of records.children) {
    const notes: string[] = []
    const sid = r.school_name ? schoolFor(r.school_name, notes) : null
    let pid: string | null = null
    if (sid && r.programme_term) {
      pid = pool.programmes.find(p => p.school_id === sid && fold(p.term_label) === fold(r.programme_term))?.id ?? null
      if (!pid) notes.push(`No ${r.programme_term} programme at that school — saved without a programme`)
    }
    const fam = familyMatch(r.guardian_email, r.guardian_phone, r.guardian_name ?? `Parent/carer of ${r.name}`)
    const out = fam ? null : leftOutFamily(r.guardian_email, r.guardian_phone, r.guardian_name ?? `Parent/carer of ${r.name}`)
    if (out) {
      leftOutKids.set(fold(r.name), String(out.r.guardian_name ?? 'their family'))
      leave('children', r, 'review', `Not imported: their family (${out.r.guardian_name ?? 'no name'}) is left out — ${out.why}. Tick the family under “Needs your decision” to import both`)
      continue
    }
    if (!fam && (r.guardian_name || r.guardian_email || r.guardian_phone)) notes.push('Guardian not found — saved without a family')
    const fid = fam?.row.id ?? null
    const named = byName(pool.children, r.name)
    const dob = date(r.date_of_birth)
    const exact = dob ? named.filter(k => k.date_of_birth === dob) : []
    const loose = named.filter(k => !k.date_of_birth || !dob)
    let match: Row | null = null, how = ''
    if (exact.length === 1) { match = exact[0]; how = 'name and date of birth' }
    else if (exact.length > 1) { leave('children', r, 'review', 'More than one child with this name and date of birth in Lumio — not imported'); continue }
    else if (loose.length) {
      const agree = loose.filter(k => (sid && k.school_id === sid) || (fid && k.family_id === fid))
      if (agree.length === 1) { match = agree[0]; how = sid && agree[0].school_id === sid ? 'name and school' : 'name and family' }
      else { leave('children', r, 'review', 'A child with this name is already in Lumio, with no date of birth to tell whether it’s the same child — not imported', 'Possible match'); continue }
    }
    const childId = put('children', r, match, how, { school_id: sid, programme_id: pid, family_id: fid }, pool.children, notes)

    if (!(r.pack_size || r.pack_issued || r.paid_item_date || r.paid_item_amount)) continue
    const pack = readPackColumns(r, existing.packItems)
    const who = String(r.name)
    for (const why of pack.issues) record(packKey, packLabel, { label: who, action: 'skipped', notes: [why], writes: false })
    if (pack.sizeItem && pack.size) {
      const k = `${childId}|${pack.sizeItem.id}`, had = pool.sizes.get(k)
      if (had === undefined) { ops.push({ kind: 'insert', table: 'tp_pack_sizes', row: { hq_id: ctx.hqId, child_id: childId, item_id: pack.sizeItem.id, size: pack.size } }); record(packKey, packLabel, { label: `${who} · ${pack.sizeItem.name} size ${pack.size}`, action: 'new', writes: true }) }
      else if (had !== pack.size) { ops.push({ kind: 'size', childId, itemId: pack.sizeItem.id, size: pack.size, prev: had }); record(packKey, packLabel, { label: `${who} · ${pack.sizeItem.name} size ${pack.size}`, action: 'updated', match: 'Matches an existing record', changes: ['size'], writes: true }) }
      pool.sizes.set(k, pack.size)
    }
    if (pack.issuedItems.length && pack.issuedOn) {
      if (pack.issuedOn > ctx.today) record(packKey, packLabel, { label: who, action: 'skipped', notes: [`Pack issued date ${pack.issuedOn} is in the future — not recorded`], writes: false })
      else for (const item of pack.issuedItems) {
        const k = `${childId}|${item.id}`
        if (pool.issues.has(k)) { record(packKey, packLabel, { label: `${who} · ${item.name} issued`, action: 'skipped', match: 'Matches an existing record', notes: ['Already recorded as issued'], writes: false }); continue }
        pool.issues.add(k)
        ops.push({ kind: 'issue', childId, itemId: item.id, size: item.id === pack.sizeItem?.id ? pack.size : null, issuedAt: pack.issuedOn })
        record(packKey, packLabel, { label: `${who} · ${item.name} issued ${pack.issuedOn}`, action: 'new', writes: true })
      }
    }
    if (pack.paidItem && pack.paidPence && pack.paidOn) {
      const k = `${childId}|${pack.paidItem.id}`
      if (pool.paid.has(k)) record(packKey, packLabel, { label: `${who} · ${pack.paidItem.name} paid`, action: 'skipped', match: 'Matches an existing record', notes: ['A payment is already recorded'], writes: false })
      else {
        pool.paid.add(k)
        ops.push({ kind: 'insert', table: 'tp_pack_payments', row: { id: ctx.newId(), hq_id: ctx.hqId, child_id: childId, item_id: pack.paidItem.id, amount_pence: pack.paidPence, paid_at: pack.paidOn, method: 'other', reference: 'Imported', recorded_by: ctx.userId } })
        record(packKey, packLabel, { label: `${who} · ${pack.paidItem.name} paid £${(pack.paidPence / 100).toFixed(2)}`, action: 'new', writes: true })
      }
    }
  }

  // Fundraising: events and donations belong to the org's campaign, made if there is none.
  let campaignId = existing.campaignId
  const campaign = (totalPence: number) => {
    if (campaignId) return campaignId
    campaignId = ctx.newId()
    ops.push({ kind: 'insert', table: 'tp_fundraising_campaigns', row: { id: campaignId, hq_id: ctx.hqId, school_id: null, target_pence: Math.max(totalPence, 100), status: 'live', receiving_entity: 'tbc' } })
    record('campaign', 'Fundraising campaign', { label: 'Your organisation’s fundraising campaign (there wasn’t one yet)', action: 'new', writes: true })
    return campaignId
  }
  if (records.events.length) {
    const cid = campaign(records.events.reduce((n, r) => n + (pence(r.target) ?? 0), 0))
    for (const r of records.events) {
      const hits = byName(pool.events, r.name)
      if (hits.length > 1) { leave('events', r, 'review', 'More than one event with this name — not imported'); continue }
      put('events', r, hits[0] ?? null, 'name', hits[0] ? {} : { campaign_id: cid }, pool.events, [])
    }
  }
  const donationKeys = new Set(existing.donations.map(d => `${fold(d.donor_name)}|${d.amount_pence}|${d.donated_on ?? ''}`))
  const withAmount = records.donations.filter(r => typeof r.amount === 'number' && r.amount > 0)
  for (const r of records.donations) if (!withAmount.includes(r)) leave('donations', r, 'skipped', 'No amount that can be read — not saved')
  if (withAmount.length) {
    const cid = campaign(withAmount.reduce((n, r) => n + (pence(r.amount) ?? 0), 0))
    for (const r of withAmount) {
      const p = pence(r.amount)!, key = `${fold(r.donor_name)}|${p}|${date(r.donated_on) ?? ''}`
      if (donationKeys.has(key)) { leave('donations', r, 'skipped', 'Already recorded (same donor, amount and date)', 'Matches an existing record'); continue }
      donationKeys.add(key)
      const ev = r.purpose ? pool.events.find(e => fold(e.name) === fold(r.purpose) || fold(String(e.event_type ?? '').replace(/_/g, ' ')) === fold(r.purpose)) : undefined
      ops.push({ kind: 'insert', table: 'tp_donations', row: { id: ctx.newId(), hq_id: ctx.hqId, campaign_id: cid, event_id: ev?.id ?? null, amount_pence: p,
        method: str(r.method) ?? (/cash/i.test(String(r.donor_name ?? '')) ? 'cash' : 'bank'), gift_aid: bool(r.gift_aid) ?? false,
        donor_name: str(r.donor_name, 200), donated_on: date(r.donated_on), purpose: str(r.purpose, 200), message: str(r.notes, 1000) } })
      catRow('donations', { label: recordLabel('donations', r), action: flagsOf(r).length ? 'review' : 'new', notes: flagsOf(r), writes: true })
    }
  }

  // Registers: a session per date (and programme or venue), then one entry per child.
  const childLabel = (k: Row) => [k.name, k.year_group, pool.schools.find(s => s.id === k.school_id)?.name].filter(Boolean).join(' · ')
  for (const r of records.registers) {
    const dayMonth = typeof r.day_month === 'string' && /^\d{2}-\d{2}$/.test(r.day_month) ? r.day_month : null
    if (!date(r.session_date) && !dayMonth) { leave('registers', r, 'skipped', 'No session date — not saved'); continue }
    let kids = byName(pool.children, r.child_name)
    const dob = date(r.child_date_of_birth)
    if (dob) kids = kids.filter(k => k.date_of_birth === dob)
    const notes: string[] = []
    // A close name for the child puts the entry in needs review (a close venue has its own decision).
    let closeChild = false
    if (kids.length > 1) { leave('registers', r, 'skipped', `More than one child called “${r.child_name}” — add the child’s date of birth`); continue }
    if (!kids.length) {
      const family = leftOutKids.get(fold(r.child_name))
      if (family) { leave('registers', r, 'review', `Not imported: ${r.child_name}’s family (${family}) is left out — tick it under “Needs your decision”`); continue }
      // A close name ("Zara Rahmen") is HQ's choice; no close name isn't imported.
      const cands = childCandidates(r.child_name, saved(pool.children))
      if (!cands.length) {
        const here = childCandidates(r.child_name, pool.children)[0]
        leave('registers', r, 'review', here ? `No child called “${r.child_name}”. This file adds ${here.row.name} — if that’s who it is, correct the spelling in the file` : `No child called “${r.child_name}” in Lumio — add them first, then import this register again`)
        continue
      }
      // A similar name alone never picks a child: the register has to be from the same school too.
      const atSchool = r.school_name ? cands.filter(c => { const s = pool.schools.find(x => x.id === c.row.school_id); return !!s && (fold(s.name) === fold(r.school_name) || sameSchoolName(s.name, r.school_name)) }) : []
      const sure = atSchool.length === 1 ? atSchool[0] : null
      const d = decide({ key: `child:${fold(r.child_name)}`, kind: 'child', name: String(r.child_name), why: `No child with this exact name. Closest: ${childLabel((sure ?? cands[0]).row)} (${sure ? 'same school as the register' : 'only the name is similar'})`,
        options: [{ value: 'none', label: 'Leave out — not a child in Lumio' }, ...cands.slice(0, 10).map(c => ({ value: c.row.id, label: childLabel(c.row) }))], suggested: sure ? sure.row.id : 'none' })
      if (d.value === 'none') { leave('registers', r, d.answered ? 'skipped' : 'review', `“${r.child_name}” left out (${whose(d)})${d.answered ? '' : ` — ${SEE}`}`); continue }
      kids = pool.children.filter(k => k.id === d.value)
      notes.push(`“${r.child_name}” matched to ${kids[0].name} (${whose(d)})${d.answered ? '' : ` — ${SEE}`}`)
      closeChild = !d.answered
    }
    const child = kids[0]
    // "03/11" with no year: the year of the child's programme term.
    const prog = pool.programmes.find(p => p.id === child.programme_id)
    const sessionDate = date(r.session_date) ?? yearFor(dayMonth!, prog ? { start: prog.start_date, end: prog.end_date } : null, ctx.today)
    if (r.notes) notes.push(`Comment in the file (not saved): ${String(r.notes).slice(0, 120)}`)
    const kind = str(r.kind) ?? (r.venue_name ? 'weekend' : 'school')
    const venueId = venueFor(r.venue_name, notes)
    const progId = kind === 'school' ? ((child.programme_id as string | null) ?? null) : null
    let s = pool.sessions.find(x => x.kind === kind && x.session_date === sessionDate && (x.programme_id ?? null) === progId && (x.venue_id ?? null) === venueId)
    if (!s) {
      s = { id: ctx.newId(), hq_id: ctx.hqId, kind, session_date: sessionDate, programme_id: progId, venue_id: venueId, week_number: num(r.week_number) }
      ops.push({ kind: 'insert', table: 'tp_sessions', row: s })
      pool.sessions.push(s)
      record('sessions', 'Sessions (from the registers)', { label: `${kind === 'weekend' ? 'Weekend' : 'School'} session · ${sessionDate}`, action: 'new', writes: true })
    }
    const k = `${s.id}|${child.id}`
    const label = `${child.name} · ${sessionDate}`
    const present = bool(r.present) ?? true
    const had = pool.attendance.get(k)
    if (had) {
      // Already on that register: changed only when the file marks it the other way.
      const word = (b: unknown) => (b === false ? 'absent' : 'present')
      if (typeof had.present === 'boolean' && had.present !== present && had.id) {
        ops.push({ kind: 'update', table: 'tp_attendance', id: String(had.id), patch: { present }, prev: { present: had.present } })
        had.present = present
        catRow('registers', { label, action: flagsOf(r).length || closeChild ? 'review' : 'updated', match: 'Already on that session’s register', changes: [`${word(!present)} → ${word(present)}`], notes: [...flagsOf(r), ...notes], writes: true }, 'updated')
      } else leave('registers', r, 'skipped', 'Already on that session’s register, marked the same — left as it is', 'Matches an existing record')
      continue
    }
    const id = ctx.newId()
    pool.attendance.set(k, { id, session_id: s.id, child_id: child.id, present })
    ops.push({ kind: 'insert', table: 'tp_attendance', row: { id, hq_id: ctx.hqId, session_id: s.id, child_id: child.id, present, via: 'import' } })
    catRow('registers', { label, action: flagsOf(r).length || closeChild ? 'review' : 'new', notes: [...flagsOf(r), ...notes], writes: true })
  }

  const responseKeys = new Set(existing.responses.map(x => `${x.child_id ?? ''}|${fold(x.comment)}`))
  for (const r of records.responses) {
    const kids = r.child_name ? byName(pool.children, r.child_name) : []
    const child = kids.length === 1 ? kids[0] : null
    const notes = r.child_name && !child ? [`No single child called “${r.child_name}” — saved without a child`] : []
    const comment = [str(r.comment, 2000), str(r.notes, 1000)].filter(Boolean).join(' · ') || null
    const key = `${child?.id ?? ''}|${fold(comment)}`
    if (comment && responseKeys.has(key)) { leave('responses', r, 'skipped', 'The same response is already recorded', 'Matches an existing record'); continue }
    responseKeys.add(key)
    ops.push({ kind: 'insert', table: 'tp_impact_responses', row: { id: ctx.newId(), hq_id: ctx.hqId, respondent: str(r.respondent) ?? 'parent', child_id: child?.id ?? null,
      school_id: (child?.school_id as string | null) ?? null, family_id: (child?.family_id as string | null) ?? familyMatch(null, null, r.respondent_name)?.row.id ?? null,
      areas_helped: list(r.areas_helped) ?? [], would_recommend: bool(r.would_recommend), satisfaction: num(r.satisfaction), comment, consent_publish: bool(r.consent_publish) ?? false } })
    catRow('responses', { label: recordLabel('responses', r), action: flagsOf(r).length ? 'review' : 'new', notes: [...flagsOf(r), ...notes], writes: true })
  }

  const cpdKeys = new Set(existing.cpd.map(x => `${x.school_id}|${fold(x.staff_name)}|${fold(x.course)}|${x.cpd_date ?? ''}`))
  for (const r of records.cpd) {
    const notes: string[] = []
    const sid = schoolFor(r.school_name, notes)
    if (!sid) { leave('cpd', r, 'skipped', notes[0] ?? 'No school given — not saved'); continue }
    const key = `${sid}|${fold(r.staff_name)}|${fold(r.course)}|${date(r.date) ?? ''}`
    if (cpdKeys.has(key)) { leave('cpd', r, 'skipped', 'Already recorded', 'Matches an existing record'); continue }
    cpdKeys.add(key)
    ops.push({ kind: 'insert', table: 'tp_cpd', row: { id: ctx.newId(), hq_id: ctx.hqId, school_id: sid, staff_name: str(r.staff_name, 200), course: str(r.course, 300), cpd_date: date(r.date), provider: str(r.provider, 200), notes: str(r.notes, 4000) } })
    catRow('cpd', { label: recordLabel('cpd', r), action: flagsOf(r).length ? 'review' : 'new', notes: flagsOf(r), writes: true })
  }

  const order = [...IMPACT_SAVE_ORDER.flatMap(c => (c === 'children' ? ['children', 'pack'] : c === 'events' ? ['campaign', 'events'] : c === 'registers' ? ['sessions', 'registers'] : [c]))]
  return {
    tables: order.map(k => tables.get(k)).filter((t): t is PlanTable => !!t),
    ops, writes, noEmailConsent, records: IMPACT_SAVE_ORDER.reduce((n, c) => n + records[c].length, 0),
    decisions, written: writtenBy(ops),
  }
}

/** Per table: rows the import creates and rows it updates, from the writes themselves. */
export function writtenBy(ops: Op[]): Record<string, { created: number; updated: number }> {
  const out: Record<string, { created: number; updated: number }> = {}
  const add = (t: string, k: 'created' | 'updated') => { (out[t] ??= { created: 0, updated: 0 })[k]++ }
  for (const op of ops) {
    if (op.kind === 'insert') add(op.table, 'created')
    else if (op.kind === 'issue') add('tp_pack_issues', 'created')
    else if (op.kind === 'size') add('tp_pack_sizes', 'updated')
    else add(op.table, 'updated')
  }
  return out
}

/** A short summary of a plan, stored with the import and shown in the history. */
export function planCounts(plan: ImportPlan): Record<string, Record<Action, number> & { label: string }> {
  return Object.fromEntries(plan.tables.map(t => [t.key, { label: t.label, ...t.counts }]))
}

// ── Saying it: one breakdown, used by each table's line and beside the Import button ──
const many = (n: number) => n.toLocaleString('en-GB')
/** "62 will be added · 8 linked to schools already in Lumio (not added)". done: after the import. */
export function outcomeLine(tables: Pick<PlanTable, 'label' | 'outcome'>[], done = false): string {
  const sum = (o: Outcome) => tables.reduce((n, t) => n + t.outcome[o], 0)
  const linkedIn = tables.filter(t => t.outcome.linked)
  const [added, updated, linked, unchanged, left] = (['added', 'updated', 'linked', 'unchanged', 'left'] as Outcome[]).map(sum)
  return [
    added && `${many(added)} ${done ? 'added' : 'will be added'}`,
    updated && `${many(updated)} ${done ? 'updated' : 'will be updated'}`,
    linked && `${many(linked)} linked to ${linkedIn.length === 1 ? linkedIn[0].label.toLowerCase() : 'records'} already in Lumio (not added)`,
    unchanged && `${many(unchanged)} already in Lumio, nothing to change`,
    left && `${many(left)} left out`,
  ].filter(Boolean).join(' · ') || 'Nothing to import'
}

/**
 * The answers a bulk button gives. new: every venue and school that can be added is.
 * suggested: every venue, school and register name Lumio has a corroborated match for takes
 * it; one that is only a similar name has no suggested match, so it's left as it is.
 */
export function bulkAnswers(decisions: Decision[], to: 'new' | 'suggested'): Record<string, string> {
  const places = decisions.filter(d => d.kind !== 'family')
  return Object.fromEntries(to === 'new'
    ? places.filter(d => d.options.some(o => o.value === 'new')).map(d => [d.key, 'new'])
    : places.filter(d => d.suggested !== 'new' && d.suggested !== 'none').map(d => [d.key, d.suggested]))
}
