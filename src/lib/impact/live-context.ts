// ─── LUMIO IMPACT — LIVE PORTAL DATA (/impact/<live slug>) ───────────────────
// The live portal renders the same views as /impact/demo, fed from Supabase
// instead of curated demo data. Day one there is nothing to show, so every
// surface starts from EMPTY_IMPACT_DATA and its empty states; whatever tp_*
// rows the signed-in HQ owns (RLS: hq_id = auth.uid()) are mapped on top by
// mapLiveRows(). Demo copy is blanked so no demo narrative can leak through.
//
// Kept as real reference data (not demo content): Ten Project's own impact
// taxonomy and curriculum/booklet structure, the product's comms templates,
// and the factual DfE / PESSPN criteria, dates and guidance links.

import * as TP from '@/data/tenproject/demo-data'
import type { CalEvent, DemoSchool, FundraisingEvent, SchoolStatus, TpSchoolDetail } from '@/data/tenproject/demo-data'
import { TEN_PROJECT_COPY } from '@/data/tenproject/portal-copy'
import { GENERIC_BRAND } from './org'
import { NO_COACH } from './school-card'
import { complianceItems, compliancePeople, dbsCertificate, isoToday, needsAction, roleLabel, staffCertificates, volunteerCertificates } from './compliance'
import { headlineTiles, joinPageFamilies, weekendConversion } from './insights'
import { activationPct, familiesMessagedNoLogin } from './members'
import { cohortLabel, nextSevenDays, pickRegisterSession, sessionDay } from './register-session'
import type { FamilySession } from './family-week'
import { attendanceBySession, evidenceFromRows, scoreSchools, weekendChase } from './readiness'
import { inTerm, termOf } from './term'
import { outstandingRegisters } from './registers'
import type { ImpactCopy, ImpactDataset, ImpactPortalContext, ImpactPeople, ImpactChild, LiveCohort } from '@/app/tenproject/[slug]/_components/ImpactDataContext'
import type { DemoVenue, DemoChild, TpCoach, TpTenor, TpPersonDetail, TpVenueDetail } from '@/data/tenproject/demo-data'

const KEEP: (keyof ImpactDataset)[] = [
  'CURRICULUM', 'STICKER_AREAS', 'IMPACT_AREAS', 'COMMS_TEMPLATES',
  'PESSPN_CRITERIA', 'PESSPN_TIMELINE', 'PESSPN_GUIDANCE',
]
// Lookup tables keyed by id — empty means "no entries", not "entries with blanks".
const RECORDS: (keyof ImpactDataset)[] = [
  'SCHOOL_DETAILS', 'VENUE_DETAILS', 'COACH_DETAILS', 'TENOR_DETAILS', 'SCHOOL_READINESS', 'SOCIAL_BEST_TIMES',
]

// Same shape, no content: strings '', numbers 0, booleans false, arrays [].
function blank<T>(v: T): T {
  if (Array.isArray(v)) return [] as unknown as T
  if (typeof v === 'string') return '' as unknown as T
  if (typeof v === 'number') return 0 as unknown as T
  if (typeof v === 'boolean') return false as unknown as T
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blank(x)])) as T
  }
  return v
}

function emptyDataset(): ImpactDataset {
  const { TP_RED: _r, TP_BLACK: _b, TP_DARK: _d, TP_PAPER: _p, ...data } = TP
  const out = {} as Record<string, unknown>
  for (const [k, v] of Object.entries(data)) {
    const key = k as keyof ImpactDataset
    out[k] = KEEP.includes(key) ? v : RECORDS.includes(key) ? {} : blank(v)
  }
  // Calendars stay keyed by role so the week grid still renders.
  out.CAL_EVENTS = { school: [], coach: [], tenor: [] }
  return out as ImpactDataset
}

export const EMPTY_IMPACT_DATA: ImpactDataset = emptyDataset()
export const EMPTY_IMPACT_COPY: ImpactCopy = blank(TEN_PROJECT_COPY)

/** Live portal with nothing connected yet — a fresh org, generic brand. */
export const IMPACT_LIVE_EMPTY_CONTEXT: ImpactPortalContext = {
  mode: 'live',
  brand: GENERIC_BRAND,
  copy: EMPTY_IMPACT_COPY,
  data: EMPTY_IMPACT_DATA,
}

