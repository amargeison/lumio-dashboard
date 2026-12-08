// Automations (brief 4): who gets which automated email today. Pure — the scheduler
// (/api/cron/impact-comms), the "who would receive it today" preview and "Send me a test"
// load the rows and call selectAutomations, so all three answer the same way.
//
//   welcome           a new family: instant, day 1, day 7 (only families who joined after
//                     it was switched on, so switching it on doesn't mail everyone)
//   session_reminder  the day before a session. Weekend: worked out from Venues exactly as
//                     the weekly newsletter does (the venue's day, running venues only, no
//                     reminder on a "No session this week" date), to the families whose home
//                     venue it is. School: a dated programme session, to its families.
//                     Optionally only some venues / schools.
//   missed_you        a family's home venue had two sessions in a row where a register was
//                     taken (QR scans alone don't count: they record who came, not who
//                     didn't), neither cancelled, and the family's children were marked
//                     absent at both. Never for a family with no home venue.
//   pack_issued       a welcome pack item was issued in the last two days
//   booklet_nudge     Mondays while school sessions are running: this week's booklet task
//   programme_week    a running school programme's week 1–10: one email per week to its
//                     families, with that week's Activity Booklet content (migration 239).
//                     The two booklet emails never both run: with programme_week on,
//                     booklet_nudge sends nothing (and the portal asks to switch one off).
//
// Each step goes once per family (impact_automation_sends is unique on automation +
// family + step), and a family gets at most ONE automated message a UK day (a unique
// index in the database; here, the first by PRIORITY wins and the rest wait). Families
// who can't be reached by email are recorded as skipped, which doesn't use up their day.
// Templates never carry a child's name: there's no placeholder for one. Every placeholder
// comes from the org's records; a line whose placeholder has nothing to fill it is left
// out, so an email never says "at ," or invents a detail.

import { skipReason, type AudienceFamily } from './audiences'
import { joinedDate } from './community'
import { addDays, daysBetween } from './comms-settings'
import { longDate, nextDate } from './weekly'

export const AUTOMATION_KINDS = ['welcome', 'pack_issued', 'session_reminder', 'missed_you', 'programme_week', 'booklet_nudge'] as const
export type AutomationKind = typeof AUTOMATION_KINDS[number]
/** Order of preference when a family is due more than one on the same day. */
export const PRIORITY: AutomationKind[] = [...AUTOMATION_KINDS]

/**
 * Service or marketing (agreed 30 Nov). Service goes on data consent (a school family's
 * own, 246); marketing also needs email opt-in. The day-7 "How's it going?" stays a
 * check-in with no promotion. School programme emails always need the parent's own consent.
 */
export const AUTOMATION_PURPOSE: Record<AutomationKind, 'service' | 'marketing'> = {
  welcome: 'service', pack_issued: 'service', session_reminder: 'service', programme_week: 'service',
  missed_you: 'marketing', booklet_nudge: 'marketing',
}
export const NEEDS_OWN_CONSENT: ReadonlySet<AutomationKind> = new Set(['programme_week'])
/** Pairs that can't both be on: switching one on asks to switch the other off. */
export const EXCLUSIVE: Partial<Record<AutomationKind, AutomationKind>> = { programme_week: 'booklet_nudge', booklet_nudge: 'programme_week' }

export interface Template { subject: string; body: string }
export interface AutomationConfig {
  /** welcome: one per step. Others: `main`. */
  templates?: Partial<Record<string, Template>>
  /** When it was switched on (welcome only counts families who joined after this). */
  since?: string
  venues?: string[]
  schools?: string[]
}

