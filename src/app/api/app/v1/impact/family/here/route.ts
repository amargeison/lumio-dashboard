import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { bodyOf } from '@/lib/app/impact-context'
import { isUuid } from '@/lib/impact/app-access'
import { loadParentWeekend, sayWereHere } from '@/lib/impact/weekend-actions'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// Family → "We're here": which children are at today's session. Nobody is marked present:
// the coach confirms on the register.
//   POST { childIds: string[] } → { ok: true }
export async function POST(req: NextRequest) {
  const c = await impactContext('parent')
  if (!c.ok) return c.res
  const g = c.ctx
  const b = await bodyOf(req)
  const ids = Array.isArray(b.childIds) ? b.childIds.filter(isUuid) : []
  if (!ids.length || ids.length > 20) return NextResponse.json({ error: 'Choose who is here.' }, { status: 400, ...noStore })
  try {
    const fw = await loadParentWeekend(g.db, ukToday(), g.familyId!)
    if (!fw?.w.venue || !fw.hereOpen) return NextResponse.json({ error: 'There’s no session open to say you’re here.' }, { status: 400, ...noStore })
    const { error } = await sayWereHere(g.db, fw.w.venue.id, ids)
    if (error) return failed(new Error(error.message), 'That didn’t send.', 400)
    return NextResponse.json({ ok: true }, noStore)
  } catch (e) { return failed(e, 'That didn’t send.') }
}