// ─── Supabase rows → the views' dataset ─────────────────────────────────────
export interface LiveRows {
  schools: { id: string; name: string; borough: string | null; address: string | null; postcode?: string | null; head_name: string | null; pe_lead_name: string | null; safeguarding_lead: string | null; contact_email: string | null; contact_phone: string | null; funding_source: string | null; status: string; notes: string | null }[]
  programmes: { id: string; school_id: string; term_label: string; year_groups: string | null; current_week: number | null; status: string; cost_pence: number | null }[]
  campaigns: { id: string; school_id: string | null; target_pence: number; status: string; match_partner: string | null; match_note: string | null; public_slug: string | null }[]
  events: { id: string; campaign_id: string; name: string; event_type: string; event_date: string | null; status: string; target_pence: number | null }[]
  donations: { campaign_id: string; event_id: string | null; amount_pence: number }[]
  checkins: { children_count: number | null; session_date?: string | null }[]
  // Impact-owned people & places (drafts 213/214) — empty until applied.
  venues?: { id: string; name: string; address: string | null; postcode: string | null; courts: string | null; surface: string | null; access_notes: string | null; storage_notes: string | null; session_day: string | null; session_time: string | null; inclusive: boolean; external_partner: string | null; external_url: string | null; notes: string | null; capacity?: number | null; status?: 'running' | 'coming_soon' | 'paused' | null; session_minutes?: number | null; town?: string | null }[]
  /** Settings → Organisation: years a safeguarding course lasts (default 3). */
  safeguardingYears?: number
  /** Which coaches run which weekend venues (245). */
  staffVenues?: { staff_id: string; venue_id: string }[]
  staff?: { id: string; name: string; role: string; qualification: string | null; email: string | null; phone: string | null; availability: string | null; specialisms: string[] | null; dbs_status: string; dbs_number: string | null; dbs_expiry: string | null; safeguarding_date: string | null; first_aid_expiry: string | null; insurance: string | null; notes: string | null }[]
  volunteers?: { id: string; name: string; email: string | null; phone: string | null; venue_id: string | null; inducted: boolean; induction_date: string | null; dbs_status: string; dbs_expiry?: string | null; first_aid_expiry?: string | null; since: string | null; notes: string | null }[]
  families?: { id: string; guardian_name: string; email: string | null; phone: string | null; emergency_contact: string | null; consent_data: boolean | null; consent_photo: boolean | null; unsubscribed_at: string | null; resubscribed_at?: string | null; marketing_unsubscribed_at?: string | null; opt_in_email?: boolean; email_opt_in_at?: string | null; email_opt_in_source?: string | null; data_consent_self_at?: string | null; email_bounced_at?: string | null; email_bounce_reason?: string | null; weekend_too?: boolean | null
    // 237 — Community
    source?: 'school' | 'community' | 'both' | null; community_venue_id?: string | null; signed_up_at?: string | null; lapsed_at?: string | null; waitlisted_at?: string | null; checkin_code?: string | null; created_at?: string | null
    /** Set when an import made the record. */
    import_batch_id?: string | null
    /** Erased on request (GDPR, 240). */
    erased_at?: string | null }[]
  children?: { id: string; family_id: string | null; name: string; date_of_birth: string | null; year_group: string | null; school_id: string | null; programme_id: string | null; medical_notes: string | null; photo_consent: boolean | null; fee_status: string; gender?: string | null; fsm?: boolean | null; pupil_premium?: boolean | null; stickers: number; send?: boolean | null }[]
  sessions?: { id: string; kind: string; programme_id: string | null; venue_id: string | null; session_date: string; week_number?: number | null; lead_staff_id: string | null }[]
  attendance?: { session_id: string; child_id: string; present: boolean; via: string }[]
  programmeLinks?: { id: string; lead_staff_id: string | null; venue_id: string | null }[]
  responses?: { school_id: string | null; would_recommend: boolean | null; satisfaction: number | null }[]
  cpd?: { id: string; school_id: string; staff_name: string; course: string; cpd_date: string | null; provider: string | null; notes: string | null }[]
  members?: { role: string; family_id: string | null; accepted_at: string | null; revoked_at: string | null }[]
  /** Families with an app message filed for them. */
  appMessaged?: string[]
  /** Weekend sign-ups (237): form / qr are the /join page; import and hq aren't a family signing up. */
  signups?: { family_id: string; channel: string; created_at: string }[]
}

const EVENT_TYPE: Record<string, string> = {
  fair_stall: 'School fair', cake_sale: 'Cake sale', sponsored_ball_hit: 'Sponsored ball hit', quiz_night: 'Quiz night', other: 'Other',
}
const SCHOOL_STATUS: Record<string, SchoolStatus> = {
  enquiry: 'enquiry', fundraising: 'fundraising', confirmed: 'confirmed', running: 'running', complete: 'complete', renewal: 'complete',
}
const pounds = (pence: number | null | undefined) => Math.round((pence ?? 0) / 100)
const shortDate = (d: string | null) => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'TBC'
// current_week is optional bookkeeping, so a running programme at week 0 is still in progress.
const progressLabel = (status: string | undefined, week: number | null | undefined) =>
  status === 'complete' ? 'Complete'
  : status === 'running' ? (week ? `In progress · Week ${week}` : 'In progress')
  : 'Not started'

