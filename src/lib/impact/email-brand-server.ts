// Server side of email-brand.ts and help-links.ts.
//
//   emailBrandFor   the org's logo for email: a PNG copy (360 px wide, shown at 180 px) in
//                   the public impact-media-public bucket, named by a hash of the logo, so the
//                   same logo is copied once and a changed logo gets a new copy. Copies are
//                   never removed: emails already sent keep showing the logo they went with.
//                   The source is the logo uploaded in Settings → Organisation, or a logo
//                   file of ours the org's settings name (e.g. /tenproject_logo.png). An
//                   https address the org typed is used as it is. No logo → the name as text.
//   loadHelpLinks   the Lumio-wide help links (lumio_settings), with the org's own in place.

import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ImpactOrgSettings } from './org'
import type { EmailBrand, EmailLogo } from './email-brand'
import { PUBLIC_BUCKET, publicUrl } from './media-server'
import { resolveHelpLinks, type HelpLinks } from './help-links'

const COPY_WIDTH = 360
const ASSETS_BUCKET = 'impact-org-assets'
const logoCache = new Map<string, { at: number; logo: EmailLogo | null }>()
const LOGO_CACHE_MS = 60 * 60_000

/** A logo file of ours under public/ (e.g. "/tenproject_logo.png?v=2"), or null. */
export function localLogoFile(logo: string | undefined | null, root = process.cwd()): string | null {
  const s = (logo ?? '').trim()
  if (!s.startsWith('/') || s.startsWith('//') || s.startsWith('/api/')) return null
  let p: string
  try { p = decodeURIComponent(s.split(/[?#]/)[0]) } catch { return null }
  if (!/^\/[A-Za-z0-9._\-/]+\.(png|jpe?g|webp)$/i.test(p) || p.includes('..')) return null
  const pub = path.join(root, 'public')
  const full = path.join(pub, p)
  return full.startsWith(pub + path.sep) ? full : null
}

async function sourceBytes(service: SupabaseClient, hqId: string, s: ImpactOrgSettings): Promise<Buffer | null> {
  const lp = (s.logoPath ?? '').trim()
  if (lp && lp.startsWith(`${hqId}/`) && !lp.includes('..')) {
    const { data, error } = await service.storage.from(ASSETS_BUCKET).download(lp)
    if (!error && data) return Buffer.from(await data.arrayBuffer())
  }
  const file = localLogoFile(s.logo)
  if (file) { try { return await readFile(file) } catch { return null } }
  return null
}

async function logoFor(service: SupabaseClient, hqId: string, s: ImpactOrgSettings): Promise<EmailLogo | null> {
  const key = `${hqId}|${s.logoPath ?? ''}|${s.logo ?? ''}`
  const hit = logoCache.get(key)
  if (hit && Date.now() - hit.at < LOGO_CACHE_MS) return hit.logo
  let logo: EmailLogo | null = null, failed = false
  try {
    const src = await sourceBytes(service, hqId, s)
    if (src) {
      const sharp = (await import('sharp')).default
      const { data, info } = await sharp(src).rotate().resize({ width: COPY_WIDTH, withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
      const name = `${hqId}/email-logo-${createHash('sha256').update(src).digest('hex').slice(0, 24)}.png`
      const up = await service.storage.from(PUBLIC_BUCKET).upload(name, data, { contentType: 'image/png', upsert: false, cacheControl: '31536000' })
      // Already there (the same logo was copied before): use it.
      if (!up.error || /exist|duplicate/i.test(up.error.message)) logo = { url: publicUrl(name), width: info.width, height: info.height }
      else { failed = true; console.error('[impact/email-brand] logo copy failed →', up.error.message) }
    } else {
      const own = (s.logo ?? '').trim()
      if (/^https:\/\//.test(own) && own.length <= 500) logo = { url: own, width: COPY_WIDTH, height: 0 }
    }
  } catch (e) {
    failed = true
    console.error('[impact/email-brand] logo not made →', e instanceof Error ? e.message : 'unknown')
  }
  // A failure isn't remembered: the next email tries again.
  if (!failed) logoCache.set(key, { at: Date.now(), logo })
  return logo
}

export async function emailBrandFor(service: SupabaseClient, hqId: string, settings: ImpactOrgSettings | null, org: string): Promise<EmailBrand> {
  return { org, logo: await logoFor(service, hqId, settings ?? {}) }
}

let helpCache: { at: number; value: unknown } | null = null
const HELP_CACHE_MS = 5 * 60_000

export async function loadHelpLinks(service: SupabaseClient, settings: ImpactOrgSettings | null): Promise<HelpLinks> {
  if (!helpCache || Date.now() - helpCache.at > HELP_CACHE_MS) {
    const { data, error } = await service.from('lumio_settings').select('value').eq('key', 'impact.help').maybeSingle()
    // Not there yet (before migration 249): no links, and asked again next time.
    if (error) return resolveHelpLinks(null, (settings as { help?: unknown } | null)?.help)
    helpCache = { at: Date.now(), value: data?.value ?? null }
  }
  return resolveHelpLinks(helpCache.value, (settings as { help?: unknown } | null)?.help)
}
