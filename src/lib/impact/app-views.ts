// What each screen of the Lumio Impact iPhone app is sent. Built from the same loaders the
// web portal uses (member-actions, weekend-actions, thread-actions, community-actions,
// hq-load), with a client that reads AS the signed-in person, so RLS decides what comes
// back exactly as it does on the website. These only choose and shape fields: each
// screen gets what it shows and no more (no medical notes on HQ's people list, no
// amounts, no other org's rows).

import type { SupabaseClient } from '@supabase/supabase-js'
import { ageFrom, coachRows, loadCoachHome, loadParentConsents, loadParentHome, loadParentMessages, type ParentDetails } from './member-actions'
import { loadPacks } from './pack-actions'
import { familyWeek } from './family-week'
import { buildCohorts } from './live-context'
import { brandFor, moduleOn, privacyUrlOf } from './org'
import { emailTicked, optsBackIn } from './parent-view'
import { loadParentWeekend, loadVenueChoices, loadWeekendVenues } from './weekend-actions'
import { loadCoachThreadMessages, loadCoachThreads, inboxMessages, inboxThreads, type MessageRow, type ThreadRow } from './thread-actions'
import { loadHqData, loadErrorLine } from './hq-load'
import { outstandingRegisters } from './registers'
import { cleanVenueRow, nextSessionDates, recentSessionDates, sessionWhen } from './session-time'
import { venuePlace } from './venue-place'
import type { AppGate } from './app-access'

type Gate = Extract<AppGate, { ok: true }>
const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n

// ── Family ────────────────────────────────────────────────────────────────

/** This Week: the family, its children and this week's (or the next) session with its booklet week. */
export async function familyWeekView(db: SupabaseClient, g: Gate, today: string) {
  const home = await loadParentHome(db, g.familyId!)
  if (!home) return null
  const booklet = moduleOn(g.settings, 'packs') ? (await loadPacks(db, g.hqId)).booklet ?? null : null
  const week = familyWeek(home.children.map(c => c.sessions), booklet, today)
  return {
    guardian: home.guardian_name,
    children: home.children.map(c => ({ id: c.id, firstName: firstName(c.name), age: ageFrom(c.date_of_birth), yearGroup: c.year_group, school: c.school, stickers: c.stickers })),
    week: {
      sessionThisWeek: week.sessionThisWeek,
      week: week.week,
      next: week.next && { id: week.next.id, kind: week.next.kind, date: week.next.session_date, venue: week.next.venue },
      booklet: week.booklet && { title: week.booklet.title, focus: week.booklet.focus, homeTask: week.booklet.home_task, topTip: week.booklet.top_tip ?? null, video: week.booklet.video ?? null },
    },
  }
}

/** Sessions: the weekend venue, its next dates and the family's answers, the QR (when QR check-in is on), and the venue to pick if they have none. */
export async function familySessionsView(db: SupabaseClient, g: Gate, today: string, at: Date = new Date()) {
  const [fw, choices] = await Promise.all([loadParentWeekend(db, today, g.familyId!, at), loadVenueChoices(db)])
  const mine = choices.find(c => c.family_id === g.familyId)
  const qrOn = moduleOn(g.settings, 'qr_checkin')
  if (!fw) return { venue: null, waitlisted: false, upcoming: [], hereOpen: false, tapped: null, checkinCode: null, pickVenue: mine?.venues.length ? mine.venues.map(v => ({ id: v.id, name: v.name, status: v.status, place: venuePlace(v) })) : [] }
  const v = fw.w.venue ? cleanVenueRow(fw.w.venue) : null
  return {
    venue: v && { id: v.id, name: v.name, day: v.session_day, time: v.session_time, place: venuePlace({ ...v, town: fw.town }), status: fw.status },
    waitlisted: fw.w.waitlisted,
    upcoming: fw.upcoming.map(d => ({ date: d, when: sessionWhen(d, v?.session_time ?? null, fw.minutes), coming: fw.w.intents.find(i => i.session_date === d)?.coming ?? null })),
    hereOpen: fw.hereOpen,
    tapped: fw.tapped,
    checkinCode: qrOn ? fw.w.checkin_code : null,
    pickVenue: [],
  }
}

