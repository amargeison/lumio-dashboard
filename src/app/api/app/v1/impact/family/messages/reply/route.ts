import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { bodyOf } from '@/lib/app/impact-context'
import { messageText } from '@/lib/impact/app-access'
import { parentReply } from '@/lib/impact/member-actions'

export const runtime = 'nodejs'

// Family → Messages → a message to the org, into its Inbox (impact_parent_reply, as on the web).
//   POST { body } → { ok: true }
export async function POST(req: NextRequest) {
  const c = await impactContext('parent')
  if (!c.ok) return c.res
  const g = c.ctx
  const b = await bodyOf(req)
  const text = messageText(b.body)
  if (!text) return NextResponse.json({ error: 'Write a message first (up to 4,000 characters).' }, { status: 400, ...noStore })
  try {
    await parentReply(g.db, g.familyId!, text)
    return NextResponse.json({ ok: true }, noStore)
  } catch (e) { return failed(e, 'That didn’t send. Please try again.') }
}
