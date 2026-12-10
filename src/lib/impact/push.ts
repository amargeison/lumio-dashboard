// Push notifications to the Lumio Impact app (server only). Like lib/app/push.ts, a push
// goes WITH something already sent (the message, the reminder email) and never instead
// of it: best effort, never throws, nothing at all until the APNs key is set.
//
// Three events only (Arron, 10 Dec 2026), never newsletters or marketing:
//   · a new message to that person: HQ → a family (a direct message, not a campaign);
//     a family → HQ (a reply from the app);
//   · a session reminder, the day before (with the session_reminder automation's email);
//   · a session cancelled or changed (a service message with that reason).
// A family only gets one if they ticked "app" (opt_in_app) and haven't unsubscribed. It
// reaches the family's parent logins at that org, in the Impact app only.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { pushToUsers, type PushMessage } from '@/lib/app/push'

export type FamilyPushKind = 'message' | 'cancelled' | 'changed' | 'reminder'

const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }

/** What a family's phone shows. `url` is the org's portal: the app opens its own screen for it. */
export function familyPush(kind: FamilyPushKind, org: string, slug: string, text: string): PushMessage {
  const url = `/impact/${slug}`
  if (kind === 'cancelled') return { title: `${org}: session cancelled`, body: clip(text, 170), url: `${url}#sessions`, thread: `impact:${slug}` }
  if (kind === 'changed') return { title: `${org}: session change`, body: clip(text, 170), url: `${url}#sessions`, thread: `impact:${slug}` }
  if (kind === 'reminder') return { title: org, body: clip(text, 170), url: `${url}#sessions`, thread: `impact:${slug}` }
  return { title: org, body: clip(text, 170), url: `${url}#messages`, thread: `impact:${slug}` }
}

/**
 * Which push a direct message from HQ is. A service message about a cancellation or a
 * change says so; any other service message is a message. A marketing message only when
 * it goes to one family (a reply in a conversation), never to a group: that is a mail-out.
 */
export function messagePushKind(purpose: 'service' | 'marketing', reason: string | null, families: number): FamilyPushKind | null {
  if (purpose === 'service') return reason === 'cancellation' ? 'cancelled' : reason === 'venue_time_change' ? 'changed' : 'message'
  return families === 1 ? 'message' : null
}

type FamilyRow = { id: string; opt_in_app: boolean | null; unsubscribed_at: string | null; erased_at?: string | null }
type MemberRow = { user_id: string; family_id: string | null; role: string; accepted_at: string | null; revoked_at: string | null }

/** The families that said yes to app notifications, and are still subscribed. */
export const familiesWantingPush = (families: FamilyRow[]) =>
  families.filter(f => f.opt_in_app === true && !f.unsubscribed_at && !f.erased_at).map(f => f.id)

/** The parent logins of these families (accepted, not revoked). */
export const parentUsers = (members: MemberRow[], familyIds: string[]) => {
  const want = new Set(familyIds)
  return [...new Set(members.filter(m => m.role === 'parent' && m.family_id && want.has(m.family_id) && m.accepted_at && !m.revoked_at).map(m => m.user_id))]
}

/** HQ's logins: the org's own, and its office users (not Lumio admins). */
export const hqUsers = (hqId: string, members: MemberRow[]) =>
  [...new Set([hqId, ...members.filter(m => m.role === 'hq' && m.accepted_at && !m.revoked_at).map(m => m.user_id)])]

/** The service-role client the pushes read devices and logins with (server only). */
export const pushDb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })

function quietly<T>(p: Promise<T>, fallback: T): Promise<T> { return p.catch(e => { console.warn('[impact/push]', e instanceof Error ? e.message : e); return fallback }) }

/** Push to families of one org. `service` is the service-role client (devices and members are read across logins). */
export function pushToFamilies(service: SupabaseClient, hqId: string, familyIds: string[], m: PushMessage): Promise<number> {
  const ids = [...new Set(familyIds.filter(Boolean))].slice(0, 300)
  if (!ids.length) return Promise.resolve(0)
  return quietly((async () => {
    const { data: fams } = await service.from('tp_families').select('id, opt_in_app, unsubscribed_at, erased_at').eq('hq_id', hqId).in('id', ids)
    const wanting = familiesWantingPush((fams ?? []) as FamilyRow[])
    if (!wanting.length) return 0
    const { data: members } = await service.from('impact_members').select('user_id, family_id, role, accepted_at, revoked_at').eq('hq_id', hqId).eq('role', 'parent').in('family_id', wanting)
    const users = parentUsers((members ?? []) as MemberRow[], wanting)
    let sent = 0
    // pushToUsers reads at most 40 devices a call: a few families at a time.
    for (let i = 0; i < users.length; i += 10) sent += await pushToUsers(service, users.slice(i, i + 10), m, 'impact')
    return sent
  })(), 0)
}

/** Push to the org's HQ logins: a family has written in. */
export function pushToHq(service: SupabaseClient, hqId: string, m: PushMessage): Promise<number> {
  return quietly((async () => {
    const { data: members } = await service.from('impact_members').select('user_id, family_id, role, accepted_at, revoked_at').eq('hq_id', hqId).eq('role', 'hq')
    return pushToUsers(service, hqUsers(hqId, (members ?? []) as MemberRow[]), m, 'impact')
  })(), 0)
}
