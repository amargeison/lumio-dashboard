// The Website editor's blocks: what a page is built from, and the rules every block must
// meet before it is saved or published. Pure, so the editor, the server and the tests
// run exactly the same checks. (The database checks shape, size and links again:
// impact_site_blocks_ok and impact_site_link_problem in migration 242.)
//
// Pages are fixed blocks, never free HTML. Text takes a small, safe markup only:
//   **bold**   _italic_   [words](https://…)   lines starting "- " make a list
//   a blank line starts a new paragraph
// Links may only be https://, http://, mailto: or tel:, never javascript: or data:, and
// never to an address on the site's blocked list. "Join" and "Parent app" buttons exist
// only on sites allowed portal links. Nothing a user types ever becomes a file path:
// pages are addressed by checked slugs and images by library ids.

export const BLOCK_TYPES = ['hero', 'heading', 'text', 'image', 'button', 'cards', 'faq', 'stats', 'quote', 'callout', 'logos', 'form', 'sessions', 'notice', 'social'] as const
export type BlockType = (typeof BLOCK_TYPES)[number]

export interface LinkTarget { kind: 'page'; page: string } // a page on this site, by id
/** anchor: a section on the same page (a block's "anchor" name), as #name. */
export type Link = LinkTarget | { kind: 'url'; url: string } | { kind: 'join' } | { kind: 'app' } | { kind: 'anchor'; anchor: string }

// Layout, the same for every block: which background band it sits on (a change of band
// starts a new full-width section), the left or right column of a two-column row,
// centred, and an anchor name that in-page links can point at.
export const BANDS = ['white', 'cream', 'tint', 'ink', 'panel'] as const
export type Band = (typeof BANDS)[number]
interface Base { id: string; type: BlockType; hidden?: boolean; band?: Band; column?: 'left' | 'right'; align?: 'center'; anchor?: string }
export const BUTTON_STYLES = ['primary', 'secondary', 'dark', 'light', 'ghost'] as const
export type ButtonStyle = (typeof BUTTON_STYLES)[number]
export interface ButtonSpec { label: string; link: Link | null; style: ButtonStyle }
export interface HeroBlock extends Base { type: 'hero'; kicker: string; pill: string; crumb: boolean; title: string; sub: string; buttons: ButtonSpec[]; note: string; media: string | null; alt: string; size: 'large' | 'small'; photoRemoved?: boolean }
export interface HeadingBlock extends Base { type: 'heading'; text: string; level: 2 | 3; eyebrow?: string; big?: boolean }
export const TEXT_STYLES = ['plain', 'lead', 'small', 'ticks', 'chips', 'lines'] as const
export interface TextBlock extends Base { type: 'text'; text: string; style?: (typeof TEXT_STYLES)[number] }
export interface ImageBlock extends Base { type: 'image'; media: string | null; alt: string; caption: string; photoRemoved?: boolean }
export interface ButtonBlock extends Base { type: 'button'; label: string; link: Link | null; url?: string; style?: ButtonStyle }
export const CARD_STYLES = ['plain', 'icon', 'number', 'person', 'quote', 'step', 'doc'] as const
export const CARD_ICONS = ['award', 'play', 'heart', 'school', 'users', 'hands', 'home', 'map-pin', 'check', 'star', 'book', 'trophy', 'calendar', 'file', 'folder', 'shield', 'smile', 'sun'] as const
export interface CardItem { title: string; text: string; media: string | null; alt: string; link: Link | null; url?: string; photoRemoved?: boolean; kicker?: string; subtitle?: string; icon?: string; number?: string; unconfirmed?: boolean; note?: string }
export interface CardsBlock extends Base { type: 'cards'; items: CardItem[]; style?: (typeof CARD_STYLES)[number] }
export interface FaqBlock extends Base { type: 'faq'; items: { q: string; a: string }[] }
/** A figure not yet checked: shown "to be confirmed", with a note in the editor (e.g. "Check with Harry"). */
export interface StatItem { value: string; label: string; url: string; unconfirmed?: boolean; note?: string }
export const STATS_STYLES = ['tiles', 'band', 'list', 'chips'] as const
export interface StatsBlock extends Base { type: 'stats'; items: StatItem[]; style?: (typeof STATS_STYLES)[number]; sources?: string }
export interface QuoteBlock extends Base { type: 'quote'; quotes: string[]; who: string; unconfirmed?: boolean; note?: string }
export const CALLOUT_STYLES = ['red', 'dark', 'light', 'card'] as const
export interface CalloutBlock extends Base { type: 'callout'; kicker: string; title: string; text: string; buttons: ButtonSpec[]; small: string; style: (typeof CALLOUT_STYLES)[number] }
export interface LogosBlock extends Base { type: 'logos'; title: string; items: { media: string | null; alt: string; link: Link | null; photoRemoved?: boolean }[] }
export interface FormBlock extends Base { type: 'form'; form: 'contact'; intro: string }
export interface SessionsBlock extends Base { type: 'sessions'; intro: string }
export interface NoticeBlock extends Base { type: 'notice'; title?: string; text: string; until: string }
export interface SocialBlock extends Base { type: 'social' }
export type Block = HeroBlock | HeadingBlock | TextBlock | ImageBlock | ButtonBlock | CardsBlock | FaqBlock | StatsBlock | QuoteBlock | CalloutBlock | LogosBlock | FormBlock | SessionsBlock | NoticeBlock | SocialBlock

