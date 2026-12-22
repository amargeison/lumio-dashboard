// ─── LUMIO IMPACT — RUNNING AN IMPORT (server only) ─────────────────────────
// Loads the org's rows for the planner, writes a plan, and backs the import
// history (supabase/migrations/236_impact_imports.sql).
//
// Every write is made AS the signed-in HQ or admin, so RLS checks each one, and
// every query also matches hq_id (an admin's session can read several orgs).
//
// Writing a plan:
//   1. an impact_imports row (finished_at empty until the end)
//   2. every new row, stamped with that import, in link order
//   3. then the updates to existing rows (never stamped). What each update replaced
//      is kept with the import (counts.restore), so an undo puts those values back
//      (restoreUpdates), column by column, unless the row has been edited since
//   4. a fingerprint of each row the import created, kept with the import, so the
//      undo dialog can say how many have been edited since
// If creating rows fails, the import undoes itself and nothing it made is left.
// If an update fails, the new rows stay, the import is left unfinished, and the
// history offers Undo.

import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { PackItem } from './packs'
import { INSERT_ORDER, type Existing, type ImportPlan, type Op, type Row } from './import-plan'

const CHUNK = 500
const PARALLEL = 8

/** Every table an import stamps (the 17 in 236). */
export const STAMPED = [...INSERT_ORDER.filter(t => t !== 'tp_pack_payments' && t !== 'tp_pack_sizes'), 'tp_pack_sizes', 'tp_pack_issues', 'tp_pack_payments'] as const

export const trace = (stage: string, extra: Record<string, unknown> = {}) => console.info('[impact-import]', stage, extra)

async function all<T>(db: SupabaseClient, hqId: string, table: string, cols: string, importId?: string): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select(cols).eq('hq_id', hqId)
    if (importId) q = q.eq('import_batch_id', importId)
    const { data, error } = await q.order(table === 'tp_pack_sizes' ? 'child_id' : 'id').range(from, from + 999)
    if (error) throw new Error(`${table}: ${error.message}`)
    out.push(...((data ?? []) as T[]))
    if ((data ?? []).length < 1000) return out
  }
}

export async function loadExisting(db: SupabaseClient, hqId: string): Promise<Existing> {
  const [schools, programmes, venues, staff, families, volunteers, children, events, donations, sessions, attendance, responses, cpd, packItems, packSizes, packIssues, packPayments, campaigns] = await Promise.all([
    all<Row>(db, hqId, 'tp_schools', '*'), all<Row>(db, hqId, 'tp_programmes', '*'), all<Row>(db, hqId, 'tp_venues', '*'), all<Row>(db, hqId, 'tp_staff', '*'),
    all<Row>(db, hqId, 'tp_families', '*'), all<Row>(db, hqId, 'tp_volunteers', '*'), all<Row>(db, hqId, 'tp_children', '*'), all<Row>(db, hqId, 'tp_fundraising_events', '*'),
    all<Row>(db, hqId, 'tp_donations', 'id, donor_name, amount_pence, donated_on, created_at, import_batch_id'), all<Row>(db, hqId, 'tp_sessions', 'id, kind, session_date, programme_id, venue_id, created_at, import_batch_id'),
    all<Row>(db, hqId, 'tp_attendance', 'id, session_id, child_id, present'), all<Row>(db, hqId, 'tp_impact_responses', 'id, child_id, comment'),
    all<Row>(db, hqId, 'tp_cpd', 'id, school_id, staff_name, course, cpd_date'), all<PackItem & Row>(db, hqId, 'tp_pack_items', '*'),
    all<Row>(db, hqId, 'tp_pack_sizes', 'child_id, item_id, size'), all<Row>(db, hqId, 'tp_pack_issues', 'id, child_id, item_id'),
    all<Row>(db, hqId, 'tp_pack_payments', 'id, child_id, item_id'),
    db.from('tp_fundraising_campaigns').select('id').eq('hq_id', hqId).is('school_id', null).order('created_at', { ascending: false }).limit(1),
  ])
  if (campaigns.error) throw new Error(`tp_fundraising_campaigns: ${campaigns.error.message}`)
  return { schools, programmes, venues, staff, families, volunteers, children, events, donations, sessions, attendance, responses, cpd,
    packItems, packSizes, packIssues, packPayments, campaignId: (campaigns.data?.[0]?.id as string | undefined) ?? null }
}

async function inParallel<T>(items: T[], fn: (x: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += PARALLEL) await Promise.all(items.slice(i, i + PARALLEL).map(fn))
}

