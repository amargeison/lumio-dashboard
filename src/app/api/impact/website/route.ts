import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { serviceDb } from '@/lib/impact/invite-send'
import { cleanBlocks, cleanPageDetails } from '@/lib/impact/site-blocks'
import { PAGE_COLS, SITE_COLS, orgOf, publishSite, renderSiteOf, restoreVersion, rollbackTo, same, sessionLines, siteAccess, type PageRow, type SiteRow } from '@/lib/impact/site-server'
import { sitesRoot } from '@/lib/impact/site-files'
import { rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const maxDuration = 120

// The Website editor (design: "Website editor: Ten Project and Ten Project Foundation").
// Only the org's HQ, its admins and its website editors, while the org's website module
// is on (impact_site_hqs). Reads and draft saves use the person's own session (RLS);
// publishing, restoring and the log use the service key, after the access check.
//
//   GET  ?site=<id>        the sites this person can edit (for the switcher), and, for the
//                          chosen site, its pages, publish log and what the preview needs
//   POST { action, site, … }
//     create  { title, path }                     a new page (draft, not live)
//     save    { page, blocks, details }           the draft, checked in full, + a 'save' version
//     archive { page }                            removed from the site at the next publish
//     reorder { order: [page ids] }               menu order
//     publish { note? }                           every visible page, to a new release
//     restore { version }                         that version, published at once
//     rollback{ publish }                         "current" back to an earlier, kept release

const personDb = async () => {
  const c = await cookies()
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => c.getAll(), setAll: () => {} } })
}

export async function GET(req: NextRequest) {
  const db = await personDb()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in to edit your website.' }, { status: 401 })
  const { data: hqs } = await db.rpc('impact_site_hqs')
  const allowed = (hqs ?? []) as string[]
  const { data: siteRows } = allowed.length ? await db.from('impact_sites').select(SITE_COLS).in('hq_id', allowed).order('name') : { data: [] }
  const service = serviceDb()
  const slugs = new Map<string, string>()
  for (const h of new Set((siteRows ?? []).map(s => s.hq_id as string))) { const o = await orgOf(service, h); if (o) slugs.set(h, o.slug) }
  const sites = ((siteRows ?? []) as SiteRow[]).map(s => ({ id: s.id, slug: s.slug, name: s.name, colour: s.colour, note: s.note, publicUrl: s.public_url, noindex: s.noindex, orgSlug: slugs.get(s.hq_id) ?? null, hqId: s.hq_id }))
  const siteId = req.nextUrl.searchParams.get('site')
  if (!siteId) return NextResponse.json({ sites, publishing: !!sitesRoot() })

  const a = await siteAccess(siteId)
  if (a instanceof NextResponse) return a
  const { site } = a
  const [pages, publishes, org, sessions] = await Promise.all([
    a.db.from('impact_site_pages').select(PAGE_COLS).eq('site_id', site.id).eq('hq_id', site.hq_id).is('archived_at', null).order('menu_order').order('created_at'),
    a.db.from('impact_site_publishes').select('id, kind, ok, release, pages, note, error, rollback_of, by_user, at').eq('site_id', site.id).eq('hq_id', site.hq_id).order('at', { ascending: false }).limit(50),
    orgOf(service, site.hq_id),
    sessionLines(service, site.hq_id),
  ])
  // Who published: their sign-in name only for people in this org's list of editors.
  const people = new Map<string, string>()
  for (const id of new Set([...(publishes.data ?? []).map(p => p.by_user), ...(pages.data ?? []).map(p => p.updated_by)].filter(Boolean) as string[])) {
    const { data: u } = await service.auth.admin.getUserById(id)
    people.set(id, u?.user?.email ?? 'Lumio')
  }
  const role = site.hq_id === a.user.id ? 'hq' : await (async () => {
    const { data: m } = await a.db.from('impact_members').select('role').eq('user_id', a.user.id).eq('hq_id', site.hq_id).is('revoked_at', null).not('accepted_at', 'is', null)
    return (m ?? []).some(x => x.role === 'admin') ? 'admin' : 'website'
  })()
  // "Draft changes": the draft differs from the version that's live (blocks, name, address or search text).
  const pubIds = ((pages.data ?? []) as PageRow[]).map(p => p.published_version_id).filter((x): x is string => !!x)
  const { data: pubs } = pubIds.length ? await a.db.from('impact_site_versions').select('id, path, title, blocks, seo_title, seo_description').eq('hq_id', site.hq_id).in('id', pubIds) : { data: [] }
  const pubBy = new Map((pubs ?? []).map(v => [v.id as string, v]))
  const changed = (p: PageRow) => { const v = p.published_version_id ? pubBy.get(p.published_version_id) : null; return !v || !same(v.blocks, p.draft) || v.title !== p.title || v.path !== p.path || v.seo_title !== p.seo_title || v.seo_description !== p.seo_description }
  return NextResponse.json({
    sites, publishing: !!sitesRoot(), role,
    site: { id: site.id, slug: site.slug, name: site.name, colour: site.colour, note: site.note, publicUrl: site.public_url, noindex: site.noindex, portalLinks: site.portal_links, blockedHosts: site.blocked_hosts, liveId: site.live_publish_id },
    render: renderSiteOf(site, org?.slug ?? ''),
    social: (org?.settings.social ?? {}) as Record<string, string>,
    sessions,
    pages: ((pages.data ?? []) as PageRow[]).map(p => ({ ...p, changed: changed(p), updatedBy: p.updated_by ? people.get(p.updated_by) ?? null : null })),
    publishes: (publishes.data ?? []).map(p => ({ ...p, by: p.by_user ? people.get(p.by_user as string) ?? 'Lumio' : 'Lumio', by_user: undefined })),
  })
}

