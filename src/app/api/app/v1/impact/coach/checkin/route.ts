import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed, bodyOf } from '@/lib/app/impact-context'
import { cleanCheckinCode, isUuid } from '@/lib/impact/app-access'
import { checkIn, weekendDay } from '@/lib/impact/community-actions'
import { moduleOn } from '@/lib/impact/org'
import { ukToday } from '@/lib/impact/session-time'

export const runtime = 'nodejs'

// Coach → Weekend → QR check-in at one of their venues: the family's QR (scanned on the
// phone, never sent anywhere) or the code under it. Every child in the family is checked
// in to today's session (impact_family_checkin: a coach only at venues they run).
//   GET ?venue=<id> → today's numbers { checked_in_children, checked_in_families, expected_families, expected_children, not_coming_families }
//   POST { venueId, code } → { family, children, already, session_id, day }

export async function GET(req: NextRequest) {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  if (!moduleOn(c.ctx.settings, 'qr_checkin')) return NextResponse.json({ error: 'QR check-in is switched off for this organisation.' }, { status: 403, ...noStore })
  const venue = req.nextUrl.searchParams.get('venue')
  if (!isUuid(venue)) return NextResponse.json({ error: 'Choose a venue.' }, { status: 400, ...noStore })
  return NextResponse.json({ day: await weekendDay(c.ctx.db, c.ctx.hqId, venue, ukToday()) }, noStore)
}

export async function POST(req: NextRequest) {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  const g = c.ctx
  if (!moduleOn(g.settings, 'qr_checkin')) return NextResponse.json({ error: 'QR check-in is switched off for this organisation.' }, { status: 403, ...noStore })
  const b = await bodyOf(req)
  const code = cleanCheckinCode(b.code)
  if (!isUuid(b.venueId) || !code) return NextResponse.json({ error: 'Scan a family’s QR or type the code under it.' }, { status: 400, ...noStore })
  const r = await checkIn(g.db, g.hqId, b.venueId, code)
  if (!r.ok) return failed(new Error(r.error), 'That check-in didn’t work.', 400)
  return NextResponse.json({ ...r.value, day: await weekendDay(g.db, g.hqId, b.venueId, ukToday()) }, noStore)
}