/** Messages: the org's emails and app messages and the family's own replies, newest first. */
export async function familyMessagesView(db: SupabaseClient, g: Gate, slug: string) {
  const { data, error } = await loadParentMessages(db, g.hqId, g.familyId!)
  if (error) throw new Error('Your messages couldn’t be loaded.')
  const org = brandFor(slug, g.settings).org
  return (data ?? []).map(x => ({ id: x.id as string, mine: x.direction === 'in', from: x.direction === 'in' ? 'You' : org, channel: x.channel as string, at: x.created_at as string, text: (x.body as string) || (x.subject as string) || '' }))
}

/** Family details and consents: what the web's Family tab shows and lets them change. */
export async function familyDetailsView(db: SupabaseClient, g: Gate) {
  const [home, consents] = await Promise.all([loadParentHome(db, g.familyId!), loadParentConsents(db)])
  if (!home) return null
  return {
    guardian: home.guardian_name, guardian2: home.guardian2_name,
    email: home.email, phone: home.phone, emergencyContact: home.emergency_contact,
    consentData: home.consent_data, consentPhoto: home.consent_photo,
    // Shown ticked only while they're subscribed, as on the web (parent-view.ts).
    optInEmail: emailTicked(home), optInSms: home.opt_in_sms, optInApp: home.opt_in_app,
    unsubscribed: !!home.unsubscribed_at,
    children: home.children.map(c => ({ id: c.id, name: c.name, yearGroup: c.year_group, school: c.school, photoConsent: c.photo_consent })),
    consentRecord: consents,
    /** The org's privacy policy. Until there is one, data consent can be withdrawn here but not newly given (as on the web). */
    privacyUrl: privacyUrlOf(g.settings),
  }
}

/**
 * The details a parent may change, checked. Null when something is the wrong type.
 * As on the web: with no privacy policy published, data consent can be withdrawn but not newly given.
 */
export function readParentDetails(b: Record<string, unknown>, home: { unsubscribed_at: string | null; opt_in_email: boolean | null; consent_data: boolean | null }, privacyUrl: string | null): ParentDetails | null {
  const str = (v: unknown, max: number) => v === null || v === undefined || v === '' ? null : typeof v === 'string' && v.trim().length <= max ? v.trim() : undefined
  const bool = (v: unknown) => typeof v === 'boolean' ? v : v === null || v === undefined ? null : undefined
  const email = str(b.email, 320), phone = str(b.phone, 40), emergency = str(b.emergencyContact, 200)
  const cd = bool(b.consentData), cp = bool(b.consentPhoto)
  const oe = bool(b.optInEmail), os = bool(b.optInSms), oa = bool(b.optInApp)
  if ([email, phone, emergency, cd, cp, oe, os, oa].some(v => v === undefined)) return null
  if (email && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email)) return null
  return {
    email: email ?? null, phone: phone ?? null, emergency_contact: emergency ?? null,
    consent_data: cd === true && !privacyUrl && home.consent_data !== true ? home.consent_data : cd ?? null, consent_photo: cp ?? null,
    opt_in_email: oe === true, opt_in_sms: os === true, opt_in_app: oa === true,
    resubscribe: optsBackIn(home, oe ?? null),
  }
}

// ── Coach ─────────────────────────────────────────────────────────────────

/**
 * One child on a coach's school register in the app. Medical and SEND notes go to the
 * phone only for a session that is on today, where the coach needs them; on any other
 * day they are left off (null / false). The photo flag always goes: it is not health data.
 */
export function registerChild(
  ch: { id: string; name: string },
  k: { year_group: string | null; medical_notes: string | null; send: boolean | null; consent_photo: boolean | null } | undefined,
  present: boolean,
  today: boolean,
) {
  return {
    id: ch.id, name: ch.name, yearGroup: k?.year_group ?? null, present,
    medical: today ? k?.medical_notes ?? null : null,
    send: today ? !!k?.send : false,
    noPhotos: k ? !k.consent_photo : false,
  }
}

