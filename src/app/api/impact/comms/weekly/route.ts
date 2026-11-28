import { NextRequest, NextResponse } from 'next/server'
import { impactHq } from '@/lib/impact/import-auth'
import { serviceDb } from '@/lib/impact/invite-send'
import { loadWeeklyData, sendMoment } from '@/lib/impact/weekly-server'
import { cleanWeekly, weeklyDataToJson } from '@/lib/impact/weekly'
import { sendingAllowed } from '@/lib/impact/comms-server'

export const runtime = 'nodejs'

// POST /api/impact/comms/weekly { content, sendAt? }: what the weekly newsletter builder previews
// with: this org's venues, no-session dates, partners, reviews (with permission), its
// settings, and signed preview links for the images the content uses, as of when it will
// go out (sendAt, if it's scheduled; else now). Also whether this org may send to families.
// HQ or admin only.

export async function POST(req: NextRequest) {
  const who = await impactHq('build newsletters')
  if (who instanceof NextResponse) return who
  const raw = (await req.json().catch(() => ({}))) as { content?: unknown; sendAt?: unknown }
  const service = serviceDb()
  const { data: org } = await service.from('impact_orgs').select('hq_id, slug, settings').eq('hq_id', who.hqId).maybeSingle()
  if (!org) return NextResponse.json({ error: 'This login isn’t linked to an organisation yet.' }, { status: 403 })
  try {
    const data = await loadWeeklyData(service, org, sendMoment(raw.sendAt), 'preview', cleanWeekly(raw.content))
    return NextResponse.json({ data: weeklyDataToJson(data), sending: sendingAllowed(org.slug) })
  } catch (e) {
    console.error('[impact/comms/weekly] load failed', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Your sessions couldn’t be loaded just now.' }, { status: 503 })
  }
}
