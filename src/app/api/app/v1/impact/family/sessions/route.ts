import { NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { familySessionsView } from '@/lib/impact/app-views'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// Family → Sessions: the weekend venue, its next dates with the family's answers, the
// check-in code for the QR (when QR check-in is on), or the venues to pick from.
//   GET → { venue, waitlisted, upcoming, hereOpen, tapped, checkinCode, pickVenue }
export async function GET() {
  const c = await impactContext('parent')
  if (!c.ok) return c.res
  const g = c.ctx
  try { return NextResponse.json(await familySessionsView(g.db, g, ukToday()), noStore) }
  catch (e) { return failed(e, 'Your sessions couldn’t be loaded.') }
}