/** Today: each of the coach's school cohorts with the session to register and its roster; today's sessions first. Health notes only for today's session (registerChild). */
export async function coachTodayView(db: SupabaseClient, g: Gate, today: string) {
  const home = await loadCoachHome(db, g.hqId)
  const cohorts = buildCohorts(coachRows(home), today)
  const kid = new Map(home.children.map(c => [c.id, c]))
  const out = cohorts.map(c => {
    const session = c.sessions.find(s => s.id === c.sessionId) ?? null
    const present = new Set(c.sessionId ? c.presentBySession[c.sessionId] ?? [] : [])
    const isToday = !!session && session.date === today
    return {
      id: c.id, label: c.label, mine: c.leadStaffId === g.staffId,
      session: session && { id: session.id, date: session.date, week: session.week, today: session.date === today },
      sessions: c.sessions.map(s => ({ id: s.id, date: s.date, week: s.week, marked: (c.presentBySession[s.id] ?? []).length })),
      presentBySession: c.presentBySession,
      children: c.children.map(ch => registerChild(ch, kid.get(ch.id), present.has(ch.id), isToday)),
    }
  })
  out.sort((a, b) => Number(!!b.session?.today) - Number(!!a.session?.today) || Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label))
  return { today, cohorts: out, certificates: home.me ?? null }
}

const addDay = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }

/** Weekend: the venues the coach runs, with today's register, the last 7 days' and the next dates (as LiveWeekendSessions lists them). */
export async function coachWeekendView(db: SupabaseClient, g: Gate, today: string) {
  const got = await loadWeekendVenues(db, g.hqId, true)
  if ('error' in got) throw new Error(got.error)
  return {
    today,
    venues: got.venues.map(v => {
      const skip = new Set([...got.off].filter(k => k.startsWith(`${v.id}|`)).map(k => k.split('|')[1]))
      const running = v.status === 'running'
      return {
        id: v.id, name: v.name, day: v.session_day, time: v.session_time, minutes: v.session_minutes, status: v.status, place: venuePlace(v),
        recent: running ? recentSessionDates(v.session_day, today, 7, skip) : [],
        next: running ? nextSessionDates(v.session_day, addDay(today), 3, skip) : [],
      }
    }),
  }
}

/** Messages: the family conversations HQ has assigned to this coach. Read-only: HQ replies from its Inbox. */
export async function coachMessagesView(db: SupabaseClient, g: Gate) {
  const [threads, home] = await Promise.all([loadCoachThreads(db, g.hqId, g.staffId!), loadCoachHome(db, g.hqId)])
  const messages = await loadCoachThreadMessages(db, g.hqId, threads.map(t => t.thread_key))
  const family = new Map(home.families.map(f => [f.id, f.guardian_name]))
  return threads.map(t => ({
    threadKey: t.thread_key, family: (t.family_id && family.get(t.family_id)) || 'A family', done: !!t.closed_at,
    messages: messages.filter(m => m.thread_key === t.thread_key).map(m => ({ id: m.id, fromFamily: m.direction === 'in', channel: m.channel, at: m.created_at, text: m.body })),
  }))
}

// ── HQ ────────────────────────────────────────────────────────────────────

/** Overview tiles and the outstanding registers, from the same load the web Overview uses. */
export async function hqOverviewView(db: SupabaseClient, g: Gate, today: string) {
  const load = await loadHqData(db, g.hqId, today, undefined, g.settings.termDates, g.settings.safeguardingYears)
  const s = load.data.HQ_STATS
  const registers = outstandingRegisters(load.rows, today)
  return {
    tiles: {
      childrenThisTerm: s.childrenThisTerm ?? 0, schoolsActive: s.schoolsActive ?? 0, schoolsPipeline: s.schoolsPipeline ?? 0, schoolsComplete: s.schoolsComplete ?? 0,
      weekendVisitsThisTerm: s.weekendVisitsThisTerm ?? 0, registersOutstanding: registers.length, certificatesDue: s.dbsExpiring ?? 0,
    },
    registers: registers.map(r => ({ id: r.id, school: r.school, date: r.date, dateLabel: r.dateLabel, coach: r.coach })),
    loadError: loadErrorLine(load.errors),
  }
}