export const BLOCK_LABELS: Record<BlockType, string> = {
  hero: 'Hero (top of page)', heading: 'Heading', text: 'Text', image: 'Image', button: 'Button or link', cards: 'Cards', faq: 'Questions and answers',
  stats: 'Stats', quote: 'Quote', callout: 'Call to action', logos: 'Logos', form: 'Contact form', sessions: 'Sessions (from Venues)', notice: 'Notice', social: 'Social links',
}

export const LIMITS = { blocks: 100, heading: 120, text: 6000, alt: 250, caption: 200, label: 60, cards: 12, cardTitle: 80, cardText: 1500, faq: 30, q: 200, a: 2000, stats: 8, statValue: 20, statLabel: 160, notice: 600, intro: 600, url: 500, seoTitle: 60, seoDescription: 160, pageTitle: 60, path: 60, kicker: 80, heroTitle: 120, heroSub: 600, buttons: 4, quotes: 4, quote: 600, logos: 24, note: 120, sources: 300 }

export interface BlockContext {
  /** Hosts this site may not link to (and their subdomains). */
  blockedHosts: string[]
  /** Join / Parent app buttons allowed (the site's org runs a portal). */
  portalLinks: boolean
  /** The ids of this site's pages, for page links. */
  pageIds: string[]
}
export interface BlockProblem { blockId: string | null; field: string; message: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim() : '').slice(0, max)
const line = (v: unknown, max: number) => str(v, max).replace(/\s+/g, ' ')
const id = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : null)
export const newBlockId = () => `b${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`

