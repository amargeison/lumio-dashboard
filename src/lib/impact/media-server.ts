// The one image pipeline, for newsletters and the website editor (server only).
//
//   processImage     any JPEG, PNG or WebP up to 10 MB → WebP, at most 2,000 px wide, turned
//                    the right way up, with ALL metadata removed (EXIF, GPS, camera, ICC,
//                    XMP). The original is never kept.
//   saveImage        stores it in the private impact-media bucket under fixed names
//                    ('<org>/<id>.webp') and records it: alt text (required), the photo
//                    consent tick (required) and who uploaded it.
//   previewUrl       a signed link (an hour) for the portal's previews; no cookie needed.
//   publicCopy       for email: a copy in the public bucket under a random name, made the
//                    first time an email uses the image. Withdrawing the photo deletes it.
//   withdrawImage    "Withdraw photo": the database swaps every use for a placeholder and
//                    marks it withdrawn (migrations 242/243); then its files are deleted.
//
// Nothing a user types becomes a path: names are the org's id and the image's id.

import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

export const MEDIA_BUCKET = 'impact-media'
export const PUBLIC_BUCKET = 'impact-media-public'
export const MAX_UPLOAD = 10 * 1024 * 1024
export const MAX_WIDTH = 2000
export const ALT_MAX = 250

export type ImageKind = 'jpeg' | 'png' | 'webp'
/** What the file is, by its first bytes (never its name). */
export function sniffImage(b: Uint8Array): ImageKind | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'webp'
  return null
}

export interface Processed { bytes: Buffer; width: number; height: number }

export async function processImage(input: Uint8Array): Promise<Processed> {
  if (input.length > MAX_UPLOAD) throw new MediaError('That photo is over 10 MB.', 413)
  if (!sniffImage(input)) throw new MediaError('Use a JPEG, PNG or WebP photo. (On an iPhone, choose “Most Compatible” or share it as a JPEG.)', 415)
  const sharp = (await import('sharp')).default
  try {
    // rotate() applies the camera's orientation first, so nothing needs the EXIF after.
    // sharp writes no metadata unless asked (no withMetadata / keepExif / keepIccProfile).
    const { data, info } = await sharp(input, { failOn: 'error', limitInputPixels: 60_000_000 })
      .rotate()
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true })
    if (data.length > 5 * 1024 * 1024) throw new MediaError('That photo is too detailed to store. Try a smaller one.', 413)
    return { bytes: data, width: info.width, height: info.height }
  } catch (e) {
    if (e instanceof MediaError) throw e
    throw new MediaError('That photo couldn’t be read. Try another, or save it again as a JPEG.', 415)
  }
}

export class MediaError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

export function cleanAlt(v: unknown): string | null {
  const t = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, ALT_MAX)
  return t ? t : null
}

/**
 * Stores a processed image. An upload needs the uploader's consent tick. An image brought
 * in from a live website (`imported`) records where it came from; if it may show people,
 * its consent is left pending, with a note of who is to confirm it (a logo or graphic with
 * nobody in it needs no consent).
 */
