import { NextRequest, NextResponse } from 'next/server'
import { createHash, randomUUID } from 'node:crypto'
import { impactHq } from '@/lib/impact/import-auth'
import { cleanForPlan, countRecords, planCounts, planImport, MAX_IMPORT_ROWS, MAX_IMPORT_BYTES, type Existing } from '@/lib/impact/import-plan'
import { loadExisting, runImport, trace } from '@/lib/impact/import-run'
import { changesSince, importsSince, readSeen, seenNow, whoName, type Seen } from '@/lib/impact/import-changes'
import { serviceDb } from '@/lib/impact/invite-send'
import type { Rec } from '@/lib/import-engine/records'
import type { SupabaseClient } from '@supabase/supabase-js'

export const runtime = 'nodejs'
export const maxDuration = 300

// Lumio Impact import — "What will happen", then "Import N records".
//   mode "review": plans the file's records against the org's rows. Writes nothing.
//   mode "commit": plans again against fresh rows; if the answer is not the one the
//     user reviewed, writes nothing: says what changed in Lumio since (import-changes)
//     and asks for a refresh, or, when nothing did (only their own choices differ),
//     hands back the new answer to look at. Otherwise writes it, stamped with a new import (see import-run).
// Records arrive already read from the file in the browser; they are cleaned and
// de-duplicated again here, never trusted as sent.

const keyOf = (counts: unknown) => createHash('sha1').update(JSON.stringify(counts)).digest('hex').slice(0, 16)

/** What changed in Lumio since the review, one line each: "2 schools were added at 12:41 by Harry". */
async function whatChanged(hq: { db: SupabaseClient; hqId: string; user: { id: string } }, existing: Existing, seen: Seen): Promise<string[]> {
  const by: Record<string, string> = {}
  const ids = importsSince(existing, seen)
  if (ids.length) {
    const { data } = await hq.db.from('impact_imports').select('id, created_by').eq('hq_id', hq.hqId).in('id', ids)
    const service = serviceDb()
    for (const i of data ?? []) {
      if (i.created_by === hq.user.id) by[i.id] = 'you'
      else if (i.created_by) by[i.id] = whoName((await service.auth.admin.getUserById(i.created_by as string)).data?.user)
    }
  }
  return changesSince(existing, seen, by)
}

export async function POST(req: NextRequest) {
  const hq = await impactHq()
  if (hq instanceof NextResponse) return hq
  if (Number(req.headers.get('content-length') ?? 0) > MAX_IMPORT_BYTES * 2) {
    return NextResponse.json({ error: 'That’s more than one import can take. Split the file into smaller ones (up to 5,000 rows each).' }, { status: 413 })
  }
  const body = await req.json().catch(() => null) as { fileName?: string; records?: Record<string, Rec[]>; mode?: string; key?: string; confirmEmailOptIn?: boolean; decisions?: Record<string, unknown>; aiRead?: boolean; seen?: unknown } | null
  if (!body || typeof body.records !== 'object' || !body.records) return NextResponse.json({ error: 'Nothing to import was sent. Choose the file again.' }, { status: 400 })
  const sent = countRecords(body.records)
  if (sent > MAX_IMPORT_ROWS) {
    return NextResponse.json({ error: `That file has ${sent.toLocaleString('en-GB')} records. One import takes up to ${MAX_IMPORT_ROWS.toLocaleString('en-GB')} — split it into smaller files.` }, { status: 413 })
  }
  const fileName = String(body.fileName ?? 'Import').slice(0, 300)
  const mode = body.mode === 'commit' ? 'commit' : 'review'
  trace(mode, { hqId: hq.hqId, records: sent })

  try {
    const records = cleanForPlan(body.records)
    // Taken before the rows are read, so nothing can slip in between unseen.
    const now = new Date().toISOString()
    const existing = await loadExisting(hq.db, hq.hqId)
    // HQ's answers to the plan's decisions: strings only, and only for keys the plan asks about.
    const decisions = Object.fromEntries(Object.entries(body.decisions && typeof body.decisions === 'object' ? body.decisions : {})
      .filter(([k, v]) => typeof v === 'string' && k.length < 300 && v.length < 100).slice(0, 2000)) as Record<string, string>
    const plan = planImport(records, existing, { hqId: hq.hqId, userId: hq.user.id, newId: randomUUID, now, today: now.slice(0, 10), fileName, confirmEmailOptIn: body.confirmEmailOptIn === true, decisions, aiRead: body.aiRead === true })
    const counts = planCounts(plan)
    // The key covers the decisions too: what was reviewed is what gets imported.
    const key = keyOf({ counts, decisions: plan.decisions.map(d => [d.key, d.value]) })
    trace(`${mode} planned`, { hqId: hq.hqId, writes: plan.writes, ops: plan.ops.length, key })
    const answer = { tables: plan.tables, writes: plan.writes, records: plan.records, noEmailConsent: plan.noEmailConsent, decisions: plan.decisions, key, seen: seenNow(existing, now) }
    if (mode === 'review') return NextResponse.json(answer)

    if (body.key !== key) {
      const seen = readSeen(body.seen)
      const changes = seen ? await whatChanged(hq, existing, seen) : []
      trace('commit refused: plan changed', { hqId: hq.hqId, reviewed: body.key, now: key, changes: changes.length })
      // No record changed: only their own choices are different. Not a warning, just the new answer.
      if (seen && !changes.length) return NextResponse.json({ error: 'Your choices changed what will happen. It’s up to date now: check it, then import.', changed: true, changes, ...answer }, { status: 409 })
      return NextResponse.json({ error: changes.length ? 'Lumio changed since you checked this file, so what it would do is different now. Nothing has been imported.' : 'What this file would do is different now. Nothing has been imported.', changed: true, needsRefresh: true, changes }, { status: 409 })
    }
    if (!plan.ops.length) return NextResponse.json({ error: 'There’s nothing new or changed to import from this file.' }, { status: 400 })
    const result = await runImport(hq.db, hq.hqId, fileName, plan, counts, randomUUID)
    if (!result.ok) return NextResponse.json({ error: result.error, importId: result.importId, rolledBack: result.rolledBack, partial: !!result.partial }, { status: 500 })
    return NextResponse.json({ ok: true, importId: result.importId, tables: plan.tables, writes: plan.writes })
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    trace(`${mode} failed`, { hqId: hq.hqId, error: why })
    return NextResponse.json({ error: `The import couldn’t be checked against your records (${why}). Nothing was saved — please try again.` }, { status: 500 })
  }
}
