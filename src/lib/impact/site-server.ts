// The Website editor, server side: who may edit a site, and Publish / Restore / Rollback /
// the website half of "Withdraw photo". Server only (service key for the publish log,
// versions and the server's own folders; the editor's reads and draft saves use the
// person's own session, so RLS checks them).
//
// Publish: every page that isn't hidden is checked in full, becomes a 'publish' version
// (or reuses the published one if nothing changed), and the whole site is rendered into
// a new release folder; then "current" switches to it and the publish is logged. If
// anything fails, "current" is untouched and the failure is logged.

import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { blockMedia, cleanBlocks, unconfirmedItems, type Block } from './site-blocks'
import { designMedia, renderPage, robotsTxt, siteCss, sitemapXml, SITE_JS, pageFile, type MenuPage, type RenderSite, type SessionLine, type SiteDesign } from './site-render'
import { SITE_FONT_FILES } from './site-fonts'
import { currentRelease, listReleases, pruneReleases, removeMediaEverywhere, sitesRoot, switchCurrent, writeRelease } from './site-files'
import { MEDIA_BUCKET } from './media-server'
import { siteFormConfig, type SiteFormConfig } from './site-form'
import { verifiedSender } from './comms-rules'
import { cleanVenueRow } from './session-time'

export const SITE_COLS = 'id, hq_id, slug, name, colour, note, public_url, noindex, design, contact_fallback, blocked_hosts, portal_links, live_publish_id'
export interface SiteRow {
  id: string; hq_id: string; slug: string; name: string; colour: string; note: string | null; public_url: string; noindex: boolean
  design: SiteDesign; contact_fallback: string | null; blocked_hosts: string[]; portal_links: boolean; live_publish_id: string | null
}
export const PAGE_COLS = 'id, site_id, hq_id, path, title, menu_order, in_menu, hidden, draft, seo_title, seo_description, published_version_id, updated_at, updated_by'
export interface PageRow {
  id: string; site_id: string; hq_id: string; path: string; title: string; menu_order: number; in_menu: boolean; hidden: boolean
  draft: Block[]; seo_title: string; seo_description: string; published_version_id: string | null; updated_at: string; updated_by: string | null
}
interface VersionRow { id: string; page_id: string; kind: string; path: string; title: string; blocks: Block[]; seo_title: string; seo_description: string; created_at: string }

export const APP_SITE = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.lumiosports.com').replace(/\/+$/, '')

/** The signed-in person, if they may edit this site (its org's HQ, an admin, or a website editor, with the module on). */
export async function siteAccess(siteId: unknown, action = 'edit this website'): Promise<{ user: User; db: SupabaseClient; site: SiteRow } | NextResponse> {
  if (typeof siteId !== 'string' || !/^[0-9a-f-]{36}$/i.test(siteId)) return NextResponse.json({ error: 'That website couldn’t be found.' }, { status: 404 })
  const cookieStore = await cookies()
  const db = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } })
  const { data: { user } } = await db.auth.getUser()
  if (!user) return NextResponse.json({ error: `Sign in to ${action}.` }, { status: 401 })
  const { data: hqs, error } = await db.rpc('impact_site_hqs')
  if (error) return NextResponse.json({ error: 'Your access couldn’t be checked. Please try again.' }, { status: 503 })
  // Read as the person: RLS shows only sites they may edit.
  const { data: site } = await db.from('impact_sites').select(SITE_COLS).eq('id', siteId).maybeSingle()
  if (!site || !((hqs ?? []) as string[]).includes(site.hq_id as string)) return NextResponse.json({ error: 'That website couldn’t be found.' }, { status: 404 })
  return { user, db, site: site as SiteRow }
}

// One publish at a time per site, in this process.
const locks = new Map<string, Promise<unknown>>()
async function withLock<T>(key: string, f: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve()
  let done!: () => void
  const mine = new Promise<void>(r => { done = r })
  locks.set(key, prev.then(() => mine))
  await prev.catch(() => {})
  try { return await f() } finally { done(); if (locks.get(key) === mine) locks.delete(key) }
}

export async function orgOf(service: SupabaseClient, hqId: string): Promise<{ slug: string; settings: Record<string, unknown> } | null> {
  const { data } = await service.from('impact_orgs').select('slug, settings').eq('hq_id', hqId).maybeSingle()
  return data ? { slug: data.slug as string, settings: (data.settings ?? {}) as Record<string, unknown> } : null
}

