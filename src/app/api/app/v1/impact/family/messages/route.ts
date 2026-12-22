import { NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { familyMessagesView } from '@/lib/impact/app-views'

export const runtime = 'nodejs'

// Family → Messages: the org's emails and app messages, and the family's own replies. Newest first.
//   GET → { messages: [{ id, mine, from, channel, at, text }] }
export async function GET() {
  const c = await impactContext('parent')
  if (!c.ok) return c.res
  const g = c.ctx
  try { return NextResponse.json({ messages: await familyMessagesView(g.db, g, g.slug) }, noStore) }
  catch (e) { return failed(e, 'Your messages couldn’t be loaded.') }
}
