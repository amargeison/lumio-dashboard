// ─── LUMIO IMPACT — ADD AND EDIT RECORDS ON A LIVE PORTAL ────────────────────
// Schools, venues, coaches, families and children, added or changed by HQ by hand.
// The same reading and checks as the importer (import-schema's cleanRecord and
// import-plan's column readers): a value the importer couldn't read is refused here
// too, and the importer's review notes ("only a first name", "no date of birth") show
// as warnings. Each save is logged (impact_settings_log, migration 245's sections):
// which record and which fields changed, never the values (names, health notes).
//
// Saves run as the signed-in HQ (or an admin acting as it): RLS checks every write.

import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanRecord, type Rec } from '@/lib/import-engine/records'
import { IMPACT_IMPORT_SCHEMA, IMPACT_ENUMS, IMPACT_IMPORT_FIELDS, type ImpactImportCategory } from './import-schema'
import { IMPORT_SPEC } from './import-plan'
import { cleanDayTime, readDay, timeReadable, DAYS } from './session-time'

export type EditCategory = 'schools' | 'venues' | 'coaches' | 'families' | 'children'
export type FieldKind = 'text' | 'email' | 'phone' | 'textarea' | 'select' | 'date' | 'yesno' | 'number' | 'check'
export interface FieldSpec {
  key: string; label: string; kind: FieldKind
  options?: { value: string; label: string }[]
  required?: boolean; placeholder?: string; help?: string; wide?: boolean
}
export type FormValues = Record<string, string>

const opts = (vals: string[], label: (v: string) => string = v => v.charAt(0).toUpperCase() + v.slice(1).replace(/[_-]/g, ' ')) => vals.map(v => ({ value: v, label: label(v) }))
export const VENUE_STATUS = [{ value: 'running', label: 'Running' }, { value: 'coming_soon', label: 'Coming soon' }, { value: 'paused', label: 'Paused' }]

export const TABLE: Record<EditCategory, string> = { schools: 'tp_schools', venues: 'tp_venues', coaches: 'tp_staff', families: 'tp_families', children: 'tp_children' }
export const SECTION: Record<EditCategory, 'schools' | 'venues' | 'coaches' | 'families'> = { schools: 'schools', venues: 'venues', coaches: 'coaches', families: 'families', children: 'families' }
export const NAME_FIELD: Record<EditCategory, string> = { schools: 'name', venues: 'name', coaches: 'name', families: 'guardian_name', children: 'name' }