/** A URL a link may point to, normalised, or why not. */
export function checkUrl(raw: string, blockedHosts: string[]): { url: string } | { error: string } {
  const s = raw.trim()
  if (!s) return { error: 'Add a web address.' }
  if (s.length > LIMITS.url) return { error: 'That web address is too long.' }
  if (/^mailto:/i.test(s)) {
    return /^mailto:[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"?]+$/i.test(s) ? { url: s } : { error: 'That email link doesn’t look right (mailto:name@example.org).' }
  }
  if (/^tel:/i.test(s)) return /^tel:\+?[0-9 ()-]{6,24}$/.test(s) ? { url: s.replace(/\s+/g, '') } : { error: 'That phone link doesn’t look right (tel:01234 567890).' }
  if (!/^https?:\/\//i.test(s)) return { error: 'Links must start https://, http://, mailto: or tel:' }
  let u: URL
  try { u = new URL(s) } catch { return { error: 'That web address doesn’t look right.' } }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || u.username || u.password) return { error: 'That web address doesn’t look right.' }
  const host = u.hostname.toLowerCase()
  for (const b of blockedHosts) if (host === b || host.endsWith(`.${b}`)) return { error: `This site can’t link to ${b}.` }
  return { url: u.toString() }
}

/** An in-page link in text: [words](#section). */
export const ANCHOR = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const anchorOk = (v: unknown) => (typeof v === 'string' && v.length <= 40 && ANCHOR.test(v) ? v : '')

/** Every [words](link) in text: each link checked; unsafe ones are refused, not rewritten. */
export function textLinkProblem(text: string, blockedHosts: string[]): string | null {
  for (const m of text.matchAll(/\]\(\s*([^)\s]*)\s*\)/g)) {
    if (m[1].startsWith('#') && anchorOk(m[1].slice(1))) continue
    const r = checkUrl(m[1], blockedHosts)
    if ('error' in r) return r.error
  }
  // A bare address in text is shown as text, but still mustn't be a blocked one.
  for (const m of text.matchAll(/https?:\/\/([^/\s:?#)\]]+)/gi)) {
    const host = m[1].toLowerCase()
    for (const b of blockedHosts) if (host === b || host.endsWith(`.${b}`)) return `This site can’t link to ${b}.`
  }
  return null
}

function cleanLink(raw: unknown, ctx: BlockContext, at: (field: string, message: string) => void, field: string): Link | null {
  const o = (raw ?? null) as Record<string, unknown> | null
  if (!o || typeof o !== 'object') return null
  if (o.kind === 'page') {
    const p = typeof o.page === 'string' && UUID.test(o.page) ? o.page.toLowerCase() : null
    if (!p || !ctx.pageIds.includes(p)) { at(field, 'Choose a page on this site.'); return null }
    return { kind: 'page', page: p }
  }
  if (o.kind === 'anchor') {
    const a = anchorOk(o.anchor)
    if (!a) { at(field, 'Choose a section on this page.'); return null }
    return { kind: 'anchor', anchor: a }
  }
  if (o.kind === 'join' || o.kind === 'app') {
    if (!ctx.portalLinks) { at(field, 'This site can’t have Join or Parent app buttons.'); return null }
    return { kind: o.kind }
  }
  if (o.kind === 'url') {
    const r = checkUrl(String(o.url ?? ''), ctx.blockedHosts)
    if ('error' in r) { at(field, r.error); return { kind: 'url', url: String(o.url ?? '').slice(0, LIMITS.url) } }
    return { kind: 'url', url: r.url }
  }
  return null
}
// The database scans every "url" key for its scheme and blocked hosts, so a url link
// keeps its address under "url" too.
const withUrl = <T extends { link: Link | null }>(x: T): T & { url?: string } => (x.link?.kind === 'url' ? { ...x, url: x.link.url } : x)

const media = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : null)
const isoDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : '')

/**
 * Blocks as they may be saved: unknown types and fields dropped, text trimmed and capped,
 * and every rule checked. Problems are listed (with the block and field) rather than
 * silently fixed, so the editor can show them; a page with problems isn't saved.
 */
