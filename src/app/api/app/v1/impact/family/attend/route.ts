import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { bodyOf } from '@/lib/app/impact-context'
import { isIsoDate } from '@/lib/impact/app-access'
import { loadParentWeekend, setParentIntent } from '@/lib/impact/weekend-actions'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// Family → "We're coming" / "Not this week" for one of the next session dates.
//   POST { date: 'YYYY-MM-DD', coming: boolean } → { ok: true }
export async function POST(req: NextRequest) {
  const c = await impactContext('parent')
  if (!c.ok) return c.res
  const g = c.ctx
  const b = await bodyOf(req)
  if (!isIsoDate(b.date) || typeof b.coming !== 'boolean') return NextResponse.json({ error: 'Choose a date and an answer.' }, { status: 400, ...noStore })
  try {
    const fw = await loadParentWeekend(g.db, ukToday(), g.familyId!)
    if (!fw?.upcoming.includes(b.date)) return NextResponse.json({ error: 'That isn’t one of your next session dates.' }, { status: 400, ...noStore })
    const { error } = await setParentIntent(g.db, g.familyId!, b.date, b.coming)
    if (error) return failed(new Error(error.message), 'Your answer couldn’t be saved.', 400)
    return NextResponse.json({ ok: true }, noStore)
  } catch (e) { return failed(e, 'Your answer couldn’t be saved.') }
}