// ── Fingerprints ────────────────────────────────────────────────────────────
const stable = (v: unknown): string => Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
  : JSON.stringify(v ?? null)
/** A row as it is now, minus the columns that change by themselves. */
export const fingerprint = (row: Record<string, unknown>) => {
  const { updated_at: _u, ...rest } = row
  void _u
  return createHash('sha1').update(stable(rest)).digest('hex').slice(0, 12)
}
const keyOf = (table: string, row: Record<string, unknown>) => (table === 'tp_pack_sizes' ? `${row.child_id}|${row.item_id}` : String(row.id))

/** Each row an import created, by table, as a fingerprint. */
export async function fingerprints(db: SupabaseClient, hqId: string, importId: string): Promise<Record<string, Record<string, string>>> {
  const out: Record<string, Record<string, string>> = {}
  for (const t of STAMPED) {
    const rows = await all<Record<string, unknown>>(db, hqId, t, '*', importId)
    if (rows.length) out[t] = Object.fromEntries(rows.map(r => [keyOf(t, r), fingerprint(r)]))
  }
  return out
}

/** How many of the rows an import created have changed since it finished. */
export function editedSince(then: Record<string, Record<string, string>>, now: Record<string, Record<string, string>>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [t, rows] of Object.entries(now)) {
    const n = Object.entries(rows).filter(([k, fp]) => then[t]?.[k] !== undefined && then[t][k] !== fp).length
    if (n) out[t] = n
  }
  return out
}

// ── Writing ────────────────────────────────────────────────────────────────
export type RunResult = { importId: string; ok: true } | { importId: string | null; ok: false; error: string; rolledBack: boolean; partial?: boolean }

export async function runImport(db: SupabaseClient, hqId: string, fileName: string, plan: ImportPlan, counts: Record<string, unknown>, newId: () => string): Promise<RunResult> {
  const importId = newId()
  // Kept from the start, so an import that stops part-way can still be undone in full.
  const restore = restoreList(plan.ops)
  const kept = { summary: counts, written: plan.written, restore }
  const made = await db.from('impact_imports').insert({ id: importId, hq_id: hqId, file_name: fileName.slice(0, 300) || 'Import', counts: kept })
  if (made.error) { trace('history row refused', { hqId, error: made.error.message }); return { importId: null, ok: false, error: 'The import couldn’t be started. Please sign in again and retry.', rolledBack: false } }
  trace('started', { hqId, importId, ops: plan.ops.length })

  const inserts = new Map<string, Record<string, unknown>[]>()
  const updates: Op[] = [], issues: Extract<Op, { kind: 'issue' }>[] = []
  for (const op of plan.ops) {
    if (op.kind === 'insert') (inserts.get(op.table) ?? inserts.set(op.table, []).get(op.table)!).push({ ...op.row, import_batch_id: importId })
    else if (op.kind === 'issue') issues.push(op)
    else updates.push(op)
  }

  let stage = ''
  try {
    for (const t of INSERT_ORDER) {
      const rows = inserts.get(t) ?? []
      for (let i = 0; i < rows.length; i += CHUNK) {
        stage = t
        const { error } = await db.from(t).insert(rows.slice(i, i + CHUNK))
        if (error) throw new Error(error.message)
      }
      // Past pack issues go through their own function, right after the children's sizes.
      if (t === 'tp_pack_sizes' && issues.length) {
        stage = 'tp_pack_issues'
        await inParallel(issues, async op => {
          const { error } = await db.rpc('impact_record_past_issue', { p_child: op.childId, p_item: op.itemId, p_size: op.size, p_issued_at: op.issuedAt, p_import: importId })
          if (error) throw new Error(error.message)
        })
      }
    }
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    trace('create failed — undoing', { hqId, importId, stage, error: why })
    const undo = await db.rpc('impact_undo_import', { p_import: importId, p_check: false })
    const rolledBack = !undo.error && (undo.data as { ok?: boolean } | null)?.ok === true
    trace(rolledBack ? 'undone after failure' : 'undo after failure refused', { hqId, importId, error: undo.error?.message })
    return { importId, ok: false, rolledBack, error: `Saving ${friendlyTable(stage)} failed (${why}). ${rolledBack ? 'Nothing from this file was kept.' : 'Some rows were saved: undo this import from the import history.'}` }
  }

  let failed = 0, firstError = ''
  await inParallel(updates, async op => {
    const q = op.kind === 'size'
      ? db.from('tp_pack_sizes').update({ size: op.size, updated_at: new Date().toISOString() }).eq('hq_id', hqId).eq('child_id', op.childId).eq('item_id', op.itemId)
      : op.kind === 'update' ? db.from(op.table).update(op.patch).eq('hq_id', hqId).eq('id', op.id) : null
    if (!q) return
    const { error } = await q
    if (error) { failed++; firstError ||= `${friendlyTable(op.kind === 'update' ? op.table : 'tp_pack_sizes')}: ${error.message}` }
  })

  const fp = await fingerprints(db, hqId, importId).catch(e => { trace('fingerprints failed', { hqId, importId, error: String(e) }); return {} })
  const done = await db.from('impact_imports').update({ counts: { ...kept, fp }, ...(failed ? {} : { finished_at: new Date().toISOString() }) }).eq('id', importId).eq('hq_id', hqId)
  if (done.error) trace('finish not recorded', { hqId, importId, error: done.error.message })
  if (failed) {
    trace('updates failed', { hqId, importId, failed, of: updates.length, error: firstError })
    return { importId, ok: false, rolledBack: false, partial: true, error: `The new records were saved, but ${failed} of ${updates.length} updates to existing records failed (${firstError}). You can undo this import from the import history.` }
  }
  trace('finished', { hqId, importId, created: [...inserts.values()].reduce((n, r) => n + r.length, 0) + issues.length, updated: updates.length })
  return { importId, ok: true }
}

