// Weekend sessions, as a parent and as a coach or HQ reads and marks them. Each takes a
// Supabase client that reads AS the signed-in person, so the database decides what they
// may see (migrations 237, 245, 246, 248); nothing here widens it. The web portal
// (ParentWeekend.tsx, WeekendRegister.tsx) and the iPhone app's routes share these.

import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanDayTime, cleanVenueRow, hereOpen, nextSessionDates, onDay, sessionWindow, ukMinutes } from './session-time'
import type { VenuePlaceParts } from './venue-place'

// ── A parent's weekend ────────────────────────────────────────────────────

export type ParentWeekendRow = {
  family_id: string; checkin_code: string; waitlisted: boolean
  venue: { id: string; name: string; address: string | null; postcode: string | null; session_day: string | null; session_time: string | null } | null
  intents: { session_date: string; coming: boolean }[]
}

export interface ParentWeekendState {
  w: ParentWeekendRow
  /** The venue's status (running / coming_soon / paused) and session length. */
  status: string; minutes: number | null
  /** The venue's town (from impact_weekend_venues; impact_parent_weekend doesn't return it). */
  town: string | null
  /** Upcoming session dates (today included while it hasn't ended), "no session" dates skipped. None unless running. */
  upcoming: string[]
  /** Today is a session day and "We're here" is open (30 minutes before until the end). */
  hereOpen: boolean
  /** Already said "We're here" today: when, and for which children. */
  tapped: { at: string; child_ids: string[] } | null
}

/**
 * The family's weekend venue, its next dates and "We're here" (245: parents read their own
 * venue and its dates). With no familyId, the first family with a venue or a waiting-list
 * place, as the web portal shows it; the app names the family of the org it is in.
 */
export async function loadParentWeekend(db: SupabaseClient, today: string, familyId?: string, at: Date = new Date()): Promise<ParentWeekendState | null> {
  const { data } = await db.rpc('impact_parent_weekend')
  const w = ((data as ParentWeekendRow[] | null) ?? []).find(x => (!familyId || x.family_id === familyId) && (x.venue || x.waitlisted)) ?? null
  if (!w) return null
  if (!w.venue || w.waitlisted) return { w, status: 'running', minutes: null, town: null, upcoming: [], hereOpen: false, tapped: null }
  // The venue's status, length and "no session" dates (246: no HQ notes), and today's tap.
  const [{ data: vs }, { data: t }] = await Promise.all([
    db.rpc('impact_weekend_venues'),
    db.from('tp_weekend_arrivals').select('at, child_ids').eq('venue_id', w.venue.id).eq('session_date', today).maybeSingle(),
  ])
  const v = ((vs ?? []) as { id: string; as: string; status: string; session_minutes: number | null; town?: string | null; no_session: string[] }[]).find(x => x.id === w.venue!.id && x.as === 'parent')
  const status = v?.status ?? 'running', minutes = v?.session_minutes ?? null
  const venue = cleanVenueRow(w.venue)
  const skip = new Set(v?.no_session ?? [])
  const running = status === 'running'
  const todayOn = running && onDay(venue.session_day, today) && !skip.has(today)
  const win = sessionWindow(venue.session_time, minutes)
  const endedToday = todayOn && !!win && ukMinutes(at) > win.end
  const upcoming = running ? nextSessionDates(venue.session_day, today, 6, skip).filter(d => !(d === today && endedToday)) : []
  const row = t as { at: string; child_ids: string[] | null } | null
  return { w, status, minutes, town: v?.town ?? null, upcoming, hereOpen: todayOn && hereOpen(venue.session_time, minutes, at), tapped: row ? { at: row.at, child_ids: row.child_ids ?? [] } : null }
}

/** "We're coming" / "Not this week" for one session date. */
export const setParentIntent = (db: SupabaseClient, familyId: string, date: string, coming: boolean) =>
  db.rpc('impact_parent_set_intent', { p_family: familyId, p_date: date, p_coming: coming })

/** "We're here": which children are at today's session. It marks nobody present: the coach confirms. */
export const sayWereHere = (db: SupabaseClient, venueId: string, childIds: string[]) =>
  db.rpc('impact_weekend_here', { p_venue: venueId, p_children: childIds })

export type VenueChoice = { family_id: string; hq_id: string; venues: { id: string; name: string; session_day: string | null; session_time: string | null; session_minutes: number | null; status: string; address: string | null; town: string | null; postcode: string | null }[] }

/** Families who said "weekends too" and have no venue yet, with their org's venues to pick from (248). An error reads as none. */
export async function loadVenueChoices(db: SupabaseClient): Promise<VenueChoice[]> {
  const { data, error } = await db.rpc('impact_parent_venue_choices')
  return error ? [] : ((data as VenueChoice[] | null) ?? [])
}

/** "Pick your weekend venue": once; after that, the org changes it. */
export const pickParentVenue = (db: SupabaseClient, venueId: string) =>
  db.rpc('impact_parent_pick_venue', { p_venue: venueId })

