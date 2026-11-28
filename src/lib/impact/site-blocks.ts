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

export const BLOCK_TYPES = ['heading', 'text', 'image', 'button', 'cards', 'faq', 'stats', 'form', 'sessions', 'notice', 'social'] as const
export type BlockType = (typeof BLOCK_TYPES)[number]

export interface LinkTarget { kind: 'page'; page: string } // a page on this site, by id
export type Link = LinkTarget | { kind: 'url'; url: string } | { kind: 'join' } | { kind: 'app' }

interface Base { id: string; type: BlockType; hidden?: boolean }
export interface HeadingBlock extends Base { type: 'heading'; text: string; level: 2 | 3 }
export interface TextBlock extends Base { type: 'text'; text: string }
export interface ImageBlock extends Base { type: 'image'; media: string | null; alt: string; caption: string; photoRemoved?: boolean }
export interface ButtonBlock extends Base { type: 'button'; label: string; link: Link | null; url?: string }
export interface CardItem { title: string; text: string; media: string | null; alt: string; link: Link | null; url?: string; photoRemoved?: boolean }
export interface CardsBlock extends Base { type: 'cards'; items: CardItem[] }
export interface FaqBlock extends Base { type: 'faq'; items: { q: string; a: string }[] }
export interface StatsBlock extends Base { type: 'stats'; items: { value: string; label: string; url: string }[] }
export interface FormBlock extends Base { type: 'form'; form: 'contact'; intro: string }
export interface SessionsBlock extends Base { type: 'sessions'; intro: string }
export interface NoticeBlock extends Base { type: 'notice'; text: string; until: string }
export interface SocialBlock extends Base { type: 'social' }
export type Block = HeadingBlock | TextBlock | ImageBlock | ButtonBlock | CardsBlock | FaqBlock | StatsBlock | FormBlock | SessionsBlock | NoticeBlock | SocialBlock

export const BLOCK_LABELS: Record<BlockType, string> = {
  heading: 'Heading', text: 'Text', image: 'Image', button: 'Button or link', cards: 'Cards', faq: 'Questions and answers',
  stats: 'Stats', form: 'Contact form', sessions: 'Sessions (from Venues)', notice: 'Notice', social: 'Social links',
}

export const LIMITS = { blocks: 100, heading: 120, text: 6000, alt: 250, caption: 200, label: 60, cards: 12, cardTitle: 80, cardText: 600, faq: 30, q: 200, a: 2000, stats: 4, statValue: 20, statLabel: 80, notice: 400, intro: 600, url: 500, seoTitle: 60, seoDescription: 160, pageTitle: 60, path: 60 }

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

/** Every [words](link) in text: each link checked; unsafe ones are refused, not rewritten. */
export function textLinkProblem(text: string, blockedHosts: string[]): string | null {
  for (const m of text.matchAll(/\]\(\s*([^)\s]*)\s*\)/g)) {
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
    const base = { id: bid, ...(o.hidden === true ? { hidden: true } : {}) }
    const t = o.type as BlockType
    if (t === 'heading') {
      const text = line(o.text, LIMITS.heading)
      if (!text) at('text', 'Write the heading.')
      blocks.push({ ...base, type: t, text, level: o.level === 3 ? 3 : 2 })
    } else if (t === 'text') {
      const text = str(o.text, LIMITS.text)
      if (!text) at('text', 'Write some text, or remove this block.')
      const lp = textLinkProblem(text, ctx.blockedHosts)
      if (lp) at('text', lp)
      blocks.push({ ...base, type: t, text })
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
      blocks.push(withUrl({ ...base, type: t, label, link }))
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
        return withUrl({ title, text, media: m, alt, link, ...(!m && c.photoRemoved === true ? { photoRemoved: true } : {}) })
      })
      if (!items.length) at('items', 'Add at least one card.')
      blocks.push({ ...base, type: t, items })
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
        return { value, label, url }
      })
      if (!items.length) at('items', 'Add at least one figure.')
      blocks.push({ ...base, type: t, items })
    } else if (t === 'form') {
      blocks.push({ ...base, type: t, form: 'contact', intro: str(o.intro, LIMITS.intro) })
    } else if (t === 'sessions') {
      blocks.push({ ...base, type: t, intro: str(o.intro, LIMITS.intro) })
    } else if (t === 'notice') {
      const text = str(o.text, LIMITS.notice)
      if (!text) at('text', 'Write the notice.')
      const until = isoDate(o.until)
      if (!until) at('until', 'Choose the last day the notice shows.')
      const lp = textLinkProblem(text, ctx.blockedHosts)
      if (lp) at('text', lp)
      blocks.push({ ...base, type: t, text, until })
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
  }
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
