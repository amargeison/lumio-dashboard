// A site's pages as plain static files: HTML for each page, one stylesheet, one small
// script (the contact form and notices' end dates), sitemap.xml and robots.txt. Pure, so
// the editor's live preview and Publish produce the same page.
//
// Everything typed is escaped. Text markup is the small set in site-blocks.ts; links are
// checked again here and an unsafe one is shown as plain words. Links between pages are
// relative, so the published folder works wherever it's served from ("Download site").
// Nothing is styled inline (the preview address's security policy forbids it): the look
// is the base stylesheet below plus the site's design, which Lumio sets (colours, font,
// logo, header and footer, and its own CSS).
//
// A page is a run of full-width sections. A new section starts at a hero, wherever the
// background band changes, and at a block with an anchor name. Blocks marked left/right
// sit side by side in two columns.

import { checkUrl, anchorOk, type Band, type Block, type ButtonSpec, type ButtonStyle, type Link } from './site-blocks'
import { iconSvg } from './site-icons'
import { FONT_STACKS, fontFaces } from './site-fonts'

export interface DesignLink { label: string; link: Link; style?: ButtonStyle }
export interface SiteDesign {
  colours?: { primary?: string; dark?: string; background?: string; soft?: string; text?: string }
  font?: 'system' | 'segoe' | 'serif' | 'poppins' | 'rounded'
  /** https address of the logo (or a path on lumiosports.com). logoMedia (a library image) wins. */
  logo?: string
  logoMedia?: string
  logoAlt?: string
  footerLogoMedia?: string
  faviconMedia?: string
  tagline?: string
  /** A plain line in the footer. */
  footer?: string
  /** Footer text, with the text markup (**bold**, links). */
  footerText?: string
  footerColumns?: { title: string; links: DesignLink[] }[]
  /** The page menu again in the footer. */
  footerPages?: boolean
  /** Replaces "© <year> <site name>". {year} is filled in. */
  copyright?: string
  barLinks?: DesignLink[]
  /** Replaces the page menu in the header. */
  nav?: DesignLink[]
  navButtons?: DesignLink[]
  /** A thin strip above the header. */
  ribbon?: string
  /** Lumio's own stylesheet for this site, after the base one. */
  css?: string
}
export interface RenderSite {
  name: string
  publicUrl: string            // ends with '/'
  noindex: boolean
  design: SiteDesign
  blockedHosts: string[]
  /** Join and Parent app addresses, when the site may have them. */
  portal: { join: string; app: string } | null
  /** The contact form's endpoint (absolute). */
  formEndpoint: string
  fallbackPhone: string | null
}
export interface RenderPage { id: string; path: string; title: string; seoTitle: string; seoDescription: string; blocks: Block[] }
export interface MenuPage { id: string; path: string; title: string; inMenu: boolean }
export interface SessionLine { name: string; town: string | null; day: string | null; time: string | null; bookingUrl: string | null; status: 'running' | 'coming_soon' }
export interface RenderContext {
  /** Published pages, in menu order (links to pages not here are dropped). */
  pages: MenuPage[]
  /** Library images (block photos and the design's logo/favicon): published → 'media/<id>.webp' paths; preview → signed links. */
  images: Record<string, { src: string; width: number; height: number }>
  sessions: SessionLine[]
  social: Record<string, string | undefined>
  today: string
  mode: 'publish' | 'preview'
}

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const hex = (v: string | undefined, d: string) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : d)
const SOCIAL: [string, string][] = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['youtube', 'YouTube'], ['tiktok', 'TikTok'], ['linkedin', 'LinkedIn']]

/** The folder depth of a page: '' is the home page (index.html), 'about' is about/index.html. */
const prefixFor = (path: string) => (path ? '../' : '')
export const pageFile = (path: string) => (path ? `${path}/index.html` : 'index.html')

function inline(raw: string, site: RenderSite): string {
  // Links first, on the raw text; everything between them is escaped, then bold/italic.
  const out: string[] = []
  let last = 0
  const fmt = (s: string) => esc(s).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])_([^_\n]+)_(?=[\s.,;:!?)]|$)/g, '$1<em>$2</em>')
  for (const m of raw.matchAll(/\[([^\]\n]{1,200})\]\(\s*([^)\s]{1,500})\s*\)/g)) {
    out.push(fmt(raw.slice(last, m.index)))
    if (m[2].startsWith('#') && anchorOk(m[2].slice(1))) out.push(`<a href="#${m[2].slice(1)}">${fmt(m[1])}</a>`)
    else {
      const r = checkUrl(m[2], site.blockedHosts)
      out.push('url' in r ? `<a href="${esc(r.url)}"${/^https?:/i.test(r.url) ? ' rel="noopener"' : ''}>${fmt(m[1])}</a>` : fmt(m[1]))
    }
    last = (m.index ?? 0) + m[0].length
  }
  out.push(fmt(raw.slice(last)))
  return out.join('').replace(/\n/g, '<br>')
}
/** Paragraphs and "- " lists. */
export function richText(raw: string, site: RenderSite): string {
  return raw.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => {
    const lines = p.split('\n')
    if (lines.every(l => /^\s*[-•]\s+/.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''), site)}</li>`).join('')}</ul>`
    return `<p>${inline(p, site)}</p>`
  }).join('')
}
/** A title where **words** are picked out in the accent colour. */
const accentTitle = (t: string) => esc(t).replace(/\*\*([^*\n]+)\*\*/g, '<span class="accent">$1</span>')

