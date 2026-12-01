// The top of an org's own emails (invites, the family welcome): its logo from Settings →
// Organisation, about 180 px wide, alt text its name; or its name as text when it has no
// logo. Never Lumio's logo. The logo's address is a public, non-expiring copy made by
// email-brand-server.ts.

export interface EmailLogo { url: string; width: number; height: number }
export interface EmailBrand { org: string; logo: EmailLogo | null }

export const EMAIL_LOGO_WIDTH = 180

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

/** Display size: 180 px wide (narrower logos at their own width), height to match; no
 *  height when it isn't known (an address the org typed). */
export function logoSize(l: Pick<EmailLogo, 'width' | 'height'>): { width: number; height: number | null } {
  const w = Math.max(1, Math.min(EMAIL_LOGO_WIDTH, Math.round(l.width / 2) || EMAIL_LOGO_WIDTH))   // the copy is 2× for sharp screens
  return { width: w, height: l.width > 0 && l.height > 0 ? Math.round(w * l.height / l.width) : null }
}

export function brandHeaderHtml(b: EmailBrand | null | undefined): string {
  if (!b) return ''
  if (b.logo && /^https:\/\//.test(b.logo.url)) {
    const { width, height } = logoSize(b.logo)
    return `<div style="margin:0 0 18px;"><img src="${esc(b.logo.url)}" alt="${esc(b.org)}" width="${width}"${height ? ` height="${height}"` : ''} style="display:block;border:0;outline:none;width:${width}px;max-width:100%;height:auto;"></div>`
  }
  return `<div style="margin:0 0 18px;font-family:Arial,sans-serif;font-size:20px;line-height:1.3;font-weight:bold;color:#111;">${esc(b.org)}</div>`
}