/** The form for each kind of record. Select options that come from the org (partners, schools…) are filled in by the caller. */
export function fieldsFor(cat: EditCategory): FieldSpec[] {
  switch (cat) {
    case 'schools': return [
      { key: 'name', label: 'School name', kind: 'text', required: true, wide: true },
      { key: 'status', label: 'Status', kind: 'select', options: opts(IMPACT_ENUMS['schools.status']) },
      { key: 'funding_source', label: 'Funding', kind: 'text', placeholder: 'e.g. PE and Sport Premium' },
      { key: 'address', label: 'Address', kind: 'text', wide: true },
      { key: 'borough', label: 'Borough / area', kind: 'text' },
      { key: 'postcode', label: 'Postcode', kind: 'text' },
      { key: 'head_name', label: 'Headteacher', kind: 'text' },
      { key: 'pe_lead_name', label: 'PE lead', kind: 'text' },
      { key: 'safeguarding_lead', label: 'Safeguarding lead (DSL)', kind: 'text' },
      { key: 'contact_email', label: 'School contact email', kind: 'email' },
      { key: 'contact_phone', label: 'School contact phone', kind: 'phone' },
      { key: 'notes', label: 'Notes', kind: 'textarea', wide: true },
    ]
    case 'venues': return [
      { key: 'name', label: 'Venue name', kind: 'text', required: true, wide: true },
      { key: 'status', label: 'Status', kind: 'select', options: VENUE_STATUS, help: 'Coming soon and paused venues show no session dates.' },
      { key: 'session_day', label: 'Day', kind: 'select', options: [{ value: '', label: 'No day set' }, ...DAYS.map(d => ({ value: d, label: d }))] },
      { key: 'session_time', label: 'Time', kind: 'text', placeholder: 'e.g. 10:00 or 10am-11am' },
      { key: 'session_minutes', label: 'Length (minutes)', kind: 'number', placeholder: '60' },
      { key: 'capacity', label: 'Capacity (families)', kind: 'number' },
      { key: 'address', label: 'Address', kind: 'text', wide: true },
      { key: 'town', label: 'Town', kind: 'text' },
      { key: 'postcode', label: 'Postcode', kind: 'text' },
      { key: 'external_url', label: 'Booking link', kind: 'text', placeholder: 'https://…', wide: true },
      { key: 'partner_id', label: 'Partner', kind: 'select', options: [{ value: '', label: 'None' }] },
      { key: 'inclusive', label: 'Inclusive session', kind: 'check' },
      { key: 'courts', label: 'Courts', kind: 'text' },
      { key: 'surface', label: 'Surface', kind: 'text' },
      { key: 'access_notes', label: 'Access', kind: 'textarea' },
      { key: 'storage_notes', label: 'Storage', kind: 'textarea' },
      { key: 'notes', label: 'Notes', kind: 'textarea', wide: true },
    ]
    case 'coaches': return [
      { key: 'name', label: 'Full name', kind: 'text', required: true, placeholder: 'e.g. Sam Porter' },
      { key: 'email', label: 'Email', kind: 'email', help: 'Needed to invite them to the coach app.' },
      { key: 'phone', label: 'Phone', kind: 'phone' },
      { key: 'role', label: 'Role', kind: 'select', options: opts(IMPACT_ENUMS['coaches.role']) },
      { key: 'qualification', label: 'Qualification', kind: 'text', placeholder: 'e.g. LTA Level 2' },
      { key: 'specialisms', label: 'Specialisms', kind: 'text', placeholder: 'e.g. Mini Red; inclusive; girls only', help: 'Separate with ; or ,' },
      { key: 'availability', label: 'Availability', kind: 'text', placeholder: 'e.g. Weekdays and Saturday mornings' },
      { key: 'dbs_status', label: 'DBS', kind: 'select', options: [{ value: 'missing', label: 'Not recorded' }, ...opts(IMPACT_ENUMS['coaches.dbs_status'].filter(v => v !== 'missing'))] },
      { key: 'dbs_number', label: 'DBS certificate number', kind: 'text' },
      { key: 'dbs_expiry', label: 'DBS renewal date', kind: 'date' },
      { key: 'safeguarding_date', label: 'Safeguarding course date', kind: 'date', help: 'Flagged as it comes up for renewal (every 3 years unless you change it in Settings → Organisation).' },
      { key: 'first_aid_expiry', label: 'First aid renewal date', kind: 'date' },
      { key: 'notes', label: 'Notes', kind: 'textarea', wide: true },
    ]
    case 'families': return [
      { key: 'guardian_name', label: 'Parent or carer', kind: 'text', required: true },
      { key: 'guardian2_name', label: 'Second parent or carer', kind: 'text' },
      { key: 'email', label: 'Email', kind: 'email' },
      { key: 'phone', label: 'Phone', kind: 'phone' },
      { key: 'emergency_contact', label: 'Emergency contact', kind: 'text', wide: true },
      { key: 'consent_data', label: 'Data consent', kind: 'yesno', help: 'As the family gave it. Not recorded means no contact.' },
      { key: 'consent_photo', label: 'Photo consent', kind: 'yesno' },
      { key: 'community_venue_id', label: 'Weekend venue', kind: 'select', options: [{ value: '', label: 'None' }] },
      { key: 'weekend_too', label: 'School family who also comes at weekends', kind: 'check' },
      { key: 'email_opt_in', label: 'This family has opted in to email newsletters (I can show this)', kind: 'check', wide: true },
      { key: 'notes', label: 'Notes', kind: 'textarea', wide: true },
    ]
    case 'children': return [
      { key: 'name', label: 'Child’s full name', kind: 'text', required: true },
      { key: 'family_id', label: 'Family', kind: 'select', options: [{ value: '', label: 'Not linked yet' }] },
      { key: 'date_of_birth', label: 'Date of birth', kind: 'date' },
      { key: 'year_group', label: 'Year group', kind: 'text', placeholder: 'e.g. Y3 or R' },
      { key: 'school_id', label: 'School', kind: 'select', options: [{ value: '', label: 'None (weekend only)' }] },
      { key: 'programme_id', label: 'Programme', kind: 'select', options: [{ value: '', label: 'None' }] },
      { key: 'class_name', label: 'Class', kind: 'text' },
      { key: 'photo_consent', label: 'Photo consent', kind: 'yesno' },
      { key: 'medical_notes', label: 'Medical and allergies', kind: 'textarea', wide: true },
      { key: 'send', label: 'SEND', kind: 'yesno' },
      { key: 'gender', label: 'Gender', kind: 'select', options: [{ value: '', label: 'Not recorded' }, ...opts(IMPACT_ENUMS['children.gender'], v => v === 'prefer_not_to_say' ? 'Prefer not to say' : v.charAt(0).toUpperCase() + v.slice(1))] },
      { key: 'fsm', label: 'Free school meals', kind: 'yesno' },
      { key: 'pupil_premium', label: 'Pupil premium', kind: 'yesno' },
      { key: 'fee_status', label: 'Fee', kind: 'select', options: opts(IMPACT_ENUMS['children.fee_status']) },
      { key: 'notes', label: 'Notes', kind: 'textarea', wide: true },
    ]
  }
}

