import { NextRequest, NextResponse } from 'next/server'
import { serviceDb } from '@/lib/impact/invite-send'
import { siteAccess } from '@/lib/impact/site-server'

export const runtime = 'nodejs'

// GET ?site=<id>&page=<id>: every version of a page, newest first (saved, published,
// restored), with who and when. Read as the person (RLS), limited to this site.

export async function GET(req: NextRequest) {
  const a = await siteAccess(req.nextUrl.searchParams.get('site'))
  if (a instanceof NextResponse) return a
  const page = req.nextUrl.searchParams.get('page')
  if (!page || !/^[0-9a-f-]{36}$/i.test(page)) return NextResponse.json({ error: 'Choose a page.' }, { status: 400 })
  const { data, error } = await a.db.from('impact_site_versions').select('id, kind, title, path, blocks, seo_title, seo_description, restored_from, created_by, created_at')
    .eq('site_id', a.site.id).eq('hq_id', a.site.hq_id).eq('page_id', page).order('created_at', { ascending: false }).limit(100)
  if (error) return NextResponse.json({ error: 'The history couldn’t be loaded.' }, { status: 503 })
  const service = serviceDb()
  const who = new Map<string, string>()
  for (const id of new Set((data ?? []).map(v => v.created_by).filter(Boolean) as string[])) {
    const { data: u } = await service.auth.admin.getUserById(id)
    who.set(id, u?.user?.email ?? 'Lumio')
  }
  return NextResponse.json({ versions: (data ?? []).map(v => ({ ...v, by: v.created_by ? who.get(v.created_by as string) ?? 'Lumio' : 'Lumio', created_by: undefined })) })
}
