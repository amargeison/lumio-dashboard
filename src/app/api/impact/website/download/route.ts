import { NextRequest, NextResponse } from 'next/server'
import { siteAccess } from '@/lib/impact/site-server'
import { currentRelease, releaseFiles, sitesRoot, zip } from '@/lib/impact/site-files'

export const runtime = 'nodejs'
export const maxDuration = 60

// GET ?site=<id>: "Download site": a ZIP of the files that are live now (the release
// "current" points at). Plain HTML, CSS, images, sitemap and robots.txt: the site can be
// hosted anywhere from it.

export async function GET(req: NextRequest) {
  const a = await siteAccess(req.nextUrl.searchParams.get('site'), 'download this website')
  if (a instanceof NextResponse) return a
  const root = sitesRoot()
  if (!root) return NextResponse.json({ error: 'Publishing isn’t set up on this server yet.' }, { status: 503 })
  const release = await currentRelease(root, a.site.slug)
  if (!release) return NextResponse.json({ error: 'This website hasn’t been published yet.' }, { status: 404 })
  const body = zip(await releaseFiles(root, a.site.slug, release))
  return new NextResponse(new Uint8Array(body), { headers: {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${a.site.slug}-${release.slice(0, 15)}.zip"`,
    'Cache-Control': 'no-store',
  } })
}
