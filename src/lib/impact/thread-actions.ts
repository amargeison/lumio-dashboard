// Family conversations: HQ's Inbox, and the ones HQ has assigned to a coach. Each takes a
// Supabase client that reads AS the signed-in person; RLS gives HQ its org's messages and a
// coach only the threads assigned to them. Every query also matches hqId, because RLS alone
// would merge the rows of a login that belongs to two orgs. The web portal (LiveComms.tsx,
// CoachMessages.tsx) and the iPhone app's routes share these.

import type { SupabaseClient } from '@supabase/supabase-js'

export interface MessageRow {
  id: string; thread_key: string; family_id: string | null; channel: 'email' | 'sms' | 'app'; direction: 'in' | 'out'
  subject: string | null; body: string; status: string; detail: string | null; created_at: string; read_at: string | null; from_address: string | null
}
export interface ThreadRow { thread_key: string; family_id: string | null; assigned_staff_id: string | null; closed_at: string | null }

// ── HQ ────────────────────────────────────────────────────────────────────

/** Every message of the org, newest first (the last 1,500). */
export const inboxMessages = (db: SupabaseClient, hqId: string) =>
  db.from('impact_messages').select('id, thread_key, family_id, channel, direction, subject, body, status, detail, created_at, read_at, from_address').eq('hq_id', hqId).order('created_at', { ascending: false }).limit(1500)

/** Who each conversation is assigned to, and whether it's done. */
export const inboxThreads = (db: SupabaseClient, hqId: string) =>
  db.from('impact_threads').select('thread_key, family_id, assigned_staff_id, closed_at').eq('hq_id', hqId)

/** The org's newsletters, newest first. */
export const newsletterList = (db: SupabaseClient, hqId: string) =>
  db.from('impact_campaigns').select('id, name, status, subject, preheader, sections, audience, scheduled_at, sent_at, counts, error, created_at, updated_at, layout, content').eq('hq_id', hqId).eq('kind', 'newsletter').order('created_at', { ascending: false }).limit(200)

/** Unread messages from families, for the badge. */
export async function unreadCount(db: SupabaseClient, hqId: string): Promise<number> {
  const { count } = await db.from('impact_messages').select('id', { count: 'exact', head: true }).eq('hq_id', hqId).eq('direction', 'in').is('read_at', null)
  return count ?? 0
}

/** Opening a conversation reads it. */
export const markThreadRead = (db: SupabaseClient, hqId: string, threadKey: string, at: Date = new Date()) =>
  db.from('impact_messages').update({ read_at: at.toISOString() }).eq('hq_id', hqId).eq('thread_key', threadKey).eq('direction', 'in').is('read_at', null)

/** Assign a conversation, or mark it done / open again. */
export const saveThread = (db: SupabaseClient, hqId: string, threadKey: string, familyId: string, patch: Partial<ThreadRow>, at: Date = new Date()) =>
  db.from('impact_threads').upsert({ hq_id: hqId, thread_key: threadKey, family_id: familyId, ...patch, updated_at: at.toISOString() }, { onConflict: 'hq_id,thread_key' })

// ── A coach ───────────────────────────────────────────────────────────────

export interface CoachThread { thread_key: string; family_id: string | null; closed_at: string | null }
export interface CoachMessage { id: string; thread_key: string; family_id: string | null; channel: 'email' | 'sms' | 'app'; direction: 'in' | 'out'; body: string; subject: string | null; created_at: string }

/** The conversations HQ has assigned to this coach. Read-only: HQ replies from its Inbox. */
export async function loadCoachThreads(db: SupabaseClient, hqId: string, staffId: string): Promise<CoachThread[]> {
  const { data, error } = await db.from('impact_threads').select('thread_key, family_id, closed_at').eq('hq_id', hqId).eq('assigned_staff_id', staffId)
  if (error) throw new Error(error.message)
  return (data ?? []) as CoachThread[]
}

/** The messages in those conversations, oldest first. */
export async function loadCoachThreadMessages(db: SupabaseClient, hqId: string, threadKeys: string[]): Promise<CoachMessage[]> {
  if (!threadKeys.length) return []
  const { data, error } = await db.from('impact_messages').select('id, thread_key, family_id, channel, direction, body, subject, created_at').eq('hq_id', hqId).in('thread_key', threadKeys).order('created_at').limit(1000)
  if (error) throw new Error(error.message)
  return (data ?? []) as CoachMessage[]
}
