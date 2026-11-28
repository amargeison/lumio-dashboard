// Per-org browser icons for the Impact portal, /join and the parent app: the tab icon,
// the home-screen (apple-touch) icon and the install manifest's icons. Each org's comes
// from its own Settings, with Lumio's as the fallback:
//
//   1. settings.icon, when it is a PNG in /public: a square mark made for the org's
//      browser and home-screen icons only (the portal's own logo chips keep using
//      settings.favicon). A larger copy named "<name>-512.png" beside it is used for the
//      big sizes.
//   2. settings.favicon, the same way.
//   3. The logo uploaded in Settings, centred on a white square.
//   4. settings.logo, when it is a PNG in /public, the same way.
//   5. Lumio's icon.
//
// Nothing from the request becomes a path: the slug picks the org, and only paths its
// saved settings name are read (public files by a strict name pattern, uploads only under
// the org's own folder).

import { createHmac } from 'node:crypto'
import type { ImpactOrgSettings } from './org'

export const ICON_SIZES = [16, 32, 48, 64, 180, 192, 512] as const
export type IconSize = typeof ICON_SIZES[number]
export const iconSize = (v: string): IconSize | null => (ICON_SIZES as readonly number[]).includes(Number(v)) ? Number(v) as IconSize : null

export const LUMIO_ICON = '/lumio-app-icon-512.png'

export type IconSource =
  | { kind: 'public'; file: string; pad: boolean }   // a file in /public, e.g. '/tenproject-favicon-64.png'
  | { kind: 'upload'; path: string; pad: boolean }   // in the impact-org-assets bucket
  | { kind: 'lumio' }

const PUBLIC_PNG = /^\/[a-z0-9][a-z0-9_-]{0,80}\.png$/i

/** Where an org's icon may come from, best first. Lumio's is always last. */
export function iconSources(hqId: string, s: ImpactOrgSettings | null | undefined): IconSource[] {
  const out: IconSource[] = []
  for (const mark of [s?.icon?.trim(), s?.favicon?.trim()]) {
    if (!mark || !PUBLIC_PNG.test(mark)) continue
    const big = mark.replace(/(-\d+)?\.png$/i, '-512.png')
    if (big !== mark) out.push({ kind: 'public', file: big, pad: false })
    out.push({ kind: 'public', file: mark, pad: false })
  }
  if (s?.logoPath && s.logoPath.startsWith(`${hqId}/`) && !s.logoPath.includes('..')) out.push({ kind: 'upload', path: s.logoPath, pad: true })
  const logo = s?.logo?.trim()
  if (logo && PUBLIC_PNG.test(logo)) out.push({ kind: 'public', file: logo, pad: true })
  out.push({ kind: 'lumio' })
  return out
}

// The manifest names the org, so its address carries a signature only a page that has
// already decided the visitor may see the org can make. Guessing slugs gets nothing.
const secret = () => process.env.PWA_INSTALL_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
export const manifestKey = (slug: string) => createHmac('sha256', `impact-manifest:${secret()}`).update(slug).digest('base64url').slice(0, 22)
export function manifestKeyOk(slug: string, key: string | null): boolean {
  if (!key || !secret()) return false
  const want = manifestKey(slug)
  return key.length === want.length && Buffer.from(key).equals(Buffer.from(want))
}

/** The URLs a page's <head> uses for one org. */
export function orgIconUrls(slug: string, version = '') {
  const v = version ? `?v=${encodeURIComponent(version)}` : ''
  return {
    icon: [16, 32, 48].map(n => ({ url: `/api/impact/icon/${slug}/${n}${v}`, sizes: `${n}x${n}`, type: 'image/png' })),
    apple: [{ url: `/api/impact/icon/${slug}/180${v}`, sizes: '180x180', type: 'image/png' }],
    manifest: `/impact/${slug}/manifest.webmanifest?k=${manifestKey(slug)}`,
  }
}

/** A short version stamp so a new logo or icon shows without waiting for caches. */
export const iconVersion = (s: ImpactOrgSettings | null | undefined) =>
  createHmac('sha256', 'v').update(`${s?.icon ?? ''}|${s?.favicon ?? ''}|${s?.logoPath ?? ''}|${s?.logo ?? ''}`).digest('base64url').slice(0, 8)