export function cleanBlocks(raw: unknown, ctx: BlockContext): { blocks: Block[]; problems: BlockProblem[] } {
  const problems: BlockProblem[] = []
  const blocks: Block[] = []
  const list = Array.isArray(raw) ? raw : []
  if (list.length > LIMITS.blocks) problems.push({ blockId: null, field: 'blocks', message: `A page can have at most ${LIMITS.blocks} blocks.` })
  const seen = new Set<string>()
  for (const r of list.slice(0, LIMITS.blocks)) {
    const o = (r ?? {}) as Record<string, unknown>
    if (typeof o !== 'object' || !BLOCK_TYPES.includes(o.type as BlockType)) { problems.push({ blockId: null, field: 'type', message: 'Unknown block.' }); continue }
    let bid = id(o.id)
    if (!bid || seen.has(bid)) bid = newBlockId()
    seen.add(bid)
    const at = (field: string, message: string) => problems.push({ blockId: bid, field, message })
    const anchor = anchorOk(o.anchor)
    const base = {
      id: bid, ...(o.hidden === true ? { hidden: true } : {}),
      ...(BANDS.includes(o.band as Band) ? { band: o.band as Band } : {}),
      ...(o.column === 'left' || o.column === 'right' ? { column: o.column as 'left' | 'right' } : {}),
      ...(o.align === 'center' ? { align: 'center' as const } : {}),
      ...(anchor ? { anchor } : {}),
    }
    const t = o.type as BlockType
    const buttons = (raw: unknown, field: string): ButtonSpec[] => (Array.isArray(raw) ? raw : []).slice(0, LIMITS.buttons).map((x, i) => {
      const b = (x ?? {}) as Record<string, unknown>
      const label = line(b.label, LIMITS.label)
      if (!label) at(`${field}.${i}.label`, 'Write the button’s words.')
      const link = cleanLink(b.link, ctx, at, `${field}.${i}.link`)
      if (!link && !problems.some(p => p.blockId === bid && p.field === `${field}.${i}.link`)) at(`${field}.${i}.link`, 'Choose where the button goes.')
      return { label, link, style: BUTTON_STYLES.includes(b.style as ButtonStyle) ? b.style as ButtonStyle : 'primary' }
    })
    const flag = (x: Record<string, unknown>) => (x.unconfirmed === true ? { unconfirmed: true, ...(line(x.note, LIMITS.note) ? { note: line(x.note, LIMITS.note) } : {}) } : {})
    const textCheck = (text: string, field: string) => { const lp = textLinkProblem(text, ctx.blockedHosts); if (lp) at(field, lp) }
    if (t === 'hero') {
      const title = line(o.title, LIMITS.heroTitle)
      if (!title) at('title', 'Write the main title.')
      const m = media(o.media)
      const alt = line(o.alt, LIMITS.alt)
      if (m && !alt) at('alt', 'Describe the photo for people who can’t see it (alt text).')
      const sub = str(o.sub, LIMITS.heroSub)
      textCheck(sub, 'sub')
      blocks.push({ ...base, type: t, kicker: line(o.kicker, LIMITS.kicker), pill: line(o.pill, 200), crumb: o.crumb === true, title, sub, buttons: buttons(o.buttons, 'buttons'),
        note: line(o.note, 300), media: m, alt, size: o.size === 'small' ? 'small' : 'large', ...(!m && o.photoRemoved === true ? { photoRemoved: true } : {}) })
    } else if (t === 'quote') {
      const quotes = (Array.isArray(o.quotes) ? o.quotes : []).map(q => str(q, LIMITS.quote)).filter(Boolean).slice(0, LIMITS.quotes)
      if (!quotes.length) at('quotes', 'Write the quote.')
      blocks.push({ ...base, type: t, quotes, who: line(o.who, 160), ...flag(o) })
    } else if (t === 'callout') {
      const title = line(o.title, LIMITS.heading)
      const text = str(o.text, LIMITS.text)
      if (!title && !text) at('title', 'Give it a title or some text.')
      textCheck(text, 'text')
      blocks.push({ ...base, type: t, kicker: line(o.kicker, LIMITS.kicker), title, text, buttons: buttons(o.buttons, 'buttons'), small: line(o.small, 300), style: CALLOUT_STYLES.includes(o.style as CalloutBlock['style']) ? o.style as CalloutBlock['style'] : 'red' })
    } else if (t === 'logos') {
      const items = (Array.isArray(o.items) ? o.items : []).slice(0, LIMITS.logos).map((x, i) => {
        const c = (x ?? {}) as Record<string, unknown>
        const m = media(c.media), alt = line(c.alt, LIMITS.alt)
        if (!m && c.photoRemoved !== true) at(`items.${i}.media`, 'Choose the logo from the library.')
        if (m && !alt) at(`items.${i}.alt`, 'Name the logo (alt text).')
        return { media: m, alt, link: cleanLink(c.link, ctx, at, `items.${i}.link`), ...(!m && c.photoRemoved === true ? { photoRemoved: true } : {}) }
      })
      if (!items.length) at('items', 'Add at least one logo.')
      blocks.push({ ...base, type: t, title: line(o.title, LIMITS.heading), items })
    } else if (t === 'heading') {
      const text = line(o.text, LIMITS.heading)
      const eyebrow = line(o.eyebrow, LIMITS.kicker)
      if (!text && !eyebrow) at('text', 'Write the heading.')
      blocks.push({ ...base, type: t, text, level: o.level === 3 ? 3 : 2, ...(eyebrow ? { eyebrow } : {}), ...(o.big === true ? { big: true } : {}) })
    } else if (t === 'text') {
      const text = str(o.text, LIMITS.text)
      if (!text) at('text', 'Write some text, or remove this block.')
      const lp = textLinkProblem(text, ctx.blockedHosts)
      if (lp) at('text', lp)
      const style = TEXT_STYLES.includes(o.style as NonNullable<TextBlock['style']>) && o.style !== 'plain' ? { style: o.style as NonNullable<TextBlock['style']> } : {}
      blocks.push({ ...base, type: t, text, ...style })
    } else if (t === 'image') {
      const m = media(o.media)
      const alt = line(o.alt, LIMITS.alt)
      const removed = !m && o.photoRemoved === true
      if (!m && !removed) at('media', 'Choose a photo from the library.')
      if (m && !alt) at('alt', 'Describe the photo for people who can’t see it (alt text).')
      blocks.push({ ...base, type: t, media: m, alt, caption: line(o.caption, LIMITS.caption), ...(removed ? { photoRemoved: true } : {}) })
    } else if (t === 'button') {
      const label = line(o.label, LIMITS.label)
      if (!label) at('label', 'Write the button’s words.')
      const link = cleanLink(o.link, ctx, at, 'link')
      if (!link && !problems.some(p => p.blockId === bid && p.field === 'link')) at('link', 'Choose where the button goes.')
      blocks.push(withUrl({ ...base, type: t, label, link, ...(BUTTON_STYLES.includes(o.style as ButtonStyle) && o.style !== 'primary' ? { style: o.style as ButtonStyle } : {}) }))
    } else if (t === 'cards') {
      const items = (Array.isArray(o.items) ? o.items : []).slice(0, LIMITS.cards).map((x, i) => {
        const c = (x ?? {}) as Record<string, unknown>
        const m = media(c.media)
        const alt = line(c.alt, LIMITS.alt)
        const title = line(c.title, LIMITS.cardTitle)
        const text = str(c.text, LIMITS.cardText)
        if (!title && !text) at(`items.${i}.title`, 'Give the card a title or some text.')
        if (m && !alt) at(`items.${i}.alt`, 'Describe the card’s photo (alt text).')
        const lp = textLinkProblem(text, ctx.blockedHosts)
        if (lp) at(`items.${i}.text`, lp)
        const link = cleanLink(c.link, ctx, at, `items.${i}.link`)
        const opt = (k: string, max: number) => { const v = line(c[k], max); return v ? { [k]: v } : {} }
        const icon = CARD_ICONS.includes(c.icon as (typeof CARD_ICONS)[number]) ? { icon: c.icon as string } : {}
        return withUrl({ title, text, media: m, alt, link, ...(!m && c.photoRemoved === true ? { photoRemoved: true } : {}), ...opt('kicker', LIMITS.kicker), ...opt('subtitle', 120), ...opt('number', 8), ...icon, ...flag(c) })
      })
      if (!items.length) at('items', 'Add at least one card.')
      blocks.push({ ...base, type: t, items, ...(CARD_STYLES.includes(o.style as NonNullable<CardsBlock['style']>) && o.style !== 'plain' ? { style: o.style as NonNullable<CardsBlock['style']> } : {}) })
    } else if (t === 'faq') {
      const items = (Array.isArray(o.items) ? o.items : []).slice(0, LIMITS.faq).map((x, i) => {
        const c = (x ?? {}) as Record<string, unknown>
        const q = line(c.q, LIMITS.q), a = str(c.a, LIMITS.a)
        if (!q || !a) at(`items.${i}`, 'Each question needs an answer.')
        const lp = textLinkProblem(a, ctx.blockedHosts)
        if (lp) at(`items.${i}.a`, lp)
        return { q, a }
      })
      if (!items.length) at('items', 'Add at least one question.')
      blocks.push({ ...base, type: t, items })
    } else if (t === 'stats') {
      const items = (Array.isArray(o.items) ? o.items : []).slice(0, LIMITS.stats).map((x, i) => {
        const c = (x ?? {}) as Record<string, unknown>
        const value = line(c.value, LIMITS.statValue), label = line(c.label, LIMITS.statLabel)
        if (!value || !label) at(`items.${i}`, 'Each figure needs a number and a label.')
        let url = line(c.url, LIMITS.url)
        if (url) { const r = checkUrl(url, ctx.blockedHosts); if ('error' in r) at(`items.${i}.url`, r.error); else url = r.url }
        return { value, label, url, ...flag(c) }
      })
      if (!items.length) at('items', 'Add at least one figure.')
      const sources = line(o.sources, LIMITS.sources)
      blocks.push({ ...base, type: t, items, ...(STATS_STYLES.includes(o.style as NonNullable<StatsBlock['style']>) && o.style !== 'tiles' ? { style: o.style as NonNullable<StatsBlock['style']> } : {}), ...(sources ? { sources } : {}) })
    } else if (t === 'form') {
      blocks.push({ ...base, type: t, form: 'contact', intro: str(o.intro, LIMITS.intro) })
    } else if (t === 'sessions') {
      blocks.push({ ...base, type: t, intro: str(o.intro, LIMITS.intro) })
    } else if (t === 'notice') {
      const text = str(o.text, LIMITS.notice)
      if (!text) at('text', 'Write the notice.')
      // No end date: it stays until it's removed.
      const until = isoDate(o.until)
      if (o.until && !until) at('until', 'That date doesn’t look right.')
      const lp = textLinkProblem(text, ctx.blockedHosts)
      if (lp) at('text', lp)
      const title = line(o.title, LIMITS.heading)
      blocks.push({ ...base, type: t, ...(title ? { title } : {}), text, until })
    } else if (t === 'social') {
      blocks.push({ ...base, type: t })
    }
  }
  return { blocks, problems }
}

