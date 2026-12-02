import { NextResponse } from 'next/server'
import { impactHq } from '@/lib/impact/import-auth'
import { serviceDb } from '@/lib/impact/invite-send'
import { loadHelpLinks } from '@/lib/impact/email-brand-server'
import type { ImpactOrgSettings } from '@/lib/impact/org'

export const runtime = 'nodejs'

// Settings → Help: the getting started guide and FAQ links (Lumio's, or the org's own).
export async function GET() {
  const who = await impactHq('see the help links')
  if (who instanceof NextResponse) return who
  const db = serviceDb()
  const { data: org } = await db.from('impact_orgs').select('settings').eq('hq_id', who.hqId).maybeSingle()
  return NextResponse.json(await loadHelpLinks(db, (org?.settings ?? null) as ImpactOrgSettings | null))
}
