// A site's pages as plain static files: HTML for each page, one stylesheet, one small
// script (the contact form and notices' end dates), sitemap.xml and robots.txt. Pure, so
// the editor's live preview and Publish produce the same page.
//
// Everything typed is escaped. Text markup is the small set in site-blocks.ts; links are
// checked again here and an unsafe one is shown as plain words. Links between pages are
// relative, so the published folder works wherever it's served from ("Download site").
// The look (colours, font, logo, footer) is the site's design, set by Lumio.

import { checkUrl, type Block, type Link } from './site-blocks'

export interface SiteDesign {
  colours?: { primary?: string; dark?: string; background?: string; soft?: string; text?: string }
  font?: 'system' | 'serif' | 'rounded'
  /** https address of the logo (or a path on lumiosports.com). */
  logo?: string
  logoAlt?: string
  tagline?: string
  footer?: string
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
  /** Library images: published → 'media/<id>.webp' paths; preview → signed links. */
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
    const r = checkUrl(m[2], site.blockedHosts)
    out.push('url' in r ? `<a href="${esc(r.url)}"${/^https?:/i.test(r.url) ? ' rel="noopener"' : ''}>${fmt(m[1])}</a>` : fmt(m[1]))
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

function href(link: Link | null, site: RenderSite, ctx: RenderContext, from: string): string | null {
  if (!link) return null
  if (link.kind === 'url') { const r = checkUrl(link.url, site.blockedHosts); return 'url' in r ? r.url : null }
  if (link.kind === 'join') return site.portal?.join ?? null
  if (link.kind === 'app') return site.portal?.app ?? null
  const p = ctx.pages.find(x => x.id === link.page)
  if (!p) return null
  if (ctx.mode === 'preview') return `#page-${p.path || 'home'}`
  return `${prefixFor(from)}${p.path ? `${p.path}/` : ''}` || './'
}

function img(id: string | null, alt: string, ctx: RenderContext, cls = '') {
  const i = id ? ctx.images[id] : null
  if (!i) return ''
  return `<img src="${esc(i.src)}" alt="${esc(alt)}" width="${i.width}" height="${i.height}" loading="lazy" decoding="async"${cls ? ` class="${cls}"` : ''}>`
}

function block(b: Block, site: RenderSite, ctx: RenderContext, page: RenderPage): string {
  if (b.hidden) return ''
  switch (b.type) {
    case 'heading': return b.level === 3 ? `<h3>${esc(b.text)}</h3>` : `<h2>${esc(b.text)}</h2>`
    case 'text': return `<div class="text">${richText(b.text, site)}</div>`
    case 'image': {
      const i = img(b.media, b.alt, ctx)
      return i ? `<figure class="image">${i}${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>` : ''
    }
    case 'button': {
      const h = href(b.link, site, ctx, page.path)
      return h ? `<p class="button"><a class="btn" href="${esc(h)}">${esc(b.label)}</a></p>` : ''
    }
    case 'cards': return `<div class="cards">${b.items.map(c => {
      const h = href(c.link, site, ctx, page.path)
      const inner = `${img(c.media, c.alt, ctx)}<div class="card-body">${c.title ? `<h3>${esc(c.title)}</h3>` : ''}${c.text ? richText(c.text, site) : ''}${h ? `<a class="card-link" href="${esc(h)}">Find out more<span class="sr"> about ${esc(c.title || 'this')}</span></a>` : ''}</div>`
      return `<article class="card">${inner}</article>`
    }).join('')}</div>`
    case 'faq': return `<div class="faq">${b.items.map(q => `<details><summary>${esc(q.q)}</summary>${richText(q.a, site)}</details>`).join('')}</div>`
    case 'stats': return `<div class="stats">${b.items.map(s => `<div class="stat"><div class="stat-value">${esc(s.value)}</div><div class="stat-label">${esc(s.label)}</div>${s.url ? (() => { const r = checkUrl(s.url, site.blockedHosts); return 'url' in r ? `<a class="stat-source" href="${esc(r.url)}" rel="noopener">Source</a>` : '' })() : ''}</div>`).join('')}</div>`
    case 'notice': {
      if (b.until && ctx.today > b.until) return ''
      return `<aside class="notice" data-until="${esc(b.until)}">${richText(b.text, site)}</aside>`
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
        + `<p><label for="cf-name-${b.id}">Your name</label><input id="cf-name-${b.id}" name="name" autocomplete="name" required maxlength="100"></p>`
        + `<p><label for="cf-email-${b.id}">Your email</label><input id="cf-email-${b.id}" name="email" type="email" autocomplete="email" required maxlength="200"></p>`
        + `<p><label for="cf-org-${b.id}">Organisation (optional)</label><input id="cf-org-${b.id}" name="org" autocomplete="organization" maxlength="150"></p>`
        + `<p><label for="cf-msg-${b.id}">Message</label><textarea id="cf-msg-${b.id}" name="message" rows="6" required maxlength="5000"></textarea></p>`
        + `<p class="hp" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></p>`
        + `<input type="hidden" name="startedAt" value="">`
        + `<p><button class="btn" type="submit">Send message</button></p><p class="form-status" role="status" aria-live="polite"></p></form>`
        + `<noscript><p>The form needs JavaScript.${fb ? ` You can call us on ${fb}.` : ''}</p></noscript></div>`
    }
  }
}

export function siteCss(d: SiteDesign): string {
  const c = d.colours ?? {}
  const primary = hex(c.primary, '#1f2937'), dark = hex(c.dark, '#111111'), bg = hex(c.background, '#ffffff'), soft = hex(c.soft, '#f5f5f4'), text = hex(c.text, '#222222')
  const font = d.font === 'serif' ? 'Georgia, "Times New Roman", serif' : d.font === 'rounded' ? '"Nunito", "Segoe UI", system-ui, sans-serif' : 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif'
  return `:root{--primary:${primary};--dark:${dark};--bg:${bg};--soft:${soft};--text:${text}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--text);font:17px/1.6 ${font}}
a{color:var(--primary)}img{max-width:100%;height:auto;display:block}
.wrap{max-width:960px;margin:0 auto;padding:0 20px}
.skip{position:absolute;left:-999px}.skip:focus{left:10px;top:10px;background:#fff;padding:8px;z-index:9}
header.site{border-top:6px solid var(--primary);background:#fff;border-bottom:1px solid #e7e5e4}
header.site .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding-top:14px;padding-bottom:14px}
.brand{display:flex;align-items:center;gap:12px;text-decoration:none;color:var(--dark);font-weight:800;font-size:20px}.brand img{max-height:56px;width:auto}
nav.menu ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:4px 18px}nav.menu a{text-decoration:none;color:var(--dark);font-weight:700;font-size:15px}nav.menu a[aria-current=page]{color:var(--primary);border-bottom:3px solid var(--primary)}
main{padding:28px 0 40px}h1{font-size:34px;line-height:1.15;margin:0 0 18px;color:var(--dark)}h2{font-size:26px;line-height:1.2;margin:34px 0 12px;color:var(--dark)}h3{font-size:20px;margin:22px 0 8px;color:var(--dark)}
.text p,.text ul{margin:0 0 14px}
figure.image{margin:22px 0}figure.image img{border-radius:10px;width:100%}figcaption{font-size:14px;color:#57534e;margin-top:6px}
.btn{display:inline-block;background:var(--primary);color:#fff;text-decoration:none;font-weight:800;padding:12px 22px;border-radius:8px;border:0;font-size:16px;cursor:pointer;font-family:inherit}.btn:hover{filter:brightness(.92)}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:18px;margin:20px 0}.card{background:var(--soft);border-radius:12px;overflow:hidden}.card img{width:100%;aspect-ratio:3/2;object-fit:cover}.card-body{padding:16px}.card-body h3{margin-top:0}.card-link{font-weight:800}
.faq details{border-bottom:1px solid #e7e5e4;padding:12px 0}.faq summary{font-weight:800;cursor:pointer}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px;margin:20px 0}.stat{background:var(--soft);border-radius:12px;padding:16px;text-align:center}.stat-value{font-size:34px;font-weight:900;color:var(--primary)}.stat-label{font-size:15px}.stat-source{font-size:13px}
.notice{background:var(--soft);border-left:6px solid var(--primary);padding:12px 16px;margin:18px 0;border-radius:6px}
ul.sessions{padding-left:20px}
.contact-form label{display:block;font-weight:700;font-size:15px;margin-bottom:4px}.contact-form input,.contact-form textarea{width:100%;max-width:560px;font:inherit;padding:10px;border:1px solid #a8a29e;border-radius:8px}
.hp{position:absolute;left:-9999px;height:0;overflow:hidden}.form-status{font-weight:700}.form-status.err{color:#b91c1c}.form-status.ok{color:#166534}
.social a{margin-right:14px;font-weight:700}
footer.site{background:var(--dark);color:#e7e5e4;padding:26px 0;font-size:14px}footer.site a{color:#fff}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@media (max-width:600px){h1{font-size:28px}body{font-size:16px}}
`
}

/** The contact form (posts JSON to the site's endpoint) and notices' end dates. No other script. */
export const SITE_JS = `(function(){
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

/** One page as a complete HTML document. */
export function renderPage(site: RenderSite, page: RenderPage, ctx: RenderContext): string {
  const pre = prefixFor(page.path)
  const preview = ctx.mode === 'preview'
  const canonical = `${site.publicUrl}${page.path ? `${page.path}/` : ''}`
  const title = page.seoTitle || `${page.title} · ${site.name}`
  const home = preview ? '#page-home' : pre || './'
  const menu = ctx.pages.filter(p => p.inMenu).map(p => {
    const h = preview ? `#page-${p.path || 'home'}` : `${pre}${p.path ? `${p.path}/` : ''}` || './'
    return `<li><a href="${esc(h)}"${p.id === page.id ? ' aria-current="page"' : ''}>${esc(p.title)}</a></li>`
  }).join('')
  const d = site.design
  const logo = d.logo && (/^https:\/\//.test(d.logo) || d.logo.startsWith('/')) ? `<img src="${esc(d.logo)}" alt="${esc(d.logoAlt || site.name)}">` : ''
  const socials = SOCIAL.map(([k, label]) => [label, ctx.social[k]] as const).filter(([, u]) => !!u && /^https:\/\//.test(u!))
  const body = page.blocks.map(b => block(b, site, ctx, page)).join('\n')
  const css = preview ? `<style>${siteCss(d)}</style>` : `<link rel="stylesheet" href="${pre}assets/site.css">`
  const js = preview ? '' : `<script src="${pre}assets/site.js" defer></script>`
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
${css}
${js}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site"><div class="wrap"><a class="brand" href="${esc(home)}">${logo}${logo ? `<span class="sr">${esc(site.name)}</span>` : esc(site.name)}</a>${menu ? `<nav class="menu" aria-label="Main"><ul>${menu}</ul></nav>` : ''}</div></header>
<main id="main"><div class="wrap">
<h1>${esc(page.title)}</h1>
${body}
</div></main>
<footer class="site"><div class="wrap">
<p><strong>${esc(site.name)}</strong>${d.tagline ? ` · ${esc(d.tagline)}` : ''}</p>
${d.footer ? `<p>${esc(d.footer)}</p>` : ''}
${socials.length ? `<p>${socials.map(([label, u]) => `<a href="${esc(u!)}" rel="noopener">${label}</a>`).join(' · ')}</p>` : ''}
<p>© ${esc(ctx.today.slice(0, 4))} ${esc(site.name)}</p>
</div></footer>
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