function href(link: Link | null, site: RenderSite, ctx: RenderContext, from: string): string | null {
  if (!link) return null
  if (link.kind === 'url') { const r = checkUrl(link.url, site.blockedHosts); return 'url' in r ? r.url : null }
  if (link.kind === 'join') return site.portal?.join ?? null
  if (link.kind === 'app') return site.portal?.app ?? null
  if (link.kind === 'anchor') return anchorOk(link.anchor) ? `#${link.anchor}` : null
  const p = ctx.pages.find(x => x.id === link.page)
  if (!p) return null
  if (ctx.mode === 'preview') return `#page-${p.path || 'home'}`
  return `${prefixFor(from)}${p.path ? `${p.path}/` : ''}` || './'
}
const BTN_CLASS: Record<ButtonStyle, string> = { primary: 'btn', secondary: 'btn alt', dark: 'btn dark', light: 'btn light', ghost: 'btn ghost' }
const button = (b: { label: string; link: Link | null; style?: ButtonStyle }, site: RenderSite, ctx: RenderContext, from: string) => {
  const h = href(b.link, site, ctx, from)
  return h ? `<a class="${BTN_CLASS[b.style ?? 'primary']}" href="${esc(h)}"${/^https?:/.test(h) ? ' rel="noopener"' : ''}>${esc(b.label)}</a>` : ''
}
const buttons = (bs: ButtonSpec[], site: RenderSite, ctx: RenderContext, from: string) => { const h = bs.map(b => button(b, site, ctx, from)).join(''); return h ? `<div class="cta">${h}</div>` : '' }

function img(id: string | null | undefined, alt: string, ctx: RenderContext, cls = '', lazy = true) {
  const i = id ? ctx.images[id] : null
  if (!i) return ''
  return `<img src="${esc(i.src)}" alt="${esc(alt)}" width="${i.width}" height="${i.height}"${lazy ? ' loading="lazy"' : ''} decoding="async"${cls ? ` class="${cls}"` : ''}>`
}
const tbc = '<span class="tbc">To be confirmed</span>'
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()

