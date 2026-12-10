import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { bodyOf } from '@/lib/app/impact-context'
import { isUuid } from '@/lib/impact/app-access'
import { weekendWalkIn } from '@/lib/impact/weekend-actions'

export const runtime = 'nodejs'

// Coach → Weekend → a family not on the list (impact_weekend_walk_in, as the web). Saving
// records consent given in person today. An email already on file never changes that
// family here: HQ checks any new children.
//   POST { sessionId, guardian, email, children: string[] } → { matched, children?, pending?, children_added? }
export async function POST(req: NextRequest) {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  const g = c.ctx
  const b = await bodyOf(req)
  const guardian = typeof b.guardian === 'string' ? b.guardian.trim() : ''
  const email = typeof b.email === 'string' ? b.email.trim() : ''
  const kids = Array.isArray(b.children) ? b.children.filter((k): k is string => typeof k === 'string' && k.trim().length > 0 && k.length <= 120) : []
  if (!isUuid(b.sessionId) || !guardian || guardian.length > 120 || email.length > 320 || !kids.length || kids.length > 8) return NextResponse.json({ error: 'Add the parent’s name and at least one child.' }, { status: 400, ...noStore })
  const { data, error } = await weekendWalkIn(g.db, b.sessionId, guardian, email, kids)
  if (error) return failed(new Error(error.message), 'That didn’t save.', 400)
  return NextResponse.json(data, noStore)
}
