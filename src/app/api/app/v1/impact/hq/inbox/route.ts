import { NextRequest, NextResponse } from 'next/server'
import { impactContext, noStore, failed, bodyOf } from '@/lib/app/impact-context'
import { hqInboxView } from '@/lib/impact/app-views'
import { markThreadRead } from '@/lib/impact/thread-actions'

export const runtime = 'nodejs'

// HQ → Inbox: every family conversation, newest first; or one, with its messages.
//   GET                → { threads: [{ threadKey, familyId, family, lastAt, lastText, lastFromFamily, unread, assignedStaffId, done }] }
//   GET ?thread=<key>  → { thread, messages }
//   POST { threadKey } → { ok: true }   opening a conversation reads it, as on the web

const KEY_RE = /^[A-Za-z0-9:_@.+-]{1,200}$/

export async function GET(req: NextRequest) {
  const c = await impactContext('hq')
  if (!c.ok) return c.res
  const key = req.nextUrl.searchParams.get('thread')
  if (key !== null && !KEY_RE.test(key)) return NextResponse.json({ error: 'That conversation couldn’t be found.' }, { status: 400, ...noStore })
  try { return NextResponse.json(await hqInboxView(c.ctx.db, c.ctx, key ?? undefined), noStore) }
  catch (e) { return failed(e, 'Your messages couldn’t be loaded.') }
}

export async function POST(req: NextRequest) {
  const c = await impactContext('hq')
  if (!c.ok) return c.res
  const b = await bodyOf(req)
  if (typeof b.threadKey !== 'string' || !KEY_RE.test(b.threadKey)) return NextResponse.json({ error: 'That conversation couldn’t be found.' }, { status: 400, ...noStore })
  const { error } = await markThreadRead(c.ctx.db, c.ctx.hqId, b.threadKey)
  if (error) return failed(new Error(error.message), 'That couldn’t be saved.')
  return NextResponse.json({ ok: true }, noStore)
}