// The form's own fields (not read by the importer), with how each is read.
const uuidOrNull = (v: string) => (/^[0-9a-f-]{36}$/i.test(v) ? v : null)
const intOrNull = (label: string, min: number, max: number) => (v: string, errs: string[]) => {
  if (!v.trim()) return null
  const n = Number(v)
  if (!Number.isInteger(n) || n < min || n > max) { errs.push(`${label}: a whole number from ${min} to ${max}`); return undefined }
  return n
}
const yesNo = (v: string) => (v === 'yes' ? true : v === 'no' ? false : null)
const EXTRA: Partial<Record<EditCategory, Record<string, (v: string, errs: string[]) => unknown>>> = {
  venues: {
    status: v => (['running', 'coming_soon', 'paused'].includes(v) ? v : 'running'),
    session_minutes: intOrNull('Length', 10, 480),
    capacity: intOrNull('Capacity', 1, 5000),
    town: v => v.trim().slice(0, 120) || null,
    external_url: (v, errs) => { const s = v.trim(); if (!s) return null; try { const u = new URL(s); if (u.protocol !== 'https:') throw 0; return u.toString() } catch { errs.push('Booking link: a full https:// address'); return undefined } },
    partner_id: v => uuidOrNull(v),
  },
  families: {
    community_venue_id: v => uuidOrNull(v),
    weekend_too: v => v === 'true',
  },
  children: {
    family_id: v => uuidOrNull(v),
    school_id: v => uuidOrNull(v),
    programme_id: v => uuidOrNull(v),
  },
}

export interface Checked { row: Rec; errors: string[]; warnings: string[] }

