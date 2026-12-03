// Who belongs to an org, in the terms the portal and the Members list use. No
// database here, so the rules run the same in the browser and the tests.

/** 'hq' (245): an office user with full HQ rights for one org, invited by HQ. */
export type MemberRole = 'coach' | 'parent' | 'school' | 'admin' | 'website' | 'hq'

export interface MemberRow {
  id: string; user_id: string; hq_id: string; role: MemberRole
  staff_id: string | null; family_id: string | null; school_id: string | null
  invited_email: string | null; invited_at: string | null; accepted_at: string | null; revoked_at: string | null
}
export interface InviteRow {
  id: string; hq_id: string; role: MemberRole
  staff_id: string | null; family_id: string | null; school_id: string | null
  email: string; expires_at: string; accepted_at: string | null; revoked_at: string | null; created_at: string
}

export const isActive = (m: Pick<MemberRow, 'accepted_at' | 'revoked_at'>) => !!m.accepted_at && !m.revoked_at

/** What a membership gives someone at one org's address. Admin comes first, then coach, if they hold two roles. */
export type PortalAccess = { kind: 'member'; member: MemberRow; otherRole: MemberRole | null } | { kind: 'private' }
const ORDER: MemberRole[] = ['admin', 'hq', 'coach', 'parent', 'school', 'website']
export function portalAccess(memberships: MemberRow[], orgHq: string | null, wanted?: string | null): PortalAccess {
  const here = memberships.filter(m => m.hq_id === orgHq && isActive(m)).sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role))
  // ?view= only chooses between roles this person holds.
  const member = here.find(m => m.role === wanted) ?? here[0]
  if (member) return { kind: 'member', member, otherRole: here.find(m => m.role !== member.role)?.role ?? null }
  return { kind: 'private' }
}

export type MemberStatus = 'active' | 'invited' | 'expired' | 'revoked'
export interface MemberLine {
  key: string; role: MemberRole; email: string; status: MemberStatus
  memberId: string | null; inviteId: string | null
  staffId: string | null; familyId: string | null; schoolId: string | null
}

// An admin has no person record behind it, so the login itself tells two apart. Office
// users and website editors have none either, and their invites no login yet: the
// address tells them apart (before, every office-user invite fell into one line).
const byAddress = (role: MemberRole) => role === 'hq' || role === 'website'
const targetKey = (r: { role: MemberRole; staff_id: string | null; family_id: string | null; school_id: string | null; user_id?: string; email?: string | null; invited_email?: string | null }) => {
  const address = (r.email ?? r.invited_email ?? '').trim().toLowerCase()
  if (byAddress(r.role) && address) return `${r.role}:@${address}`
  return `${r.role}:${r.staff_id ?? r.family_id ?? r.school_id ?? r.user_id}`
}

/** "Resend invite" is for an invite still waiting or run out. A revoked one stays revoked:
 *  inviting them again is a fresh invite, from the invite form or their card. */
export const canResend = (l: Pick<MemberLine, 'inviteId' | 'status'>) => !!l.inviteId && (l.status === 'invited' || l.status === 'expired')

/** A resend within this long of the last invite to the same person is refused, so a few
 *  impatient clicks can't send a burst of emails (8 in 40 seconds on 3 Dec 2026). */
export const RESEND_GAP_MS = 2 * 60_000
export function resendWaitSeconds(lastCreatedAt: string | null | undefined, now = new Date()): number {
  const t = lastCreatedAt ? new Date(lastCreatedAt).getTime() : NaN
  if (!Number.isFinite(t)) return 0
  return Math.max(0, Math.ceil((t + RESEND_GAP_MS - now.getTime()) / 1000))
}

/** One line per person: a membership wins over the invites behind it, and only the latest invite counts. */
export function memberLines(members: MemberRow[], invites: InviteRow[], now = new Date()): MemberLine[] {
  const lines = new Map<string, MemberLine>()
  for (const m of members) {
    lines.set(targetKey(m), {
      key: targetKey(m), role: m.role, email: m.invited_email ?? '', status: m.revoked_at ? 'revoked' : m.accepted_at ? 'active' : 'invited',
      memberId: m.id, inviteId: null, staffId: m.staff_id, familyId: m.family_id, schoolId: m.school_id,
    })
  }
  const latestFirst = [...invites].sort((a, b) => b.created_at.localeCompare(a.created_at))
  const seen = new Set<string>()
  for (const i of latestFirst) {
    const key = targetKey(i)
    if (seen.has(key)) continue
    seen.add(key)
    const live = !i.accepted_at && !i.revoked_at
    const had = lines.get(key)
    // A new invite after a revoke shows as pending; an old invite never hides a member.
    if (had && !(had.status === 'revoked' && live)) continue
    if (!had && i.accepted_at) continue
    lines.set(key, {
      key, role: i.role, email: i.email, status: i.revoked_at ? 'revoked' : new Date(i.expires_at) < now ? 'expired' : 'invited',
      memberId: had?.memberId ?? null, inviteId: i.id, staffId: i.staff_id, familyId: i.family_id, schoolId: i.school_id,
    })
  }
  return [...lines.values()]
}

/** Families the bulk invite would reach: an email on file, not unsubscribed, no login and no invite waiting. */
export function familiesToInvite<F extends { id: string; email: string | null; unsubscribed: boolean }>(families: F[], lines: MemberLine[]): F[] {
  const taken = new Set(lines.filter(l => l.status === 'active' || l.status === 'invited').map(l => l.familyId))
  return families.filter(f => (f.email ?? '').trim() && !f.unsubscribed && !taken.has(f.id))
}

/** How many families have an app message waiting and no accepted parent login. */
export function familiesMessagedNoLogin(
  messaged: string[] | undefined,
  members: { role: string; family_id: string | null; accepted_at: string | null; revoked_at: string | null }[] | undefined,
): number {
  const withLogin = new Set((members ?? []).filter(m => m.role === 'parent' && m.accepted_at && !m.revoked_at).map(m => m.family_id))
  return new Set((messaged ?? []).filter(id => !withLogin.has(id))).size
}

/** Parent activation for a school: families with a child there who have an accepted parent login. */
export function activationPct(
  children: { family_id: string | null; school_id: string | null; programme_id?: string | null }[],
  members: { role: string; family_id: string | null; accepted_at: string | null; revoked_at: string | null }[] | undefined,
  schoolId: string,
  programmes: { id: string; school_id: string | null }[] = [],
): number | null {
  // A child's school is its own, or failing that its programme's.
  const schoolOfProgramme = new Map(programmes.map(p => [p.id, p.school_id]))
  const schoolOf = (c: { school_id: string | null; programme_id?: string | null }) => c.school_id ?? schoolOfProgramme.get(c.programme_id ?? '') ?? null
  const families = new Set(children.filter(c => schoolOf(c) === schoolId && c.family_id).map(c => c.family_id))
  if (!families.size) return null
  const active = new Set((members ?? []).filter(m => m.role === 'parent' && isActive(m)).map(m => m.family_id))
  return Math.round(100 * [...families].filter(f => active.has(f)).length / families.size)
}
