import { NextResponse } from 'next/server'
import { userDb, noStore } from '@/lib/app/impact-context'
import { appOrgs, type AppOrgRow } from '@/lib/impact/app-access'
import type { MemberRow } from '@/lib/impact/members'
import { iconVersion } from '@/lib/impact/icon'

export const runtime = 'nodejs'

// The Lumio Impact app, after sign-in: every org this login opens, the sides it has at
// each (hq, coach, parent), roles that only open a web page (school, website editor),
// and each org's name, logo and modules. Lumio admin logins are not listed: admin stays
// on the website.
//   GET → { user: { id, email }, orgs: AppOrg[] }
export async function GET() {
  const db = await userDb()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in again.' }, { status: 401, ...noStore })
  // RLS: impact_orgs shows a login only the orgs it belongs to (any role); impact_members its own rows.
  const [orgs, members] = await Promise.all([
    db.from('impact_orgs').select('hq_id, slug, settings'),
    db.from('impact_members').select('*').eq('user_id', user.id),
  ])
  if (orgs.error || members.error) return NextResponse.json({ error: 'Your organisations couldn’t be loaded. Please try again.' }, { status: 503, ...noStore })
  const list = appOrgs(user.id, (orgs.data ?? []) as AppOrgRow[], (members.data ?? []) as MemberRow[], iconVersion)
  return NextResponse.json({ user: { id: user.id, email: user.email ?? null }, orgs: list }, noStore)
}