/** Reads a form the way the importer reads a file. Errors stop the save; warnings don't. */
export function checkForm(cat: EditCategory, values: FormValues): Checked {
  const errors: string[] = [], warnings: string[] = []
  const imp = cat as ImpactImportCategory
  const raw: Rec = {}
  for (const f of IMPACT_IMPORT_FIELDS[imp]) {
    if (f === 'notes') continue
    const v = values[f]
    if (v === undefined) continue
    const spec = fieldsFor(cat).find(x => x.key === f)
    // A tick box is always yes or no; a Yes / No / Not recorded choice can be blank.
    raw[f] = spec?.kind === 'yesno' ? (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : '') : spec?.kind === 'check' ? (v === 'true' ? 'Yes' : 'No') : v
  }
  const nameKey = NAME_FIELD[cat]
  if (!String(values[nameKey] ?? '').trim()) errors.push(`${fieldsFor(cat).find(f => f.key === nameKey)?.label ?? 'Name'} is needed`)
  // Venue day and time: one each, from either box.
  if (cat === 'venues') {
    const dt = cleanDayTime(values.session_day, values.session_time)
    raw.session_day = dt.day || ''
    raw.session_time = dt.time || ''
    if (dt.time && !timeReadable(dt.time)) errors.push('Time: write it like 10:00 or 10am-11am')
    if (values.status === 'running' && (!readDay(dt.day) || !dt.time)) warnings.push('A running venue needs a day and a time to show its sessions')
  }
  const clean = cleanRecord(IMPACT_IMPORT_SCHEMA, imp, raw)
  if (!clean && !errors.length) errors.push(cat === 'children' || cat === 'coaches' ? 'That doesn’t look like a person’s name' : 'That name can’t be used')
  for (const issue of ((clean?._review as string[] | undefined) ?? [])) {
    if (/^Couldn’t read/.test(issue)) errors.push(issue.replace(/^Couldn’t read /, 'Can’t read ').replace(/: (.*)$/, ': “$1”'))
    else if (!/Photo consent not recorded/.test(issue) || cat === 'children') warnings.push(issue)
  }
  const row: Rec = {}
  const spec = IMPORT_SPEC[imp as keyof typeof IMPORT_SPEC]
  if (clean && spec) {
    for (const [col, field, read] of spec.cols) {
      if (field === 'notes') continue
      if (!(field in raw)) continue
      const v = clean[field]
      row[col] = v === undefined ? null : read(v)
    }
  }
  if (cat === 'coaches' && Array.isArray(row.specialisms) === false) row.specialisms = []
  if (cat === 'coaches' && !row.dbs_status) row.dbs_status = 'missing'
  if (cat === 'coaches' && !row.role) row.role = 'coach'
  if (cat === 'children' && !row.fee_status) row.fee_status = 'unknown'
  for (const [k, read] of Object.entries(EXTRA[cat] ?? {})) {
    if (values[k] === undefined) continue
    const v = read(values[k], errors)
    if (v !== undefined) row[k] = v
  }
  // Consent: Yes / No / Not recorded, exactly as chosen.
  for (const f of fieldsFor(cat).filter(f => f.kind === 'yesno')) if (values[f.key] !== undefined) row[f.key] = yesNo(values[f.key])
  if (values.notes !== undefined) row.notes = values.notes.trim().slice(0, 4000) || null
  return { row, errors, warnings }
}

/** A row from the database as the form's values. */
export function formValues(cat: EditCategory, row: Rec | null): FormValues {
  const out: FormValues = {}
  for (const f of fieldsFor(cat)) {
    const v = row?.[f.key]
    if (f.kind === 'yesno') out[f.key] = v === true ? 'yes' : v === false ? 'no' : ''
    else if (f.kind === 'check') out[f.key] = f.key === 'email_opt_in' ? (row?.opt_in_email === true ? 'true' : '') : v === true ? 'true' : ''
    else if (Array.isArray(v)) out[f.key] = v.join('; ')
    else out[f.key] = v == null ? '' : String(v)
  }
  if (!row) {
    if (cat === 'schools') out.status = 'enquiry'
    if (cat === 'venues') out.status = 'running'
    if (cat === 'coaches') { out.role = 'coach'; out.dbs_status = 'missing' }
    if (cat === 'children') out.fee_status = 'unknown'
  }
  if (cat === 'venues') { const dt = cleanDayTime(out.session_day, out.session_time); out.session_day = readDay(dt.day) ?? ''; out.session_time = dt.time }
  return out
}

