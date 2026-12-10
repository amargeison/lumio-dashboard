import { NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { coachMessagesView } from '@/lib/impact/app-views'

export const runtime = 'nodejs'

// Coach → Messages: the family conversations HQ has assigned to this coach. Read-only:
// HQ replies from its Inbox, so every message still goes out from the org's address.
//   GET → { threads: [{ threadKey, family, done, messages }] }
export async function GET() {
  const c = await impactContext('coach')
  if (!c.ok) return c.res
  const g = c.ctx
  try { return NextResponse.json({ threads: await coachMessagesView(g.db, g) }, noStore) }
  catch (e) { return failed(e, 'Your messages couldn’t be loaded.') }
}
