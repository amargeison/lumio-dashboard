import { NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { coachTodayView } from '@/lib/impact/app-views'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// Coach → Today: their school cohorts, each with the session to register and its roster
// (today's first), and their own certificates.
//   GET → { today, cohorts, certificates }
export async function GET() {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  const g = c.ctx
  try { return NextResponse.json(await coachTodayView(g.db, g, ukToday()), noStore) }
  catch (e) { return failed(e, 'Your sessions couldn’t be loaded.') }
}
