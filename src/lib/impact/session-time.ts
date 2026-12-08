// A venue's session day and time, read the same way everywhere.
//
// Imports and hand-typed records put the day in either field, or both: "Saturday" +
// "10:00", "Saturday 10:00" + "Saturday 10:00", "" + "Sat 10am-11am". cleanDayTime gives
// back one day and one time, so nothing prints "Saturday 11:00 Saturday 11:00".
//
// sessionWindow reads the start and end the way the database does
// (impact_session_window, migration 245): "10am-11am", "1.30pm-2.30pm", "1-2pm", "11:00"
// (+ the venue's length, else an hour).

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export type Day = typeof DAYS[number]

const DAY_RE = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun)s?\b\.?/i
const dayFromWord = (w: string): Day | null => DAYS.find(d => d.slice(0, 3).toLowerCase() === w.slice(0, 3).toLowerCase()) ?? null

/** "Saturday", "sat", "Saturdays" → "Saturday"; anything else → null. */
export function readDay(v: unknown): Day | null {
  const m = DAY_RE.exec(String(v ?? ''))
  return m ? dayFromWord(m[1]) : null
}

/** One day and one time from the two fields, however they were filled in. */
export function cleanDayTime(day: string | null | undefined, time: string | null | undefined): { day: string; time: string } {
  // Take every day word out ("Saturday 10:00", "Sat 10am"), and tidy what's left.
  const strip = (v: string | null | undefined) => (v ?? '').replace(new RegExp(DAY_RE.source, 'gi'), ' ').replace(/^[\s,·:-]+|[\s,·-]+$/g, '').replace(/\s{2,}/g, ' ').trim()
  const fromDay = readDay(day) ? strip(day) : ''
  const d = readDay(day) ?? readDay(time) ?? (day ?? '').trim()
  // No time of its own: one typed into the day field ("Sunday 10:30").
  return { day: d, time: strip(time) || fromDay }
}

/** "Saturday 10:00", "Saturday", "10:00" or "" — never the day twice. */
export function formatDayTime(day: string | null | undefined, time: string | null | undefined, sep = ' '): string {
  const c = cleanDayTime(day, time)
  return [c.day, c.time].filter(Boolean).join(sep)
}

type Hm = { h: number; m: number }
const TIME_RE = /(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/gi

/** Start and end as minutes after midnight, or null when no time can be read. */
export function sessionWindow(time: string | null | undefined, minutes?: number | null): { start: number; end: number } | null {
  const found: (Hm & { ap: string })[] = []
  for (const m of String(time ?? '').toLowerCase().matchAll(TIME_RE)) {
    if (found.length === 2) break
    const h = Number(m[1]), mm = Number(m[2] ?? 0)
    if (h > 23 || mm > 59) continue
    found.push({ h, m: mm, ap: m[3] ?? '' })
  }
  if (!found.length) return null
  if (found.length === 2 && !found[0].ap && found[1].ap) found[0].ap = found[1].ap   // "1-2pm"
  const toMin = ({ h, m, ap }: Hm & { ap: string }) => ((ap === 'pm' && h < 12 ? h + 12 : ap === 'am' && h === 12 ? 0 : h) * 60) + m
  const start = toMin(found[0])
  let end = found.length === 2 ? toMin(found[1]) : NaN
  if (!(end > start)) end = start + (minutes && minutes > 0 ? minutes : 60)
  return { start, end }
}

/** "10:30" */
export const hhmm = (mins: number) => `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`

/** "10:00–11:00" from "10:00-11:00", "10am-11am", "Sat 10am" (+ the venue's length, else an hour); "" when no time can be read. */
export function sessionTimeRange(time: string | null | undefined, minutes?: number | null): string {
  const w = sessionWindow(cleanDayTime(null, time).time, minutes)
  return w ? `${hhmm(w.start)}–${hhmm(w.end)}` : ''
}

/** "Sat 12 Dec, 10:00–11:00" for one session date; just "Sat 12 Dec" when the venue has no readable time. */
export function sessionWhen(isoDate: string, time: string | null | undefined, minutes?: number | null): string {
  const d = new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(/,/g, '')
  return [d, sessionTimeRange(time, minutes)].filter(Boolean).join(', ')
}

/** Is a time something a session can be read from? (The venue form refuses one that isn't.) */
export const timeReadable = (time: string) => !!sessionWindow(cleanDayTime(null, time).time)

/** The date's weekday matches the venue's day. */
export function onDay(day: string | null | undefined, isoDate: string): boolean {
  const d = readDay(day)
  if (!d) return false
  const wd = new Date(`${isoDate}T12:00:00Z`).getUTCDay()   // 0 = Sunday
  return DAYS[(wd + 6) % 7] === d
}

/** The next `count` dates (YYYY-MM-DD, from `fromIso` inclusive) on the venue's day, skipping "no session" dates. */
export function nextSessionDates(day: string | null | undefined, fromIso: string, count: number, skip: ReadonlySet<string> = new Set()): string[] {
  const d = readDay(day)
  if (!d) return []
  const out: string[] = []
  const t = new Date(`${fromIso}T12:00:00Z`)
  for (let i = 0; i < 400 && out.length < count; i++) {
    const iso = t.toISOString().slice(0, 10)
    if (onDay(d, iso) && !skip.has(iso)) out.push(iso)
    t.setUTCDate(t.getUTCDate() + 1)
  }
  return out
}

/** Minutes after midnight, UK time, for a moment. */
export function ukMinutes(at: Date = new Date()): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(at)
  return Number(p.find(x => x.type === 'hour')?.value ?? 0) % 24 * 60 + Number(p.find(x => x.type === 'minute')?.value ?? 0)
}
/** Today's date, UK time. */
export const ukToday = (at: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(at)

/** "We're here" is open from 30 minutes before the start until the end (as impact_weekend_here). */
export function hereOpen(time: string | null | undefined, minutes: number | null | undefined, at: Date = new Date()): boolean {
  const w = sessionWindow(cleanDayTime(null, time).time, minutes)
  if (!w) return false
  const now = ukMinutes(at)
  return now >= w.start - 30 && now <= w.end
}

/** A venue row with its day and time tidied (applied where venues are loaded). */
export function cleanVenueRow<T extends { session_day?: string | null; session_time?: string | null }>(v: T): T {
  if (!v) return v
  const c = cleanDayTime(v.session_day, v.session_time)
  return { ...v, session_day: c.day || null, session_time: c.time || null }
}

/** The venue's session dates from `daysBack` days ago up to today (newest first), skipping "no session" dates. */
export function recentSessionDates(day: string | null | undefined, todayIso: string, daysBack: number, skip: ReadonlySet<string> = new Set()): string[] {
  const from = new Date(`${todayIso}T12:00:00Z`); from.setUTCDate(from.getUTCDate() - daysBack)
  return nextSessionDates(day, from.toISOString().slice(0, 10), 60, skip).filter(d => d <= todayIso).reverse()
}
