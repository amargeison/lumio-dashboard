import { NextRequest, NextResponse } from 'next/server'
import { impactHq } from '@/lib/impact/import-auth'
import { sendInvite, serviceDb } from '@/lib/impact/invite-send'
import { logSettingsEvent } from '@/lib/impact/settings-log'
import { resendWaitSeconds } from '@/lib/impact/members'

export const dynamic = 'force-dynamic'

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)

// Settings → People. Members and invites are closed to browser writes, so the HQ's
// Revoke and Resend invite come through here, always limited to its own org.
// The org's own HQ login (the owner): only its address, for Settings → People.
export async function GET() {
  const auth = await impactHq('see who has access')
  if (auth instanceof NextResponse) return auth
  const admin = serviceDb()
  const { data } = await admin.auth.admin.getUserById(auth.hqId)
  return NextResponse.json({ owner: data?.user ? { email: data.user.email ?? null, since: data.user.created_at ?? null } : null })
}

export async function POST(req: NextRequest) {
  const auth = await impactHq('manage logins')
  if (auth instanceof NextResponse) return auth
  const { user, db, hqId } = auth
  const { data: org } = await db.from('impact_orgs').select('slug, settings').eq('hq_id', hqId).maybeSingle()
  if (!org) return NextResponse.json({ error: 'This login isn’t linked to an organisation yet.' }, { status: 403 })
  const admin = serviceDb()
  const { action, memberId, inviteId } = (await req.json().catch(() => ({}))) as { action?: unknown; memberId?: unknown; inviteId?: unknown }
  const now = new Date().toISOString()

  if (action === 'revoke') {
    if (!isUuid(memberId) && !isUuid(inviteId)) return NextResponse.json({ error: 'Choose who to revoke first.' }, { status: 400 })
    // Admin access is Lumio's to give and take away, so it isn't found here.
    if (isUuid(memberId)) {
      const { data, error } = await admin.from('impact_members').update({ revoked_at: now }).eq('id', memberId).eq('hq_id', hqId).neq('role', 'admin').select('id')
      if (error || !data?.length) return NextResponse.json({ error: 'That login could not be found.' }, { status: 404 })
    }
    if (isUuid(inviteId)) {
      const { data, error } = await admin.from('impact_invites').update({ revoked_at: now }).eq('id', inviteId).eq('hq_id', hqId).is('accepted_at', null).select('id')
      if (error || (!data?.length && !isUuid(memberId))) return NextResponse.json({ error: 'That invite could not be found.' }, { status: 404 })
    }
    await logSettingsEvent(admin, hqId, user.id, 'people', { action: 'revoke', ...(isUuid(memberId) ? { member: memberId } : {}), ...(isUuid(inviteId) ? { invite: inviteId } : {}) })
    return NextResponse.json({ ok: true })
  }

  if (action === 'resend') {
    if (!isUuid(inviteId)) return NextResponse.json({ error: 'Choose an invite first.' }, { status: 400 })
    const { data: i } = await admin.from('impact_invites').select('role, staff_id, family_id, email, accepted_at, revoked_at').eq('id', inviteId).eq('hq_id', hqId).maybeSingle()
    if (!i || i.accepted_at || !['parent', 'coach', 'hq', 'website'].includes(i.role)) return NextResponse.json({ error: 'That invite could not be found.' }, { status: 404 })
    // A revoked invite stays revoked (the list doesn't offer Resend on it either): inviting
    // them again is a fresh invite.
    if (i.revoked_at) return NextResponse.json({ error: 'That invite was revoked. To give them access again, send a new invite.' }, { status: 409 })
    // The latest invite to the same person: too recent, and this is a double click.
    let latest = admin.from('impact_invites').select('created_at').eq('hq_id', hqId).eq('role', i.role).order('created_at', { ascending: false }).limit(1)
    latest = i.role === 'parent' ? latest.eq('family_id', i.family_id) : i.role === 'coach' ? latest.eq('staff_id', i.staff_id) : latest.ilike('email', String(i.email).trim())
    const wait = resendWaitSeconds((await latest).data?.[0]?.created_at)
    if (wait > 0) return NextResponse.json({ error: `An invite was sent to ${i.email} moments ago. Wait ${wait <= 60 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minutes`} before sending another.` }, { status: 429 })
    const name = String((org.settings as { org?: string } | null)?.org ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80) || 'Lumio Impact'
    // A fresh 7-day link with today's wording, logo and help links; the old link stops working.
    const r = await sendInvite(admin, { hqId, userId: user.id, slug: org.slug as string, name }, { role: i.role, staffId: i.staff_id ?? undefined, familyId: i.family_id ?? undefined, email: i.email as string })
    if (r.ok) await logSettingsEvent(admin, hqId, user.id, 'people', { action: 'resend invite', role: i.role, replaced: inviteId })
    return r.ok ? NextResponse.json({ ok: true, email: i.email, ...(r.link ? { link: r.link } : {}) }) : NextResponse.json({ error: r.error }, { status: r.status })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