/** Which columns a save would change (for the log and to write only those). */
export function changedFields(before: Rec | null, row: Rec): string[] {
  if (!before) return Object.keys(row).filter(k => row[k] !== null && row[k] !== '' && !(Array.isArray(row[k]) && !(row[k] as unknown[]).length))
  return Object.keys(row).filter(k => JSON.stringify(before[k] ?? null) !== JSON.stringify(row[k] ?? null))
}

export type SaveResult = { ok: true; id: string; changed: string[] } | { ok: false; errors: string[] }

/**
 * Adds (id null) or updates one record as the signed-in HQ, then logs it. `extra` is
 * merged into the row as is (links set by the caller, e.g. a child's family_id).
 * Families: ticking "opted in to email" records when and that it was HQ who confirmed it.
 */
export async function saveRecord(db: SupabaseClient, hqId: string, cat: EditCategory, id: string | null, values: FormValues, extra: Rec = {}): Promise<SaveResult> {
  const { row, errors } = checkForm(cat, values)
  if (errors.length) return { ok: false, errors }
  const table = TABLE[cat]
  let before: Rec | null = null
  if (id) {
    const { data, error } = await db.from(table).select('*').eq('id', id).eq('hq_id', hqId).maybeSingle()
    if (error || !data) return { ok: false, errors: ['That record couldn’t be found. It may have been removed.'] }
    before = data as Rec
  }
  Object.assign(row, extra)
  if (cat === 'families') {
    const want = values.email_opt_in === 'true'
    const had = before?.opt_in_email === true
    if (!id || want !== had) {
      row.opt_in_email = want
      if (want && !had) { row.email_opt_in_at = new Date().toISOString(); row.email_opt_in_source = 'Confirmed by HQ in the portal' }
      if (!want && had) { row.email_opt_in_at = null; row.email_opt_in_source = null }
    }
    if (!id) { row.opt_in_sms = false; row.source = row.community_venue_id ? 'community' : 'school' }
  }
  const changed = changedFields(before, row)
  if (id && !changed.length) return { ok: true, id, changed: [] }
  const patch = id ? Object.fromEntries(changed.map(k => [k, row[k]])) : row
  if (id) patch.updated_at = new Date().toISOString()
  const q = id ? db.from(table).update(patch).eq('id', id).eq('hq_id', hqId).select('id').single()
              : db.from(table).insert({ ...row, hq_id: hqId }).select('id').single()
  const { data, error } = await q
  if (error || !data) { console.error('[impact/record-edit] save', cat, error?.message); return { ok: false, errors: [saveError(error?.message)] } }
  const newId = (data as { id: string }).id
  await logChange(db, hqId, SECTION[cat], { action: id ? 'edit' : 'add', record: cat, id: newId, fields: changed.filter(f => f !== 'updated_at') })
  return { ok: true, id: newId, changed }
}

const saveError = (m?: string) =>
  /duplicate|unique/i.test(m ?? '') ? 'There’s already a record like this.'
  : /check constraint/i.test(m ?? '') ? 'One of the values isn’t allowed. Check the form and try again.'
  : /row-level security|permission/i.test(m ?? '') ? 'Only this organisation’s HQ can change this.'
  : 'It couldn’t be saved. Please try again.'

/** A browser-side log entry (impact_settings_log; RLS: as the signed-in HQ, source 'app'). Ids and field names only. */
export async function logChange(db: SupabaseClient, hqId: string, section: 'schools' | 'venues' | 'coaches' | 'families' | 'registers' | 'equipment' | 'people', diff: Record<string, unknown>) {
  const { error } = await db.from('impact_settings_log').insert({ hq_id: hqId, section, diff })
  if (error) console.error('[impact/record-edit] log', section, error.message)
}

// ── Assignments ──────────────────────────────────────────────────────────────