/** People look-up: families (with their children's first names) and coaches, contact details only. Erased families are never listed. */
export async function hqPeopleView(db: SupabaseClient, g: Gate, today: string) {
  const load = await loadHqData(db, g.hqId, today, undefined, g.settings.termDates, g.settings.safeguardingYears)
  const kids = load.rows.children ?? []
  const families = (load.rows.families ?? []).filter(f => !f.erased_at).map(f => ({
    id: f.id, name: f.guardian_name, email: f.email, phone: f.phone,
    children: kids.filter(k => k.family_id === f.id).map(k => k.name),
  }))
  const coaches = (load.rows.staff ?? []).map(s => ({ id: s.id, name: s.name, role: s.role, email: s.email, phone: s.phone }))
  return { families, coaches }
}

export interface InboxThread { threadKey: string; familyId: string | null; family: string; lastAt: string; lastText: string; lastFromFamily: boolean; unread: number; assignedStaffId: string | null; done: boolean }

/** One line per conversation, newest first, from the messages and threads the web Inbox reads. */
export function inboxThreadList(messages: MessageRow[], threads: ThreadRow[], familyName: (id: string | null) => string): InboxThread[] {
  const byKey = new Map<string, MessageRow[]>()
  for (const m of messages) byKey.set(m.thread_key, [...(byKey.get(m.thread_key) ?? []), m])
  const meta = new Map(threads.map(t => [t.thread_key, t]))
  return [...byKey.entries()].map(([key, ms]) => {
    const last = ms.reduce((a, b) => (b.created_at > a.created_at ? b : a))
    const t = meta.get(key)
    const familyId = t?.family_id ?? last.family_id
    return {
      threadKey: key, familyId, family: familyName(familyId), lastAt: last.created_at, lastText: last.body || last.subject || '', lastFromFamily: last.direction === 'in',
      unread: ms.filter(m => m.direction === 'in' && !m.read_at).length, assignedStaffId: t?.assigned_staff_id ?? null, done: !!t?.closed_at,
    }
  }).sort((a, b) => b.lastAt.localeCompare(a.lastAt))
}

/** Inbox: every conversation (or one, with its messages oldest first). Family names come from the org's own families. */
export async function hqInboxView(db: SupabaseClient, g: Gate, threadKey?: string) {
  const [m, t] = await Promise.all([inboxMessages(db, g.hqId), inboxThreads(db, g.hqId)])
  if (m.error || t.error) throw new Error('Your messages couldn’t be loaded.')
  // Only the families in these conversations, a few at a time (an org can have thousands).
  const ids = [...new Set([...((m.data ?? []) as MessageRow[]).map(x => x.family_id), ...((t.data ?? []) as ThreadRow[]).map(x => x.family_id)].filter((x): x is string => !!x))]
  const names = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await db.from('tp_families').select('id, guardian_name').eq('hq_id', g.hqId).in('id', ids.slice(i, i + 150))
    for (const x of (data ?? []) as { id: string; guardian_name: string }[]) names.set(x.id, x.guardian_name)
  }
  const familyName = (id: string | null) => (id && names.get(id)) || 'Unknown sender'
  const messages = (m.data ?? []) as MessageRow[]
  if (!threadKey) return { threads: inboxThreadList(messages, (t.data ?? []) as ThreadRow[], familyName) }
  const ms = messages.filter(x => x.thread_key === threadKey).reverse()
  const familyId = ((t.data ?? []) as ThreadRow[]).find(x => x.thread_key === threadKey)?.family_id ?? ms[0]?.family_id ?? null
  return {
    thread: { threadKey, familyId, family: familyName(familyId) },
    messages: ms.map(x => ({ id: x.id, fromFamily: x.direction === 'in', channel: x.channel, at: x.created_at, subject: x.subject, text: x.body, status: x.status, read: !!x.read_at })),
  }
}
