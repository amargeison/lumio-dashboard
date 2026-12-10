import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed } from '@/lib/app/impact-context'
import { bodyOf } from '@/lib/app/impact-context'
import { messageText } from '@/lib/impact/app-access'
import { loadParentHome, parentReply } from '@/lib/impact/member-actions'
import { brandFor } from '@/lib/impact/org'
import { pushDb, pushToHq } from '@/lib/impact/push'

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
    // HQ's phones: a family has written in (not awaited; the message is already in the Inbox).
    void (async () => {
      const home = await loadParentHome(g.db, g.familyId!).catch(() => null)
      await pushToHq(pushDb(), g.hqId, { title: `${brandFor(g.slug, g.settings).org} inbox`, body: `${home?.guardian_name ?? 'A family'}: ${text}`, url: `/impact/${g.slug}#inbox`, thread: `impact-hq:${g.slug}` })
    })()
    return NextResponse.json({ ok: true }, noStore)
  } catch (e) { return failed(e, 'That didn’t send. Please try again.') }
}
