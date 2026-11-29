import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export const runtime = 'nodejs'

// GET ?org=<slug>: may the signed-in person use the Website editor for this org? Its HQ,
// an admin of it, or a website editor of it, while its website module is on.
//   401  signed out (the page shows the generic sign-in, nothing about the org)
//   404  anyone else, and orgs that don't exist: the same answer, so nobody can tell
//        which orgs exist (with the signed-in address, for "signed in as …")
//   200  { org: { slug, hqId }, site: the org's own first site's slug, or null }

export async function GET(req: NextRequest) {
  const c = await cookies()
  const db = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => c.getAll(), setAll: () => {} } })
  const { data: { user } } = await db.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in.' }, { status: 401 })
  const slug = req.nextUrl.searchParams.get('org') ?? ''
  const nope = NextResponse.json({ error: 'Not found.', email: user.email ?? null }, { status: 404 })
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 60) return nope
  const [{ data: org }, { data: hqs }] = await Promise.all([
    db.from('impact_orgs').select('hq_id').eq('slug', slug).maybeSingle(),
    db.rpc('impact_site_hqs'),
  ])
  const hq = (org?.hq_id as string | null | undefined) ?? null
  if (!hq || !((hqs ?? []) as string[]).includes(hq)) return nope
  const { data: sites } = await db.from('impact_sites').select('slug').eq('hq_id', hq).order('name').limit(1)
  return NextResponse.json({ org: { slug, hqId: hq }, site: (sites?.[0]?.slug as string | undefined) ?? null })
}
