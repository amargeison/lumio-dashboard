import { NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { coachWeekendView } from '@/lib/impact/app-views'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// Coach → Weekend: the venues they run, with the register dates (today, the last 7 days, next).
//   GET → { today, venues }
export async function GET() {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  const g = c.ctx
  try { return NextResponse.json(await coachWeekendView(g.db, g, ukToday()), noStore) }
  catch (e) { return failed(e, 'Your venues couldn’t be loaded.') }
}
