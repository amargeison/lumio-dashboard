// The full weekly newsletter ("Weekly newsletter (full)"): what it holds, how this
// weekend's sessions are worked out, and the email it becomes. Pure, so the builder's
// preview, "Send me a test" and the real send render exactly the same thing.
//
// Order (an org's usual weekly email, tidied): hero photo, headline and intro, REGISTER
// NOW · highlights (one large photo and three small) · the sessions, once, grouped by
// area, each venue's name its link · review of the week · partner spotlight · why come ·
// closing and REGISTER NOW · coming soon (names only) · footer (social links, why they're
// getting it, postal address, unsubscribe). A family with a home venue also gets "Your
// session …" at the top. Everything is worked out for the moment the email goes out:
// sessions already started drop out, and from Sunday evening it's next weekend's email.
//
// Sessions, reviews and partners come from the org's own records when the email is
// built; the AI never writes them. Every word is real text: images are photos only,
// every one with alt text. Weekend community sessions run all year; only a dated
// exception ("No session this week") stops one. Term dates play no part here.

import { venuePlace } from './venue-place'

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const line = (v: unknown, max: number) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max)
const para = (v: unknown, max: number) => String(v ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, max)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuid = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : null)
export const httpsUrl = (v: unknown) => { const s = String(v ?? '').trim(); try { return new URL(s).protocol === 'https:' && s.length <= 500 ? s : null } catch { return null } }

// ─── What the HQ edits ──────────────────────────────────────────────────────
export interface WeeklyPhoto { media: string | null; photoRemoved?: boolean }
export interface WeeklyContent {
  hero: WeeklyPhoto | null
  heroHeadline: string
  intro: string
  /** Up to four: the first is shown large, the rest small. */
  highlights: WeeklyPhoto[]
  reviewId: string | null
  partnerId: string | null
  spotlightHeadline: string
  closing: string
  /** The AI's subject ideas, for the builder to offer. */
  subjects: string[]
}
export const WEEKLY_LIMITS = { heroHeadline: 90, intro: 1200, spotlightHeadline: 120, closing: 600, highlights: 4, subjects: 3, subject: 150 }

export const emptyWeekly = (): WeeklyContent => ({ hero: null, heroHeadline: '', intro: '', highlights: [], reviewId: null, partnerId: null, spotlightHeadline: '', closing: '', subjects: [] })

const photo = (v: unknown): WeeklyPhoto | null => {
  const o = (v ?? null) as Record<string, unknown> | null
  if (!o || typeof o !== 'object') return null
  const media = uuid(o.media)
  return media ? { media } : o.photoRemoved === true ? { media: null, photoRemoved: true } : null
}

/** Content as saved: trimmed, capped, ids only where they look like ids. Unknown fields go. */
export function cleanWeekly(raw: unknown): WeeklyContent {
  const r = (raw ?? {}) as Record<string, unknown>
  return {
    hero: photo(r.hero),
    heroHeadline: line(r.heroHeadline, WEEKLY_LIMITS.heroHeadline),
    intro: para(r.intro, WEEKLY_LIMITS.intro),
    highlights: (Array.isArray(r.highlights) ? r.highlights : []).map(photo).filter((p): p is WeeklyPhoto => !!p).slice(0, WEEKLY_LIMITS.highlights),
    reviewId: uuid(r.reviewId),
    partnerId: uuid(r.partnerId),
    spotlightHeadline: line(r.spotlightHeadline, WEEKLY_LIMITS.spotlightHeadline),
    closing: para(r.closing, WEEKLY_LIMITS.closing),
    subjects: (Array.isArray(r.subjects) ? r.subjects : []).map(s => line(s, WEEKLY_LIMITS.subject)).filter(Boolean).slice(0, WEEKLY_LIMITS.subjects),
  }
}

/** Every image the content uses (for the public copies made on send). */
export const weeklyMediaIds = (c: WeeklyContent) => [c.hero, ...c.highlights].map(p => p?.media).filter((m): m is string => !!m)

/**
 * Why this newsletter can't be sent (or test-sent) yet, or null. With the week's records
 * it also checks the words still fit the moment it goes out ("this weekend" sent on a
 * Sunday evening is next weekend's email) and that the spotlight doesn't repeat the note.
 */
export function weeklyProblem(subject: string | null | undefined, c: WeeklyContent, d: { registerUrl: string | null } & Partial<WeeklyData>, preheader = ''): string | null {
  if (!line(subject, WEEKLY_LIMITS.subject)) return 'Add a subject line.'
  if (!c.intro.trim()) return 'Write the intro.'
  if (!d.registerUrl) return 'Add your REGISTER NOW link in Settings → Messaging → Weekly newsletter.'
  if (d.venues && d.partners && d.noSession && d.today) {
    const data = d as WeeklyData
    const fields: [string, string][] = [['subject', String(subject)], ['preview line', preheader], ['headline', c.heroHeadline], ['intro', c.intro], ['spotlight headline', c.spotlightHeadline], ['closing', c.closing]]
    for (const [name, text] of fields) {
      const wrong = timingProblem(text, data)
      if (wrong) return `The ${name} says “${wrong}”, but ${timingTruth(data)}. Change the words (or ask the AI again) before sending.`
    }
    const partner = c.partnerId ? data.partners.find(p => p.id === c.partnerId) : null
    if (partner && noteShownPartners(data).has(partner.id)) return `${partner.name}’s description is already shown as the * note under the sessions. Choose another partner for the spotlight.`
  }
  return null
}

