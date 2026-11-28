import { NextRequest, NextResponse } from 'next/server'
import { impactHq } from '@/lib/impact/import-auth'
import { serviceDb } from '@/lib/impact/invite-send'
import { withdrawImage } from '@/lib/impact/media-server'

export const runtime = 'nodejs'

// POST /api/impact/media/<id>/withdraw: "Withdraw photo" (photo consent withdrawn). HQ or
// an admin of the org only. Every newsletter, page and partner using it shows a "photo
// removed" placeholder instead, the library file and any public email copy are deleted,
// and it is logged (who and when, never the image). It can't be undone.

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'That photo couldn’t be found.' }, { status: 404 })
  const who = await impactHq('withdraw a photo')
  if (who instanceof NextResponse) return who
  // Read as the HQ: RLS proves it's theirs.
  const { data: mine } = await who.db.from('impact_media').select('id').eq('id', id).eq('hq_id', who.hqId).maybeSingle()
  if (!mine) return NextResponse.json({ error: 'That photo couldn’t be found.' }, { status: 404 })
  const r = await withdrawImage(serviceDb(), id, who.user.id)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  console.log('[impact/media] withdrawn', JSON.stringify({ hq: who.hqId, id, removed: r.filesRemoved }))
  return NextResponse.json({ ok: true, removed: r.filesRemoved, counts: Object.fromEntries(Object.entries(r.counts).filter(([, v]) => typeof v === 'number')) })
}
