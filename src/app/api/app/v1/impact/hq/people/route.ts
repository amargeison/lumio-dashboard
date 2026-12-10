import { NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { hqPeopleView } from '@/lib/impact/app-views'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// HQ → People: families (with their children's names) and coaches, with contact details,
// to look someone up. Erased families are never listed. The app searches the list.
//   GET → { families, coaches }
export async function GET() {
  const c = await impactContext('hq')
  if (!c.ok) return c.res
  const g = c.ctx
  try { return NextResponse.json(await hqPeopleView(g.db, g, ukToday()), noStore) }
  catch (e) { return failed(e, 'People couldn’t be loaded.') }
}
