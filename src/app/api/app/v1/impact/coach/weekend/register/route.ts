import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed, bodyOf } from '@/lib/app/impact-context'
import { isIsoDate, isUuid } from '@/lib/impact/app-access'
import { loadVenuePlace, loadWeekendRegister, weekendMark } from '@/lib/impact/weekend-actions'
import { venuePlace } from '@/lib/impact/venue-place'

export const runtime = 'nodejs'

// Coach → Weekend → one venue's register for one date (impact_weekend_register, as the web).
//   GET ?venue=<id>&date=YYYY-MM-DD → { register, place }
//   POST { sessionId, childId, present } → { ok: true }   one tap, logged with who and when

export async function GET(req: NextRequest) {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  const venue = req.nextUrl.searchParams.get('venue'), date = req.nextUrl.searchParams.get('date')
  if (!isUuid(venue) || !isIsoDate(date)) return NextResponse.json({ error: 'Choose a venue and a date.' }, { status: 400, ...noStore })
  try {
    const [{ data, error }, place] = await Promise.all([loadWeekendRegister(c.ctx.db, venue, date), loadVenuePlace(c.ctx.db, venue)])
    if (error) return failed(new Error(error.message), 'The register couldn’t be loaded.', 400)
    return NextResponse.json({ register: data, place: venuePlace(place) }, noStore)
  } catch (e) { return failed(e, 'The register couldn’t be loaded.') }
}

export async function POST(req: NextRequest) {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  const b = await bodyOf(req)
  if (!isUuid(b.sessionId) || !isUuid(b.childId) || typeof b.present !== 'boolean') return NextResponse.json({ error: 'Choose a child.' }, { status: 400, ...noStore })
  const { error } = await weekendMark(c.ctx.db, b.sessionId, b.childId, b.present)
  if (error) return failed(new Error(error.message), 'That didn’t save.', 400)
  return NextResponse.json({ ok: true }, noStore)
}