const TABLE_WORDS: Record<string, [string, string]> = {
  tp_schools: ['school', 'schools'], tp_programmes: ['programme', 'programmes'], tp_venues: ['venue', 'venues'], tp_staff: ['coach', 'coaches'],
  tp_families: ['family', 'families'], tp_volunteers: ['volunteer', 'volunteers'], tp_children: ['child', 'children'],
  tp_fundraising_campaigns: ['fundraising campaign', 'fundraising campaigns'], tp_fundraising_events: ['fundraising event', 'fundraising events'],
  tp_fundraising_pledges: ['pledge', 'pledges'], tp_donations: ['donation', 'donations'], tp_sessions: ['session', 'sessions'],
  tp_attendance: ['register entry', 'register entries'], tp_impact_responses: ['feedback response', 'feedback responses'], tp_cpd: ['CPD record', 'CPD records'],
  tp_pack_sizes: ['pack size', 'pack sizes'], tp_pack_issues: ['pack issue', 'pack issues'], tp_pack_payments: ['payment', 'payments'],
  tp_pack_stock_moves: ['stock movement', 'stock movements'], tp_booklet_notes: ['booklet note', 'booklet notes'], tp_booklet_scorecards: ['booklet scorecard', 'booklet scorecards'],
  impact_members: ['login', 'logins'], impact_invites: ['invite', 'invites'], impact_messages: ['message', 'messages'], impact_leads: ['lead', 'leads'],
  tp_pathway_referrals: ['pathway referral', 'pathway referrals'],
}
/** "tp_attendance", 3 → "3 register entries". */
export const words = (table: string, n?: number) => {
  const [one, many] = TABLE_WORDS[table] ?? [table.replace(/^(tp|impact)_/, '').replace(/_/g, ' '), table.replace(/^(tp|impact)_/, '').replace(/_/g, ' ')]
  return n === undefined ? many : `${n} ${n === 1 ? one : many}`
}
const friendlyTable = (t: string) => (t ? words(t) : 'the import')

export type Blocked = { table: string; on: string; count: number; names: string[] }
/** "3 register entries not from this import point at children it added (Maya Reilly, Finn Okafor)". */
export const blockedLine = (b: Blocked) =>
  `${words(b.table, b.count)} not from this import ${b.count === 1 ? 'points' : 'point'} at ${words(b.on)} it added${b.names.length ? ` (${b.names.join(', ')}${b.count > b.names.length ? '…' : ''})` : ''}`

// ── Undo: putting updated rows back ─────────────────────────────────────────
/** One row the import updated: the values it replaced (prev) and the ones it wrote (next). */
export type Restore = { t: string; id?: string; child?: string; item?: string; prev: Record<string, unknown>; next: Record<string, unknown> }

export function restoreList(ops: Op[]): Restore[] {
  const out: Restore[] = []
  for (const op of ops) {
    if (op.kind === 'update' && op.prev) out.push({ t: op.table, id: op.id, prev: op.prev, next: op.patch })
    else if (op.kind === 'size' && op.prev !== undefined) out.push({ t: 'tp_pack_sizes', child: op.childId, item: op.itemId, prev: { size: op.prev }, next: { size: op.size } })
  }
  return out
}