/** Every library image a page's blocks use. */
export function blockMedia(blocks: Block[]): string[] {
  const out = new Set<string>()
  for (const b of blocks) {
    if (b.type === 'image' && b.media) out.add(b.media)
    if (b.type === 'cards') for (const c of b.items) if (c.media) out.add(c.media)
    if (b.type === 'hero' && b.media) out.add(b.media)
    if (b.type === 'logos') for (const c of b.items) if (c.media) out.add(c.media)
  }
  return [...out]
}

/** An empty block of a type, for the "Add a block" menu. */
export function emptyBlock(type: BlockType): Block {
  const bid = newBlockId()
  switch (type) {
    case 'heading': return { id: bid, type, text: '', level: 2 }
    case 'text': return { id: bid, type, text: '' }
    case 'image': return { id: bid, type, media: null, alt: '', caption: '' }
    case 'button': return { id: bid, type, label: '', link: null }
    case 'cards': return { id: bid, type, items: [{ title: '', text: '', media: null, alt: '', link: null }] }
    case 'faq': return { id: bid, type, items: [{ q: '', a: '' }] }
    case 'stats': return { id: bid, type, items: [{ value: '', label: '', url: '' }] }
    case 'form': return { id: bid, type, form: 'contact', intro: '' }
    case 'sessions': return { id: bid, type, intro: '' }
    case 'notice': return { id: bid, type, text: '', until: '' }
    case 'social': return { id: bid, type }
    case 'hero': return { id: bid, type, kicker: '', pill: '', crumb: false, title: '', sub: '', buttons: [], note: '', media: null, alt: '', size: 'large' }
    case 'quote': return { id: bid, type, quotes: [''], who: '' }
    case 'callout': return { id: bid, type, kicker: '', title: '', text: '', buttons: [], small: '', style: 'red' }
    case 'logos': return { id: bid, type, title: '', items: [] }
  }
}