const VENUE_VARS = ['venue', 'venue_town', 'session_day', 'time', 'next_date']
export const AUTOMATION_META: Record<AutomationKind, { title: string; when: string; steps: { id: string; label: string }[]; placeholders: string[] }> = {
  welcome: { title: 'New-family welcome', when: 'When a family joins, then the next day and a week later', steps: [{ id: 'instant', label: 'Straight away' }, { id: 'day1', label: 'Day 1' }, { id: 'day7', label: 'Day 7' }], placeholders: ['first_name', 'org', ...VENUE_VARS, 'why_come'] },
  pack_issued: { title: 'Welcome pack issued', when: 'When a coach issues an item from the welcome pack', steps: [{ id: 'main', label: 'Email' }], placeholders: ['first_name', 'org', 'item'] },
  session_reminder: { title: 'Session reminder', when: 'The day before a session, per venue or school', steps: [{ id: 'main', label: 'Email' }], placeholders: ['first_name', 'org', 'venue', 'venue_town', 'date', 'time'] },
  missed_you: { title: '“We missed you”', when: 'After two sessions in a row marked absent at the family’s home venue (registers only)', steps: [{ id: 'main', label: 'Email' }], placeholders: ['first_name', 'org', ...VENUE_VARS] },
  booklet_nudge: { title: 'Booklet-week nudge', when: 'Each Monday in term', steps: [{ id: 'main', label: 'Email' }], placeholders: ['first_name', 'org', 'week', 'booklet_title', 'home_task'] },
  programme_week: { title: 'School programme — week 1 to 10', when: 'Once for each week of a running school programme (its current week), to that programme’s families', steps: [{ id: 'main', label: 'Email' }], placeholders: ['first_name', 'org', 'week', 'school', 'booklet_title', 'focus', 'home_task', 'top_tip', 'did_you_know'] },
}

// The built-in wording, for any org that hasn't written its own: warm, short, plain UK
// English, and only details from the org's records. (An org's own wording is kept in its
// automation's config.templates.)
export const DEFAULT_TEMPLATES: Record<AutomationKind, Record<string, Template>> = {
  welcome: {
    instant: { subject: 'Welcome to {org}!', body: 'Hi {first_name},\n\nWelcome to {org}! We’re really glad you’ve joined us.\n\nYour sessions: {venue}[, {venue_town}]\nEvery {session_day}[, {time}]\nYour next one: {next_date}\n\nWhy families love it:\n{why_come}\n\nAny questions? Just reply to this email.' },
    day1: { subject: 'Your first session with {org}', body: 'Hi {first_name},\n\nA quick note ahead of your first session.\n\nWhere: {venue}[, {venue_town}]\nWhen: {next_date}[, {time}]\n\nIf you can’t make it, or have a question, just reply to this email.\n\nSee you there!' },
    day7: { subject: 'How’s it going?', body: 'Hi {first_name},\n\nYou’ve been with {org} for a week now, and we’d love to hear how you’re getting on.\n\nJust reply to this email and tell us.\n\nYour next session: {next_date}[, {time}], at {venue}' },
  },
  pack_issued: { main: { subject: 'Your welcome pack', body: 'Hi {first_name},\n\nYour family has been given {item} from your {org} welcome pack.\n\nAny questions about it? Just reply to this email.' } },
  session_reminder: { main: { subject: 'See you tomorrow at {venue}!', body: 'Hi {first_name},\n\nJust a reminder that your session is tomorrow.\n\n{date}[, {time}]\n{venue}[, {venue_town}]\n\nSee you there!' } },
  missed_you: { main: { subject: 'We missed you!', body: 'Hi {first_name},\n\nWe missed you at {venue} for the last two sessions. We hope all is well.\n\nYour next session is {next_date}[, {time}]. It would be lovely to see you there.\n\nIf something’s making it hard to come, just reply and let us know.' } },
  booklet_nudge: { main: { subject: 'Week {week}: {booklet_title}', body: 'Hi {first_name},\n\nIt’s week {week}: {booklet_title}.\n\nThis week’s task to try at home: {home_task}\n\nHave fun!' } },
  programme_week: { main: { subject: 'Week {week} at {school}: {booklet_title}', body: 'Hi {first_name},\n\nIt’s week {week} of {org} at {school}: {booklet_title}.\n{focus}\n\nTry at home: {home_task}\n\nTop tip: {top_tip}\n\nDid you know? {did_you_know}\n\nSee you at the next session!' } },
}

export const templateFor = (kind: AutomationKind, step: string, config: AutomationConfig | undefined): Template => {
  const key = kind === 'welcome' ? step : 'main'
  const own = config?.templates?.[key]
  const base = DEFAULT_TEMPLATES[kind][key] ?? DEFAULT_TEMPLATES[kind].main
  return { subject: own?.subject?.trim() || base.subject, body: own?.body?.trim() || base.body }
}

/**
 * Fills {placeholders}. {name:upper} gives it in capitals. A part in square brackets with a
 * placeholder in it, like "{date}[, {time}]", is optional: it's left out when that detail
 * isn't known. Otherwise a line with a placeholder that has nothing to fill it (unknown, or
 * empty) is left out altogether, and blank lines that leaves behind are tidied, so nothing
 * half-filled or made-up is ever sent.
 */