/** How a site renders: its design, links and form, from its row and its org. */
export function renderSiteOf(site: SiteRow, orgSlug: string): RenderSite {
  const app = APP_SITE()
  return {
    name: site.name, publicUrl: site.public_url, noindex: site.noindex, design: site.design ?? {}, blockedHosts: site.blocked_hosts ?? [],
    portal: site.portal_links ? { join: `${app}/impact/${orgSlug}/join`, app: `${app}/impact/${orgSlug}` } : null,
    formEndpoint: `${app}/api/impact/site-form/${site.slug}`, fallbackPhone: site.contact_fallback,
  }
}

export async function sessionLines(service: SupabaseClient, hqId: string): Promise<SessionLine[]> {
  const { data } = await service.from('tp_venues').select('name, town, session_day, session_time, external_url, status').eq('hq_id', hqId).in('status', ['running', 'coming_soon']).order('name')
  return (data ?? []).map(cleanVenueRow).map(v => ({ name: v.name as string, town: (v.town as string | null) ?? null, day: (v.session_day as string | null) ?? null, time: (v.session_time as string | null) ?? null, bookingUrl: (v.external_url as string | null) ?? null, status: v.status as SessionLine['status'] }))
}

const ukToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
// Stored blocks come back from jsonb with their keys reordered: compare ignoring key order.
const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, canon((v as Record<string, unknown>)[k])])) : v
export const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))

export type PublishSource = 'drafts' | Map<string, string>   // page id → version id
export interface PublishResult { ok: boolean; publishId: string | null; release: string | null; pages: { page: string; version: string; path: string; title: string }[]; error?: string }

/**
 * Publish a site. 'drafts': every visible page's draft (the editor's Publish). A map:
 * exactly those versions (Restore, and republishing after a photo is withdrawn).
 */