const noLoginItem = (n: number) => n ? [{
  id: 'app-no-login', kind: 'warn' as const, target: { tab: 'families' },
  text: `${n} ${n === 1 ? 'family has' : 'families have'} app messages but no login`,
}] : []

export function mapLiveRows(rows: LiveRows, today = isoToday(), termDates?: unknown): ImpactDataset {
  const data: { -readonly [K in keyof ImpactDataset]: ImpactDataset[K] } = { ...EMPTY_IMPACT_DATA }
  // School-level figures come from the readiness evidence, so the cards and the scores can't disagree.
  const evidence = evidenceFromRows(rows)
  data.SCHOOL_READINESS = scoreSchools(evidence)
  const staffName = new Map((rows.staff ?? []).map(s => [s.id, s.name]))
  const leadStaff = new Map((rows.programmeLinks ?? []).map(p => [p.id, p.lead_staff_id]))
  const coachOf = (programmeId: string | undefined) => staffName.get(leadStaff.get(programmeId ?? '') ?? '') ?? NO_COACH
  const raisedFor = (campaignId: string) => pounds(rows.donations.filter(d => d.campaign_id === campaignId).reduce((n, d) => n + d.amount_pence, 0))

  const weekend = weekendConversion(rows)
  // No weekend sign-ups or registers anywhere yet: blank ("—"), not 0%.
  const conversion = weekend.need ? [] : weekend.rows
  data.SCHOOLS = rows.schools.map((s): DemoSchool => {
    const progs = rows.programmes.filter(p => p.school_id === s.id)
    const live = progs.find(p => p.status === 'running') ?? progs[0]
    return {
      id: s.id,
      name: s.name,
      borough: s.borough ?? '',
      status: SCHOOL_STATUS[s.status] ?? 'enquiry',
      week: live?.current_week || undefined,
      children: evidence.find(e => e.id === s.id)?.children ?? 0,
      cohorts: progs.length || undefined,
      coach: coachOf(live?.id),
      // No programme yet: the school's own status says how far along it is.
      progress: progressLabel(live?.status ?? SCHOOL_STATUS[s.status], live?.current_week),
      headTeacher: s.head_name ?? '—',
      activation: activationPct(rows.children ?? [], rows.members, s.id, rows.programmes) ?? undefined,
      note: s.notes ?? undefined,
    }
  })

  data.SCHOOL_DETAILS = Object.fromEntries(rows.schools.map(s => {
    const camp = rows.campaigns.find(c => c.school_id === s.id)
    const bySession = attendanceBySession(rows, s.id)
    const detail: TpSchoolDetail = {
      contacts: [
        ...(s.head_name ? [{ name: s.head_name, role: 'Headteacher', email: s.contact_email ?? '', phone: s.contact_phone ?? '' }] : []),
        ...(s.pe_lead_name ? [{ name: s.pe_lead_name, role: 'PE lead', email: '', phone: '' }] : []),
      ],
      safeguardingLead: s.safeguarding_lead ?? '—',
      funding: s.funding_source ?? '—',
      address: s.address ?? '',
      postcode: s.postcode ?? '',
      cohorts: rows.programmes.filter(p => p.school_id === s.id).map(p => ({
        name: `${p.term_label}${p.year_groups ? ` · ${p.year_groups}` : ''}`,
        children: (rows.children ?? []).filter(k => k.programme_id === p.id).length,
        coach: coachOf(p.id),
        week: p.current_week ?? 0,
        label: progressLabel(p.status, p.current_week),
      })),
      attendanceTrend: bySession.map(x => x.pct),
      sessionTips: bySession.map(x => `${shortDate(x.date)} · ${x.pct}%`),
      // Null shows as "—": the school has no families, or no children reached yet.
      activationPct: activationPct(rows.children ?? [], rows.members, s.id, rows.programmes),
      // The headline is "signed up for weekends"; attended sits beside it (weekend).
      conversionPct: conversion.find(c => c.school === s.name)?.signedUpPct ?? null,
      weekend: conversion.find(c => c.school === s.name),
      kit: '—',
      fundraising: camp ? { raised: raisedFor(camp.id), target: pounds(camp.target_pence), supporters: rows.donations.filter(d => d.campaign_id === camp.id).length } : undefined,
      notes: s.notes ? [s.notes] : [],
      nextActions: [],
    }
    return [s.id, detail]
  }))

  const camp = rows.campaigns.find(c => c.status === 'live') ?? rows.campaigns[0]
  if (camp) {
    data.CAMPAIGN = {
      school: rows.schools.find(s => s.id === camp.school_id)?.name ?? 'Organisation-wide fundraising',
      target: pounds(camp.target_pence),
      raised: raisedFor(camp.id),
      matchPartner: camp.match_partner ?? '',
      matchNote: camp.match_note ?? '',
      supporters: rows.donations.filter(d => d.campaign_id === camp.id).length,
    }
    data.FUND_EVENTS = rows.events.filter(e => e.campaign_id === camp.id).map((e): FundraisingEvent => ({
      id: e.id,
      name: e.name,
      type: EVENT_TYPE[e.event_type] ?? 'Other',
      date: shortDate(e.event_date),
      status: e.status === 'complete' ? 'complete' : e.status === 'live' ? 'live' : 'planned',
      raised: pounds(rows.donations.filter(d => d.event_id === e.id).reduce((n, d) => n + d.amount_pence, 0)),
      target: pounds(e.target_pence),
    }))
  }

  data.HQ_STATS = {
    ...EMPTY_IMPACT_DATA.HQ_STATS,
    schoolsRunning: rows.programmes.filter(p => p.status === 'running').length,
    schoolsPipeline: rows.schools.filter(s => ['enquiry', 'fundraising', 'confirmed'].includes(s.status)).length,
    // Every status lands in exactly one of these three, so they add up to the school count.
    schoolsActive: rows.schools.filter(s => s.status === 'running').length,
    schoolsComplete: rows.schools.filter(s => s.status === 'complete' || s.status === 'renewal').length,
    schoolsTotal: rows.schools.length,
  }
  mapPeople(rows, data, today, termDates)
  return data
}

