import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed, bodyOf } from '@/lib/app/impact-context'
import { familyDetailsView, readParentDetails } from '@/lib/impact/app-views'
import { loadParentHome, saveParentDetails } from '@/lib/impact/member-actions'
import { privacyUrlOf } from '@/lib/impact/org'

export const runtime = 'nodejs'

// Family → Family: contact details, consents and the consent record. Saved through the
// same database function as the web's Family tab, which only lets a family change its own.
//   GET → details      POST { email, phone, emergencyContact, consentData, consentPhoto, optInEmail, optInSms, optInApp } → details

export async function GET() {
  const c = await impactContext('parent')
  if (!c.ok) return c.res
  try {
    const v = await familyDetailsView(c.ctx.db, c.ctx)
    return v ? NextResponse.json(v, noStore) : NextResponse.json({ error: 'Your family couldn’t be found.' }, { status: 404, ...noStore })
  } catch (e) { return failed(e, 'Your details couldn’t be loaded.') }
}

export async function POST(req: NextRequest) {
  const c = await impactContext('parent')
  if (!c.ok) return c.res
  const g = c.ctx
  try {
    const home = await loadParentHome(g.db, g.familyId!)
    if (!home) return NextResponse.json({ error: 'Your family couldn’t be found.' }, { status: 404, ...noStore })
    const d = readParentDetails(await bodyOf(req), home, privacyUrlOf(g.settings))
    if (!d) return NextResponse.json({ error: 'Check your details and try again.' }, { status: 400, ...noStore })
    await saveParentDetails(g.db, g.familyId!, d)
    return NextResponse.json(await familyDetailsView(g.db, g), noStore)
  } catch (e) { return failed(e, 'Your details could not be saved.') }
}