// ─── The org's records it reads ─────────────────────────────────────────────
export type VenueStatus = 'running' | 'coming_soon' | 'paused'
export interface WeeklyVenue {
  id: string; name: string; town: string | null; postcode: string | null
  day: string | null; time: string | null; status: VenueStatus
  partnerId: string | null; bookingUrl: string | null; inclusive: boolean
}
export interface WeeklyPartner { id: string; name: string; url: string | null; description: string; logo: string | null }
export interface WeeklyReview { id: string; quote: string; firstName: string; venue: string | null; date: string | null }
export interface WeeklyImage { url: string; alt: string; width: number; height: number }
export interface WeeklySocial { facebook?: string; x?: string; instagram?: string; youtube?: string; tiktok?: string; linkedin?: string; website?: string }

export interface WeeklyData {
  org: string
  colour: string
  logo: WeeklyImage | null
  registerUrl: string | null
  whyCome: string[]
  optInReason: string
  address: string | null
  social: WeeklySocial
  /** UK date the email is built for, YYYY-MM-DD. */
  today: string
  /** UK time it is built for, HH:MM (none: the start of the day). */
  time?: string
  venues: WeeklyVenue[]
  /** Dates a venue has no session: 'venueId|YYYY-MM-DD'. */
  noSession: Set<string>
  partners: WeeklyPartner[]
  reviews: WeeklyReview[]
  images: Record<string, WeeklyImage>
}

/** WeeklyData as JSON (the Set becomes a list) and back, for the builder's preview. */
export const weeklyDataToJson = (d: WeeklyData) => ({ ...d, noSession: [...d.noSession] })
export const weeklyDataFromJson = (j: Record<string, unknown>): WeeklyData => ({ ...(j as unknown as WeeklyData), noSession: new Set((j.noSession as string[]) ?? []) })