// ─── People & places (tp_venues, tp_staff, tp_volunteers, tp_families,
// tp_children, tp_sessions, tp_attendance) → the views' shapes ──────────────
const DAY_MS = 86400000
const fmt = (d: string | null) => d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'
const monthYear = (d: string | null) => d ? new Date(d).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '—'
const ageOf = (dob: string | null, now = new Date()) => {
  if (!dob) return null
  const d = new Date(dob); if (isNaN(d.getTime())) return null
  return now.getFullYear() - d.getFullYear() - (now < new Date(now.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0)
}
/** Staff DBS pill, from the compliance rule. A hand-set "valid" stands when there's no date. */
function dbsNow(status: string, expiry: string | null, today: string): TpCoach['dbs'] {
  const { state } = dbsCertificate(status, expiry, today)
  if (state === 'expired') return 'expired'
  if (state === 'expiring') return 'due-soon'
  return state === 'ok' || status === 'valid' ? 'valid' : status === 'pending' ? 'pending' : 'missing'
}
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0)

function mapPeople(rows: LiveRows, data: { -readonly [K in keyof ImpactDataset]: ImpactDataset[K] }, today: string, termDates?: unknown) {
  const venues = rows.venues ?? [], staff = rows.staff ?? [], vols = rows.volunteers ?? []
  const fams = rows.families ?? [], kids = rows.children ?? [], sessions = rows.sessions ?? [], att = rows.attendance ?? []
  const links = new Map((rows.programmeLinks ?? []).map(p => [p.id, p]))
  const schoolName = (id: string | null) => rows.schools.find(s => s.id === id)?.name ?? null
  const progLabel = (id: string | null) => {
    const p = rows.programmes.find(x => x.id === id)
    return p ? cohortLabel(schoolName(p.school_id) ?? 'School', p.term_label) : null
  }
  const presentIn = (sessionIds: string[]) => att.filter(a => sessionIds.includes(a.session_id))
  const now = Date.now()

  // Venues
  const weekend = sessions.filter(s => s.kind === 'weekend').sort((a, b) => a.session_date.localeCompare(b.session_date))
  data.VENUES = venues.map((v): DemoVenue => {
    const mine = weekend.filter(s => s.venue_id === v.id)
    const last = mine[mine.length - 1]
    // Last register: the latest weekend session with a confirmed mark ("We're here" taps aren't attendance).
    const lastTaken = [...mine].reverse().find(x => presentIn([x.id]).length > 0) ?? last
    return { id: v.id, name: v.name, day: v.session_day ?? '', time: v.session_time ?? '', tenors: vols.filter(x => x.venue_id === v.id).length,
      external: !!v.external_partner, lastCount: lastTaken ? presentIn([lastTaken.id]).filter(a => a.present).length : undefined,
      lastDate: lastTaken?.session_date, status: v.status ?? 'running',
      coaches: (rows.staffVenues ?? []).filter(x => x.venue_id === v.id).map(x => staff.find(s => s.id === x.staff_id)?.name).filter((n): n is string => !!n) }
  })
  data.VENUE_DETAILS = Object.fromEntries(venues.map(v => {
    const mine = weekend.filter(s => s.venue_id === v.id)
    const detail: TpVenueDetail = {
      address: v.address ?? '', town: v.town ?? null, postcode: v.postcode ?? '', courts: v.courts ?? '—', surface: v.surface ?? '—',
      access: v.access_notes ?? '—', storage: v.storage_notes ?? '—',
      sessions: v.session_day ? [{ day: v.session_day, time: v.session_time ?? '', type: `Free Community Family Session${v.inclusive ? ' (inclusive)' : ''}` }] : [],
      leadCoach: [...new Set([...(rows.staffVenues ?? []).filter(x => x.venue_id === v.id).map(x => staff.find(s => s.id === x.staff_id)?.name),
        staff.find(s => (rows.programmeLinks ?? []).some(p => p.venue_id === v.id && p.lead_staff_id === s.id))?.name].filter(Boolean))].join(', ') || '—',
      tenorTeam: vols.filter(x => x.venue_id === v.id).map(x => x.name), inclusive: v.inclusive,
      ...(v.external_partner ? { external: { partner: v.external_partner, url: v.external_url ?? '#' } } : {}),
      // Families who joined this venue (a /join, a walk-in, an import, HQ), and any seen at its registers.
      familiesRegistered: new Set([
        ...(rows.families ?? []).filter(f => f.community_venue_id === v.id && !f.waitlisted_at).map(f => f.id),
        ...presentIn(mine.map(s => s.id)).map(a => kids.find(k => k.id === a.child_id)?.family_id).filter(Boolean),
      ]).size,
      attendanceTrend: mine.slice(-5).map(s => presentIn([s.id]).filter(a => a.present).length),
      feederSchools: [], kit: '—', notes: v.notes ? [v.notes] : [], nextActions: [],
    }
    return [v.id, detail]
  }))

  // Coaches
  data.TP_COACHES = staff.map((s): TpCoach => {
    const progIds = (rows.programmeLinks ?? []).filter(p => p.lead_staff_id === s.id).map(p => p.id)
    const dbs = dbsNow(s.dbs_status, s.dbs_expiry, today)
    return { id: s.id, name: s.name, role: roleLabel(s.role), qual: s.qualification ?? '—', dbs,
      dbsNote: s.dbs_expiry ? `to ${monthYear(s.dbs_expiry)}` : 'no DBS on file', firstAid: s.first_aid_expiry ? `to ${monthYear(s.first_aid_expiry)}` : 'not recorded',
      specialisms: s.specialisms ?? [], schools: progIds.map(progLabel).filter(Boolean).join(' · ') || 'Unassigned',
      sessionsWeek: sessions.filter(x => x.lead_staff_id === s.id && now - new Date(x.session_date).getTime() < 7 * DAY_MS && new Date(x.session_date).getTime() <= now).length,
      childrenCovered: kids.filter(k => k.programme_id && progIds.includes(k.programme_id)).length,
      certificates: staffCertificates(s, today, rows.safeguardingYears) }
  })
  data.COACH_DETAILS = Object.fromEntries(staff.map(s => {
    const d: TpPersonDetail = { email: s.email ?? '', phone: s.phone ?? '', availability: s.availability ?? '—', dbsNumber: s.dbs_number ?? '—',
      dbsIssued: '—', dbsExpiry: fmt(s.dbs_expiry), safeguardingDate: fmt(s.safeguarding_date), firstAid: fmt(s.first_aid_expiry), insurance: s.insurance ?? '—',
      // Programmes they lead, weekend venues they run (245), and anything an imported register shows them leading.
      assignments: [
        ...(rows.programmeLinks ?? []).filter(p => p.lead_staff_id === s.id).map(p => ({ name: progLabel(p.id) ?? 'Programme', kind: 'school' as const, detail: 'Lead coach' })),
        ...[...new Set(sessions.filter(x => x.lead_staff_id === s.id && x.programme_id && !(rows.programmeLinks ?? []).some(p => p.id === x.programme_id && p.lead_staff_id === s.id)).map(x => x.programme_id!))]
          .map(id => ({ name: progLabel(id) ?? 'Programme', kind: 'school' as const, detail: 'Led sessions (from registers)' })),
        ...(rows.staffVenues ?? []).filter(x => x.staff_id === s.id).map(x => ({ name: venues.find(v => v.id === x.venue_id)?.name ?? 'Venue', kind: 'venue' as const, detail: 'Weekend sessions' })),
        ...[...new Set(sessions.filter(x => x.lead_staff_id === s.id && x.kind === 'weekend' && x.venue_id && !(rows.staffVenues ?? []).some(v => v.staff_id === s.id && v.venue_id === x.venue_id)).map(x => x.venue_id!))]
          .map(id => ({ name: venues.find(v => v.id === id)?.name ?? 'Venue', kind: 'venue' as const, detail: 'Led sessions (from registers)' })),
      ],
      cal: [] }
    return [s.id, d]
  }))
  // Certificates to act on, plus anyone with no DBS at all: not counted on the Overview, still worth chasing.
  const flagged = data.TP_COACHES.filter(c => c.certificates?.some(needsAction) || c.dbs === 'missing')
  data.TP_COACH_STATS_ROW = staff.length ? [
    { label: 'COACHES', value: String(staff.length) },
    { label: 'DBS VALID', value: `${data.TP_COACHES.filter(c => c.dbs === 'valid').length}/${staff.length}` },
    { label: 'NEED ATTENTION', value: String(flagged.length) },
  ] : []

  // Volunteers
  data.TP_TENORS = vols.map((v): TpTenor => {
    const { state } = dbsCertificate(v.dbs_status, v.dbs_expiry, today)
    return { id: v.id, name: v.name, venue: venues.find(x => x.id === v.venue_id)?.name ?? 'No venue yet', inducted: v.inducted,
      dbs: state === 'expired' ? 'expired' : state === 'expiring' ? 'due-soon' : v.dbs_status === 'valid' ? 'valid' : v.dbs_status === 'pending' ? 'pending' : 'n/a',
      sessionsCovered: 0, since: monthYear(v.since), note: v.notes ?? undefined, certificates: volunteerCertificates(v, today, rows.safeguardingYears) }
  })
  data.TENOR_DETAILS = Object.fromEntries(vols.map(v => [v.id, {
    email: v.email ?? '', phone: v.phone ?? '', availability: '—', dbsNumber: '—', dbsIssued: '—', dbsExpiry: '—',
    safeguardingDate: v.induction_date ? `Induction ${fmt(v.induction_date)}` : 'Induction not recorded', firstAid: fmt(v.first_aid_expiry ?? null),
    assignments: v.venue_id ? [{ name: venues.find(x => x.id === v.venue_id)?.name ?? 'Venue', kind: 'venue' as const, detail: 'Volunteer' }] : [], cal: [],
  } satisfies TpPersonDetail]))
  data.TP_TENOR_STATS_ROW = vols.length ? [
    { label: 'VOLUNTEERS', value: String(vols.length) },
    { label: 'INDUCTED', value: `${vols.filter(v => v.inducted).length}/${vols.length}` },
    { label: 'VENUES COVERED', value: String(new Set(vols.map(v => v.venue_id).filter(Boolean)).size) },
  ] : []
  data.TP_VENUE_READINESS = venues.map(v => {
    const n = vols.filter(x => x.venue_id === v.id && x.inducted).length
    return { venue: v.name, tenors: n, min: 2, ready: n >= 2, ...(n < 2 ? { note: `Needs ${2 - n} more inducted` } : {}) }
  })

  // Cohorts + the coach register (read-only in the live portal)
  const school = sessions.filter(s => s.kind === 'school')
  const cohorts = rows.programmes.filter(p => kids.some(k => k.programme_id === p.id))
  const rate = (sessionIds: string[]) => { const a = presentIn(sessionIds); return pct(a.filter(x => x.present).length, a.length) }
  data.COACH_STATS = {
    ...EMPTY_IMPACT_DATA.COACH_STATS,
    headline: kids.length ? [
      { label: 'Children', value: kids.length },
      { label: 'Sessions delivered', value: school.filter(s => s.session_date <= today).length },
      { label: 'Avg attendance', value: `${rate(school.map(s => s.id))}%` },
      { label: 'Stickers awarded', value: kids.reduce((n, k) => n + k.stickers, 0) },
      { label: 'Cohorts', value: cohorts.length },
    ] : [],
    cohortProgress: cohorts.map(p => ({ cohort: progLabel(p.id) ?? p.term_label, week: p.current_week ?? 0,
      attendance: rate(school.filter(s => s.programme_id === p.id).map(s => s.id)), stickers: kids.filter(k => k.programme_id === p.id).reduce((n, k) => n + k.stickers, 0) })),
    attendanceTrend: school.slice(-10).map(s => rate([s.id])),
  }
  data.CAL_EVENTS = { ...data.CAL_EVENTS, coach: nextSevenDays(sessions, today).map(s => {
    const venue = venues.find(v => v.id === s.venue_id)
    return { date: s.session_date, day: sessionDay(s.session_date).slice(0, 3) as CalEvent['day'], time: s.kind === 'weekend' ? venue?.session_time ?? '' : '',
      title: progLabel(s.programme_id) ?? 'Family session', where: venue?.name, kind: s.kind === 'weekend' ? 'weekend' as const : 'school' as const }
  }) }
  const first = cohorts[0]
  const firstLast = first ? school.filter(s => s.programme_id === first.id).sort((a, b) => a.session_date.localeCompare(b.session_date)).pop() : undefined
  data.COHORT_CHILDREN = first ? kids.filter(k => k.programme_id === first.id).map((k): DemoChild => ({
    id: k.id, name: k.name, year: k.year_group ?? '—', stickers: k.stickers,
    present: firstLast ? !!att.find(a => a.session_id === firstLast.id && a.child_id === k.id && a.present) : false,
  })) : []

  // Weekend register: families seen at the latest weekend session
  const lastWeekend = weekend[weekend.length - 1]
  const byFamily = new Map<string, { names: string[]; checked: boolean; via: string }>()
  for (const k of kids) {
    if (!k.family_id) continue
    const a = lastWeekend ? att.find(x => x.session_id === lastWeekend.id && x.child_id === k.id) : undefined
    if (lastWeekend && !a) continue
    const e = byFamily.get(k.family_id) ?? { names: [], checked: false, via: '—' }
    e.names.push(k.name.split(' ')[0]); if (a?.present) { e.checked = true; e.via = a.via === 'qr' ? 'QR' : 'TENOR' }
    byFamily.set(k.family_id, e)
  }
  data.WEEKEND_FAMILIES = [...byFamily].map(([fid, e]) => ({ id: fid, family: (fams.find(f => f.id === fid)?.guardian_name ?? 'Family').split(' ').slice(-1)[0], children: e.names.join(' + '), checkedIn: e.checked, via: e.via }))

  // Compliance: the tile counts these rows of the list, so the two can't disagree.
  const people = compliancePeople(rows, today)
  const attention = complianceItems(people)
  const registers = outstandingRegisters(rows, today)
  data.NEEDS_ATTENTION = [
    ...registers.map(r => ({ id: `register-${r.id}`, text: r.text, kind: 'warn' as const, target: { tab: 'overview', id: 'registers' } })),
    ...attention,
    ...noLoginItem(familiesMessagedNoLogin(rows.appMessaged, rows.members)),
  ]
  const coachRows = complianceItems(people.filter(p => p.kind === 'coach')).map(i => i.text)
  data.TP_COACH_ATTENTION = [...coachRows, ...data.TP_COACHES.filter(c => c.dbs === 'missing').map(c => `${c.name} · no DBS on file`)].join(', ')

  // Headline numbers
  const term = termOf(today, termDates)
  const termSessions = new Set(sessions.filter(s => inTerm(s.session_date, term)).map(s => s.id))
  const recent = new Set(att.filter(a => a.present && sessions.some(s => s.id === a.session_id && now - new Date(s.session_date).getTime() < 7 * DAY_MS && new Date(s.session_date).getTime() <= now)).map(a => a.child_id))
  data.HQ_STATS = {
    ...data.HQ_STATS,
    childrenThisWeek: recent.size,
    childrenThisTerm: new Set(att.filter(a => a.present && termSessions.has(a.session_id)).map(a => a.child_id)).size,
    // A register mark is one child at one session. A QR check-in is one family, so it counts its children.
    weekendVisitsThisTerm: att.filter(a => a.present && weekend.some(s => s.id === a.session_id && inTerm(s.session_date, term))).length
      + rows.checkins.filter(c => c.session_date && inTerm(c.session_date, term)).reduce((n, c) => n + (c.children_count ?? 1), 0),
    registersOutstanding: registers.length,
    outstandingRegisters: registers,
    dbsExpiring: attention.length,
  }
  data.INSIGHTS = { ...data.INSIGHTS, headline: headlineTiles(rows, today) }
}

