import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { bodyOf } from '@/lib/app/impact-context'
import { isUuid } from '@/lib/impact/app-access'
import { markAttendance } from '@/lib/impact/member-actions'

export const runtime = 'nodejs'

// Coach → one tap on a school register (markAttendance, as the web register). The
// database decides whether this coach may mark this session.
//   POST { sessionId, childId, present } → { ok: true }
export async function POST(req: NextRequest) {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  const g = c.ctx
  const b = await bodyOf(req)
  if (!isUuid(b.sessionId) || !isUuid(b.childId) || typeof b.present !== 'boolean') return NextResponse.json({ error: 'Choose a session and a child.' }, { status: 400, ...noStore })
  try {
    await markAttendance(g.db, g.hqId, b.sessionId, b.childId, b.present)
    return NextResponse.json({ ok: true }, noStore)
  } catch (e) { return failed(e, 'That register change didn’t save.') }
}
