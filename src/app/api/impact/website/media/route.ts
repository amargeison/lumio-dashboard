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

export async function GET(req: NextRequest) {
  const a = await siteAccess(req.nextUrl.searchParams.get('site'), 'see the photo library')
  if (a instanceof NextResponse) return a
  const { data, error } = await a.db.from('impact_media').select('id, alt, width, height, bytes, uploaded_at, archived_at, withdrawn_at')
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