/** A coach's weekend venues (tp_staff_venues): adds and removes to match, logged. */
export async function setCoachVenues(db: SupabaseClient, hqId: string, staffId: string, venueIds: string[]): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await db.from('tp_staff_venues').select('venue_id').eq('hq_id', hqId).eq('staff_id', staffId)
  if (error) return { ok: false, error: 'The venues couldn’t be read.' }
  const have = new Set((data ?? []).map(r => r.venue_id as string)), want = new Set(venueIds)
  const add = [...want].filter(v => !have.has(v)), drop = [...have].filter(v => !want.has(v))
  if (add.length) { const r = await db.from('tp_staff_venues').insert(add.map(v => ({ hq_id: hqId, staff_id: staffId, venue_id: v }))); if (r.error) return { ok: false, error: 'The venues couldn’t be saved.' } }
  if (drop.length) { const r = await db.from('tp_staff_venues').delete().eq('hq_id', hqId).eq('staff_id', staffId).in('venue_id', drop); if (r.error) return { ok: false, error: 'The venues couldn’t be saved.' } }
  if (add.length || drop.length) await logChange(db, hqId, 'coaches', { action: 'weekend venues', id: staffId, added: add.length, removed: drop.length })
  return { ok: true }
}

/** The coaches at one venue (from the venue page): the same table, from the other side. */
export async function setVenueCoaches(db: SupabaseClient, hqId: string, venueId: string, staffIds: string[]): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await db.from('tp_staff_venues').select('staff_id').eq('hq_id', hqId).eq('venue_id', venueId)
  if (error) return { ok: false, error: 'The coaches couldn’t be read.' }
  const have = new Set((data ?? []).map(r => r.staff_id as string)), want = new Set(staffIds)
  const add = [...want].filter(v => !have.has(v)), drop = [...have].filter(v => !want.has(v))
  if (add.length) { const r = await db.from('tp_staff_venues').insert(add.map(s => ({ hq_id: hqId, staff_id: s, venue_id: venueId }))); if (r.error) return { ok: false, error: 'The coaches couldn’t be saved.' } }
  if (drop.length) { const r = await db.from('tp_staff_venues').delete().eq('hq_id', hqId).eq('venue_id', venueId).in('staff_id', drop); if (r.error) return { ok: false, error: 'The coaches couldn’t be saved.' } }
  if (add.length || drop.length) await logChange(db, hqId, 'venues', { action: 'coaches', id: venueId, added: add.length, removed: drop.length })
  return { ok: true }
}

/** A coach leads these school programmes (tp_programmes.lead_staff_id). Unticking one leaves it without a lead. */
export async function setCoachProgrammes(db: SupabaseClient, hqId: string, staffId: string, programmeIds: string[]): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await db.from('tp_programmes').select('id, lead_staff_id').eq('hq_id', hqId)
  if (error) return { ok: false, error: 'The programmes couldn’t be read.' }
  const want = new Set(programmeIds)
  const add = (data ?? []).filter(p => want.has(p.id as string) && p.lead_staff_id !== staffId).map(p => p.id as string)
  const drop = (data ?? []).filter(p => !want.has(p.id as string) && p.lead_staff_id === staffId).map(p => p.id as string)
  if (add.length) { const r = await db.from('tp_programmes').update({ lead_staff_id: staffId, updated_at: new Date().toISOString() }).eq('hq_id', hqId).in('id', add); if (r.error) return { ok: false, error: 'The programmes couldn’t be saved.' } }
  if (drop.length) { const r = await db.from('tp_programmes').update({ lead_staff_id: null, updated_at: new Date().toISOString() }).eq('hq_id', hqId).in('id', drop); if (r.error) return { ok: false, error: 'The programmes couldn’t be saved.' } }
  if (add.length || drop.length) await logChange(db, hqId, 'coaches', { action: 'programmes', id: staffId, added: add.length, removed: drop.length })
  return { ok: true }
}
