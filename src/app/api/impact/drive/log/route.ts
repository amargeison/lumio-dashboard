import { NextRequest, NextResponse } from 'next/server'
import { impactHq } from '@/lib/impact/import-auth'
import { siteAccess } from '@/lib/impact/site-server'
import { serviceDb } from '@/lib/impact/invite-send'
import { logSettingsEvent } from '@/lib/impact/settings-log'
import { driveLogEntry } from '@/lib/impact/drive-pick'
import { rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

// One line in Change history (Data) for each file taken from Google Drive: who, which
// upload, the file name and when. Never the file's content, and never the Google token
// (which stays in the browser). The photo library is open to website editors too, so it
// is checked against the site; everything else is the org's HQ.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { target?: unknown; file?: unknown; site?: unknown }
  const entry = driveLogEntry(body.target, body.file)
  if (!entry) return NextResponse.json({ error: 'Nothing to log.' }, { status: 400 })
  let hqId: string, userId: string
  if (entry.target === 'photo') {
    const a = await siteAccess(body.site, 'add photos')
    if (a instanceof NextResponse) return a
    hqId = a.site.hq_id; userId = a.user.id
  } else {
    const a = await impactHq('import from Google Drive')
    if (a instanceof NextResponse) return a
    hqId = a.hqId; userId = a.user.id
  }
  if (!rateLimit(`impact-drive-log:${userId}`, 120, 60 * 60_000).ok) return NextResponse.json({ error: 'Too many files from Drive this hour.' }, { status: 429 })
  await logSettingsEvent(serviceDb(), hqId, userId, 'data', { action: 'google drive import', target: entry.target, file: entry.file })
  return NextResponse.json({ ok: true })
}