// ── The weekend register (coach for their venues, HQ for all) ─────────────

export interface RegChild { id: string; name: string; year_group: string | null; medical_notes: string | null; send: boolean | null; photo_consent: boolean; present: boolean | null; says_here: boolean }
export interface RegFamily { id: string; guardian_name: string; phone: string | null; emergency_contact: string | null; here_at: string | null; children: RegChild[] }
export interface SpareChild { id: string; name: string; year_group: string | null; present: boolean | null }
export interface SpareFamily { id: string; guardian_name: string; children: SpareChild[] }
export interface WeekendRegisterData { session_id: string; date: string; editable: boolean; ends: string | null; venue: { id: string; name: string; day: string | null; time: string | null }; families: RegFamily[]; unplaced?: SpareFamily[] }
export interface ChildDetails { id: string; medical_notes: string | null; send: boolean | null; photo_consent: boolean; emergency_contact: string | null }
export interface WalkInResult { matched: boolean; children?: { id: string; first_name: string }[]; pending?: number; children_added?: number }

/** One venue's register for one date (made on first open). */
export const loadWeekendRegister = (db: SupabaseClient, venueId: string, date: string) =>
  db.rpc('impact_weekend_register', { p_venue: venueId, p_date: date })

/** One tap: present or absent. Logged with who and when. */
export const weekendMark = (db: SupabaseClient, sessionId: string, childId: string, present: boolean) =>
  db.rpc('impact_weekend_mark', { p_session: sessionId, p_child: childId, p_present: present })

/** A child's medical notes, photo flag and emergency contact, opened from the register (logged). */
export const registerChildDetails = (db: SupabaseClient, sessionId: string, childId: string) =>
  db.rpc('impact_register_child', { p_session: sessionId, p_child: childId })

/** A family not on the list, added at the session. */
export const weekendWalkIn = (db: SupabaseClient, sessionId: string, guardian: string, email: string, children: string[]) =>
  db.rpc('impact_weekend_walk_in', { p_session: sessionId, p_guardian: guardian, p_email: email, p_children: children.map(k => k.trim()).filter(Boolean) })

/** Where a venue is, for the register's header: HQ reads tp_venues; a coach gets their own venues' address from impact_weekend_venues. */
export async function loadVenuePlace(db: SupabaseClient, venueId: string): Promise<VenuePlaceParts | null> {
  const { data } = await db.from('tp_venues').select('address, town, postcode').eq('id', venueId).maybeSingle()
  let row = data as VenuePlaceParts | null
  if (!row) {
    const { data: vs } = await db.rpc('impact_weekend_venues')
    row = ((vs ?? []) as (VenuePlaceParts & { id: string })[]).find(v => v.id === venueId) ?? null
  }
  return row
}

export interface WeekendVenueRow { id: string; name: string; session_day: string | null; session_time: string | null; session_minutes: number | null; status: string; address: string | null; town?: string | null; postcode: string | null }
export interface WeekendVenues { venues: WeekendVenueRow[]; /** "venueId|date" for every "no session" date. */ off: Set<string> }

const cleanVenue = (v: { session_day: string | null; session_time: string | null }) => { const c = cleanDayTime(v.session_day, v.session_time); return { session_day: c.day || null, session_time: c.time || null } }

/**
 * The weekend venues someone runs registers for. A coach (asCoach) can't read venue rows
 * (they hold HQ's notes): their venues come from impact_weekend_venues (246). HQ reads them all.
 */
export async function loadWeekendVenues(db: SupabaseClient, hqId: string, asCoach: boolean): Promise<WeekendVenues | { error: string }> {
  if (asCoach) {
    const { data, error } = await db.rpc('impact_weekend_venues', { p_hq: hqId })
    if (error) return { error: 'Your venues couldn’t be loaded.' }
    const mine = ((data ?? []) as (WeekendVenueRow & { as: string; no_session: string[] })[]).filter(v => v.as === 'coach')
    return { venues: mine.map(r => ({ ...r, ...cleanVenue(r) })), off: new Set(mine.flatMap(v => v.no_session.map(d => `${v.id}|${d}`))) }
  }
  const [{ data: v, error }, { data: x }] = await Promise.all([
    db.from('tp_venues').select('id, name, session_day, session_time, session_minutes, status, address, town, postcode').eq('hq_id', hqId).order('name'),
    db.from('tp_venue_exceptions').select('venue_id, on_date').eq('hq_id', hqId),
  ])
  if (error) return { error: 'Your venues couldn’t be loaded.' }
  return { venues: ((v ?? []) as WeekendVenueRow[]).map(r => ({ ...r, ...cleanVenue(r) })), off: new Set(((x ?? []) as { venue_id: string; on_date: string }[]).map(e => `${e.venue_id}|${e.on_date}`)) }
}
