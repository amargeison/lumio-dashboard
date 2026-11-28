import { NextRequest, NextResponse } from 'next/server'
import { impactHq } from '@/lib/impact/import-auth'
import { serviceDb } from '@/lib/impact/invite-send'
import { cleanAlt, MAX_UPLOAD, MediaError, previewUrl, processImage, saveImage } from '@/lib/impact/media-server'
import { rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const maxDuration = 60

// The org's image library (rules in media-server.ts). HQ or an admin of the org.
//   GET   the library: each image with its alt text, size, who uploaded it and a signed
//         preview link. Withdrawn images are listed as withdrawn, with no picture.
//   POST  multipart { file, alt, consent: 'yes' }: re-encoded to WebP with no metadata,
//         then stored. Alt text and the consent tick are both required.

export async function GET() {
  const who = await impactHq('see the photo library')
  if (who instanceof NextResponse) return who
  // Read as the HQ: RLS proves the rows are theirs.
  const { data, error } = await who.db.from('impact_media').select('id, site_id, alt, width, height, bytes, uploaded_at, uploaded_by, archived_at, withdrawn_at')
    .eq('hq_id', who.hqId).is('site_id', null).order('uploaded_at', { ascending: false }).limit(300)
  if (error) return NextResponse.json({ error: 'The library couldn’t be loaded.' }, { status: 503 })
  return NextResponse.json({ images: (data ?? []).map(m => ({ ...m, mine: m.uploaded_by === who.user.id, uploaded_by: undefined, preview: m.withdrawn_at ? null : previewUrl(m.id as string) })) })
}

export async function POST(req: NextRequest) {
  const who = await impactHq('add photos')
  if (who instanceof NextResponse) return who
  if (!rateLimit(`impact-media-upload:${who.hqId}`, 60, 60 * 60_000).ok) return NextResponse.json({ error: 'That’s a lot of photos this hour. Try again later.' }, { status: 429 })
  if (Number(req.headers.get('content-length') ?? 0) > MAX_UPLOAD + 64 * 1024) return NextResponse.json({ error: 'That photo is over 10 MB.' }, { status: 413 })
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!file || typeof file === 'string') return NextResponse.json({ error: 'Choose a photo to upload.' }, { status: 400 })
  const alt = cleanAlt(form?.get('alt'))
  if (!alt) return NextResponse.json({ error: 'Describe the photo for people who can’t see it (alt text).', field: 'alt' }, { status: 400 })
  if (form?.get('consent') !== 'yes') return NextResponse.json({ error: 'Tick to confirm everyone identifiable in this photo has given photo consent.', field: 'consent' }, { status: 400 })
  try {
    const image = await processImage(new Uint8Array(await file.arrayBuffer()))
    const saved = await saveImage(serviceDb(), { hqId: who.hqId, siteId: null, by: who.user.id, alt, consent: true, image })
    console.log('[impact/media] uploaded', JSON.stringify({ hq: who.hqId, id: saved.id, w: saved.width, h: saved.height, bytes: saved.bytes }))
    return NextResponse.json({ ok: true, image: { id: saved.id, alt, width: saved.width, height: saved.height, bytes: saved.bytes, preview: previewUrl(saved.id) } })
  } catch (e) {
    if (e instanceof MediaError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error('[impact/media] upload failed', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'The photo couldn’t be uploaded. Please try again.' }, { status: 500 })
  }
}