export async function publishSite(service: SupabaseClient, site: SiteRow, o: { by: string | null; kind: 'publish' | 'restore'; note?: string | null; source: PublishSource }): Promise<PublishResult> {
  return withLock(site.id, async () => {
    const log = async (ok: boolean, extra: { release?: string | null; pages?: PublishResult['pages']; error?: string }) => {
      const { data } = await service.from('impact_site_publishes').insert({
        hq_id: site.hq_id, site_id: site.id, kind: o.kind, ok, release: extra.release ?? null, pages: extra.pages ?? [],
        note: o.note ? String(o.note).slice(0, 200) : null, error: extra.error ? extra.error.slice(0, 500) : null, by_user: o.by,
      }).select('id').single()
      return (data?.id as string | undefined) ?? null
    }
    const fail = async (error: string): Promise<PublishResult> => ({ ok: false, publishId: await log(false, { error }), release: null, pages: [], error })
    const root = sitesRoot()
    if (!root) return fail('Publishing isn’t set up on this server yet.')
    const org = await orgOf(service, site.hq_id)
    if (!org) return fail('This website’s organisation couldn’t be found.')

    const { data: pageRows, error: pErr } = await service.from('impact_site_pages').select(PAGE_COLS).eq('site_id', site.id).eq('hq_id', site.hq_id).is('archived_at', null).order('menu_order').order('created_at')
    if (pErr) return fail(`Pages couldn’t be read: ${pErr.message}`)
    const pages = (pageRows ?? []) as PageRow[]
    const pageIds = pages.map(p => p.id)
    const ctxBlocks = { blockedHosts: site.blocked_hosts ?? [], portalLinks: site.portal_links, pageIds }

    // Which version of each page goes out.
    const chosen: { page: PageRow; v: VersionRow }[] = []
    const ids = o.source === 'drafts' ? pages.map(p => p.published_version_id).filter((x): x is string => !!x) : [...o.source.values()]
    const { data: vRows } = ids.length ? await service.from('impact_site_versions').select('id, page_id, kind, path, title, blocks, seo_title, seo_description, created_at').eq('hq_id', site.hq_id).eq('site_id', site.id).in('id', ids) : { data: [] }
    const versions = new Map(((vRows ?? []) as VersionRow[]).map(v => [v.id, v]))
    if (o.source === 'drafts') {
      for (const p of pages.filter(x => !x.hidden)) {
        const { blocks, problems } = cleanBlocks(p.draft, ctxBlocks)
        if (problems.length) return fail(`“${p.title}” needs fixing before it can be published: ${problems[0].message}`)
        const pub = p.published_version_id ? versions.get(p.published_version_id) : null
        if (pub && same(pub.blocks, blocks) && pub.title === p.title && pub.path === p.path && pub.seo_title === p.seo_title && pub.seo_description === p.seo_description) { chosen.push({ page: p, v: pub }); continue }
        const { data: nv, error } = await service.from('impact_site_versions').insert({
          hq_id: site.hq_id, site_id: site.id, page_id: p.id, kind: 'publish', path: p.path, title: p.title, blocks, seo_title: p.seo_title, seo_description: p.seo_description, created_by: o.by,
        }).select('id, page_id, kind, path, title, blocks, seo_title, seo_description, created_at').single()
        if (error || !nv) return fail(`“${p.title}” couldn’t be saved: ${error?.message ?? 'no row'}`)
        chosen.push({ page: p, v: nv as VersionRow })
      }
    } else {
      for (const [pageId, vid] of o.source) {
        const p = pages.find(x => x.id === pageId), v = versions.get(vid)
        if (p && v && v.page_id === p.id && !p.hidden) chosen.push({ page: p, v })
      }
    }
    if (!chosen.length) return fail('There are no pages to publish.')
    // The page address and menu come from the page as it is now; the words from the version.
    const out = chosen.map(({ page, v }) => ({ page, v, path: page.path }))
    if (new Set(out.map(x => x.path)).size !== out.length) return fail('Two pages have the same address.')
    if (!out.some(x => x.path === '')) return fail('The site needs a home page (a page with an empty address).')

    // A site search engines can see never shows a photo whose consent isn't confirmed, or
    // a figure or quote marked "to be confirmed". (Preview addresses are noindex.)
    if (!site.noindex) {
      const pending = out.flatMap(x => unconfirmedItems(x.v.blocks).map(u => `“${x.v.title}”: ${u.what}`))
      if (pending.length) return fail(`Some figures or quotes are still marked “to be confirmed”, so this site can’t go public yet: ${pending.slice(0, 3).join('; ')}${pending.length > 3 ? '…' : ''}`)
    }
    // Images: only the library's own (this org's), not withdrawn, copied into the release.
    const mediaIds = [...new Set([...out.flatMap(x => blockMedia(x.v.blocks)), ...designMedia(site.design ?? {})])]
    const files = new Map<string, string | Uint8Array>()
    const sizes: Record<string, { width: number; height: number }> = {}
    if (mediaIds.length) {
      const { data: m } = await service.from('impact_media').select('id, path, width, height, withdrawn_at, consent_pending').eq('hq_id', site.hq_id).in('id', mediaIds)
      if (!site.noindex && (m ?? []).some(r => r.consent_pending && !r.withdrawn_at)) return fail('A photo on this site still needs its photo consent confirming, so the site can’t go public yet. Confirm it in Photos, or take it off the page.')
      for (const row of m ?? []) {
        if (row.withdrawn_at) continue
        const dl = await service.storage.from(MEDIA_BUCKET).download(row.path as string)
        if (dl.error || !dl.data) return fail('An image couldn’t be read. Please try again.')
        files.set(`media/${row.id}.webp`, new Uint8Array(await dl.data.arrayBuffer()))
        sizes[row.id as string] = { width: row.width as number, height: row.height as number }
      }
    }
    const render = renderSiteOf(site, org.slug)
    const menu: MenuPage[] = out.map(x => ({ id: x.page.id, path: x.path, title: x.v.title, inMenu: x.page.in_menu }))
    const sessions = await sessionLines(service, site.hq_id)
    const social = ((org.settings.social ?? {}) as Record<string, string | undefined>)
    const today = ukToday()
    for (const x of out) {
      const pre = x.path ? '../' : ''
      const images = Object.fromEntries(Object.entries(sizes).map(([id, s]) => [id, { src: `${pre}media/${id}.webp`, ...s }]))
      files.set(pageFile(x.path), renderPage(render, { id: x.page.id, path: x.path, title: x.v.title, seoTitle: x.v.seo_title, seoDescription: x.v.seo_description, blocks: x.v.blocks }, { pages: menu, images, sessions, social, today, mode: 'publish' }))
    }
    files.set('assets/site.css', siteCss(render.design, ''))
    const font = render.design.font ? SITE_FONT_FILES[render.design.font] : undefined
    if (font) for (const [w, b64] of Object.entries(font)) files.set(`assets/fonts/${render.design.font}-${w}.woff2`, new Uint8Array(Buffer.from(b64, 'base64')))
    files.set('assets/site.js', SITE_JS)
    files.set('sitemap.xml', sitemapXml(render, out.map(x => ({ path: x.path, lastmod: x.v.created_at }))))
    files.set('robots.txt', robotsTxt(render))

    let release: string
    try {
      release = await writeRelease(root, site.slug, files)
      await switchCurrent(root, site.slug, release)
    } catch (e) {
      return fail(`The site couldn’t be written: ${e instanceof Error ? e.message : String(e)}`)
    }
    const logged = out.map(x => ({ page: x.page.id, version: x.v.id, path: x.path, title: x.v.title }))
    const publishId = await log(true, { release, pages: logged })
    for (const x of out) if (x.page.published_version_id !== x.v.id) await service.from('impact_site_pages').update({ published_version_id: x.v.id }).eq('id', x.page.id).eq('hq_id', site.hq_id)
    // Pages not in this publish (hidden now) are no longer live.
    for (const p of pages) if (!out.some(x => x.page.id === p.id) && p.published_version_id) await service.from('impact_site_pages').update({ published_version_id: null }).eq('id', p.id).eq('hq_id', site.hq_id)
    if (publishId) await service.from('impact_sites').update({ live_publish_id: publishId }).eq('id', site.id).eq('hq_id', site.hq_id)
    await pruneReleases(root, site.slug)
    return { ok: true, publishId, release, pages: logged }
  })
}

