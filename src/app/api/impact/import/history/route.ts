import { NextRequest, NextResponse } from 'next/server'
import { impactHq } from '@/lib/impact/import-auth'
import { blockedLine, editedSince, fingerprints, planRestore, rowsNow, selfLinks, trace, words, writeRestore, writtenLine, type Blocked, type Restore } from '@/lib/impact/import-run'

export const runtime = 'nodejs'

// Lumio Impact import history (Settings → Data).
//   GET                         this org's imports, newest first
//   POST { id, action:'check' } what undo would delete, how many of those rows were
//                               edited since, and anything blocking it — no change
//   POST { id, action:'undo' }  puts back what the import changed in rows it updated,
//                               then deletes the rows it created, all or nothing
// The delete is impact_undo_import (migration 236): it checks the org, locks the
// rows and refuses while anything outside the import points at them. Rows the import
// UPDATED are put back first (counts.restore, written by import-run), as the signed-in
// HQ so RLS applies, column by column and only where the row still holds what the
// import wrote. That also lifts the import's own links (a family it updated to point
// at a venue it created), so the check leaves those out. If the delete is then refused,
// the restored values are written back as they were. Imports from before this kept no
// restore list: for them updated rows stay as they are, and the dialog says so.

type Undo = { ok: boolean; deleted: Record<string, number>; blocked: Blocked[] }

export async function GET() {
  const hq = await impactHq('see the import history')
  if (hq instanceof NextResponse) return hq
  const { data, error } = await hq.db.from('impact_imports')
    .select('id, file_name, created_at, finished_at, undone_at, created_by, summary:counts->summary, written:counts->written')
    .eq('hq_id', hq.hqId).order('created_at', { ascending: false }).limit(50)
  if (error) return NextResponse.json({ error: 'The import history couldn’t be loaded. Please refresh.' }, { status: 500 })
  // line: what the import actually wrote (the same counts Undo reports); older imports fall back to the plan's summary.
  return NextResponse.json({ imports: (data ?? []).map(({ written, ...r }) => ({ ...r, line: writtenLine(written as Record<string, { created: number; updated: number }> | null), mine: r.created_by === hq.user.id })) })
}

export async function POST(req: NextRequest) {
  const hq = await impactHq('undo an import')
  if (hq instanceof NextResponse) return hq
  const body = await req.json().catch(() => ({})) as { id?: string; action?: string }
  const id = String(body.id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'That import couldn’t be found.' }, { status: 400 })
  const { data: imp } = await hq.db.from('impact_imports').select('id, undone_at, counts').eq('id', id).eq('hq_id', hq.hqId).maybeSingle()
  if (!imp) return NextResponse.json({ error: 'That import couldn’t be found.' }, { status: 404 })
  if (imp.undone_at) return NextResponse.json({ error: 'That import has already been undone.' }, { status: 409 })

  const check = body.action !== 'undo'
  const kept = (imp.counts ?? {}) as { fp?: Record<string, Record<string, string>>; restore?: Restore[] }
  const restoreKept = Array.isArray(kept.restore)
  let back: ReturnType<typeof planRestore>['back'] = [], editedUpdates = 0
  try {
    if (restoreKept && kept.restore!.length) ({ back, kept: editedUpdates } = planRestore(kept.restore!, await rowsNow(hq.db, hq.hqId, kept.restore!)))
  } catch (e) {
    trace('undo restore check failed', { hqId: hq.hqId, importId: id, error: String(e) })
    return NextResponse.json({ error: 'Undo couldn’t be checked: the records this import updated couldn’t be read. Please try again.' }, { status: 500 })
  }
  const restoreTotal = new Set(back.map(b => `${b.r.t}|${b.r.id ?? `${b.r.child}|${b.r.item}`}`)).size

  // Undo: put the updated rows back first, so the import's own links are gone before the delete checks.
  if (!check && back.length) {
    const failed = await writeRestore(hq.db, hq.hqId, back, 'prev')
    if (failed) {
      await writeRestore(hq.db, hq.hqId, back, 'next')
      trace('undo restore failed', { hqId: hq.hqId, importId: id, failed })
      return NextResponse.json({ error: `Undo failed — ${failed} of the records this import updated couldn’t be put back. Nothing was deleted or changed.` }, { status: 500 })
    }
  }
  const { data, error } = await hq.db.rpc('impact_undo_import', { p_import: id, p_check: check })
  if (error || !(data as Undo | null)?.ok) {
    if (!check && back.length) await writeRestore(hq.db, hq.hqId, back, 'next')
  }
  if (error) {
    trace(check ? 'undo check failed' : 'undo failed', { hqId: hq.hqId, importId: id, error: error.message })
    return NextResponse.json({ error: `${check ? 'Undo couldn’t be checked' : 'Undo failed — nothing was deleted'}: ${error.message}` }, { status: 500 })
  }
  const undo = data as Undo
  const deleted = Object.entries(undo.deleted ?? {}).map(([table, n]) => ({ table, n, label: words(table, n) }))
  const total = deleted.reduce((s, d) => s + d.n, 0)
  // In a check the restore hasn't happened yet: the import's own links (which it will lift) don't block.
  const lifted = check ? selfLinks(back, kept.fp ?? {}) : new Map<string, number>()
  const blocked = (undo.blocked ?? []).map(b => ({ ...b, count: b.count - (lifted.get(`${b.table}|${b.on}`) ?? 0) })).filter(b => b.count > 0).map(b => ({ ...b, line: blockedLine(b) }))
  const ok = blocked.length === 0
  const restored = { restoreKept, restoreTotal, editedUpdates }
  if (!check) {
    trace(undo.ok ? 'undone' : 'undo blocked', { hqId: hq.hqId, importId: id, total, restored: restoreTotal, blocked: blocked.length })
    if (!undo.ok) return NextResponse.json({ error: 'Undo is blocked — nothing was deleted or changed.', blocked, deleted, total, ...restored }, { status: 409 })
    return NextResponse.json({ ok: true, deleted, total, ...restored })
  }
  // Edited since: each row's fingerprint now against the one taken when it was imported.
  const edited = Object.entries(editedSince(kept.fp ?? {}, await fingerprints(hq.db, hq.hqId, id))).map(([table, n]) => ({ table, n, label: words(table, n) }))
  return NextResponse.json({ ok, deleted, total, edited, editedTotal: edited.reduce((s, d) => s + d.n, 0), blocked, ...restored })
}
