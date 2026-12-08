// ─── LUMIO IMPACT — IMPORT: CLOSE MATCHES ────────────────────────────────────
// How alike two names are, for the import's "did you mean…?" decisions. Pure.
//
// An exact name (case, accents and punctuation aside) is the same record. Anything
// less is only ever a suggestion: the plan puts the row in "needs review" with the
// closest records offered, best first, and HQ chooses (import-plan, decisions).
//
//   venues    "Wendreda Park" ≈ "Wendreda Park Courts": the words that only say what
//             kind of place it is (courts, rec, ground…) are set aside; the same day,
//             time or postcode makes a candidate stronger
//   schools   "Fernhollow" ≈ "Fernhollow Primary School" (primary, school, academy… set aside)
//   children  "Zara Rahmen" ≈ "Zara Rahman": spelling distance on the whole name

import { foldText } from '@/lib/import-engine/records'

const VENUE_WORDS = new Set(['the', 'courts', 'court', 'tennis', 'centre', 'center', 'rec', 'recreation', 'ground', 'grounds', 'pitch', 'pitches', 'club', 'sports', 'sport', 'leisure', 'field', 'fields', 'playing', 'site', 'venue', 'hall'])
const SCHOOL_WORDS = new Set(['the', 'primary', 'school', 'academy', 'junior', 'juniors', 'infant', 'infants', 'first', 'community', 'c', 'of', 'e', 'ce', 'cofe', 'church', 'england', 'rc', 'catholic', 'federation', 'trust'])

const words = (s: unknown) => foldText(s).split(/[^a-z0-9]+/).filter(Boolean)
const core = (s: unknown, generic: Set<string>) => { const w = words(s); const c = w.filter(x => !generic.has(x)); return c.length ? c : w }

/** Levenshtein distance (small strings only). */
export function distance(a: string, b: string): number {
  if (a === b) return 0
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}
const likeness = (a: string, b: string) => (a || b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 0)

/** 0–1: how alike two place names are once the generic words are set aside. */
export function placeLikeness(a: unknown, b: unknown, generic: Set<string>): number {
  const ca = core(a, generic), cb = core(b, generic)
  if (!ca.length || !cb.length) return 0
  const A = new Set(ca), B = new Set(cb)
  const shared = [...A].filter(x => B.has(x)).length
  const jaccard = shared / new Set([...A, ...B]).size
  const contained = shared === Math.min(A.size, B.size) ? 0.9 : 0
  return Math.max(jaccard, contained, likeness(ca.join(' '), cb.join(' ')))
}

export type Candidate<R> = { row: R; score: number; why: string[] }
const norm = (v: unknown) => String(v ?? '').toUpperCase().replace(/\s+/g, '')

/** Existing venues like this one, best first. Same day / time / postcode add weight. */
export function venueCandidates<R extends Record<string, unknown>>(name: unknown, rows: R[], extra: { day?: unknown; time?: unknown; postcode?: unknown } = {}): Candidate<R>[] {
  return rows.map(row => {
    const why: string[] = []
    let score = placeLikeness(name, row.name, VENUE_WORDS)
    if (extra.postcode && norm(extra.postcode) === norm(row.postcode)) { score += 0.3; why.push('same postcode') }
    if (extra.day && foldText(extra.day) === foldText(row.session_day)) { score += 0.1; why.push(`same day (${row.session_day})`) }
    if (extra.time && String(extra.time).slice(0, 5) === String(row.session_time ?? '').slice(0, 5)) { score += 0.1; why.push(`same time (${String(row.session_time).slice(0, 5)})`) }
    return { row, score, why }
  }).filter(c => c.score >= 0.6).sort((a, b) => b.score - a.score)
}

/** Existing schools like this one, best first. The same postcode adds weight. */
export function schoolCandidates<R extends Record<string, unknown>>(name: unknown, rows: R[], postcode?: unknown): Candidate<R>[] {
  return rows.map(row => {
    const why: string[] = []
    let score = placeLikeness(name, row.name, SCHOOL_WORDS)
    if (postcode && norm(postcode) === norm(row.postcode)) { score += 0.3; why.push('same postcode') }
    return { row, score, why }
  }).filter(c => c.score >= 0.6).sort((a, b) => b.score - a.score)
}

/** Children whose name is a likely misspelling of this one ("Zara Rahmen" → Zara Rahman), best first. */
export function childCandidates<R extends Record<string, unknown>>(name: unknown, rows: R[]): Candidate<R>[] {
  const n = words(name)
  if (!n.length) return []
  return rows.map(row => {
    const r = words(row.name)
    const whole = likeness(n.join(' '), r.join(' '))
    // The first name or the surname has to agree closely: "Zara Rahmen" is Zara Rahman, "Sara Patel" isn't.
    const first = likeness(n[0], r[0] ?? ''), last = likeness(n[n.length - 1], r[r.length - 1] ?? '')
    const score = Math.max(first, last) >= 0.8 ? whole : 0
    return { row, score, why: [] as string[] }
  }).filter(c => c.score >= 0.75 && c.score < 1).sort((a, b) => b.score - a.score)
}

/** "03/11", "3.11", "3 Nov" (no year) → "11-03"; null when it isn't one. */
export function readDayMonth(v: unknown): string | null {
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})$/)
  const pad = (x: number) => String(x).padStart(2, '0')
  const ok = (d: number, mo: number) => (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${pad(mo)}-${pad(d)}` : null)
  if (m) return ok(+m[1], +m[2])
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,})\.?$/i)
  if (m) { const mo = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].slice(0, 3).toLowerCase()); if (mo >= 0) return ok(+m[1], mo + 1) }
  return null
}

/**
 * "11-03" with no year → a full date. Inside the programme's term when there is one
 * (a term never spans more than its start and end years); otherwise the latest such
 * date that isn't in the future.
 */
export function yearFor(dayMonth: string, term: { start?: unknown; end?: unknown } | null, today: string): string {
  const years = new Set<number>()
  for (const d of [term?.start, term?.end]) if (typeof d === 'string' && /^\d{4}-/.test(d)) years.add(+d.slice(0, 4))
  for (const y of [...years].sort()) {
    const full = `${y}-${dayMonth}`
    if ((!term?.start || full >= String(term.start)) && (!term?.end || full <= String(term.end))) return full
  }
  const y = +today.slice(0, 4)
  return `${y}-${dayMonth}` <= today ? `${y}-${dayMonth}` : `${y - 1}-${dayMonth}`
}
