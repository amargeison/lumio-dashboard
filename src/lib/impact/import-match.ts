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
// Being close is not enough to be pre-selected ("Kings Oak" is close to "Kingston"). A
// candidate is corroborated only by the same postcode or email, or the same name once
// the words that say what kind of place it is, and punctuation, are gone. An infant and a
// junior school of one name are two schools, whatever else agrees.
//   children  "Zara Rahmen" ≈ "Zara Rahman": spelling distance on the whole name

import { foldText } from '@/lib/import-engine/records'

const VENUE_WORDS = new Set(['the', 'courts', 'court', 'tennis', 'centre', 'center', 'rec', 'recreation', 'ground', 'grounds', 'pitch', 'pitches', 'club', 'sports', 'sport', 'leisure', 'field', 'fields', 'playing', 'site', 'venue', 'hall'])
const SCHOOL_WORDS = new Set(['the', 'primary', 'school', 'academy', 'junior', 'juniors', 'infant', 'infants', 'first', 'community', 'c', 'of', 'e', 'ce', 'cofe', 'church', 'england', 'rc', 'catholic', 'federation', 'trust', 'roman', 'st', 'saint'])
// Set aside when asking whether two names are the SAME (stricter than how alike they are:
// "Kingston Academy" and "Kingston Primary" are close, not the same).
const SAME_SCHOOL_WORDS = new Set(['the', 'primary', 'school', 'c', 'of', 'e', 'ce', 'cofe', 'church', 'england', 'rc', 'roman', 'catholic', 'infant', 'infants', 'junior', 'juniors'])

const words = (s: unknown) => foldText(s).split(/[^a-z0-9]+/).filter(Boolean)
// "King's Oak" and "Kings Oak" are the same words; so are "St." and "Saint".
const placeWords = (s: unknown) => words(foldText(s).replace(/'/g, '')).map(w => (w === 'saint' ? 'st' : w))
const core = (s: unknown, generic: Set<string>) => { const w = placeWords(s); const c = w.filter(x => !generic.has(x)); return c.length ? c : w }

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

/** The same name once the generic words and punctuation are set aside ("King's Oak" = "Kings Oak Primary School"). */
const sameCore = (a: unknown, b: unknown, generic: Set<string>) => { const x = core(a, generic).join(' '); return !!x && x === core(b, generic).join(' ') }
export const sameSchoolName = (a: unknown, b: unknown) => sameCore(a, b, SAME_SCHOOL_WORDS) && !otherStage(a, b)
export const sameVenueName = (a: unknown, b: unknown) => sameCore(a, b, VENUE_WORDS)
/** One says infant, the other junior: two schools, even on one site. */
function otherStage(a: unknown, b: unknown): boolean {
  const stage = (s: unknown) => { const w = placeWords(s); return `${w.some(x => /^infants?$/.test(x)) ? 'i' : ''}${w.some(x => /^juniors?$/.test(x)) ? 'j' : ''}` }
  const x = stage(a), y = stage(b)
  return (x === 'i' && y === 'j') || (x === 'j' && y === 'i')
}

/** corroborated: something other than a similar name says it's the same one, so it may be pre-selected. */
export type Candidate<R> = { row: R; score: number; why: string[]; corroborated: boolean }
const norm = (v: unknown) => String(v ?? '').toUpperCase().replace(/\s+/g, '')
const bestFirst = <R>(a: Candidate<R>, b: Candidate<R>) => Number(b.corroborated) - Number(a.corroborated) || b.score - a.score

/** Existing venues like this one, best first. Same day / time / postcode add weight. */
export function venueCandidates<R extends Record<string, unknown>>(name: unknown, rows: R[], extra: { day?: unknown; time?: unknown; postcode?: unknown } = {}): Candidate<R>[] {
  return rows.map(row => {
    const why: string[] = []
    let score = placeLikeness(name, row.name, VENUE_WORDS)
    const post = !!extra.postcode && norm(extra.postcode) === norm(row.postcode)
    if (post) { score += 0.3; why.push('same postcode') }
    if (extra.day && foldText(extra.day) === foldText(row.session_day)) { score += 0.1; why.push(`same day (${row.session_day})`) }
    if (extra.time && String(extra.time).slice(0, 5) === String(row.session_time ?? '').slice(0, 5)) { score += 0.1; why.push(`same time (${String(row.session_time).slice(0, 5)})`) }
    return { row, score, why, corroborated: post || sameVenueName(name, row.name) }
  }).filter(c => c.score >= 0.6).sort(bestFirst)
}

/** Existing schools like this one, best first. The same postcode or email adds weight. */
export function schoolCandidates<R extends Record<string, unknown>>(name: unknown, rows: R[], postcode?: unknown, email?: unknown): Candidate<R>[] {
  return rows.map(row => {
    const why: string[] = []
    let score = placeLikeness(name, row.name, SCHOOL_WORDS)
    const post = !!postcode && norm(postcode) === norm(row.postcode)
    const mail = !!email && norm(email) === norm(row.contact_email)
    if (post) { score += 0.3; why.push('same postcode') }
    if (mail) { score += 0.3; why.push('same email') }
    return { row, score, why, corroborated: !otherStage(name, row.name) && (post || mail || sameSchoolName(name, row.name)) }
  }).filter(c => c.score >= 0.6).sort(bestFirst)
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
    return { row, score, why: [] as string[], corroborated: false }
  }).filter(c => c.score >= 0.75 && c.score < 1).sort((a, b) => b.score - a.score)
}