export const fill = (t: string, vars: Record<string, string>) => {
  const known = (k: string) => !!(vars[k] ?? '').trim()
  t = t.replace(/\[([^\[\]\n]*\{\w+(?::upper)?\}[^\[\]\n]*)\]/g, (_m, inner: string) =>
    [...inner.matchAll(/\{(\w+)(?::upper)?\}/g)].every(m => known(m[1])) ? inner : '')
  const one = (line: string) => {
    let missing = false
    const out = line.replace(/\{(\w+)(?::(upper))?\}/g, (_m, k: string, mod?: string) => {
      const v = (vars[k] ?? '').trim()
      if (!v) { missing = true; return '' }
      return mod === 'upper' ? v.toUpperCase() : v
    })
    return missing ? null : out
  }
  return t.split('\n').map(one).filter((l): l is string => l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export interface AutomationRow { id: string; kind: AutomationKind; enabled: boolean; config: AutomationConfig }

export interface WorldVenue { id: string; name: string; session_time: string | null; session_day?: string | null; status?: string | null; town?: string | null; external_url?: string | null }
export interface AutomationWorld {
  today: string
  /** 1 = Monday … 7 = Sunday, UK. */
  weekday: number
  org: string
  families: (AudienceFamily & { created_at?: string | null })[]
  /** Each family's first weekend visit (YYYY-MM-DD), for when they joined. */
  firstVisit?: Map<string, string>
  children: { id: string; family_id: string | null; programme_id: string | null; school_id: string | null }[]
  programmes: { id: string; school_id: string | null; current_week: number | null; status?: string | null; start_date?: string | null }[]
  /** School names, for {school} in programme_week. */
  schools?: { id: string; name: string }[]
  sessions: { id: string; kind: 'school' | 'weekend'; programme_id: string | null; venue_id: string | null; session_date: string }[]
  /** via: 'register' | 'qr' | 'volunteer' | 'import' (a register is anything but QR). */
  attendance: { session_id: string; child_id: string; present: boolean; via?: string | null }[]
  packIssues: { id: string; child_id: string; issued_at: string; item?: string | null }[]
  venues: WorldVenue[]
  /** Venue dates with no session: 'venueId|YYYY-MM-DD' (tp_venue_exceptions). */
  noSession?: Set<string>
  /** The org's "Why come?" lines (Settings → Weekly newsletter). */
  whyCome?: string[]
  bookletWeeks: { week: number; title?: string; focus?: string; home_task?: string; top_tip?: string; did_you_know?: string }[]
  /** `${automationId}|${familyId}|${step}` already claimed or sent. */
  done: Set<string>
  /** Families who already have a (non-skipped) automated message today. */
  usedToday: Set<string>
}

export interface Candidate { automationId: string; kind: AutomationKind; familyId: string; guardian: string; step: string; subject: string; body: string; button?: { label: string; url: string } | null }
/** waiting: 'sent today' = they've already had an automated email today; 'another first' = another automation goes to them first today (one a day). */
export interface Selection { send: Candidate[]; skipped: (Candidate & { reason: string })[]; waiting: (Candidate & { because: 'sent today' | 'another first' })[] }

const firstName = (g: string) => g.trim().split(/\s+/)[0] || 'there'
const https = (v: string | null | undefined) => { const s = (v ?? '').trim(); try { return new URL(s).protocol === 'https:' ? s : null } catch { return null } }

/** A running venue's next session on or after `from` that isn't a "No session this week" date (up to 3 weeks ahead). */
export function nextVenueDate(v: WorldVenue, from: string, noSession: Set<string> | undefined): string | null {
  if (v.status && v.status !== 'running') return null
  let d = nextDate(v.session_day ?? null, from)
  for (let i = 0; d && i < 3; i++) {
    if (!noSession?.has(`${v.id}|${d}`)) return d
    d = nextDate(v.session_day ?? null, addDays(d, 1))
  }
  return null
}

/** What a family's home venue fills in: {venue}, {venue_town}, {session_day}, {time}, {next_date}. Coming soon / paused: the name only. */
export function venueVars(v: WorldVenue | undefined, w: Pick<AutomationWorld, 'today' | 'noSession'>, from = w.today): Record<string, string> {
  if (!v) return {}
  const running = !v.status || v.status === 'running'
  const day = running ? (v.session_day ?? '').trim().replace(/s$/i, '') : ''
  const next = running ? nextVenueDate(v, from, w.noSession) : null
  return { venue: v.name, venue_town: (v.town ?? '').trim(), session_day: day, time: running ? (v.session_time ?? '').trim() : '', next_date: next ? longDate(next) : '' }
}
const bookButton = (v: WorldVenue | undefined) => { const u = https(v?.external_url); return u ? { label: 'Book your place', url: u } : null }
const whyCome = (w: AutomationWorld) => (w.whyCome ?? []).map(x => x.trim()).filter(Boolean).slice(0, 5).map(x => `- ${x}`).join('\n')

type Due = { familyId: string; step: string; vars: Record<string, string>; button?: Candidate['button'] }
function due(a: AutomationRow, w: AutomationWorld, all: AutomationRow[]): Due[] {
  const out: Due[] = []
  const famById = new Map(w.families.map(f => [f.id, f]))
  const childFamily = new Map(w.children.map(c => [c.id, c.family_id]))
  const venueById = new Map(w.venues.map(v => [v.id, v]))
  const active = (f: AudienceFamily | undefined) => !!f && !f.lapsed_at && !f.waitlisted_at
  const homeVars = (f: AudienceFamily) => venueVars(f.community_venue_id ? venueById.get(f.community_venue_id) : undefined, w)

  if (a.kind === 'welcome') {
    // Compared to the moment it was switched on, not the day: switching it on at 5pm
    // mustn't welcome everyone who joined that morning.
    const since = a.config.since ? Date.parse(a.config.since) : NaN
    if (Number.isNaN(since)) return out
    for (const f of w.families) {
      // A record an import made is never a new sign-up: it isn't welcomed, whatever its dates.
      if (f.import_batch_id || f.waitlisted_at) continue
      const joined = joinedDate(f, w.firstVisit?.get(f.id))
      // The exact moment when it's the sign-up itself (switched on at 5pm: not those who joined that morning).
      const joinedAt = joined && (f.signed_up_at ?? f.created_at ?? '').slice(0, 10) === joined ? (f.signed_up_at ?? f.created_at)! : `${joined}T23:59:59Z`
      if (!joined || !(Date.parse(joinedAt) >= since)) continue
      const age = daysBetween(joined, w.today)
      const steps = [['instant', 0, 2], ['day1', 1, 3], ['day7', 7, 9]] as const
      const next = steps.find(([id, lo, hi]) => age >= lo && age <= hi && !w.done.has(`${a.id}|${f.id}|${id}`))
      if (next) out.push({ familyId: f.id, step: next[0], vars: { ...homeVars(f), why_come: whyCome(w) } })
    }
  }

  if (a.kind === 'session_reminder') {
    const tomorrow = addDays(w.today, 1)
    const venues = a.config.venues ?? [], schools = a.config.schools ?? []
    // Weekend: from Venues, as the newsletter works it out. Running venues only; none on a
    // "No session this week" date; coming soon and paused venues never.
    for (const v of w.venues) {
      if ((v.status ?? 'running') !== 'running' || (venues.length && !venues.includes(v.id))) continue
      if (nextDate(v.session_day ?? null, tomorrow) !== tomorrow || w.noSession?.has(`${v.id}|${tomorrow}`)) continue
      const vars = { venue: v.name, venue_town: (v.town ?? '').trim(), date: longDate(tomorrow), time: (v.session_time ?? '').trim() }
      for (const f of w.families.filter(x => x.community_venue_id === v.id && active(x))) out.push({ familyId: f.id, step: `weekend:${v.id}:${tomorrow}`, vars, button: bookButton(v) })
    }
    // School: the programme's own dated sessions.
    for (const s of w.sessions.filter(x => x.kind === 'school' && x.session_date === tomorrow)) {
      const p = w.programmes.find(x => x.id === s.programme_id)
      if (!p || (schools.length && !schools.includes(p.school_id ?? ''))) continue
      const school = w.schools?.find(x => x.id === p.school_id)?.name ?? ''
      const fams = [...new Set(w.children.filter(c => c.programme_id === p.id && c.family_id).map(c => c.family_id!))].filter(id => active(famById.get(id)))
      for (const id of fams) out.push({ familyId: id, step: `session:${s.id}`, vars: { venue: school, date: longDate(s.session_date), venue_town: '', time: '' } })
    }
  }

  if (a.kind === 'missed_you') {
    // Sessions that count: weekend sessions at a venue, on or before today, not on a
    // "No session this week" date, where a register was taken (any mark that isn't a QR scan).
    const registered = new Set(w.attendance.filter(r => (r.via ?? 'register') !== 'qr').map(r => r.session_id))
    const byVenue = new Map<string, { id: string; date: string }[]>()
    for (const s of w.sessions) {
      if (s.kind !== 'weekend' || !s.venue_id || s.session_date > w.today || !registered.has(s.id) || w.noSession?.has(`${s.venue_id}|${s.session_date}`)) continue
      byVenue.set(s.venue_id, [...(byVenue.get(s.venue_id) ?? []), { id: s.id, date: s.session_date }])
    }
    const mark = new Map(w.attendance.map(r => [`${r.session_id}|${r.child_id}`, r.present]))
    for (const f of w.families) {
      if (!f.community_venue_id || !active(f)) continue
      const last2 = (byVenue.get(f.community_venue_id) ?? []).sort((x, y) => y.date.localeCompare(x.date)).slice(0, 2)
      if (last2.length < 2 || daysBetween(last2[0].date, w.today) > 14) continue
      const kids = w.children.filter(c => c.family_id === f.id).map(c => c.id)
      // Marked absent at both by a register, and never marked present at either.
      const anyPresent = kids.some(k => last2.some(s => mark.get(`${s.id}|${k}`) === true))
      const absentBoth = kids.some(k => last2.every(s => mark.get(`${s.id}|${k}`) === false))
      if (anyPresent || !absentBoth) continue
      out.push({ familyId: f.id, step: `missed:${last2[0].id}`, vars: venueVars(venueById.get(f.community_venue_id), w, addDays(w.today, 1)) })
    }
  }

  if (a.kind === 'pack_issued') {
    const from = addDays(w.today, -2)
    for (const i of w.packIssues) {
      const d = i.issued_at.slice(0, 10)
      const fam = childFamily.get(i.child_id)
      if (d < from || d > w.today || !fam || !famById.get(fam)) continue
      out.push({ familyId: fam, step: `pack:${i.id}`, vars: { item: (i.item ?? '').trim() ? `a ${i.item!.trim()}` : 'an item' } })
    }
  }

  // The two booklet emails never both run: with programme_week on, booklet_nudge is quiet.
  if (a.kind === 'booklet_nudge' && w.weekday === 1 && !all.some(x => x.enabled && x.kind === 'programme_week')) {
    const end = addDays(w.today, 6)
    const running = new Set(w.sessions.filter(s => s.kind === 'school' && s.session_date >= w.today && s.session_date <= end && s.programme_id).map(s => s.programme_id!))
    const seen = new Set<string>()
    for (const c of w.children) {
      if (!c.programme_id || !running.has(c.programme_id) || !c.family_id || seen.has(c.family_id) || !active(famById.get(c.family_id))) continue
      const prog = w.programmes.find(p => p.id === c.programme_id)
      const week = prog ? programmeWeek(prog, w) || null : null
      const b = week != null ? w.bookletWeeks.find(x => x.week === week) : undefined
      if (!b || !(b.home_task ?? '').trim()) continue
      seen.add(c.family_id)
      out.push({ familyId: c.family_id, step: `week:${w.today}`, vars: { week: String(week), booklet_title: (b.title ?? '').trim() || `Week ${week}`, home_task: (b.home_task ?? '').trim() } })
    }
  }
  if (a.kind === 'programme_week') {
    // Each week of a running programme goes once per family: the step names the programme
    // and the week, so moving current_week on sends the next one, and back sends nothing new.
    const schools = a.config.schools ?? []
    for (const p of w.programmes) {
      const week = programmeWeek(p, w)
      if (p.status !== 'running' || week < 1 || week > 10 || (schools.length && !schools.includes(p.school_id ?? ''))) continue
      const b = w.bookletWeeks.find(x => x.week === week)
      if (!b) continue
      const t = (v?: string) => (v ?? '').trim()
      const vars = {
        week: String(week), school: w.schools?.find(s => s.id === p.school_id)?.name ?? '',
        booklet_title: t(b.title) || `Week ${week}`, focus: t(b.focus), home_task: t(b.home_task), top_tip: t(b.top_tip), did_you_know: t(b.did_you_know),
      }
      const fams = [...new Set(w.children.filter(c => c.programme_id === p.id && c.family_id).map(c => c.family_id!))].filter(id => active(famById.get(id)))
      for (const id of fams) out.push({ familyId: id, step: `pweek:${p.id}:${week}`, vars })
    }
  }
  return out
}

/**
 * Why programme week reaches nobody, per programme, in plain words (the preview shows it):
 * not running, no current week, that week not in the booklet, no children linked, or a
 * school the automation is limited away from.
 */
/**
 * The programme's week: the one HQ set, else worked out — the school sessions held so far
 * (up to today), else the weeks since its start date — kept within 1 to 10. 0 = not started.
 */
export function programmeWeek(p: AutomationWorld['programmes'][number], w: Pick<AutomationWorld, 'sessions' | 'today'>): number {
  if ((p.current_week ?? 0) >= 1) return Math.min(10, p.current_week!)
  const held = w.sessions.filter(s => s.kind === 'school' && s.programme_id === p.id && s.session_date <= w.today).length
  if (held) return Math.min(10, held)
  if (p.start_date && p.start_date <= w.today) return Math.min(10, Math.floor(daysBetween(p.start_date, w.today) / 7) + 1)
  return 0
}

export function programmeWeekNotes(w: AutomationWorld, config: AutomationConfig | undefined): string[] {
  const schools = config?.schools ?? []
  const name = (p: AutomationWorld['programmes'][number]) => w.schools?.find(s => s.id === p.school_id)?.name ?? 'A programme'
  const notes: string[] = []
  if (!w.programmes.length) return ['There are no school programmes yet.']
  for (const p of w.programmes) {
    const week = programmeWeek(p, w)
    if (p.status !== 'running') { notes.push(`${name(p)}: not running (it’s ${p.status ?? 'not set'}).`); continue }
    if (schools.length && !schools.includes(p.school_id ?? '')) { notes.push(`${name(p)}: this automation is limited to other schools.`); continue }
    if (week < 1) { notes.push(`${name(p)}: hasn’t started yet (no week set, no sessions held and no start date passed).`); continue }
    if (!w.bookletWeeks.some(x => x.week === week)) { notes.push(`${name(p)}: week ${week} isn’t written in the booklet yet.`); continue }
    if (!w.children.some(c => c.programme_id === p.id && c.family_id)) notes.push(`${name(p)}: no children with a family are linked to this programme.`)
  }
  return notes
}

/**
 * For "Who would get it today" on the welcome: families an import added in the welcome's window (the
 * last 9 days), which it leaves out on purpose. Records an import makes are never a new sign-up, so
 * they don't get the welcome; families who sign up themselves do. Always says so, so it can be checked.
 */
export function welcomeImportNotes(w: Pick<AutomationWorld, 'families' | 'today'>): string[] {
  const recent = w.families.filter(f => f.import_batch_id && f.created_at && daysBetween(f.created_at.slice(0, 10), w.today) <= 9)
    .sort((a, b) => a.guardian_name.localeCompare(b.guardian_name))
  const names = recent.slice(0, 10).map(f => f.guardian_name).join(', ') + (recent.length > 10 ? `, and ${recent.length - 10} more` : '')
  return [recent.length
    ? `Not welcomed: ${recent.length} ${recent.length === 1 ? 'family' : 'families'} added by an import in the last 9 days (${names}). Families an import adds never get the welcome; only families who sign up themselves do.`
    : 'Families added by an import never get the welcome; only families who sign up themselves do.']
}

export function selectAutomations(automations: AutomationRow[], w: AutomationWorld): Selection {
  const famById = new Map(w.families.map(f => [f.id, f]))
  const used = new Set(w.usedToday)
  const sel: Selection = { send: [], skipped: [], waiting: [] }
  const ordered = [...automations].filter(a => a.enabled).sort((x, y) => PRIORITY.indexOf(x.kind) - PRIORITY.indexOf(y.kind))
  for (const a of ordered) {
    for (const d of due(a, w, automations)) {
      if (w.done.has(`${a.id}|${d.familyId}|${d.step}`)) continue
      const f = famById.get(d.familyId)
      if (!f) continue
      const t = templateFor(a.kind, d.step, a.config)
      const vars = { first_name: firstName(f.guardian_name), org: w.org, ...d.vars }
      const subject = (fill(t.subject, vars) || `A message from ${w.org}`).slice(0, 150)
      const c: Candidate = { automationId: a.id, kind: a.kind, familyId: f.id, guardian: f.guardian_name, step: d.step, subject, body: fill(t.body, vars), button: d.button ?? null }
      const why = skipReason(f, 'email', AUTOMATION_PURPOSE[a.kind], NEEDS_OWN_CONSENT.has(a.kind))
      if (why) { sel.skipped.push({ ...c, reason: why }); continue }
      if (used.has(f.id)) { sel.waiting.push({ ...c, because: w.usedToday.has(f.id) ? 'sent today' : 'another first' }); continue }
      used.add(f.id)
      sel.send.push(c)
    }
  }
  return sel
}

/**
 * "Send me a test": one automation's email filled from the org's own records, as a family
 * would get it. A real family due it today is used if there is one; otherwise the first
 * running venue, programme, booklet week and pack item stand in. Anything the records
 * don't have is left out (see fill), never made up.
 */
export function sampleFor(kind: AutomationKind, step: string, config: AutomationConfig | undefined, w: AutomationWorld, firstName: string): { subject: string; body: string; button: Candidate['button']; from: 'family' | 'records'; missing: string[] } {
  const row: AutomationRow = { id: 'test', kind, enabled: true, config: kind === 'welcome' ? { ...config, since: '1970-01-01T00:00:00Z' } : (config ?? {}) }
  const real = selectAutomations([row], { ...w, done: new Set(), usedToday: new Set() }).send.find(c => kind !== 'welcome' || c.step === step)
  const t = templateFor(kind, step, config)
  const name = firstName.trim().split(/\s+/)[0] || 'there'
  if (real) {
    const vars = { first_name: name, org: w.org }
    // The family's own details, with the tester's first name in place of theirs.
    return { subject: real.subject.replace(firstNameOf(real.guardian), name), body: real.body.replace(`Hi ${firstNameOf(real.guardian)},`, `Hi ${vars.first_name},`), button: real.button ?? null, from: 'family', missing: [] }
  }
  const venue = [...w.venues].filter(v => (v.status ?? 'running') === 'running' && v.session_day).sort((a, b) => a.name.localeCompare(b.name))[0]
  const vv = venueVars(venue, w)
  const prog = w.programmes.find(p => p.status === 'running' && (p.current_week ?? 0) >= 1 && w.bookletWeeks.some(b => b.week === p.current_week))
  const b = prog ? w.bookletWeeks.find(x => x.week === prog.current_week) : w.bookletWeeks[0]
  const tt = (v?: string) => (v ?? '').trim()
  const next = venue ? nextVenueDate(venue, addDays(w.today, 1), w.noSession) : null
  const vars: Record<string, string> = {
    first_name: name, org: w.org, ...vv, why_come: whyCome(w),
    date: next ? longDate(next) : '', item: w.packIssues[0]?.item ? `a ${w.packIssues[0].item}` : '',
    ...(b ? { week: String(b.week), booklet_title: tt(b.title) || `Week ${b.week}`, focus: tt(b.focus), home_task: tt(b.home_task), top_tip: tt(b.top_tip), did_you_know: tt(b.did_you_know) } : {}),
    school: (prog ? w.schools?.find(s => s.id === prog.school_id)?.name : w.schools?.[0]?.name) ?? '',
  }
  // The details this email uses that the records don't have yet (their lines are left out).
  const missing = [...new Set([...`${t.subject}\n${t.body}`.matchAll(/\{(\w+)(?::upper)?\}/g)].map(m => m[1]).filter(k => !(vars[k] ?? '').trim()))]
  return { subject: fill(t.subject, vars) || `A message from ${w.org}`, body: fill(t.body, vars), button: kind === 'session_reminder' ? bookButton(venue) : null, from: 'records', missing }
}
const firstNameOf = (g: string) => g.trim().split(/\s+/)[0] || 'there'

const PLAIN: Record<string, string> = { venue: 'a venue', venue_town: 'the venue’s town', session_day: 'the session day', time: 'the session time', next_date: 'the next session date', date: 'the session date', why_come: 'your “Why come?” list', item: 'a welcome pack item', week: 'the programme week', school: 'a school', booklet_title: 'the booklet week’s title', focus: 'its focus', home_task: 'its home task', top_tip: 'its top tip', did_you_know: 'its “Did you know?”' }
/** The note at the top of a test that couldn't fill everything from the records. */
export const testNote = (missing: string[]) => missing.length ? `[Test note: the portal doesn’t have ${missing.map(m => PLAIN[m] ?? m).join(', ')} yet, so those lines are left out. Families never get a half-filled email.]` : ''
