import { NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { hqOverviewView } from '@/lib/impact/app-views'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// HQ → Overview: the tiles the web Overview shows, and the outstanding registers.
//   GET → { tiles, registers, loadError }
export async function GET() {
  const c = await impactContext('hq')
  if (!c.ok) return c.res
  const g = c.ctx
  try { return NextResponse.json(await hqOverviewView(g.db, g, ukToday()), noStore) }
  catch (e) { return failed(e, 'Your overview couldn’t be loaded.') }
}