// ── Headings that look like schools ─────────────────────────────────────────
// Boroughs, districts and towns a list of schools is often grouped by (London and Surrey, where
// Impact's organisations are). A row with nothing but one of these names is flagged; it's
// only skipped when the AI calls it a heading too (import-read, applyPlans).
const AREAS = new Set(('barking and dagenham,barnet,bexley,brent,bromley,camden,city of london,croydon,ealing,enfield,greenwich,hackney,hammersmith and fulham,haringey,harrow,havering,hillingdon,hounslow,' +
  'islington,kensington and chelsea,kingston,lambeth,lewisham,merton,newham,redbridge,richmond,southwark,sutton,tower hamlets,waltham forest,wandsworth,westminster,' +
  'surrey,elmbridge,epsom and ewell,guildford,mole valley,reigate and banstead,runnymede,spelthorne,surrey heath,tandridge,waverley,woking,' +
  'wallington,carshalton,cheam,worcester park,new malden,surbiton,chessington,tolworth,wimbledon,mitcham,morden,raynes park,twickenham,teddington,hampton,whitton,barnes,putney,tooting,balham,battersea,' +
  'clapham,streatham,brixton,epsom,ewell,esher,walton on thames,weybridge,leatherhead,dorking,reigate,redhill,banstead,staines,ashford,sunbury,feltham,camberley,farnham,godalming').split(','))
const areaOf = (v: unknown) => foldText(v).replace(/&/g, 'and').replace(/^(the )?(london |royal )*borough of /, '').replace(/ (london |royal )?borough( council)?$| council$| area$| schools$/, '').replace(/ upon thames$/, '').trim()
export const isAreaName = (v: unknown) => AREAS.has(areaOf(v))

const SCHOOL_DETAILS = ['address', 'postcode', 'head_name', 'pe_lead_name', 'safeguarding_lead', 'contact_email', 'contact_phone']
export const MAYBE_HEADING = 'Might be a heading, not a school: it has no address, postcode or contact — untick it if so'

/**
 * Schools from an AI read that might be headings: no address, postcode or contact, and
 * something else that points that way — the name is an area (or a borough used in this
 * file), or most of the file's other schools do have details. A file that is only a list
 * of names says nothing by leaving them out, so its schools aren't all flagged.
 */
export function maybeHeadings<R extends Record<string, unknown>>(schools: R[]): Set<R> {
  const bare = (r: R) => SCHOOL_DETAILS.every(f => !String(r[f] ?? '').trim())
  const boroughs = new Set(schools.map(r => areaOf(r.borough)).filter(Boolean))
  const detailed = schools.filter(r => !bare(r)).length
  return new Set(schools.filter(r => {
    if (!bare(r)) return false
    if (isAreaName(r.name) || boroughs.has(areaOf(r.name))) return true
    return detailed * 2 >= schools.length && !/\b(school|primary|infants?|juniors?|academy)\b/i.test(String(r.name ?? ''))
  }))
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