export async function saveImage(service: SupabaseClient, o: { hqId: string; siteId: string | null; by: string; alt: string; consent: boolean; image: Processed; imported?: { from: string; people: boolean; note?: string | null } }) {
  if (!o.consent && !o.imported) throw new MediaError('Tick to confirm everyone identifiable in this photo has given photo consent.', 400)
  if (o.imported && !/^https:\/\//.test(o.imported.from)) throw new MediaError('An imported image needs the https address it came from.', 400)
  const pending = !!o.imported?.people && !o.consent
  const id = randomUUID()
  const path = `${o.hqId}/${id}.webp`
  const up = await service.storage.from(MEDIA_BUCKET).upload(path, o.image.bytes, { contentType: 'image/webp', upsert: false })
  if (up.error) throw new MediaError('The photo couldn’t be stored. Please try again.', 502)
  const { error } = await service.from('impact_media').insert({
    id, hq_id: o.hqId, site_id: o.siteId, path, alt: o.alt, width: o.image.width, height: o.image.height, bytes: o.image.bytes.length,
    consent_confirmed: !pending, uploaded_by: o.by,
    ...(o.imported ? { source: 'import', imported_from: o.imported.from.slice(0, 500), consent_pending: pending, consent_note: pending ? (o.imported.note ?? null) : null } : {}),
  })
  if (error) { await service.storage.from(MEDIA_BUCKET).remove([path]); throw new MediaError('The photo couldn’t be saved. Please try again.', 502) }
  return { id, path, width: o.image.width, height: o.image.height, bytes: o.image.bytes.length }
}

// ── Signed preview links ────────────────────────────────────────────────────
const secret = () => process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const sign = (id: string, exp: number) => createHmac('sha256', `impact-media:${secret()}`).update(`${id}.${exp}`).digest('base64url').slice(0, 32)
export function previewUrl(id: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + 3600
  return `/api/impact/media/${id}?e=${exp}&s=${sign(id, exp)}`
}
export function previewOk(id: string, e: string | null, s: string | null, now = Date.now()): boolean {
  const exp = Number(e)
  if (!secret() || !s || !Number.isFinite(exp) || exp < now / 1000 || exp > now / 1000 + 7200) return false
  const want = Buffer.from(sign(id, exp)), got = Buffer.from(s)
  return want.length === got.length && timingSafeEqual(want, got)
}

// ── Public copies for email ─────────────────────────────────────────────────
export const PUBLIC_CACHE_SECONDS = 300
export const publicUrl = (path: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${PUBLIC_BUCKET}/${path}`

/** The public address of each image (making the copy the first time). Withdrawn or missing images are left out. */
export async function publicCopies(service: SupabaseClient, hqId: string, ids: string[]): Promise<Record<string, { url: string; alt: string; width: number; height: number }>> {
  const out: Record<string, { url: string; alt: string; width: number; height: number }> = {}
  if (!ids.length) return out
  const { data } = await service.from('impact_media').select('id, path, public_path, alt, width, height, withdrawn_at').eq('hq_id', hqId).in('id', [...new Set(ids)])
  for (const m of (data ?? []) as { id: string; path: string; public_path: string | null; alt: string; width: number; height: number; withdrawn_at: string | null }[]) {
    if (m.withdrawn_at) continue
    let pub = m.public_path
    if (!pub) {
      const file = await service.storage.from(MEDIA_BUCKET).download(m.path)
      if (file.error || !file.data) continue
      pub = `${hqId}/${randomBytes(16).toString('hex')}.webp`
      // A short cache: once a photo is withdrawn, the CDN stops serving its copy within
      // five minutes. (Email apps that keep their own copy can't be reached by anyone.)
      const up = await service.storage.from(PUBLIC_BUCKET).upload(pub, Buffer.from(await file.data.arrayBuffer()), { contentType: 'image/webp', upsert: false, cacheControl: String(PUBLIC_CACHE_SECONDS) })
      if (up.error) continue
      // Only if still not withdrawn (the database refuses a withdrawn one too).
      const set = await service.from('impact_media').update({ public_path: pub, public_at: new Date().toISOString() }).eq('id', m.id).is('public_path', null).is('withdrawn_at', null).select('id')
      if (set.error || !set.data?.length) { await service.storage.from(PUBLIC_BUCKET).remove([pub]); continue }
    }
    out[m.id] = { url: publicUrl(pub), alt: m.alt, width: m.width, height: m.height }
  }
  return out
}

// ── Withdraw photo ──────────────────────────────────────────────────────────
export async function withdrawImage(service: SupabaseClient, mediaId: string, by: string): Promise<{ ok: true; counts: Record<string, unknown>; filesRemoved: string[] } | { ok: false; error: string; status: number }> {
  const { data, error } = await service.rpc('impact_media_withdraw', { p_media: mediaId, p_by: by })
  if (error) return { ok: false, error: error.code === '42501' ? 'Only the organisation’s HQ can withdraw a photo.' : error.code === 'P0002' ? 'That photo couldn’t be found.' : 'The photo couldn’t be withdrawn. Please try again.', status: error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 502 }
  const r = (data ?? {}) as { path?: string; publicPath?: string | null; sites?: string[] }
  const removed: string[] = []
  if (r.path) { const x = await service.storage.from(MEDIA_BUCKET).remove([r.path]); if (!x.error) removed.push('library') }
  if (r.publicPath) { const x = await service.storage.from(PUBLIC_BUCKET).remove([r.publicPath]); if (!x.error) removed.push('email copy') }
  // Website releases are rebuilt and republished by the site publisher (editor phase).
  return { ok: true, counts: r as Record<string, unknown>, filesRemoved: removed }
}