/** Every cohort with its children and latest register, for the Coach view's picker. */
/** Each child's sessions: their programme's, and any they've attended. Mirrors impact_parent_home(). */
export function sessionsByChild(rows: LiveRows): Record<string, FamilySession[]> {
  const sessions = rows.sessions ?? [], att = rows.attendance ?? []
  const venue = new Map((rows.venues ?? []).map(v => [v.id, v.name]))
  return Object.fromEntries((rows.children ?? []).map(k => {
    const attended = new Set(att.filter(a => a.child_id === k.id).map(a => a.session_id))
    return [k.id, sessions.filter(s => (k.programme_id && s.programme_id === k.programme_id) || attended.has(s.id))
      .map(s => ({ id: s.id, kind: s.kind, session_date: s.session_date, week_number: s.week_number ?? null, venue: venue.get(s.venue_id ?? '') ?? null }))]
  }))
}

export function buildCohorts(rows: LiveRows, today = isoToday()): LiveCohort[] {
  const kids = rows.children ?? [], att = rows.attendance ?? []
  const lead = new Map((rows.programmeLinks ?? []).map(p => [p.id, p.lead_staff_id]))
  return rows.programmes.filter(p => kids.some(k => k.programme_id === p.id)).map(p => {
    // The register a coach can tap, so never a session still to come while one has happened.
    const dated = (rows.sessions ?? []).filter(s => s.kind === 'school' && s.programme_id === p.id).sort((a, b) => a.session_date.localeCompare(b.session_date))
    const last = pickRegisterSession(dated, today)
    const school = rows.schools.find(s => s.id === p.school_id)?.name ?? 'School'
    return {
      id: p.id, label: cohortLabel(school, p.term_label), sessionId: last?.id ?? null, leadStaffId: lead.get(p.id) ?? null,
      sessions: dated.map(s => ({ id: s.id, date: s.session_date, week: s.week_number ?? null })),
      presentBySession: Object.fromEntries(dated.map(s => [s.id, att.filter(a => a.session_id === s.id && a.present).map(a => a.child_id)])),
      children: kids.filter(k => k.programme_id === p.id).map((k): DemoChild => ({
        id: k.id, name: k.name, year: k.year_group ?? '—', stickers: k.stickers,
        present: last ? !!att.find(a => a.session_id === last.id && a.child_id === k.id && a.present) : false,
      })),
    }
  })
}

