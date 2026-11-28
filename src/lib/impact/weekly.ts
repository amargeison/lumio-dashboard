// The full weekly newsletter ("Weekly newsletter (full)"): what it holds, how this
// weekend's sessions are worked out, and the email it becomes. Pure, so the builder's
// preview, "Send me a test" and the real send render exactly the same thing.
//
// Order (an org's usual weekly email, tidied): hero photo, headline and intro, REGISTER
// NOW · highlights (one large photo and three small) · this weekend's sessions, once,
// grouped by area · review of the week · partner spotlight · why come · closing and
// REGISTER NOW · footer (social links, why they're getting it, postal address,
// unsubscribe). A family with a home venue also gets "Your session this weekend" at the top.
//
// Sessions, reviews and partners come from the org's own records when the email is
// built; the AI never writes them. Every word is real text: images are photos only,
// every one with alt text. Weekend community sessions run all year; only a dated
// exception ("No session this week") stops one. Term dates play no part here.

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

export function weeklyProblem(subject: string | null | undefined, c: WeeklyContent, d: { registerUrl: string | null }): string | null {
  if (!line(subject, WEEKLY_LIMITS.subject)) return 'Add a subject line.'
  if (!c.intro.trim()) return 'Write the intro.'
  if (!d.registerUrl) return 'Add your REGISTER NOW link in Settings → Messaging → Weekly newsletter.'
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
  state: 'on' | 'off' | 'soon'
  date: string | null; dateLabel: string | null; time: string | null
  partner: { name: string; url: string | null } | null
  link: { label: string; url: string; direct: boolean } | null
  inclusive: boolean
}

/** Every venue that isn't paused, grouped by area (town), each with this week's date. */
export function weekendSessions(d: Pick<WeeklyData, 'venues' | 'noSession' | 'partners' | 'registerUrl' | 'today'>): { area: string; lines: SessionLine[] }[] {
  const partners = new Map(d.partners.map(p => [p.id, p]))
  const lines: SessionLine[] = d.venues.filter(v => v.status !== 'paused').map(v => {
    const date = v.status === 'running' ? nextDate(v.day, d.today) : null
    const state: SessionLine['state'] = v.status === 'coming_soon' ? 'soon' : !date || d.noSession.has(`${v.id}|${date}`) ? 'off' : 'on'
    const p = v.partnerId ? partners.get(v.partnerId) : null
    // Every line has a link: the venue's own booking page while it runs, else REGISTER NOW.
    const direct = state === 'on' && v.bookingUrl ? httpsUrl(v.bookingUrl) : null
    const link = direct ? { label: 'Book directly', url: direct, direct: true } : d.registerUrl ? { label: 'REGISTER NOW', url: d.registerUrl, direct: false } : null
    return {
      venueId: v.id, venue: v.name, town: v.town, postcode: v.postcode, state,
      date: state === 'on' ? date : null, dateLabel: state === 'on' && date ? longDate(date) : null, time: state === 'on' ? v.time : null,
      partner: p ? { name: p.name, url: p.url } : null, link, inclusive: v.inclusive,
    }
  })
  const areas = new Map<string, SessionLine[]>()
  for (const l of lines) { const a = l.town?.trim() || 'Other venues'; areas.set(a, [...(areas.get(a) ?? []), l]) }
  const rank = (l: SessionLine) => (l.state === 'on' ? 0 : l.state === 'off' ? 1 : 2)
  return [...areas.entries()]
    .sort(([a], [b]) => (a === 'Other venues' ? 1 : b === 'Other venues' ? -1 : a.localeCompare(b)))
    .map(([area, ls]) => ({ area, lines: ls.sort((x, y) => rank(x) - rank(y) || (x.date ?? '').localeCompare(y.date ?? '') || x.venue.localeCompare(y.venue)) }))
}

/** The note under the list for venues marked *: each of their partners' own description. */
export function inclusiveNote(groups: { lines: SessionLine[] }[], partners: WeeklyPartner[]): { text: string; url: string | null }[] {
  const ids = new Set(groups.flatMap(g => g.lines).filter(l => l.inclusive).map(l => l.partner?.name).filter(Boolean))
  if (!groups.some(g => g.lines.some(l => l.inclusive))) return []
  const notes = partners.filter(p => ids.has(p.name) && p.description.trim()).map(p => ({ text: p.description.trim(), url: p.url }))
  return notes.length ? notes : [{ text: 'Inclusive session: open to everyone.', url: null }]
}

