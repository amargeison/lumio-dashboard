import { NextRequest, NextResponse } from 'next/server'
import { serviceDb } from '@/lib/impact/invite-send'
import { brandFor, type ImpactOrgSettings } from '@/lib/impact/org'
import { iconVersion, manifestKeyOk } from '@/lib/impact/icon'

export const runtime = 'nodejs'

// The install manifest for /impact/<slug>: "Add to Home Screen" shows the org's name and
// icon and opens its portal. Browsers fetch manifests without cookies, so the link carries
// a signature that only the portal's own <head> (after checking access) makes; without it
// this is a 404, the same as for an address with no org.

export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params
  if (!/^[a-z0-9-]{1,60}$/.test(slug) || !manifestKeyOk(slug, req.nextUrl.searchParams.get('k'))) return new NextResponse('Not found', { status: 404 })
  const { data } = await serviceDb().from('impact_orgs').select('settings').eq('slug', slug).maybeSingle()
  if (!data) return new NextResponse('Not found', { status: 404 })
  const settings = (data.settings as ImpactOrgSettings | null) ?? {}
  const brand = brandFor(slug, settings)
  const v = iconVersion(settings)
  const icon = (n: number, purpose?: string) => ({ src: `/api/impact/icon/${slug}/${n}?v=${v}`, sizes: `${n}x${n}`, type: 'image/png', ...(purpose ? { purpose } : {}) })
  return NextResponse.json({
    name: brand.org,
    short_name: brand.org.length > 12 ? (brand.faviconAlt || brand.org.slice(0, 12)) : brand.org,
    start_url: `/impact/${slug}`,
    scope: `/impact/${slug}`,
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [icon(192), icon(512), icon(512, 'maskable')],
  }, { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'private, max-age=3600' } })
}