/** Figures and quotes marked "to be confirmed", for the editor's checklist and the publish rule. */
export function unconfirmedItems(blocks: Block[]): { blockId: string; what: string; note: string }[] {
  const out: { blockId: string; what: string; note: string }[] = []
  for (const b of blocks) {
    if (b.type === 'stats') for (const s of b.items) if (s.unconfirmed) out.push({ blockId: b.id, what: `${s.value} ${s.label}`.trim(), note: s.note ?? '' })
    if (b.type === 'cards') for (const c of b.items) if (c.unconfirmed) out.push({ blockId: b.id, what: c.title || c.text.slice(0, 60), note: c.note ?? '' })
    if (b.type === 'quote' && b.unconfirmed) out.push({ blockId: b.id, what: `“${(b.quotes[0] ?? '').slice(0, 60)}”`, note: b.note ?? '' })
  }
  return out
}

// ─── Page details ───────────────────────────────────────────────────────────
export const RESERVED_PATHS = ['media', 'assets', 'api', 'admin', 'sitemap.xml', 'robots.txt']
/** A page address from what's typed: lower case, letters, numbers and single hyphens. '' is the home page. */
export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, LIMITS.path).replace(/-+$/g, '')

export interface PageDetails { path: string; title: string; seoTitle: string; seoDescription: string; inMenu: boolean; hidden: boolean }
export function cleanPageDetails(raw: Record<string, unknown>): { details: PageDetails; problems: BlockProblem[] } {
  const problems: BlockProblem[] = []
  const path = typeof raw.path === 'string' ? raw.path.trim() : ''
  if (path !== '' && (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(path) || path.length > LIMITS.path)) problems.push({ blockId: null, field: 'path', message: 'Page addresses use lower-case letters, numbers and single hyphens.' })
  if (RESERVED_PATHS.includes(path)) problems.push({ blockId: null, field: 'path', message: 'That address is kept for the site itself. Choose another.' })
  const title = line(raw.title, LIMITS.pageTitle)
  if (!title) problems.push({ blockId: null, field: 'title', message: 'Give the page a name for the menu.' })
  const seoTitle = line(raw.seoTitle, 200), seoDescription = line(raw.seoDescription, 400)
  if (seoTitle.length > LIMITS.seoTitle) problems.push({ blockId: null, field: 'seoTitle', message: `Search titles can be at most ${LIMITS.seoTitle} characters.` })
  if (seoDescription.length > LIMITS.seoDescription) problems.push({ blockId: null, field: 'seoDescription', message: `Descriptions can be at most ${LIMITS.seoDescription} characters.` })
  return { details: { path, title, seoTitle: seoTitle.slice(0, LIMITS.seoTitle), seoDescription: seoDescription.slice(0, LIMITS.seoDescription), inMenu: raw.inMenu !== false, hidden: raw.hidden === true }, problems }
}