/** "Your session this weekend", for a family whose home venue is known. */
export function yourSession(groups: { lines: SessionLine[] }[], venueId: string | null | undefined): { title: string; body: string; link: SessionLine['link'] } | null {
  if (!venueId) return null
  const l = groups.flatMap(g => g.lines).find(x => x.venueId === venueId)
  if (!l) return null
  if (l.state === 'on') return { title: 'Your session this weekend', body: `${l.venue}, ${l.dateLabel}${l.time ? `, ${l.time}` : ''}`, link: l.link }
  if (l.state === 'off') return { title: 'Your session this weekend', body: `There’s no session at ${l.venue} this week. The other sessions near you are below.`, link: null }
  return { title: 'Your venue', body: `${l.venue} is coming soon. We’ll let you know when it starts.`, link: null }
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
  const you = yourSession(groups, r.venueId)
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
    text.push(`${you.title.toUpperCase()}\n${you.body}${you.link ? `\n${you.link.label}: ${you.link.url}` : ''}`)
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

  // This weekend's sessions, once, by area.
  if (groups.length) {
    const linesHtml = groups.map(g => `<div style="font-family:${FONT};font-size:13px;font-weight:bold;letter-spacing:1px;color:${colour};text-transform:uppercase;margin:16px 0 6px;">${esc(g.area)}</div>`
      + g.lines.map(l => {
        const where = [l.town, l.postcode].filter(Boolean).join(', ')
        const status = l.state === 'on' ? `${esc(l.dateLabel ?? '')}${l.time ? ` · ${esc(l.time)}` : ''}` : l.state === 'off' ? '<b>No session this week</b>' : '<b>Coming soon</b>'
        const partnerHtml = l.partner ? `<br><span style="color:#555555;">With ${l.partner.url ? `<a href="${esc(l.partner.url)}" target="_blank" style="color:#555555;">${esc(l.partner.name)}</a>` : esc(l.partner.name)}</span>` : ''
        const linkHtml = l.link ? `<br><a href="${esc(l.link.url)}" target="_blank" style="color:${colour};font-weight:bold;">${esc(l.link.label)}</a>` : ''
        return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e5e5e5;"><tr><td style="padding:10px 0;font-family:${FONT};font-size:15px;line-height:22px;color:#222222;">`
          + `<b>${esc(l.venue)}${l.inclusive ? '*' : ''}</b>${where ? `<br><span style="color:#555555;">${esc(where)}</span>` : ''}<br>${status}${partnerHtml}${linkHtml}</td></tr></table>`
      }).join('')).join('')
    const noteHtml = notes.map(n => `<p style="margin:10px 0 0;font-family:${FONT};font-size:13px;line-height:19px;color:#555555;">*${esc(n.text)}${n.url ? ` <a href="${esc(n.url)}" target="_blank" style="color:#555555;">${esc(n.url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>` : ''}</p>`).join('')
    parts.push(row(h2('This weekend’s sessions', colour) + linesHtml + noteHtml))
    text.push(['THIS WEEKEND’S SESSIONS', ...groups.map(g => [`${g.area.toUpperCase()}`, ...g.lines.map(l => [
      `${l.venue}${l.inclusive ? '*' : ''}${[l.town, l.postcode].filter(Boolean).length ? `, ${[l.town, l.postcode].filter(Boolean).join(', ')}` : ''}`,
      l.state === 'on' ? `${l.dateLabel}${l.time ? `, ${l.time}` : ''}` : l.state === 'off' ? 'No session this week' : 'Coming soon',
      l.partner ? `With ${l.partner.name}` : '',
      l.link ? `${l.link.label}: ${l.link.url}` : '',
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
    parts.push(row(h2(c.spotlightHeadline || `Partner spotlight: ${partner.name}`, colour)
      + (partnerLogo ? `<div style="margin:0 0 12px;">${img(partnerLogo, Math.min(200, partnerLogo.width || 200), 'max-height:80px;width:auto;')}</div>` : '')
      + (partner.description ? p(partner.description) : `<p style="margin:0 0 12px;font-family:${FONT};font-size:16px;line-height:24px;color:#222222;">${esc(partner.name)}</p>`)
      + (partner.url ? `<p style="margin:0;font-family:${FONT};font-size:15px;"><a href="${esc(partner.url)}" target="_blank" style="color:${colour};font-weight:bold;">Find out more about ${esc(partner.name)}</a></p>` : '')))
    text.push([`${(c.spotlightHeadline || `Partner spotlight: ${partner.name}`).toUpperCase()}`, partner.description, partner.url ? `Find out more: ${partner.url}` : ''].filter(Boolean).join('\n'))
  }

  // Why come.
  if (d.whyCome.length) {
    parts.push(row(h2('Why come?', colour) + `<table role="presentation" cellpadding="0" cellspacing="0" border="0">${d.whyCome.map(w => `<tr><td valign="top" style="padding:0 10px 8px 0;font-family:${FONT};font-size:16px;line-height:24px;color:${colour};font-weight:bold;">✓</td><td style="padding:0 0 8px;font-family:${FONT};font-size:16px;line-height:24px;color:#222222;">${esc(w)}</td></tr>`).join('')}</table>`))
    text.push(['WHY COME?', ...d.whyCome.map(w => `- ${w}`)].join('\n'))
  }

  // Closing.
  if (c.closing || reg) {
    parts.push(row(p(c.closing, 'font-weight:bold;') + (reg ? button('REGISTER NOW', reg, colour, true) : ''), '20px 24px 24px'))
    text.push([c.closing, reg ? `REGISTER NOW: ${reg}` : ''].filter(Boolean).join('\n\n'))
  }

  // Footer.
  const socials = SOCIAL.map(([k, label]) => [label, httpsUrl(d.social[k])] as const).filter(([, u]) => !!u)
  const unsub = r.unsubscribeUrl ? `<a href="${esc(r.unsubscribeUrl)}" style="color:#666666;">Unsubscribe</a>` : `<span style="text-decoration:underline;">Unsubscribe</span> (each family gets its own link)`
  const year = d.today.slice(0, 4)
  const foot = [
    socials.length ? `<p style="margin:0 0 10px;">${socials.map(([label, u]) => `<a href="${esc(u!)}" target="_blank" style="color:#333333;font-weight:bold;text-decoration:none;">${label}</a>`).join(' &nbsp;·&nbsp; ')}</p>` : '',
    `<p style="margin:0 0 6px;">© ${year} ${esc(d.org)}</p>`,
    d.optInReason ? `<p style="margin:0 0 6px;">${esc(d.optInReason)}</p>` : '',
    d.address ? `<p style="margin:0 0 6px;">${esc(d.address)}</p>` : '',
    `<p style="margin:0;">${unsub}</p>`,
  ].join('')
  parts.push(`<tr><td style="padding:18px 24px 22px;background:#f2f2f2;font-family:${FONT};font-size:12px;line-height:18px;color:#666666;text-align:center;">${foot}</td></tr>`)
  text.push([`—`, socials.map(([l, u]) => `${l}: ${u}`).join('\n'), `© ${year} ${d.org}`, d.optInReason, d.address ?? '', `Unsubscribe: ${r.unsubscribeUrl ?? '(each family gets its own link)'}`].filter(Boolean).join('\n'))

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

export function checkWeeklyDraft(raw: unknown, facts: string, ids: { reviews: string[]; partners: string[] }): WeeklyAiDraft {
  const j = (raw ?? {}) as Record<string, unknown>
  const safe = (v: unknown, max: number, multi = false) => { const t = multi ? para(v, max) : line(v, max); return t && numbersOk(t, facts) ? t : '' }
  const review = uuid(j.reviewId), partner = uuid(j.partnerId)
  return {
    subjects: (Array.isArray(j.subjects) ? j.subjects : []).map(s => safe(s, 70)).map(styleSubject).filter(Boolean).slice(0, 3),
    preheader: safe(j.preheader, 150),
    heroHeadline: safe(j.heroHeadline, WEEKLY_LIMITS.heroHeadline),
    intro: safe(j.intro, WEEKLY_LIMITS.intro, true),
    spotlightHeadline: safe(j.spotlightHeadline, WEEKLY_LIMITS.spotlightHeadline),
    closing: safe(j.closing, WEEKLY_LIMITS.closing, true),
    reviewId: review && ids.reviews.includes(review) ? review : null,
    partnerId: partner && ids.partners.includes(partner) ? partner : null,
  }
}

/** What the model is told: the org's own records only. */
export function weeklyFacts(d: Pick<WeeklyData, 'org' | 'venues' | 'noSession' | 'partners' | 'reviews' | 'registerUrl' | 'today' | 'whyCome'>): string {
  const groups = weekendSessions(d)
  const all = groups.flatMap(g => g.lines)
  const on = all.filter(l => l.state === 'on')
  const out = [`Organisation: ${d.org}`, `Today: ${longDate(d.today)}`, '',
    `This week's sessions (${on.length} running, ${all.filter(l => l.state === 'off').length} with no session this week, ${all.filter(l => l.state === 'soon').length} coming soon):`]
  for (const g of groups) out.push(`${g.area}: ${g.lines.map(l => `${l.venue} (${l.state === 'on' ? `${l.dateLabel}${l.time ? `, ${l.time}` : ''}` : l.state === 'off' ? 'no session this week' : 'coming soon'})`).join('; ')}`)
  out.push('', 'Partners (id: name: description):', ...(d.partners.length ? d.partners.map(p => `- ${p.id}: ${p.name}: ${p.description || '(no description)'}`) : ['- none']))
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
      '9. reviewId and partnerId must be ids from the FACTS, or null.',
      '',
      'Reply with JSON only.',
    ].join('\n'),
    user: `FACTS\n${facts}\nEND OF FACTS\n\nWrite this week's newsletter text.\n\nJSON shape: {"subjects": [string, string, string], "preheader": string (under 110 characters), "heroHeadline": string (under 50 characters, capitals), "intro": string (2 or 3 short paragraphs, under 110 words, separated by a blank line), "spotlightHeadline": string (about the chosen partner, under 80 characters), "partnerId": string|null, "reviewId": string|null, "closing": string (one or two short sentences inviting families to register)}`,
  }
}