/**
 * A site's contact form settings: from its impact_sites row (inbox, sending address,
 * fallback phone, other origins) when it has one with an inbox; otherwise from the
 * server's IMPACT_SITE_FORMS (sites set up before the editor, like the Foundation's).
 */
export async function siteFormConfigFor(service: SupabaseClient, slug: string): Promise<SiteFormConfig | null> {
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) return null
  const { data: s } = await service.from('impact_sites').select('hq_id, name, public_url, contact_to, contact_from, contact_fallback, form_origins').eq('slug', slug).maybeSingle()
  if (s?.contact_to) {
    const org = await orgOf(service, s.hq_id as string)
    const from = (s.contact_from as string | null) ?? (org ? verifiedSender(org.slug, process.env.IMPACT_EMAIL_SENDERS) : null)
    if (!from) return null
    let own: string | null = null
    try { own = new URL(s.public_url as string).origin } catch { /* checked by the table */ }
    return { to: s.contact_to as string, from, name: String(s.name).replace(/["<>\\\r\n]/g, '').slice(0, 80), origins: [...new Set([...(own ? [own] : []), ...((s.form_origins as string[]) ?? [])])], ...(s.contact_fallback ? { fallback: s.contact_fallback as string } : {}) }
  }
  return siteFormConfig(slug, process.env.IMPACT_SITE_FORMS)
}

/** History → "Restore this version": the page goes back to that version and is published at once; other pages stay as they are live. */
export async function restoreVersion(service: SupabaseClient, site: SiteRow, versionId: string, by: string): Promise<PublishResult> {
  const { data: v } = await service.from('impact_site_versions').select('id, page_id, title, blocks, seo_title, seo_description, path').eq('id', versionId).eq('site_id', site.id).eq('hq_id', site.hq_id).maybeSingle()
  if (!v) return { ok: false, publishId: null, release: null, pages: [], error: 'That version couldn’t be found.' }
  const { data: page } = await service.from('impact_site_pages').select(PAGE_COLS).eq('id', v.page_id).eq('hq_id', site.hq_id).is('archived_at', null).maybeSingle()
  if (!page) return { ok: false, publishId: null, release: null, pages: [], error: 'That page has been removed.' }
  const { data: nv, error } = await service.from('impact_site_versions').insert({
    hq_id: site.hq_id, site_id: site.id, page_id: page.id, kind: 'restore', path: page.path, title: v.title, blocks: v.blocks, seo_title: v.seo_title, seo_description: v.seo_description, restored_from: v.id, created_by: by,
  }).select('id').single()
  if (error || !nv) return { ok: false, publishId: null, release: null, pages: [], error: `It couldn’t be restored: ${error?.message ?? 'no row'}` }
  await service.from('impact_site_pages').update({ draft: v.blocks, title: v.title, seo_title: v.seo_title, seo_description: v.seo_description, hidden: false }).eq('id', page.id).eq('hq_id', site.hq_id)
  const { data: all } = await service.from('impact_site_pages').select('id, published_version_id').eq('site_id', site.id).eq('hq_id', site.hq_id).is('archived_at', null)
  const source = new Map<string, string>()
  for (const p of all ?? []) if (p.published_version_id) source.set(p.id as string, p.published_version_id as string)
  source.set(page.id as string, nv.id as string)
  return publishSite(service, site, { by, kind: 'restore', note: `Restored “${v.title}”`, source })
}

/** Publish log → "Switch back to this": "current" points at an earlier release again (if it's still kept). */
export async function rollbackTo(service: SupabaseClient, site: SiteRow, publishId: string, by: string): Promise<PublishResult> {
  return withLock(site.id, async () => {
    const root = sitesRoot()
    if (!root) return { ok: false, publishId: null, release: null, pages: [], error: 'Publishing isn’t set up on this server yet.' }
    const { data: p } = await service.from('impact_site_publishes').select('id, ok, release, pages').eq('id', publishId).eq('site_id', site.id).eq('hq_id', site.hq_id).maybeSingle()
    if (!p || !p.ok || !p.release) return { ok: false, publishId: null, release: null, pages: [], error: 'That publish can’t be switched back to.' }
    if (!(await listReleases(root, site.slug)).includes(p.release as string)) return { ok: false, publishId: null, release: null, pages: [], error: 'That copy of the site is no longer kept (only the last 10 are).' }
    await switchCurrent(root, site.slug, p.release as string)
    const pages = (p.pages ?? []) as PublishResult['pages']
    const { data: logged } = await service.from('impact_site_publishes').insert({ hq_id: site.hq_id, site_id: site.id, kind: 'rollback', ok: true, release: p.release, pages, rollback_of: p.id, by_user: by }).select('id').single()
    const { data: all } = await service.from('impact_site_pages').select('id').eq('site_id', site.id).eq('hq_id', site.hq_id).is('archived_at', null)
    for (const row of all ?? []) {
      const hit = pages.find(x => x.page === row.id)
      await service.from('impact_site_pages').update({ published_version_id: hit?.version ?? null }).eq('id', row.id).eq('hq_id', site.hq_id)
    }
    if (logged?.id) await service.from('impact_sites').update({ live_publish_id: logged.id }).eq('id', site.id).eq('hq_id', site.hq_id)
    return { ok: true, publishId: (logged?.id as string) ?? null, release: p.release as string, pages }
  })
}

/**
 * "Withdraw photo", the website half (after impact_media_withdraw has put placeholders in
 * every page and version): delete the image from every kept release of every site of the
 * org, then republish each live site from its (now cleaned) published versions.
 */
export async function withdrawFromSites(service: SupabaseClient, hqId: string, mediaId: string, by: string): Promise<{ sites: number; copiesRemoved: number; republished: number; errors: string[] }> {
  const root = sitesRoot()
  const { data: sites } = await service.from('impact_sites').select(SITE_COLS).eq('hq_id', hqId)
  let copies = 0, republished = 0
  const errors: string[] = []
  for (const s of (sites ?? []) as SiteRow[]) {
    if (root) copies += await removeMediaEverywhere(root, s.slug, mediaId)
    if (!root || !s.live_publish_id || !(await currentRelease(root, s.slug))) continue
    const { data: pages } = await service.from('impact_site_pages').select('id, published_version_id').eq('site_id', s.id).eq('hq_id', hqId).is('archived_at', null)
    const source = new Map<string, string>()
    for (const p of pages ?? []) if (p.published_version_id) source.set(p.id as string, p.published_version_id as string)
    if (!source.size) continue
    const r = await publishSite(service, s, { by, kind: 'publish', note: 'Photo withdrawn', source })
    if (r.ok) republished++; else errors.push(`${s.name}: ${r.error}`)
  }
  return { sites: (sites ?? []).length, copiesRemoved: copies, republished, errors }
}