export async function POST(req: NextRequest) {
  const raw = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const a = await siteAccess(raw.site)
  if (a instanceof NextResponse) return a
  const { site, db, user } = a
  const service = serviceDb()
  const action = raw.action
  if (!rateLimit(`impact-website:${user.id}`, 600, 60 * 60_000).ok) return NextResponse.json({ error: 'That’s a lot of changes this hour. Try again later.' }, { status: 429 })
  const pageIdOf = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null)
  const dbError = (e: { code?: string; message: string }) => e.code === '23505' ? 'Another page already has that address.' : e.code === '23514' ? e.message : e.code === '42501' ? 'You can’t change that.' : 'That couldn’t be saved. Please try again.'
  const { data: allPages } = await db.from('impact_site_pages').select('id').eq('site_id', site.id).eq('hq_id', site.hq_id).is('archived_at', null)
  const pageIds = (allPages ?? []).map(p => p.id as string)

  if (action === 'create') {
    const { details, problems } = cleanPageDetails({ ...(raw as Record<string, unknown>), inMenu: true })
    if (problems.length) return NextResponse.json({ error: problems[0].message, problems }, { status: 400 })
    if (pageIds.length >= 50) return NextResponse.json({ error: 'A site can have at most 50 pages.' }, { status: 400 })
    const { data, error } = await db.from('impact_site_pages').insert({
      hq_id: site.hq_id, site_id: site.id, path: details.path, title: details.title, menu_order: Math.min(999, pageIds.length * 10 + 10), in_menu: true, hidden: false,
      draft: [], seo_title: '', seo_description: '',
    }).select(PAGE_COLS).single()
    if (error) return NextResponse.json({ error: dbError(error) }, { status: 400 })
    return NextResponse.json({ ok: true, page: data })
  }

  if (action === 'save') {
    const pageId = pageIdOf(raw.page)
    if (!pageId || !pageIds.includes(pageId)) return NextResponse.json({ error: 'That page couldn’t be found.' }, { status: 404 })
    const { blocks, problems } = cleanBlocks(raw.blocks, { blockedHosts: site.blocked_hosts ?? [], portalLinks: site.portal_links, pageIds })
    const d = cleanPageDetails((raw.details ?? {}) as Record<string, unknown>)
    const all = [...d.problems, ...problems]
    if (all.length) return NextResponse.json({ error: all[0].message, problems: all }, { status: 400 })
    // Every library image used must be this site's, and not withdrawn.
    const used = [...new Set(blocks.flatMap(b => b.type === 'image' ? [b.media] : b.type === 'cards' ? b.items.map(c => c.media) : []).filter((x): x is string => !!x))]
    if (used.length) {
      const { data: m } = await db.from('impact_media').select('id').eq('hq_id', site.hq_id).eq('site_id', site.id).is('withdrawn_at', null).in('id', used)
      if ((m ?? []).length !== used.length) return NextResponse.json({ error: 'Choose photos from this site’s library.' }, { status: 400 })
    }
    const det = d.details
    const { data: page, error } = await db.from('impact_site_pages').update({ draft: blocks, path: det.path, title: det.title, seo_title: det.seoTitle, seo_description: det.seoDescription, in_menu: det.inMenu, hidden: det.hidden })
      .eq('id', pageId).eq('hq_id', site.hq_id).eq('site_id', site.id).select(PAGE_COLS).single()
    if (error || !page) return NextResponse.json({ error: error ? dbError(error) : 'That page couldn’t be saved.' }, { status: 400 })
    // A saved version: every save is kept, so History can bring it back.
    const { error: vErr } = await db.from('impact_site_versions').insert({ hq_id: site.hq_id, site_id: site.id, page_id: pageId, kind: 'save', path: det.path, title: det.title, blocks, seo_title: det.seoTitle, seo_description: det.seoDescription })
    if (vErr) console.error('[impact/website] save version failed', vErr.message)
    return NextResponse.json({ ok: true, page })
  }

  if (action === 'archive') {
    const pageId = pageIdOf(raw.page)
    if (!pageId || !pageIds.includes(pageId)) return NextResponse.json({ error: 'That page couldn’t be found.' }, { status: 404 })
    const { data: p } = await db.from('impact_site_pages').select('path').eq('id', pageId).eq('hq_id', site.hq_id).single()
    if (p?.path === '') return NextResponse.json({ error: 'The home page can’t be removed.' }, { status: 400 })
    const { error } = await db.from('impact_site_pages').update({ archived_at: new Date().toISOString() }).eq('id', pageId).eq('hq_id', site.hq_id)
    if (error) return NextResponse.json({ error: dbError(error) }, { status: 400 })
    return NextResponse.json({ ok: true })
  }

  if (action === 'reorder') {
    const order = (Array.isArray(raw.order) ? raw.order : []).map(pageIdOf).filter((x): x is string => !!x && pageIds.includes(x))
    for (const [i, id] of order.entries()) await db.from('impact_site_pages').update({ menu_order: Math.min(999, (i + 1) * 10) }).eq('id', id).eq('hq_id', site.hq_id)
    return NextResponse.json({ ok: true })
  }

  if (action === 'publish' || action === 'restore' || action === 'rollback') {
    if (!rateLimit(`impact-website-publish:${site.id}`, 30, 60 * 60_000).ok) return NextResponse.json({ error: 'That’s a lot of publishing this hour. Try again later.' }, { status: 429 })
    const fresh = (await service.from('impact_sites').select(SITE_COLS).eq('id', site.id).single()).data as SiteRow
    const r = action === 'publish' ? await publishSite(service, fresh, { by: user.id, kind: 'publish', note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 200) || null : null, source: 'drafts' })
      : action === 'restore' ? (pageIdOf(raw.version) ? await restoreVersion(service, fresh, pageIdOf(raw.version)!, user.id) : { ok: false, error: 'Choose a version.' })
      : (pageIdOf(raw.publish) ? await rollbackTo(service, fresh, pageIdOf(raw.publish)!, user.id) : { ok: false, error: 'Choose a publish.' })
    console.log('[impact/website]', action, JSON.stringify({ site: site.slug, ok: r.ok, release: 'release' in r ? r.release : null, error: r.ok ? undefined : r.error }))
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })
    return NextResponse.json(r)
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
