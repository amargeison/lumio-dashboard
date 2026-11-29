import { NextRequest, NextResponse } from 'next/server'
import { serviceDb } from '@/lib/impact/invite-send'
import { cleanAlt, MAX_UPLOAD, MediaError, previewUrl, processImage, saveImage } from '@/lib/impact/media-server'
import { siteAccess } from '@/lib/impact/site-server'
import { rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const maxDuration = 60

// A site's photo library (rules in media-server.ts: re-encoded to WebP, at most 2,000 px,
// every bit of metadata removed; alt text and the photo-consent tick required, recorded
// with who uploaded it). For anyone who can edit the site, website editors included.
//   GET  ?site=<id>                     the library, with signed preview links
//   POST multipart { site, file, alt, consent: 'yes' }
//   PATCH { site, id, action: 'confirm-consent' }   an imported photo's consent confirmed:
//        the org's HQ or an admin only (not website editors), recorded with who and when

export async function GET(req: NextRequest) {
  const a = await siteAccess(req.nextUrl.searchParams.get('site'), 'see the photo library')
  if (a instanceof NextResponse) return a
  const { data, error } = await a.db.from('impact_media').select('id, alt, width, height, bytes, uploaded_at, archived_at, withdrawn_at, source, imported_from, consent_pending, consent_note, consent_confirmed_at')
    .eq('hq_id', a.site.hq_id).eq('site_id', a.site.id).order('uploaded_at', { ascending: false }).limit(300)
  if (error) return NextResponse.json({ error: 'The library couldn’t be loaded.' }, { status: 503 })
  return NextResponse.json({ images: (data ?? []).map(m => ({ ...m, preview: m.withdrawn_at ? null : previewUrl(m.id as string) })) })
}

export async function POST(req: NextRequest) {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_UPLOAD + 64 * 1024) return NextResponse.json({ error: 'That photo is over 10 MB.' }, { status: 413 })
  const form = await req.formData().catch(() => null)
  const a = await siteAccess(form?.get('site'), 'add photos')
  if (a instanceof NextResponse) return a
  if (!rateLimit(`impact-site-media:${a.site.id}`, 60, 60 * 60_000).ok) return NextResponse.json({ error: 'That’s a lot of photos this hour. Try again later.' }, { status: 429 })
  const file = form?.get('file')
  if (!file || typeof file === 'string') return NextResponse.json({ error: 'Choose a photo to upload.' }, { status: 400 })
  const alt = cleanAlt(form?.get('alt'))
  if (!alt) return NextResponse.json({ error: 'Describe the photo for people who can’t see it (alt text).', field: 'alt' }, { status: 400 })
  if (form?.get('consent') !== 'yes') return NextResponse.json({ error: 'Tick to confirm everyone identifiable in this photo has given photo consent.', field: 'consent' }, { status: 400 })
  try {
    const image = await processImage(new Uint8Array(await file.arrayBuffer()))
    const saved = await saveImage(serviceDb(), { hqId: a.site.hq_id, siteId: a.site.id, by: a.user.id, alt, consent: true, image })
    console.log('[impact/website/media] uploaded', JSON.stringify({ site: a.site.slug, id: saved.id, w: saved.width, h: saved.height }))
    return NextResponse.json({ ok: true, image: { id: saved.id, alt, width: saved.width, height: saved.height, bytes: saved.bytes, preview: previewUrl(saved.id) } })
  } catch (e) {
    if (e instanceof MediaError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error('[impact/website/media] upload failed', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'The photo couldn’t be uploaded. Please try again.' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  const raw = (await req.json().catch(() => ({}))) as { site?: unknown; id?: unknown; action?: unknown }
  const a = await siteAccess(raw.site, 'confirm photo consent')
  if (a instanceof NextResponse) return a
  if (raw.action !== 'confirm-consent' || typeof raw.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(raw.id)) return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  // HQ or admin of the site's own org only: a website editor can't confirm consent.
  const { data: hqs } = await a.db.rpc('impact_hqs_for', { p_role: 'hq' })
  if (!((hqs ?? []) as string[]).includes(a.site.hq_id)) return NextResponse.json({ error: 'Only the organisation’s HQ can confirm photo consent.' }, { status: 403 })
  const service = serviceDb()
  const { data, error } = await service.from('impact_media').update({ consent_confirmed: true, consent_pending: false, consent_confirmed_by: a.user.id, consent_confirmed_at: new Date().toISOString() })
    .eq('id', raw.id).eq('hq_id', a.site.hq_id).eq('site_id', a.site.id).eq('consent_pending', true).is('withdrawn_at', null).select('id').maybeSingle()
  if (error || !data) return NextResponse.json({ error: 'That photo couldn’t be found, or its consent is already confirmed.' }, { status: 404 })
  console.log('[impact/website/media] consent confirmed', JSON.stringify({ site: a.site.slug, id: raw.id }))
  return NextResponse.json({ ok: true })
}
