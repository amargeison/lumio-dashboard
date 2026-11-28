import { NextRequest, NextResponse } from 'next/server'
import { serviceDb } from '@/lib/impact/invite-send'
import { MEDIA_BUCKET, previewOk } from '@/lib/impact/media-server'

export const runtime = 'nodejs'

// GET /api/impact/media/<id>?e=&s=: one library image, for the portal's own previews. The
// link is signed by the server for someone who could already see the image, and lasts an
// hour; without a valid signature this is a 404. Withdrawn images are gone.

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id) || !previewOk(id, req.nextUrl.searchParams.get('e'), req.nextUrl.searchParams.get('s'))) return new NextResponse('Not found', { status: 404 })
  const db = serviceDb()
  const { data: m } = await db.from('impact_media').select('path, withdrawn_at').eq('id', id).maybeSingle()
  if (!m || m.withdrawn_at) return new NextResponse('Not found', { status: 404 })
  const { data, error } = await db.storage.from(MEDIA_BUCKET).download(m.path as string)
  if (error || !data) return new NextResponse('Not found', { status: 404 })
  return new NextResponse(new Uint8Array(await data.arrayBuffer()), {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" },
  })
}
