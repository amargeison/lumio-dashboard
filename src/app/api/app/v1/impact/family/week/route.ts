import { NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { familyWeekView } from '@/lib/impact/app-views'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// Family → This Week: the children and this week's (or the next) session, with its booklet week.
//   GET → { guardian, children, week }
export async function GET() {
  const c = await impactContext('parent')
  if (!c.ok) return c.res
  const g = c.ctx
  try {
    const v = await familyWeekView(g.db, g, ukToday())
    return v ? NextResponse.json(v, noStore) : NextResponse.json({ error: 'Your family couldn’t be found.' }, { status: 404, ...noStore })
  } catch (e) { return failed(e, 'Your week couldn’t be loaded.') }
}