/** Households and their children, for the Families module and the parent preview. */
/** One row per family per weekend session where any of its children was present. */
export function weekendVisits(rows: LiveRows): { familyId: string; date: string; venueId: string | null }[] {
  const weekend = new Map((rows.sessions ?? []).filter(s => s.kind === 'weekend').map(s => [s.id, s]))
  const family = new Map((rows.children ?? []).map(c => [c.id, c.family_id]))
  const seen = new Set<string>(), out: { familyId: string; date: string; venueId: string | null }[] = []
  for (const a of rows.attendance ?? []) {
    const s = weekend.get(a.session_id), f = family.get(a.child_id)
    if (!a.present || !s || !f || seen.has(`${f}|${s.id}`)) continue
    seen.add(`${f}|${s.id}`)
    out.push({ familyId: f, date: s.session_date, venueId: s.venue_id })
  }
  return out
}

export function buildPeople(rows: LiveRows): ImpactPeople {
  const kids = rows.children ?? []
  const child = (k: typeof kids[number]): ImpactChild => ({
    id: k.id, name: k.name, age: ageOf(k.date_of_birth), yearGroup: k.year_group, school: rows.schools.find(s => s.id === k.school_id)?.name ?? null, schoolId: k.school_id,
    medical: k.medical_notes, photoConsent: k.photo_consent, feeStatus: k.fee_status, stickers: k.stickers,
  })
  const logins = new Set((rows.members ?? []).filter(m => m.role === 'parent' && m.accepted_at && !m.revoked_at && m.family_id).map(m => m.family_id!))
  const joinForm = joinPageFamilies(rows)
  const chase = weekendChase(rows)
  return {
    families: (rows.families ?? []).map(f => ({
      id: f.id, guardian: f.guardian_name, email: f.email, phone: f.phone, consentData: f.consent_data, consentPhoto: f.consent_photo,
      unsubscribed: !!f.unsubscribed_at, resubscribedAt: f.resubscribed_at ?? null,
      consent: { stoppedAt: f.unsubscribed_at ?? null, newsOffAt: f.marketing_unsubscribed_at ?? null, emailOptIn: f.opt_in_email === true, emailOptInAt: f.email_opt_in_at ?? null, emailOptInSource: f.email_opt_in_source ?? null, ownConsentAt: f.data_consent_self_at ?? null }, emailBounced: f.email_bounced_at ? { at: f.email_bounced_at, reason: f.email_bounce_reason ?? null } : null, children: kids.filter(k => k.family_id === f.id).map(child),
      hasLogin: logins.has(f.id),
      community: {
        source: f.source ?? null, venueId: f.community_venue_id ?? null, signedUpAt: f.signed_up_at ?? null, lapsedAt: f.lapsed_at ?? null,
        waitlistedAt: f.waitlisted_at ?? null, checkinCode: f.checkin_code ?? null, createdAt: f.created_at ?? null, weekendToo: !!f.weekend_too,
        importBatchId: f.import_batch_id ?? null, joinedViaForm: joinForm.has(f.id), erased: !!f.erased_at,
        notYetAttended: (chase.get(f.id) ?? []).map(c => c.name),
        hasSchoolChild: kids.some(k => k.family_id === f.id && !!k.school_id),
      },
    })),
    unlinkedChildren: kids.filter(k => !k.family_id).map(child),
    community: { visits: weekendVisits(rows), venues: (rows.venues ?? []).map(v => ({ id: v.id, name: v.name, day: v.session_day, time: v.session_time, address: v.address, town: v.town ?? null, postcode: v.postcode, capacity: v.capacity ?? null, status: v.status ?? 'running' })) },
  }
}