// ─── This weekend's sessions ────────────────────────────────────────────────
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const dayIndex = (day: string | null) => { const d = (day ?? '').trim().toLowerCase(); const i = DAYS.findIndex(x => d.startsWith(x.toLowerCase())); return i < 0 ? null : i }
const isoDay = (iso: string) => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7   // Monday = 0
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The next date (today included) that falls on this weekday, or null if the day isn't one. */
export function nextDate(day: string | null, today: string): string | null {
  const want = dayIndex(day)
  if (want === null) return null
  return addDays(today, (want - isoDay(today) + 7) % 7)
}
const ORD = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
/** 'Saturday 29th November', as Harry writes it. */
export const longDate = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`)
  return `${DAYS[isoDay(iso)]} ${d.getUTCDate()}${ORD(d.getUTCDate())} ${d.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })}`
}

export interface SessionLine {
  venueId: string; venue: string; town: string | null; postcode: string | null
  state: 'on' | 'off'
  date: string | null; dateLabel: string | null; time: string | null
  partner: { name: string; url: string | null } | null
  link: { label: string; url: string; direct: boolean } | null
  inclusive: boolean
}

// ─── When the email goes out ────────────────────────────────────────────────
/** From Sunday at this time (UK), the weekend is over: the email is for next weekend. */
export const SUNDAY_EVENING = 17 * 60
const clockMinutes = (hhmm: string | undefined) => { const m = (hhmm ?? '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : 0 }

/** When a session starts, in minutes after midnight, from what the venue says ("10am-11am", "1-2pm", "10:30"). */
export function startMinutes(time: string | null): number | null {
  const t = (time ?? '').toLowerCase()
  const m = t.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/)
  if (!m) return null
  let h = +m[1]; const min = +(m[2] ?? 0)
  if (h > 23 || min > 59) return null
  const ap = m[3] ?? null
  if (ap === 'pm' && h < 12) h += 12
  else if (ap === 'am' && h === 12) h = 0
  else if (!ap && h < 8) h += 12   // "1-2pm", "2-3": nobody runs family tennis at 2am
  return h * 60 + min
}

/**
 * The days this email covers: from the moment it's sent to the end of that Sunday.
 * Sent on a Sunday evening (or later), it covers next week instead.
 */
export function sendWindow(today: string, time?: string): { from: string; to: string; rolled: boolean } {
  const rolled = isoDay(today) === 6 && clockMinutes(time) >= SUNDAY_EVENING
  const from = rolled ? addDays(today, 1) : today
  return { from, to: addDays(from, 6 - isoDay(from)), rolled }
}

export type SessionsWhen = 'today' | 'tomorrow' | 'this weekend' | 'next weekend' | 'this week'
/** How the email should speak of its sessions, from when it is sent. */
export function sessionsWhen(d: Pick<WeeklyData, 'venues' | 'noSession' | 'partners' | 'registerUrl' | 'today' | 'time'>): SessionsWhen {
  const w = sendWindow(d.today, d.time)
  if (w.rolled) return 'next weekend'
  const dates = new Set(weekendSessions(d).flatMap(g => g.lines).filter(l => l.state === 'on').map(l => l.date!))
  if (dates.size && [...dates].every(x => x === d.today)) return 'today'
  if (dates.size && [...dates].every(x => x === addDays(d.today, 1))) return 'tomorrow'
  if (!dates.size || [...dates].every(x => isoDay(x) >= 5)) return 'this weekend'
  return 'this week'
}
const WHEN_TITLE: Record<SessionsWhen, string> = { today: 'Today’s sessions', tomorrow: 'Tomorrow’s sessions', 'this weekend': 'This weekend’s sessions', 'next weekend': 'Next weekend’s sessions', 'this week': 'This week’s sessions' }
export const sessionsTitle = (w: SessionsWhen) => WHEN_TITLE[w]

const TIMING_WORDS = ['today', 'tonight', 'tomorrow', 'this weekend', 'next weekend', 'this week'] as const
/** The first time word in this text that isn't true when the email goes out, or null. */
export function timingProblem(text: string, d: Pick<WeeklyData, 'venues' | 'noSession' | 'partners' | 'registerUrl' | 'today' | 'time'>): string | null {
  const t = ` ${String(text ?? '').toLowerCase().replace(/[’']/g, "'")} `
  if (!t.trim()) return null
  const w = sendWindow(d.today, d.time)
  const on = weekendSessions(d).flatMap(g => g.lines).filter(l => l.state === 'on').map(l => l.date!)
  const truth: Record<(typeof TIMING_WORDS)[number], boolean> = {
    today: on.includes(d.today),
    tonight: false,
    tomorrow: on.includes(addDays(d.today, 1)),
    'this weekend': !w.rolled && (on.some(x => isoDay(x) >= 5) || !on.length),
    'next weekend': w.rolled,
    'this week': !w.rolled,
  }
  for (const word of TIMING_WORDS) {
    const re = word === 'this week' ? /\bthis week\b(?!end)/ : new RegExp(`\\b${word}\\b`)
    if (re.test(t) && !truth[word]) return word
  }
  return null
}
/** What is true instead, for the message when the words don't fit. */
export function timingTruth(d: Pick<WeeklyData, 'venues' | 'noSession' | 'partners' | 'registerUrl' | 'today' | 'time'>): string {
  const w = sessionsWhen(d)
  return w === 'next weekend' ? 'when it goes out this weekend is over, so it lists next weekend’s sessions'
    : w === 'today' ? 'when it goes out the only sessions left are today’s'
    : w === 'tomorrow' ? 'when it goes out the only sessions left are tomorrow’s'
    : `when it goes out it lists ${w}’s sessions`
}

/**
 * The venues running in the days this email covers, grouped by area (town), each with
 * its date. Paused and coming-soon venues aren't here (coming soon has its own list);
 * a session that has already started when the email goes out drops out, and one whose
 * next date is after this Sunday isn't this weekend's.
 */
export function weekendSessions(d: Pick<WeeklyData, 'venues' | 'noSession' | 'partners' | 'registerUrl' | 'today'> & { time?: string }): { area: string; lines: SessionLine[] }[] {
  const partners = new Map(d.partners.map(p => [p.id, p]))
  const w = sendWindow(d.today, d.time)
  const now = clockMinutes(d.time)
  const lines: SessionLine[] = []
  for (const v of d.venues) {
    if (v.status !== 'running') continue
    const date = nextDate(v.day, w.from)
    if (date && date > w.to) continue
    const start = startMinutes(v.time)
    if (date && date === d.today && start !== null && start <= now) continue
    const state: SessionLine['state'] = !date || d.noSession.has(`${v.id}|${date}`) ? 'off' : 'on'
    const p = v.partnerId ? partners.get(v.partnerId) : null
    // Every venue name links somewhere: its own booking page while it runs, else REGISTER NOW.
    const direct = state === 'on' && v.bookingUrl ? httpsUrl(v.bookingUrl) : null
    const link = direct ? { label: 'Book directly', url: direct, direct: true } : d.registerUrl ? { label: 'REGISTER NOW', url: d.registerUrl, direct: false } : null
    lines.push({
      venueId: v.id, venue: v.name, town: v.town, postcode: v.postcode, state,
      date: state === 'on' ? date : null, dateLabel: state === 'on' && date ? longDate(date) : null, time: state === 'on' ? v.time : null,
      partner: p ? { name: p.name, url: p.url } : null, link, inclusive: v.inclusive,
    })
  }
  const areas = new Map<string, SessionLine[]>()
  for (const l of lines) { const a = l.town?.trim() || 'Other venues'; areas.set(a, [...(areas.get(a) ?? []), l]) }
  const rank = (l: SessionLine) => (l.state === 'on' ? 0 : 1)
  return [...areas.entries()]
    .sort(([a], [b]) => (a === 'Other venues' ? 1 : b === 'Other venues' ? -1 : a.localeCompare(b)))
    .map(([area, ls]) => ({ area, lines: ls.sort((x, y) => rank(x) - rank(y) || (x.date ?? '').localeCompare(y.date ?? '') || x.venue.localeCompare(y.venue)) }))
}

/** Venues not yet running, for the short "Coming soon" list at the end. No links. */
export function comingSoon(d: Pick<WeeklyData, 'venues'>): { venueId: string; venue: string; town: string | null }[] {
  return d.venues.filter(v => v.status === 'coming_soon').map(v => ({ venueId: v.id, venue: v.name, town: v.town?.trim() || null }))
    .sort((a, b) => (a.town ?? '~').localeCompare(b.town ?? '~') || a.venue.localeCompare(b.venue))
}

/** The note under the list for venues marked *: each of their partners' own description. */
export function inclusiveNote(groups: { lines: SessionLine[] }[], partners: WeeklyPartner[]): { text: string; url: string | null; partnerId: string | null }[] {
  const names = new Set(groups.flatMap(g => g.lines).filter(l => l.inclusive).map(l => l.partner?.name).filter(Boolean))
  if (!groups.some(g => g.lines.some(l => l.inclusive))) return []
  const notes = partners.filter(p => names.has(p.name) && p.description.trim()).map(p => ({ text: p.description.trim(), url: p.url, partnerId: p.id as string | null }))
  return notes.length ? notes : [{ text: 'Inclusive session: open to everyone.', url: null, partnerId: null }]
}
/** Partners whose description this email already shows as the * note: not for the spotlight. */
export const noteShownPartners = (d: Pick<WeeklyData, 'venues' | 'noSession' | 'partners' | 'registerUrl' | 'today' | 'time'>) =>
  new Set(inclusiveNote(weekendSessions(d), d.partners).map(n => n.partnerId).filter((x): x is string => !!x))

/** Does this text name the partner? (Case, curly quotes and "&"/"and" don't matter.) */
export const namesPartner = (text: string, name: string) => {
  const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and').replace(/\s+/g, ' ').trim()
  return !!name.trim() && norm(text).includes(norm(name))
}

/** "Your session …", for a family whose home venue is known. */
export function yourSession(groups: { lines: SessionLine[] }[], venueId: string | null | undefined, when: SessionsWhen = 'this weekend', soon: { venueId: string; venue: string }[] = []): { title: string; body: string; link: SessionLine['link'] } | null {
  if (!venueId) return null
  const title = `Your session ${when}`
  const l = groups.flatMap(g => g.lines).find(x => x.venueId === venueId)
  if (l?.state === 'on') return { title, body: `${l.venue}, ${l.dateLabel}${l.time ? `, ${l.time}` : ''}`, link: l.link }
  if (l) return { title, body: `There’s no session at ${l.venue} this week. The other sessions near you are below.`, link: null }
  const s = soon.find(x => x.venueId === venueId)
  if (s) return { title: 'Your venue', body: `${s.venue} is coming soon. We’ll let you know when it starts.`, link: null }
  return null
}

// ─── The email ──────────────────────────────────────────────────────────────
export interface WeeklyRecipient { venueId?: string | null; unsubscribeUrl: string | null }

const FONT = "Arial,Helvetica,sans-serif"
const SOCIAL: [keyof WeeklySocial, string][] = [['facebook', 'Facebook'], ['x', 'X'], ['instagram', 'Instagram'], ['youtube', 'YouTube'], ['tiktok', 'TikTok'], ['linkedin', 'LinkedIn'], ['website', 'Website']]

/** A button Outlook draws too: a table cell with a background colour, the link inside it. */
const button = (label: string, url: string, colour: string, full = false) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" ${full ? 'width="100%"' : ''} style="margin:4px 0;"><tr><td align="center" bgcolor="${colour}" style="background:${colour};border-radius:6px;">`
  + `<a href="${esc(url)}" target="_blank" style="display:inline-block;padding:13px 24px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:20px;color:#ffffff;text-decoration:none;letter-spacing:0.5px;">${esc(label)}</a></td></tr></table>`
const img = (i: WeeklyImage, width: number, extra = '') =>
  `<img src="${esc(i.url)}" alt="${esc(i.alt)}" width="${width}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;outline:none;text-decoration:none;${extra}">`
const row = (inner: string, pad = '20px 24px', bg = '#ffffff') => `<tr><td style="padding:${pad};background:${bg};">${inner}</td></tr>`
const h2 = (t: string, colour: string) => `<h2 style="margin:0 0 10px;font-family:${FONT};font-size:20px;line-height:26px;font-weight:bold;color:${colour};text-transform:uppercase;">${esc(t)}</h2>`
const p = (t: string, extra = '') => t.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).map(x => `<p style="margin:0 0 12px;font-family:${FONT};font-size:16px;line-height:24px;color:#222222;${extra}">${esc(x).replace(/\n/g, '<br>')}</p>`).join('')

export function renderWeekly(subject: string, preheader: string, c: WeeklyContent, d: WeeklyData, r: WeeklyRecipient): { html: string; text: string } {
  const colour = /^#[0-9a-f]{6}$/i.test(d.colour) ? d.colour : '#1f2937'
  const groups = weekendSessions(d)
  const when = sessionsWhen(d)
  const soon = comingSoon(d)
  const you = yourSession(groups, r.venueId, when, soon)
  const notes = inclusiveNote(groups, d.partners)
  const image = (ph: WeeklyPhoto | null) => (ph?.media ? d.images[ph.media] ?? null : null)
  const hero = image(c.hero)
  const shots = c.highlights.map(image).filter((x): x is WeeklyImage => !!x)
  const review = c.reviewId ? d.reviews.find(x => x.id === c.reviewId) ?? null : null
  const partner = c.partnerId ? d.partners.find(x => x.id === c.partnerId) ?? null : null
  const partnerLogo = partner?.logo ? d.images[partner.logo] ?? null : null
  const reg = d.registerUrl
  const parts: string[] = []
  const text: string[] = []

  // Header: the org's logo on white.
  if (d.logo) parts.push(row(`<div style="text-align:center;">${img(d.logo, Math.min(220, d.logo.width || 220), 'margin:0 auto;max-height:90px;width:auto;')}</div>`, '18px 24px 10px'))
  if (you) {
    parts.push(row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#f6f6f6;border-left:5px solid ${colour};padding:14px 16px;">`
      + `<div style="font-family:${FONT};font-size:13px;font-weight:bold;letter-spacing:1px;color:${colour};text-transform:uppercase;margin:0 0 4px;">${esc(you.title)}</div>`
      + `<div style="font-family:${FONT};font-size:17px;line-height:24px;font-weight:bold;color:#111111;">${esc(you.body)}</div>`
      + (you.link ? `<div style="margin-top:10px;">${button(you.link.label, you.link.url, colour)}</div>` : '')
      + `</td></tr></table>`, '6px 24px 4px'))
    // Plain text: one REGISTER NOW link in the whole email, so only a venue's own booking link here.
    text.push(`${you.title.toUpperCase()}\n${you.body}${you.link?.direct ? `\n${you.link.label}: ${you.link.url}` : ''}`)
  }
  // Hero, headline, intro, REGISTER NOW.
  if (hero) parts.push(row(img(hero, 552, 'border-radius:8px;'), '14px 24px 0'))
  parts.push(row([
    c.heroHeadline ? `<h1 style="margin:0 0 12px;font-family:${FONT};font-size:28px;line-height:33px;font-weight:bold;color:#111111;text-transform:uppercase;">${esc(c.heroHeadline)}</h1>` : '',
    p(c.intro),
    reg ? button('REGISTER NOW', reg, colour, true) : '',
  ].join('')))
  text.push([c.heroHeadline.toUpperCase(), c.intro, reg ? `REGISTER NOW: ${reg}` : ''].filter(Boolean).join('\n\n'))

  // Highlights: one large, then up to three small in a row.
  if (shots.length) {
    const [big, ...small] = shots
    const smallRow = small.length
      // Equal photo columns with fixed-share gaps between them, so all three are the same size.
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;table-layout:fixed;"><tr>${small.map((s, i) => `${i ? '<td width="2%" style="font-size:0;line-height:0;">&nbsp;</td>' : ''}<td width="${small.length === 1 ? 100 : small.length === 2 ? 49 : 32}%" valign="top">${img(s, 176, 'border-radius:6px;')}</td>`).join('')}</tr></table>`
      : ''
    parts.push(row(h2('Highlights', colour) + img(big, 552, 'border-radius:8px;') + smallRow))
  }

  // The sessions, once, by area. Each venue's name is its link (its own booking page,
  // or REGISTER NOW); the big REGISTER NOW buttons stay at the top and bottom.
  if (groups.length) {
    const linesHtml = groups.map(g => `<div style="font-family:${FONT};font-size:13px;font-weight:bold;letter-spacing:1px;color:${colour};text-transform:uppercase;margin:16px 0 6px;">${esc(g.area)}</div>`
      + g.lines.map(l => {
        const where = venuePlace({ town: l.town, postcode: l.postcode })
        const name = `${esc(l.venue)}${l.inclusive ? '*' : ''}`
        const nameHtml = l.link ? `<a href="${esc(l.link.url)}" target="_blank" style="color:#111111;font-weight:bold;text-decoration:underline;">${name}</a>` : `<b>${name}</b>`
        const direct = l.link?.direct ? ` &nbsp;<a href="${esc(l.link.url)}" target="_blank" style="color:${colour};font-weight:bold;">Book directly</a>` : ''
        const status = l.state === 'on' ? `${esc(l.dateLabel ?? '')}${l.time ? ` · ${esc(l.time)}` : ''}${direct}` : '<b>No session this week</b>'
        const partnerHtml = l.partner ? `<br><span style="color:#555555;">With ${l.partner.url ? `<a href="${esc(l.partner.url)}" target="_blank" style="color:#555555;">${esc(l.partner.name)}</a>` : esc(l.partner.name)}</span>` : ''
        return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e5e5e5;"><tr><td style="padding:10px 0;font-family:${FONT};font-size:15px;line-height:22px;color:#222222;">`
          + `${nameHtml}${where ? `<br><span style="color:#555555;">${esc(where)}</span>` : ''}<br>${status}${partnerHtml}</td></tr></table>`
      }).join('')).join('')
    const noteHtml = notes.map(n => `<p style="margin:10px 0 0;font-family:${FONT};font-size:13px;line-height:19px;color:#555555;">*${esc(n.text)}${n.url ? ` <a href="${esc(n.url)}" target="_blank" style="color:#555555;">${esc(n.url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>` : ''}</p>`).join('')
    const title = sessionsTitle(when)
    parts.push(row(h2(title, colour) + linesHtml + noteHtml))
    text.push([title.toUpperCase(), ...groups.map(g => [`${g.area.toUpperCase()}`, ...g.lines.map(l => [
      `${l.venue}${l.inclusive ? '*' : ''}${venuePlace({ town: l.town, postcode: l.postcode }) ? `, ${venuePlace({ town: l.town, postcode: l.postcode })}` : ''}`,
      l.state === 'on' ? `${l.dateLabel}${l.time ? `, ${l.time}` : ''}` : 'No session this week',
      l.partner ? `With ${l.partner.name}` : '',
      l.link?.direct ? `Book directly: ${l.link.url}` : '',
    ].filter(Boolean).join('\n'))].join('\n\n')), ...notes.map(n => `*${n.text}${n.url ? ` ${n.url}` : ''}`)].join('\n\n'))
  }

  // Review of the week: the words exactly as given, with permission.
  if (review) {
    const who = [review.firstName, review.venue].filter(Boolean).join(', ')
    parts.push(row(h2('Review of the week', colour)
      + `<p style="margin:0 0 8px;font-family:Georgia,serif;font-size:19px;line-height:28px;font-style:italic;color:#111111;">“${esc(review.quote)}”</p>`
      + `<p style="margin:0 0 12px;font-family:${FONT};font-size:14px;color:#555555;">${esc(who)}</p>`
      + `<p style="margin:0;font-family:${FONT};font-size:14px;line-height:21px;color:#555555;">Loved a session? Reply to this email and tell us.</p>`, '20px 24px', '#fafafa'))
    text.push(`REVIEW OF THE WEEK\n“${review.quote}”\n${who}`)
  }

  // Partner spotlight: the partner's own description, as recorded.
  if (partner) {
    // The headline always names the partner: the HQ's (or the AI's) if it does, else ours.
    const heading = c.spotlightHeadline && namesPartner(c.spotlightHeadline, partner.name) ? c.spotlightHeadline : `Partner spotlight: ${partner.name}`
    parts.push(row(h2(heading, colour)
      + (partnerLogo ? `<div style="margin:0 0 12px;">${img(partnerLogo, Math.min(200, partnerLogo.width || 200), 'max-height:80px;width:auto;')}</div>` : '')
      + (partner.description ? p(partner.description) : `<p style="margin:0 0 12px;font-family:${FONT};font-size:16px;line-height:24px;color:#222222;">${esc(partner.name)}</p>`)
      + (partner.url ? `<p style="margin:0;font-family:${FONT};font-size:15px;"><a href="${esc(partner.url)}" target="_blank" style="color:${colour};font-weight:bold;">Find out more about ${esc(partner.name)}</a></p>` : '')))
    text.push([heading.toUpperCase(), partner.description, partner.url ? `Find out more: ${partner.url}` : ''].filter(Boolean).join('\n'))
  }

  // Why come.
  if (d.whyCome.length) {
    parts.push(row(h2('Why come?', colour) + `<table role="presentation" cellpadding="0" cellspacing="0" border="0">${d.whyCome.map(w => `<tr><td valign="top" style="padding:0 10px 8px 0;font-family:${FONT};font-size:16px;line-height:24px;color:${colour};font-weight:bold;">✓</td><td style="padding:0 0 8px;font-family:${FONT};font-size:16px;line-height:24px;color:#222222;">${esc(w)}</td></tr>`).join('')}</table>`))
    text.push(['WHY COME?', ...d.whyCome.map(w => `- ${w}`)].join('\n'))
  }

  // Closing.
  if (c.closing || reg) {
    parts.push(row(p(c.closing, 'font-weight:bold;') + (reg ? button('REGISTER NOW', reg, colour, true) : ''), '20px 24px 24px'))
    if (c.closing) text.push(c.closing)
  }

  // Coming soon: names only. No REGISTER NOW here; there's no interest link to offer.
  if (soon.length) {
    parts.push(row(h2('Coming soon', colour) + soon.map(v => `<p style="margin:0 0 6px;font-family:${FONT};font-size:15px;line-height:22px;color:#222222;"><b>${esc(v.venue)}</b>${v.town ? `<span style="color:#555555;">, ${esc(v.town)}</span>` : ''}</p>`).join(''), '4px 24px 22px'))
    text.push(['COMING SOON', ...soon.map(v => `${v.venue}${v.town ? `, ${v.town}` : ''}`)].join('\n'))
  }

  // Footer.
  const socials = SOCIAL.map(([k, label]) => [label, httpsUrl(d.social[k])] as const).filter(([, u]) => !!u)
  const unsub = r.unsubscribeUrl ? `<a href="${esc(r.unsubscribeUrl)}" style="color:#666666;">Unsubscribe from news</a>` : `<span style="text-decoration:underline;">Unsubscribe from news</span> (each family gets its own link)`
  const year = d.today.slice(0, 4)
  const foot = [
    socials.length ? `<p style="margin:0 0 10px;">${socials.map(([label, u]) => `<a href="${esc(u!)}" target="_blank" style="color:#333333;font-weight:bold;text-decoration:none;">${label}</a>`).join(' &nbsp;·&nbsp; ')}</p>` : '',
    `<p style="margin:0 0 6px;">© ${year} ${esc(d.org)}</p>`,
    d.optInReason ? `<p style="margin:0 0 6px;">${esc(d.optInReason)}</p>` : '',
    d.address ? `<p style="margin:0 0 6px;">${esc(d.address)}</p>` : '',
    `<p style="margin:0;">${unsub}</p>`,
  ].join('')
  parts.push(`<tr><td style="padding:18px 24px 22px;background:#f2f2f2;font-family:${FONT};font-size:12px;line-height:18px;color:#666666;text-align:center;">${foot}</td></tr>`)
  text.push([`—`, socials.map(([l, u]) => `${l}: ${u}`).join('\n'), `© ${year} ${d.org}`, d.optInReason, d.address ?? '', `Unsubscribe from news: ${r.unsubscribeUrl ?? '(each family gets its own link)'}`].filter(Boolean).join('\n'))

  const html = '<!doctype html><html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office"><head>'
    + '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">'
    + '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">'
    + `<title>${esc(subject)}</title>`
    + '<!--[if mso]><style>table,td,div,p,a,h1,h2{font-family:Arial,sans-serif !important;}</style><![endif]-->'
    + '<style>@media screen and (max-width:600px){.wrap{width:100% !important;}h1{font-size:24px !important;line-height:29px !important;}}a{color:inherit;}</style>'
    + '</head>'
    + `<body style="margin:0;padding:0;background:#ececec;-webkit-text-size-adjust:100%;">`
    + `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#ececec;">${esc(preheader)}${'&#847;&zwnj;&nbsp;'.repeat(30)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ececec;"><tr><td align="center" style="padding:12px 6px;">`
    + `<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`
    + `<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-top:6px solid ${colour};">`
    + parts.join('')
    + `</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`
  return { html, text: text.filter(Boolean).join('\n\n') }
}

// ─── The AI's part ──────────────────────────────────────────────────────────
// The AI writes the subject ideas, preview line, headline, intro, spotlight headline and
// closing, and may choose a review and a partner from the lists it is given. It never
// writes or edits a quote, a session, a partner's description or a figure: those are
// rendered from records. Anything it returns is checked here before it is used.

export interface WeeklyAiDraft { subjects: string[]; preheader: string; heroHeadline: string; intro: string; spotlightHeadline: string; closing: string; reviewId: string | null; partnerId: string | null }

/** Harry's style: short, capitals, ending with 🎾. */
export function styleSubject(s: string): string {
  const base = line(s, 70).replace(/🎾/g, '').trim().toUpperCase().replace(/\s+([!?.])/g, '$1')
  return base ? `${base} 🎾`.slice(0, 80) : ''
}

/** Numbers in AI text must be ones the facts contain (dates, times, counts), or the text is dropped. */
export function numbersOk(text: string, facts: string): boolean {
  const have = new Set(facts.match(/\d+/g) ?? [])
  return (text.match(/\d+/g) ?? []).every(n => have.has(n))
}

/**
 * With the week's records (`d`), also: any time word ("today", "this weekend") must be
 * true when the email goes out, a partner whose description is already the * note can't
 * be the spotlight, and the spotlight headline must name its partner.
 */
export function checkWeeklyDraft(raw: unknown, facts: string, ids: { reviews: string[]; partners: string[] }, d?: WeeklyData): WeeklyAiDraft {
  const j = (raw ?? {}) as Record<string, unknown>
  const safe = (v: unknown, max: number, multi = false) => { const t = multi ? para(v, max) : line(v, max); return t && numbersOk(t, facts) && !(d && timingProblem(t, d)) ? t : '' }
  const review = uuid(j.reviewId)
  let partner = uuid(j.partnerId)
  if (partner && d && noteShownPartners(d).has(partner)) partner = null
  const partnerName = partner && d ? d.partners.find(p => p.id === partner)?.name ?? '' : ''
  const spotlight = safe(j.spotlightHeadline, WEEKLY_LIMITS.spotlightHeadline)
  return {
    subjects: (Array.isArray(j.subjects) ? j.subjects : []).map(s => safe(s, 70)).map(styleSubject).filter(Boolean).slice(0, 3),
    preheader: safe(j.preheader, 150),
    heroHeadline: safe(j.heroHeadline, WEEKLY_LIMITS.heroHeadline),
    intro: safe(j.intro, WEEKLY_LIMITS.intro, true),
    spotlightHeadline: !d ? spotlight : partnerName && namesPartner(spotlight, partnerName) ? spotlight : '',
    closing: safe(j.closing, WEEKLY_LIMITS.closing, true),
    reviewId: review && ids.reviews.includes(review) ? review : null,
    partnerId: partner && ids.partners.includes(partner) ? partner : null,
  }
}

/** What the model is told: the org's own records only. */
export function weeklyFacts(d: Pick<WeeklyData, 'org' | 'venues' | 'noSession' | 'partners' | 'reviews' | 'registerUrl' | 'today' | 'time' | 'whyCome'>): string {
  const groups = weekendSessions(d)
  const all = groups.flatMap(g => g.lines)
  const on = all.filter(l => l.state === 'on')
  const when = sessionsWhen(d)
  const soon = comingSoon(d)
  const shown = noteShownPartners(d)
  const out = [`Organisation: ${d.org}`, `The email goes out: ${longDate(d.today)}${d.time ? ` at ${d.time}` : ''}`,
    `Speak of the sessions as "${when}". Never say ${TIMING_WORDS.filter(w => timingProblem(w, d)).map(w => `"${w}"`).join(', ') || 'nothing else'}.`, '',
    `${sessionsTitle(when)} (${on.length} running, ${all.filter(l => l.state === 'off').length} with no session this week):`]
  for (const g of groups) out.push(`${g.area}: ${g.lines.map(l => `${l.venue} (${l.state === 'on' ? `${l.dateLabel}${l.time ? `, ${l.time}` : ''}` : 'no session this week'})`).join('; ')}`)
  if (soon.length) out.push(`Coming soon: ${soon.map(v => v.venue).join('; ')}`)
  const choosable = d.partners.filter(p => !shown.has(p.id))
  out.push('', 'Partners you may choose for the spotlight (id: name: description):', ...(choosable.length ? choosable.map(p => `- ${p.id}: ${p.name}: ${p.description || '(no description)'}`) : ['- none']))
  if (shown.size) out.push('', `Not for the spotlight (already in the email as a note): ${d.partners.filter(p => shown.has(p.id)).map(p => p.name).join('; ')}`)
  out.push('', 'Reviews you may choose one of (id: who: quote). Never copy, change or invent a quote; just give its id:', ...(d.reviews.length ? d.reviews.map(r => `- ${r.id}: ${r.firstName}${r.venue ? `, ${r.venue}` : ''}: "${r.quote}"`) : ['- none']))
  out.push('', 'Why families come (the org’s own words):', ...d.whyCome.map(w => `- ${w}`))
  return out.join('\n')
}

export function weeklyPrompt(org: string, facts: string, voice: { tone: string; readingAge: number; use: string[]; avoid: string[]; signOff: string }): { system: string; user: string } {
  return {
    system: [
      `You write the weekly email newsletter for ${org}, which runs free community family sport sessions.`,
      '',
      'Rules — follow every one:',
      '1. UK English. Use only the FACTS. Never invent sessions, dates, times, venues, partners, prizes, people, figures or quotes.',
      '2. Do not write about individual sessions or list venues: the email lists them itself from the records.',
      '3. Make no claim about numbers, reach or outcomes unless that exact number is in the FACTS.',
      '4. Never name a child. Never include an email address or phone number.',
      `5. Tone: ${voice.tone}. Reading age about ${voice.readingAge}. Energetic and warm, short sentences.`,
      voice.use.length ? `6. Where it fits, use: ${voice.use.map(w => `"${w}"`).join(', ')}.` : '6. No required phrases.',
      voice.avoid.length ? `7. Never use: ${voice.avoid.map(w => `"${w}"`).join(', ')}.` : '7. No banned phrases.',
      '8. Subjects: three ideas, each short (under 45 characters), in CAPITALS, energetic, in the style "SERVING YOUR COMMUNITY THIS WEEKEND?" or "JOIN THE FAMILY FUN!".',
      '9. reviewId and partnerId must be ids from the FACTS, or null. The spotlightHeadline must contain the chosen partner\'s full name.',
      '10. Speak of the sessions only with the time word the FACTS give (for example "this weekend" or "tomorrow"), never one they rule out.',
      '',
      'Reply with JSON only.',
    ].join('\n'),
    user: `FACTS\n${facts}\nEND OF FACTS\n\nWrite this week's newsletter text.\n\nJSON shape: {"subjects": [string, string, string], "preheader": string (under 110 characters), "heroHeadline": string (under 50 characters, capitals), "intro": string (2 or 3 short paragraphs, under 110 words, separated by a blank line), "spotlightHeadline": string (about the chosen partner, under 80 characters), "partnerId": string|null, "reviewId": string|null, "closing": string (one or two short sentences inviting families to register)}`,
  }
}
