import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, bodyOf } from '@/lib/app/impact-context'
import { isUuid, messageText } from '@/lib/impact/app-access'
import { POST as send } from '@/app/api/impact/message/send/route'

export const runtime = 'nodejs'

// HQ → Inbox → a reply to one family, through the same route the web Inbox uses
// (/api/impact/message/send): the org's own address, its consent checks and its record of
// every send. That route reads the org from the x-impact-hq header the app sends and checks
// it again itself.
//   POST { familyId, channel: 'email' | 'app' | 'sms', body, purpose?, reason? } → the send route's answer
export async function POST(req: NextRequest) {
  const c = await impactContext('hq')
  if (!c.ok) return c.res
  const b = await bodyOf(req)
  const body = messageText(b.body, 10_000)
  const channel = b.channel === 'app' || b.channel === 'sms' ? b.channel : 'email'
  if (!isUuid(b.familyId)) return NextResponse.json({ error: 'Choose who to reply to.' }, { status: 400, ...noStore })
  if (!body) return NextResponse.json({ error: 'Write a message first.' }, { status: 400, ...noStore })
  const inner = new NextRequest(new URL('/api/impact/message/send', req.url), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ recipients: [{ familyId: b.familyId }], channels: [channel], body, ...(b.purpose === 'service' ? { purpose: 'service', reason: b.reason, note: b.note } : {}) }),
  })
  return send(inner)
}
