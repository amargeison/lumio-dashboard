import { NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { hqOverviewView } from '@/lib/impact/app-views'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// HQ → Registers outstanding: sessions in the last 14 days with no marks at all.
//   GET → { registers: [{ id, school, date, dateLabel, coach }] }
export async function GET() {
  const c = await impactContext('hq')
  if (!c.ok) return c.res
  const g = c.ctx
  try { return NextResponse.json({ registers: (await hqOverviewView(g.db, g, ukToday())).registers }, noStore) }
  catch (e) { return failed(e, 'The registers couldn’t be loaded.') }
}
