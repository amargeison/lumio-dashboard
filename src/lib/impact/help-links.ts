// The getting started guide and FAQ links: in office-user and website-editor invites, and
// in Settings → Help. A Lumio-wide setting (lumio_settings 'impact.help', migration 249),
// which an org's own settings.help replaces link by link. Never hard-coded here: with no
// setting, no links are shown.

export interface HelpLinks { gettingStarted: string | null; faq: string | null }
export const NO_HELP_LINKS: HelpLinks = { gettingStarted: null, faq: null }

const https = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s || s.length > 500) return null
  try { return new URL(s).protocol === 'https:' ? s : null } catch { return null }
}

/** The org's own link where it has one, else Lumio's. Anything that isn't https is ignored. */
export function resolveHelpLinks(lumioWide: unknown, own: unknown): HelpLinks {
  const l = (lumioWide && typeof lumioWide === 'object' ? lumioWide : {}) as Record<string, unknown>
  const o = (own && typeof own === 'object' ? own : {}) as Record<string, unknown>
  return {
    gettingStarted: https(o.gettingStarted) ?? https(l.gettingStarted),
    faq: https(o.faq) ?? https(l.faq),
  }
}

export const hasHelpLinks = (h: HelpLinks) => !!(h.gettingStarted || h.faq)

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const a = (href: string, label: string) => `<a href="${esc(href)}" style="color:#111;font-weight:bold;">${label}</a>`

/** "New to the portal? Start with the getting started guide and the FAQ." ('' with no links). */
export function helpLinksHtml(h: HelpLinks): string {
  const parts = [h.gettingStarted ? `the ${a(h.gettingStarted, 'getting started guide')}` : '', h.faq ? `the ${a(h.faq, 'FAQ')}` : ''].filter(Boolean)
  return parts.length ? `<p>New to the portal? Start with ${parts.join(' and ')}.</p>` : ''
}
