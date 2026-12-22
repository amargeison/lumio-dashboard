import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { isUuid } from '@/lib/impact/app-access'
import { registerChildDetails } from '@/lib/impact/weekend-actions'

export const runtime = 'nodejs'

// Coach → Weekend → a child's medical notes, photo flag and emergency contact, opened from
// the register. The database logs every opening with who and when (impact_register_child).
//   GET ?session=<id>&child=<id> → { id, medical_notes, send, photo_consent, emergency_contact }
export async function GET(req: NextRequest) {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  const session = req.nextUrl.searchParams.get('session'), child = req.nextUrl.searchParams.get('child')
  if (!isUuid(session) || !isUuid(child)) return NextResponse.json({ error: 'Choose a child.' }, { status: 400, ...noStore })
  const { data, error } = await registerChildDetails(c.ctx.db, session, child)
  if (error) return failed(new Error(error.message), 'Their details couldn’t be opened.', 400)
  return NextResponse.json(data, noStore)
}
