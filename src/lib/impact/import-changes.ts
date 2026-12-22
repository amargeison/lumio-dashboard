// ─── LUMIO IMPACT — WHAT CHANGED SINCE THE REVIEW ────────────────────────────
// "What will happen" is worked out against the org's rows as they were. If the import
// then finds a different answer, HQ is told what changed ("2 schools were added at 12:41
// by Harry"), not just that something did. Pure.
//
// The review hands back what it saw: when, and how many rows each table had. Against the
// rows now, that gives what was added, edited and removed. Who is known for rows an import
// made (it records who ran it); a row added by hand doesn't record one, so no name is given.

import type { Existing } from './import-plan'
import { words } from './import-run'

export type Seen = { at: string; rows: Record<string, number> }
type R = { created_at?: unknown; updated_at?: unknown; import_batch_id?: unknown }

const TABLES: [string, keyof Existing][] = [
  ['tp_schools', 'schools'], ['tp_programmes', 'programmes'], ['tp_venues', 'venues'], ['tp_staff', 'staff'], ['tp_families', 'families'],
  ['tp_volunteers', 'volunteers'], ['tp_children', 'children'], ['tp_fundraising_events', 'events'], ['tp_donations', 'donations'],
  ['tp_sessions', 'sessions'], ['tp_attendance', 'attendance'],
]
const rowsOf = (ex: Existing, k: keyof Existing) => ex[k] as unknown as R[]

export const seenNow = (ex: Existing, at: string): Seen => ({ at, rows: Object.fromEntries(TABLES.map(([t, k]) => [t, rowsOf(ex, k).length])) })

/** Sent back by the browser, so checked: null when it isn't one. */
export function readSeen(v: unknown): Seen | null {
  const s = v as Seen | null
  if (!s || typeof s !== 'object' || typeof s.at !== 'string' || isNaN(Date.parse(s.at)) || !s.rows || typeof s.rows !== 'object') return null
  return { at: s.at, rows: Object.fromEntries(TABLES.map(([t]) => [t, s.rows[t]]).filter(([, n]) => Number.isInteger(n) && (n as number) >= 0)) }
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
const later = (v: unknown, than: number) => typeof v === 'string' && Date.parse(v) > than

/** The imports whose rows arrived since, so the caller can look up who ran them. */
export const importsSince = (ex: Existing, seen: Seen): string[] => [...new Set(TABLES.flatMap(([, k]) => rowsOf(ex, k))
  .filter(r => r.import_batch_id && later(r.created_at, Date.parse(seen.at))).map(r => String(r.import_batch_id)))]

/** One plain line per change, or none when no record changed. by: import id → who ran it. */
export function changesSince(ex: Existing, seen: Seen, by: Record<string, string> = {}): string[] {
  const since = Date.parse(seen.at), out: string[] = []
  for (const [t, k] of TABLES) {
    const rows = rowsOf(ex, k)
    const added = rows.filter(r => later(r.created_at, since))
    const who = new Map<string, R[]>()
    for (const r of added) { const w = by[String(r.import_batch_id ?? '')] ?? ''; who.set(w, [...(who.get(w) ?? []), r]) }
    for (const [name, rs] of who) out.push(`${words(t, rs.length)} ${rs.length === 1 ? 'was' : 'were'} added ${when(rs.map(r => r.created_at))}${name ? ` by ${name}` : ''}`)
    const edited = rows.filter(r => !later(r.created_at, since) && later(r.updated_at, since))
    if (edited.length) out.push(`${words(t, edited.length)} ${edited.length === 1 ? 'was' : 'were'} edited ${when(edited.map(r => r.updated_at))}`)
    // Tables read without a created date (register entries) can only be counted.
    const dated = t !== 'tp_attendance'
    const gone = seen.rows[t] === undefined ? 0 : seen.rows[t] + (dated ? added.length : 0) - rows.length
    if (gone > 0) out.push(`${words(t, gone)} ${gone === 1 ? 'was' : 'were'} removed`)
    else if (gone < 0 && !dated) out.push(`${words(t, -gone)} ${gone === -1 ? 'was' : 'were'} added`)
  }
  return out
}
function when(times: unknown[]): string {
  const ms = times.map(t => Date.parse(String(t))).sort((a, b) => a - b)
  const first = clock(ms[0]), last = clock(ms[ms.length - 1])
  return first === last ? `at ${first}` : `between ${first} and ${last}`
}

/** Someone's name for the message: their own, or from their email ("harry.smith@…" → "Harry Smith"). */
export function whoName(user: { email?: string | null; user_metadata?: Record<string, unknown> } | null | undefined): string {
  const own = user?.user_metadata?.full_name ?? user?.user_metadata?.name
  if (typeof own === 'string' && own.trim()) return own.trim().slice(0, 80)
  const parts = String(user?.email ?? '').split('@')[0].split(/[._-]+/).filter(Boolean)
  if (!parts.length || parts.some(p => !/^[a-z]{2,}$/i.test(p)) || /^(info|hello|hq|admin|office|contact|team|mail)$/i.test(parts[0])) return 'someone in your organisation'
  return parts.map(p => p[0].toUpperCase() + p.slice(1).toLowerCase()).join(' ')
}