function block(b: Block, site: RenderSite, ctx: RenderContext, page: RenderPage): string {
  switch (b.type) {
    case 'hero': {
      const crumb = b.crumb ? `<div class="crumb">Home · ${esc(page.title)}</div>` : ''
      return `${b.media && ctx.images[b.media] ? img(b.media, b.alt, ctx, 'hero-bg', false) : ''}<div class="wrap">${crumb}`
        + `${b.kicker ? `<div class="eyebrow">${esc(b.kicker)}</div>` : ''}${b.pill ? `<span class="pill"><span class="dot"></span>${esc(b.pill)}</span>` : ''}`
        + `<h1>${accentTitle(b.title)}</h1>${b.sub ? `<p class="sub">${inline(b.sub, site)}</p>` : ''}${buttons(b.buttons, site, ctx, page.path)}${b.note ? `<p class="hnote">${esc(b.note)}</p>` : ''}</div>`
    }
    case 'heading': {
      const h = !b.text ? '' : b.level === 3 ? `<h3>${esc(b.text)}</h3>` : `<h2${b.big ? ' class="big"' : ''}>${esc(b.text)}</h2>`
      return `${b.eyebrow ? `<span class="eyebrow">${esc(b.eyebrow)}</span>` : ''}${h}`
    }
    case 'text':
      // "lines": one line each, a leading symbol (✉️, 📞) in its own little square.
      if (b.style === 'lines') return `<div class="text text-lines">${b.text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
        const m = l.match(/^(\S{1,4})\s+(.+)$/u)
        return m && !/[\p{L}\p{N}]/u.test(m[1]) ? `<div class="cline"><span class="ic" aria-hidden="true">${esc(m[1])}</span><span>${inline(m[2], site)}</span></div>` : `<div class="cline"><span>${inline(l, site)}</span></div>`
      }).join('')}</div>`
      return `<div class="text${b.style ? ` text-${b.style}` : ''}">${richText(b.text, site)}</div>`
    case 'image': {
      const i = img(b.media, b.alt, ctx)
      return i ? `<figure class="image">${i}${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>` : ''
    }
    case 'button': { const h = button(b, site, ctx, page.path); return h ? `<p class="button">${h}</p>` : '' }
    case 'cards': {
      const style = b.style ?? 'plain'
      return `<div class="cards cards-${style} n${Math.min(b.items.length, 4)}">${b.items.map((c, i) => {
        const h = href(c.link, site, ctx, page.path)
        const flag = c.unconfirmed ? tbc : ''
        if (style === 'doc') {
          const inner = `<span class="ic">${iconSvg(c.icon ?? 'file')}</span><span>${esc(c.title)}${c.subtitle || c.text ? `<small>${esc(c.subtitle || c.text)}</small>` : ''}</span>`
          return h ? `<a class="card doclink" href="${esc(h)}">${inner}</a>` : `<div class="card doclink">${inner}</div>`
        }
        if (style === 'quote') return `<figure class="card">${c.text ? `<blockquote>${richText(c.text, site)}</blockquote>` : ''}${c.title ? `<figcaption class="who">${esc(c.title)}</figcaption>` : ''}${flag}</figure>`
        if (style === 'person') return `<article class="card"><div class="top"><div class="avatar c${(i % 4) + 1}">${esc(c.number || initials(c.title))}</div><div><h3>${esc(c.title)}</h3>${c.subtitle ? `<div class="role">${esc(c.subtitle)}</div>` : ''}</div></div>${c.text ? richText(c.text, site) : ''}${flag}</article>`
        const lead = style === 'icon' ? `<div class="ic">${iconSvg(c.icon)}</div>` : style === 'number' ? `<div class="num">${esc(c.number ?? String(i + 1).padStart(2, '0'))}</div>` : ''
        return `<article class="card">${img(c.media, c.alt, ctx)}<div class="card-body">${lead}${c.kicker ? `<div class="kicker">${esc(c.kicker)}</div>` : ''}${c.title ? `<h3>${esc(c.title)}</h3>` : ''}${c.text ? richText(c.text, site) : ''}${flag}${h ? `<a class="card-link" href="${esc(h)}">Find out more<span class="sr"> about ${esc(c.title || 'this')}</span></a>` : ''}</div></article>`
      }).join('')}</div>`
    }
    case 'faq': return `<div class="faq">${b.items.map(q => `<details><summary>${esc(q.q)}</summary>${richText(q.a, site)}</details>`).join('')}</div>`
    case 'stats': return `<div class="stats stats-${b.style ?? 'tiles'}">${b.items.map(s => `<div class="stat"><div class="n">${esc(s.value)}</div><div class="l">${esc(s.label)}</div>${s.unconfirmed ? tbc : ''}${s.url ? (() => { const r = checkUrl(s.url, site.blockedHosts); return 'url' in r ? `<a class="stat-source" href="${esc(r.url)}" rel="noopener">Source</a>` : '' })() : ''}</div>`).join('')}</div>${b.sources ? `<p class="sources">${esc(b.sources)}</p>` : ''}`
    case 'quote': return `<figure class="quote"><div class="mark" aria-hidden="true">“</div>${b.quotes.map(q => `<blockquote>${esc(q)}</blockquote>`).join('')}${b.who ? `<figcaption class="who">${esc(b.who)}</figcaption>` : ''}${b.unconfirmed ? tbc : ''}</figure>`
    case 'callout': return `<div class="callout callout-${b.style}">${b.kicker ? `<div class="eyebrow">${esc(b.kicker)}</div>` : ''}${b.title ? `<h2>${esc(b.title)}</h2>` : ''}${b.text ? richText(b.text, site) : ''}${buttons(b.buttons, site, ctx, page.path)}${b.small ? `<div class="ways">${esc(b.small)}</div>` : ''}</div>`
    case 'logos': return `<div class="logos">${b.title ? `<div class="logos-title">${esc(b.title)}</div>` : ''}<ul>${b.items.map(l => { const i = img(l.media, l.alt, ctx); const h = href(l.link, site, ctx, page.path); return i ? `<li>${h ? `<a href="${esc(h)}" rel="noopener">${i}</a>` : i}</li>` : '' }).join('')}</ul></div>`
    case 'notice': {
      if (b.until && ctx.today > b.until) return ''
      return `<aside class="notice"${b.until ? ` data-until="${esc(b.until)}"` : ''}>${b.title ? `<h3>${esc(b.title)}</h3>` : ''}${richText(b.text, site)}</aside>`
    }
    case 'social': {
      const links = SOCIAL.map(([k, label]) => [label, ctx.social[k]] as const).filter(([, u]) => !!u && /^https:\/\//.test(u!))
      return links.length ? `<p class="social">${links.map(([label, u]) => `<a href="${esc(u!)}" rel="noopener">${label}</a>`).join(' ')}</p>` : ''
    }
    case 'sessions': {
      const running = ctx.sessions.filter(s => s.status === 'running')
      const soon = ctx.sessions.filter(s => s.status === 'coming_soon')
      const towns = new Map<string, SessionLine[]>()
      for (const s of running) { const t = s.town?.trim() || 'Other venues'; towns.set(t, [...(towns.get(t) ?? []), s]) }
      const groups = [...towns.entries()].sort(([a], [b2]) => a.localeCompare(b2)).map(([town, ls]) => `<h3>${esc(town)}</h3><ul class="sessions">${ls.map(s => {
        const when = [s.day, s.time].filter(Boolean).join(', ')
        const book = s.bookingUrl ? (() => { const r = checkUrl(s.bookingUrl!, site.blockedHosts); return 'url' in r ? ` <a href="${esc(r.url)}" rel="noopener">Book</a>` : '' })() : ''
        return `<li><strong>${esc(s.name)}</strong>${when ? ` · ${esc(when)}` : ''}${book}</li>`
      }).join('')}</ul>`).join('')
      return `<div class="sessions-block">${b.intro ? richText(b.intro, site) : ''}${groups || '<p>No sessions are listed just now.</p>'}${soon.length ? `<h3>Coming soon</h3><ul class="sessions">${soon.map(s => `<li>${esc(s.name)}${s.town ? `, ${esc(s.town)}` : ''}</li>`).join('')}</ul>` : ''}</div>`
    }
    case 'form': {
      const fb = site.fallbackPhone ? esc(site.fallbackPhone) : ''
      return `<div class="form-block">${b.intro ? richText(b.intro, site) : ''}`
        + `<form class="contact-form" method="post" action="${esc(site.formEndpoint)}" data-endpoint="${esc(site.formEndpoint)}"${fb ? ` data-fallback="${fb}"` : ''} novalidate>`
        + `<div class="row"><p><label for="cf-name-${b.id}">Your name</label><input id="cf-name-${b.id}" name="name" autocomplete="name" required maxlength="100"></p>`
        + `<p><label for="cf-email-${b.id}">Email</label><input id="cf-email-${b.id}" name="email" type="email" autocomplete="email" required maxlength="200"></p></div>`
        + `<p><label for="cf-org-${b.id}">Organisation (optional)</label><input id="cf-org-${b.id}" name="org" autocomplete="organization" maxlength="150"></p>`
        + `<p><label for="cf-msg-${b.id}">Message</label><textarea id="cf-msg-${b.id}" name="message" rows="6" required maxlength="5000"></textarea></p>`
        + `<p class="hp" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></p>`
        + `<input type="hidden" name="startedAt" value="">`
        + `<p><button class="btn" type="submit">Send message</button></p><p class="form-status" role="status" aria-live="polite"></p></form>`
        + `<noscript><p>The form needs JavaScript.${fb ? ` You can call us on ${fb}.` : ''}</p></noscript></div>`
    }
  }
}

/** Blocks → full-width sections (see the note at the top). */
function sections(page: RenderPage, site: RenderSite, ctx: RenderContext): string {
  const visible = page.blocks.filter(b => !b.hidden)
  type Sec = { band: Band | 'default'; anchor?: string; hero?: Block; items: (Block | { left: Block[]; right: Block[] })[] }
  const secs: Sec[] = []
  for (const b of visible) {
    const band = b.band ?? 'default'
    const cur = secs[secs.length - 1]
    if (b.type === 'hero') { secs.push({ band, anchor: b.anchor, hero: b, items: [] }); continue }
    if (!cur || cur.hero || cur.band !== band || (b.anchor && cur.items.length)) secs.push({ band, anchor: b.anchor, items: [] })
    const s = secs[secs.length - 1]
    if (b.column) {
      const last = s.items[s.items.length - 1]
      const cols = last && 'left' in last ? last : (s.items.push({ left: [], right: [] }), s.items[s.items.length - 1] as { left: Block[]; right: Block[] })
      cols[b.column].push(b)
    } else s.items.push(b)
  }
  const one = (b: Block) => { const h = block(b, site, ctx, page); return h && b.align === 'center' ? `<div class="center">${h}</div>` : h }
  const id = (a?: string) => (a ? ` id="${esc(a)}"` : '')
  const head = visible.some(b => b.type === 'hero') ? '' : `<section class="band band-default page-head"><div class="wrap"><h1>${esc(page.title)}</h1></div></section>`
  return head + secs.map(s => {
    if (s.hero) {
      const h = s.hero as Extract<Block, { type: 'hero' }>
      const photo = h.media && ctx.images[h.media]
      return `<section class="hero hero-${h.size}${photo ? ' hero-photo' : ''}${h.align === 'center' ? ' center' : ''} band-${s.band}"${id(s.anchor)}>${block(h, site, ctx, page)}</section>`
    }
    const body = s.items.map(it => ('left' in it ? `<div class="cols"><div class="col">${it.left.map(one).join('')}</div><div class="col">${it.right.map(one).join('')}</div></div>` : one(it))).join('\n')
    return `<section class="band band-${s.band}"${id(s.anchor)}><div class="wrap">${body}</div></section>`
  }).join('\n')
}

export function siteCss(d: SiteDesign, fontPrefix: string | null = ''): string {
  const c = d.colours ?? {}
  const primary = hex(c.primary, '#1f2937'), dark = hex(c.dark, '#111111'), bg = hex(c.background, '#ffffff'), soft = hex(c.soft, '#f5f5f4'), text = hex(c.text, '#222222')
  const font = FONT_STACKS[d.font ?? 'system'] ?? FONT_STACKS.system
  return `${fontFaces(d.font, fontPrefix)}
:root{--primary:${primary};--dark:${dark};--bg:${bg};--soft:${soft};--text:${text};--muted:#57534e;--line:#e7e5e4}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--text);font:17px/1.6 ${font}}
a{color:var(--primary)}img{max-width:100%;height:auto;display:block}
.wrap{max-width:1080px;margin:0 auto;padding:0 22px}
.skip{position:absolute;left:-999px}.skip:focus{left:10px;top:10px;background:#fff;padding:8px;z-index:99}
.ribbon{background:var(--dark);color:#ddd;font-size:12px;font-weight:600;text-align:center;padding:7px 12px}
header.site{position:sticky;top:0;z-index:50;background:#fff;border-bottom:1px solid var(--line)}
header.site .nav{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;min-height:72px}
.brand{display:flex;align-items:center;gap:12px;text-decoration:none;color:var(--dark);font-weight:800;font-size:20px}.brand img{max-height:56px;width:auto}
.navlinks{display:flex;align-items:center;flex-wrap:wrap;gap:6px 20px}.navlinks a{text-decoration:none;color:var(--dark);font-weight:700;font-size:15px}.navlinks a[aria-current=page]{color:var(--primary)}
.navlinks .btn{color:#fff}.navlinks .btn.alt{color:var(--dark)}
section.band{padding:56px 0}.band-white{background:#fff}.band-cream{background:var(--soft)}.band-tint{background:var(--soft)}.band-ink{background:var(--dark);color:#fff}.band-panel{background:var(--dark);color:#fff}
.band-ink h2,.band-ink h3,.band-panel h2,.band-panel h3{color:#fff}.band-ink a:not(.btn),.band-panel a:not(.btn){color:#fff}
.page-head{padding:36px 0 0}
h1{font-size:clamp(30px,4.4vw,46px);line-height:1.1;margin:0 0 16px;color:inherit}h2{font-size:clamp(24px,3.2vw,32px);line-height:1.2;margin:0 0 12px}h2.big{font-size:clamp(27px,3.8vw,38px)}h3{font-size:19px;margin:18px 0 8px}
.eyebrow{display:block;color:var(--primary);font-weight:800;letter-spacing:.12em;text-transform:uppercase;font-size:13px;margin-bottom:6px}
.center{text-align:center}.center .text,.center p{margin-left:auto;margin-right:auto}
.text p,.text ul{margin:0 0 14px}.text-lead{font-size:19px;color:var(--muted);max-width:720px}.text-small{font-size:14px;color:var(--muted)}
.text-ticks ul{list-style:none;padding:0}.text-ticks li{position:relative;padding-left:28px;margin:8px 0}.text-ticks li::before{content:"✓";position:absolute;left:0;color:var(--primary);font-weight:800}
.cline{display:flex;gap:12px;align-items:center;margin-top:12px}.cline .ic{width:40px;height:40px;border-radius:10px;background:var(--soft);display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.text-chips ul{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:8px}.text-chips li{background:var(--soft);border:1px solid var(--line);border-radius:999px;padding:6px 14px;font-size:14px;font-weight:600}
.band-ink .text-lead,.band-panel .text-lead,.band-ink .text-small{color:#d6d3d1}.band-ink .text-chips li,.band-panel .text-chips li{background:rgba(255,255,255,.1);border-color:transparent;color:#e7e5e4}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:36px;align-items:start}
figure.image{margin:22px 0}figure.image img{border-radius:10px;width:100%}figcaption{font-size:14px;color:var(--muted);margin-top:6px}
.btn{display:inline-block;background:var(--primary);color:#fff;text-decoration:none;font-weight:800;padding:12px 22px;border-radius:9px;border:2px solid var(--primary);font-size:15px;cursor:pointer;font-family:inherit;line-height:1.3}.btn:hover{filter:brightness(.93)}
.btn.alt{background:transparent;color:var(--dark);border-color:var(--dark)}.btn.dark{background:var(--dark);border-color:var(--dark);color:#fff}.btn.light{background:#fff;color:var(--primary);border-color:#fff}.btn.ghost{background:transparent;color:#fff;border-color:rgba(255,255,255,.55)}
.band-ink .btn.alt,.band-panel .btn.alt,.hero-photo .btn.alt,.callout-dark .btn.alt,.callout-red .btn.alt{color:#fff;border-color:rgba(255,255,255,.6);background:transparent}
.cta{display:flex;gap:12px;flex-wrap:wrap;margin-top:22px}.button{margin:18px 0}
.hero{position:relative;overflow:hidden;padding:64px 0 56px;background:var(--soft)}.hero-small{padding:52px 0 44px}
.hero-photo{background:var(--dark);color:#fff}.hero-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 30%}
.hero-photo::before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(14,12,17,.94) 0%,rgba(14,12,17,.82) 42%,rgba(14,12,17,.5) 100%);z-index:1}
.hero .wrap{position:relative;z-index:2}.hero h1{max-width:20ch}.hero .sub{font-size:19px;max-width:620px;margin:14px 0 0;color:var(--muted)}.hero-photo .sub{color:#e9e5ec}
.hero.center{text-align:center}.hero.center h1,.hero.center .sub{margin-left:auto;margin-right:auto}.hero.center .cta{justify-content:center}
.crumb{color:var(--muted);font-size:14px;margin-bottom:8px}.accent{color:var(--primary)}
.pill{display:inline-flex;align-items:center;gap:8px;background:#fff;border:1px solid var(--line);font-weight:700;font-size:13px;padding:7px 14px;border-radius:999px;margin-bottom:18px}.pill .dot{width:8px;height:8px;flex:0 0 auto;border-radius:50%;background:var(--primary)}
.hero-photo .pill{background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.28);color:#fff}
.hnote{margin-top:30px;max-width:620px;padding:14px 18px;border-left:3px solid var(--primary);background:rgba(255,255,255,.07);border-radius:0 10px 10px 0;font-size:16px}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:18px;margin:24px 0;text-align:left}
.card{background:var(--soft);border:1px solid var(--line);border-radius:14px;overflow:hidden}.card>img{width:100%;aspect-ratio:3/2;object-fit:cover}.card-body{padding:18px}.card h3{margin-top:0}
.card .ic{width:44px;height:44px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:#fff;color:var(--primary);margin-bottom:10px}
.card .num{font-weight:900;color:var(--primary);font-size:24px}.card .kicker{font-size:11px;font-weight:800;letter-spacing:.08em;color:var(--primary);text-transform:uppercase}
.cards-person .card{padding:20px}.cards-person .top{display:flex;gap:14px;align-items:center;margin-bottom:10px}.avatar{width:52px;height:52px;border-radius:50%;background:var(--primary);color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center;flex:0 0 auto}.avatar+div h3{margin:0}.role{color:var(--muted);font-size:14px}
.cards-quote .card{padding:22px;margin:0}.cards-quote blockquote{margin:0;font-style:italic}.who{font-size:14px;color:var(--muted);font-weight:700;margin-top:8px}
.doclink{display:flex;gap:12px;align-items:center;padding:14px 16px;text-decoration:none;color:inherit}.doclink small{display:block;color:var(--muted);font-size:13px}
.card-link{font-weight:800}
.tbc{display:inline-block;margin-top:6px;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;background:#fff3cd;color:#7a5200;border-radius:999px;padding:2px 8px}
.faq details{border-bottom:1px solid var(--line);padding:12px 0}.faq summary{font-weight:800;cursor:pointer}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px;margin:22px 0}.stat{background:var(--soft);border-radius:14px;padding:16px;text-align:center}.stat .n{font-size:32px;font-weight:900;color:var(--primary);line-height:1.15}.stat .l{font-size:14px}
.stats-band .stat{background:none;border-radius:0}.stats-band .stat+.stat{border-left:1px solid var(--line)}
.stats-list{grid-template-columns:1fr;gap:12px}.stats-list .stat{display:grid;grid-template-columns:120px 1fr;gap:14px;align-items:baseline;background:none;padding:0;text-align:left}.stats-list .stat .n{font-size:26px}
.stats-chips{display:flex;flex-wrap:wrap;gap:14px}.stats-chips .stat{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);text-align:left;min-width:150px;padding:13px 17px}.stats-chips .stat .n{font-size:22px}.stats-chips .stat .l{font-size:12px;color:#c9c4be}
.band-ink .stat .l,.band-panel .stat .l{color:#d6d3d1}.band-ink .stats-tiles .stat{background:rgba(255,255,255,.06)}
.sources{font-size:12px;color:var(--muted)}.band-ink .sources{color:#a8a29e}
.quote{margin:0 auto;max-width:820px;text-align:center}.quote .mark{font-size:64px;line-height:1;color:var(--primary);font-family:Georgia,serif}.quote blockquote{margin:0 0 14px;font-size:21px;line-height:1.5}
.callout{border-radius:18px;padding:34px}.callout-red{background:var(--primary);color:#fff}.callout-red h2{color:#fff}.callout-dark{background:var(--dark);color:#fff}.callout-dark h2{color:#fff}.callout-light{background:var(--soft)}.callout-card{background:#fff;border:1px solid var(--line)}
.callout .ways{margin-top:16px;font-size:14px;opacity:.85}.callout-red .eyebrow,.callout-dark .eyebrow{color:#fff}.callout-dark .eyebrow{color:var(--primary)}
.logos ul{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:28px 44px;align-items:center;justify-content:center}.logos img{height:52px;width:auto}.logos-title{text-align:center;font-weight:900;letter-spacing:.2em;font-size:13px;margin-bottom:22px}
.notice{background:#fff;border:1px solid var(--line);border-left:5px solid var(--primary);padding:14px 18px;margin:18px 0;border-radius:8px}.notice h3{margin-top:0}
ul.sessions{padding-left:20px}
.contact-form .row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.contact-form label{display:block;font-weight:700;font-size:15px;margin-bottom:4px}.contact-form input,.contact-form textarea{width:100%;font:inherit;padding:10px;border:1px solid #a8a29e;border-radius:8px;background:#fff}
.hp{position:absolute;left:-9999px;height:0;overflow:hidden}.form-status{font-weight:700}.form-status.err{color:#b91c1c}.form-status.ok{color:#166534}
.social a{margin-right:14px;font-weight:700}
footer.site{background:var(--dark);color:#d6d3d1;padding:36px 0 26px;font-size:14px}footer.site a{color:#fff}
.fgrid{display:flex;justify-content:space-between;gap:28px;flex-wrap:wrap}.fbrand img{max-height:44px;width:auto}.ftag{margin:10px 0 0;line-height:1.6}
.fnav{display:flex;flex-wrap:wrap;gap:8px 18px;margin-bottom:10px}.fnav a{text-decoration:none;font-weight:600}
.fcols{display:flex;gap:40px;flex-wrap:wrap}.fcol{display:grid;gap:7px;align-content:start}.fcol a{color:#d6d3d1;text-decoration:none}.fhead{color:#fff;font-weight:800;font-size:12px;letter-spacing:.04em}
.freg p{margin:6px 0}.fbar{border-top:1px solid rgba(255,255,255,.14);margin-top:24px;padding-top:16px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12.5px}.fbar a{color:#d6d3d1;text-decoration:none}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
/* phones: the menu folds behind a button (site.js opens it) */
.burger{display:none;background:none;border:0;cursor:pointer;padding:8px}.burger span{display:block;width:24px;height:2px;background:var(--dark);margin:5px 0;border-radius:2px}
@media (max-width:760px){header.site .nav{flex-wrap:nowrap;position:relative}.burger{display:block}
.navlinks{display:none;position:absolute;left:-22px;right:-22px;top:100%;background:#fff;flex-direction:column;align-items:flex-start;gap:0;padding:8px 22px 18px;border-bottom:1px solid var(--line)}
.navlinks.open{display:flex}.navlinks a{width:100%;padding:12px 0;border-bottom:1px solid var(--line)}.navlinks .btn{margin-top:12px;width:auto;border-bottom:0}}
@media (max-width:760px){.cols,.contact-form .row{grid-template-columns:1fr}body{font-size:16px}.stats-band .stat+.stat{border-left:0}.hero{padding:48px 0 40px}}
${d.css ?? ''}
`
}

/** The contact form (posts JSON to the site's endpoint) and notices' end dates. No other script. */
export const SITE_JS = `(function(){
var bg=document.querySelector('.burger'),nv=document.getElementById('nav');
if(bg&&nv)bg.addEventListener('click',function(){var o=nv.classList.toggle('open');bg.setAttribute('aria-expanded',o?'true':'false');});
var today=new Date().toISOString().slice(0,10);
document.querySelectorAll('.notice[data-until]').forEach(function(n){var u=n.getAttribute('data-until');if(u&&today>u)n.remove();});
document.querySelectorAll('form.contact-form').forEach(function(f){
var started=Date.now();var st=f.querySelector('.form-status');var fb=f.getAttribute('data-fallback');
f.addEventListener('submit',function(e){e.preventDefault();
var d={};new FormData(f).forEach(function(v,k){d[k]=v;});d.startedAt=started;
var b=f.querySelector('button[type=submit]');b.disabled=true;st.className='form-status';st.textContent='Sending…';
fetch(f.getAttribute('data-endpoint'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)})
.then(function(r){return r.json().catch(function(){return {};}).then(function(j){return {ok:r.ok,j:j};});})
.then(function(x){b.disabled=false;if(x.ok&&x.j.ok){f.reset();started=Date.now();st.className='form-status ok';st.textContent='Thank you, your message has been sent.';}
else{st.className='form-status err';st.textContent=x.j.error||('Sorry, that didn\\u2019t send. Please try again in a few minutes'+(fb?', or call us on '+fb:'')+'.');}})
.catch(function(){b.disabled=false;st.className='form-status err';st.textContent='Sorry, that didn\\u2019t send. Please try again in a few minutes'+(fb?', or call us on '+fb:'')+'.';});});});
})();
`

/** The library images a design uses (logo, footer logo, favicon), for publishing. */
export const designMedia = (d: SiteDesign) => [d.logoMedia, d.footerLogoMedia, d.faviconMedia].filter((x): x is string => !!x && /^[0-9a-f-]{36}$/.test(x))

/** One page as a complete HTML document. */
export function renderPage(site: RenderSite, page: RenderPage, ctx: RenderContext): string {
  const pre = prefixFor(page.path)
  const preview = ctx.mode === 'preview'
  const canonical = `${site.publicUrl}${page.path ? `${page.path}/` : ''}`
  const title = page.seoTitle || `${page.title} · ${site.name}`
  const home = preview ? '#page-home' : pre || './'
  const d = site.design
  const pageHref = (p: MenuPage) => (preview ? `#page-${p.path || 'home'}` : `${pre}${p.path ? `${p.path}/` : ''}` || './')
  const navLink = (l: DesignLink) => { const h = href(l.link, site, ctx, page.path); const current = l.link.kind === 'page' && l.link.page === page.id; return h ? `<a href="${esc(h)}"${current ? ' aria-current="page"' : ''}>${esc(l.label)}</a>` : '' }
  const menu = d.nav?.length ? d.nav.map(navLink).join('')
    : ctx.pages.filter(p => p.inMenu).map(p => `<a href="${esc(pageHref(p))}"${p.id === page.id ? ' aria-current="page"' : ''}>${esc(p.title)}</a>`).join('')
  const navButtons = (d.navButtons ?? []).map(b => button(b, site, ctx, page.path)).join('')
  const logo = d.logoMedia && ctx.images[d.logoMedia] ? img(d.logoMedia, d.logoAlt || site.name, ctx, '', false)
    : d.logo && (/^https:\/\//.test(d.logo) || d.logo.startsWith('/')) ? `<img src="${esc(d.logo)}" alt="${esc(d.logoAlt || site.name)}">` : ''
  const footLogo = d.footerLogoMedia && ctx.images[d.footerLogoMedia] ? img(d.footerLogoMedia, d.logoAlt || site.name, ctx, '', false) : ''
  const socials = SOCIAL.map(([k, label]) => [label, ctx.social[k]] as const).filter(([, u]) => !!u && /^https:\/\//.test(u!))
  const year = ctx.today.slice(0, 4)
  const favicon = d.faviconMedia && ctx.images[d.faviconMedia] ? `<link rel="icon" href="${esc(ctx.images[d.faviconMedia].src)}">` : ''
  const css = preview ? `<style>${siteCss(d, null)}</style>` : `<link rel="stylesheet" href="${pre}assets/site.css">`
  const js = preview ? '' : `<script src="${pre}assets/site.js" defer></script>`
  const footer = [
    `<div class="fgrid"><div class="fbrand">${footLogo || `<strong>${esc(site.name)}</strong>`}${d.tagline ? `<p class="ftag">${esc(d.tagline)}</p>` : ''}</div><div class="fmain">`,
    d.footerPages ? `<div class="fnav">${ctx.pages.filter(p => p.inMenu).map(p => `<a href="${esc(pageHref(p))}">${esc(p.title)}</a>`).join('')}</div>` : '',
    d.footerColumns?.length ? `<div class="fcols">${d.footerColumns.map(c => `<div class="fcol"><div class="fhead">${esc(c.title)}</div>${c.links.map(navLink).join('')}</div>`).join('')}</div>` : '',
    d.footerText ? `<div class="freg">${richText(d.footerText, site)}</div>` : '',
    d.footer ? `<p>${esc(d.footer)}</p>` : '',
    !d.footerColumns?.length && socials.length ? `<p>${socials.map(([label, u]) => `<a href="${esc(u!)}" rel="noopener">${label}</a>`).join(' · ')}</p>` : '',
    `</div></div>`,
    `<div class="fbar"><span>${esc((d.copyright || `© {year} ${site.name}`).replace('{year}', year))}</span>${(d.barLinks ?? []).map(navLink).join('')}</div>`,
  ].join('')
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
${page.seoDescription ? `<meta name="description" content="${esc(page.seoDescription)}">` : ''}
${site.noindex || preview ? '<meta name="robots" content="noindex,nofollow">' : ''}
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:site_name" content="${esc(site.name)}">
${page.seoDescription ? `<meta property="og:description" content="${esc(page.seoDescription)}">` : ''}
${favicon}
${css}
${js}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${d.ribbon ? `<div class="ribbon">${esc(d.ribbon)}</div>` : ''}
<header class="site"><div class="wrap nav"><a class="brand" href="${esc(home)}">${logo}${logo ? `<span class="sr">${esc(site.name)}</span>` : esc(site.name)}</a>${menu || navButtons ? `<button class="burger" type="button" aria-label="Menu" aria-expanded="false" aria-controls="nav"><span></span><span></span><span></span></button><nav class="navlinks" id="nav" aria-label="Main">${menu}${navButtons}</nav>` : ''}</div></header>
<main id="main">
${sections(page, site, ctx)}
</main>
<footer class="site"><div class="wrap">${footer}</div></footer>
</body>
</html>
`
}

export function sitemapXml(site: RenderSite, pages: { path: string; lastmod: string }[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(p => `<url><loc>${esc(`${site.publicUrl}${p.path ? `${p.path}/` : ''}`)}</loc><lastmod>${esc(p.lastmod.slice(0, 10))}</lastmod></url>`).join('\n')}
</urlset>
`
}

/** A preview site keeps every search engine out; a live one points them at its sitemap. */
export const robotsTxt = (site: RenderSite) => (site.noindex ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\n\nSitemap: ${site.publicUrl}sitemap.xml\n`)
