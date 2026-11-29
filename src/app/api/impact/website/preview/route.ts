import { NextRequest, NextResponse } from 'next/server'
import { serviceDb } from '@/lib/impact/invite-send'
import { blockMedia, cleanBlocks } from '@/lib/impact/site-blocks'
import { designMedia, renderPage } from '@/lib/impact/site-render'
import { PAGE_COLS, orgOf, renderSiteOf, sessionLines, siteAccess, type PageRow } from '@/lib/impact/site-server'
import { previewUrl } from '@/lib/impact/media-server'

export const runtime = 'nodejs'

// GET ?site=<id>&page=<id>: "Preview": the page's draft as it will look, full screen.
// Only for people who can edit the site; never indexed; no scripts run in it.

export async function GET(req: NextRequest) {
  const a = await siteAccess(req.nextUrl.searchParams.get('site'), 'preview this website')
  if (a instanceof NextResponse) return a
  const { site, db } = a
  const { data: rows } = await db.from('impact_site_pages').select(PAGE_COLS).eq('site_id', site.id).eq('hq_id', site.hq_id).is('archived_at', null).order('menu_order').order('created_at')
  const pages = (rows ?? []) as PageRow[]
  const page = pages.find(p => p.id === req.nextUrl.searchParams.get('page')) ?? pages.find(p => p.path === '')
  if (!page) return NextResponse.json({ error: 'That page couldn’t be found.' }, { status: 404 })
  const { blocks } = cleanBlocks(page.draft, { blockedHosts: site.blocked_hosts ?? [], portalLinks: site.portal_links, pageIds: pages.map(p => p.id) })
  const ids = [...new Set([...blockMedia(blocks), ...designMedia(site.design ?? {})])]
  const { data: media } = ids.length ? await db.from('impact_media').select('id, width, height, withdrawn_at').eq('hq_id', site.hq_id).in('id', ids) : { data: [] }
  const images = Object.fromEntries((media ?? []).filter(m => !m.withdrawn_at).map(m => [m.id as string, { src: previewUrl(m.id as string), width: m.width as number, height: m.height as number }]))
  const service = serviceDb()
  const org = await orgOf(service, site.hq_id)
  const html = renderPage(renderSiteOf(site, org?.slug ?? ''), { id: page.id, path: page.path, title: page.title, seoTitle: page.seo_title, seoDescription: page.seo_description, blocks }, {
    pages: pages.filter(p => !p.hidden).map(p => ({ id: p.id, path: p.path, title: p.title, inMenu: p.in_menu })), images, sessions: await sessionLines(service, site.hq_id),
    social: (org?.settings.social ?? {}) as Record<string, string>, today: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date()), mode: 'preview',
  })
  return new NextResponse(html, { headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
    'X-Robots-Tag': 'noindex, nofollow',
    'Cache-Control': 'no-store',
  } })
}