/** The links an update made to another row; undoing the update removes them. */
export const LINK_TABLE: Record<string, string> = {
  school_id: 'tp_schools', programme_id: 'tp_programmes', family_id: 'tp_families', venue_id: 'tp_venues', community_venue_id: 'tp_venues',
  campaign_id: 'tp_fundraising_campaigns', event_id: 'tp_fundraising_events', session_id: 'tp_sessions', child_id: 'tp_children',
}
const sameVal = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * For each restore, the columns that still hold what the import wrote (those go back)
 * and the ones edited since (left as they are). Pure: `now` is each row as it is now.
 */
export function planRestore(restore: Restore[], now: Map<string, Record<string, unknown>>) {
  const back: { r: Restore; cols: string[] }[] = []
  let kept = 0
  for (const r of restore) {
    const row = now.get(restoreKey(r))
    if (!row) continue
    const cols = Object.keys(r.next).filter(c => c in r.prev && sameVal(row[c], r.next[c]))
    if (cols.length < Object.keys(r.next).filter(c => c in r.prev).length) kept++
    if (cols.length) back.push({ r, cols })
  }
  return { back, kept }
}
export const restoreKey = (r: Pick<Restore, 't' | 'id' | 'child' | 'item'>) => (r.t === 'tp_pack_sizes' ? `${r.t}|${r.child}|${r.item}` : `${r.t}|${r.id}`)

/**
 * The blocks an undo lifts by itself: a row the import UPDATED that points at a row it
 * CREATED (Aisha's family given the venue the same import added). Putting the update
 * back removes the link, so it doesn't block. Counted per (table, created table).
 */
export function selfLinks(back: { r: Restore; cols: string[] }[], created: Record<string, Record<string, string>>): Map<string, number> {
  const out = new Map<string, number>()
  for (const { r, cols } of back) for (const c of cols) {
    const on = LINK_TABLE[c]
    if (!on || !r.next[c] || sameVal(r.prev[c], r.next[c]) || created[on]?.[String(r.next[c])] === undefined) continue
    const k = `${r.t}|${on}`
    out.set(k, (out.get(k) ?? 0) + 1)
  }
  return out
}

/** Each row a restore list touches, as it is now. */
export async function rowsNow(db: SupabaseClient, hqId: string, restore: Restore[]): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>()
  const byTable = new Map<string, Restore[]>()
  for (const r of restore) (byTable.get(r.t) ?? byTable.set(r.t, []).get(r.t)!).push(r)
  for (const [t, list] of byTable) {
    if (t === 'tp_pack_sizes') {
      for (const r of list) {
        const { data } = await db.from(t).select('*').eq('hq_id', hqId).eq('child_id', r.child!).eq('item_id', r.item!).maybeSingle()
        if (data) out.set(restoreKey(r), data as Record<string, unknown>)
      }
      continue
    }
    const ids = list.map(r => r.id!)
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.from(t).select('*').eq('hq_id', hqId).in('id', ids.slice(i, i + 200))
      if (error) throw new Error(`${t}: ${error.message}`)
      for (const row of (data ?? []) as Record<string, unknown>[]) out.set(`${t}|${row.id}`, row)
    }
  }
  return out
}

/** Writes prev (or, to roll a failed undo back, next) into the chosen columns. Returns how many rows failed. */
export async function writeRestore(db: SupabaseClient, hqId: string, back: { r: Restore; cols: string[] }[], to: 'prev' | 'next'): Promise<number> {
  let failed = 0
  await inParallel(back, async ({ r, cols }) => {
    const patch = Object.fromEntries(cols.map(c => [c, r[to][c] ?? null]))
    const q = r.t === 'tp_pack_sizes'
      ? db.from(r.t).update(patch).eq('hq_id', hqId).eq('child_id', r.child!).eq('item_id', r.item!)
      : db.from(r.t).update(patch).eq('hq_id', hqId).eq('id', r.id!)
    const { error } = await q
    if (error) failed++
  })
  return failed
}

/** "3 children and 1 family added, 1 family updated" — from what an import wrote. */
export function writtenLine(w: Record<string, { created: number; updated: number }> | null | undefined): string | null {
  if (!w) return null
  const list = (k: 'created' | 'updated') => Object.entries(w).filter(([, v]) => v[k]).map(([t, v]) => words(t, v[k]))
  const join = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] ?? '')
  const made = list('created'), changed = list('updated')
  return [made.length ? `${join(made)} added` : '', changed.length ? `${join(changed)} updated` : ''].filter(Boolean).join('; ') || 'nothing written'
}
