// ─── LUMIO IMPACT — FROM TABS TO RECORDS ─────────────────────────────────────
// The pure steps of reading a workbook, shared by the Import card and the tests:
//   splitTabs     template tabs (mapped here, no AI) vs the rest (the AI maps them)
//   applyPlans    every row of every mapped tab as records; tabs that gave nothing
//                 are returned for the AI to read piece by piece
//   readGridRegister  a coach's register: names down the side, dates across the top,
//                 ✓/✗/Y/N/1/0 in the cells. Read here, no AI: one register entry per
//                 mark (a blank is no entry). A date with no year ("03/11") goes as
//                 day_month and the plan takes the year from the child's programme.

import { sheetSample, type SheetData } from '@/lib/import-engine/read-workbook'
import { applyPlan, cleanRecord, toIsoDate, type Rec, type SheetPlan } from '@/lib/import-engine/records'
import { IMPACT_IMPORT_SCHEMA, type ImpactImportCategory } from './import-schema'
import { readTemplateSheet } from './import-template'
import type { Found } from './import-tidy'
import { isAreaName, readDayMonth } from './import-match'

export const TEMPLATE_REASON = 'Lumio import template'

export function splitTabs(raw: SheetData[]) {
  const plans: SheetPlan<ImpactImportCategory>[] = []
  const sheets: SheetData[] = []
  const forAi: SheetData[] = []
  const grids: Rec[] = []
  let gridRows = 0
  for (const s of raw) {
    if (/^read ?me$/i.test(s.name)) continue
    const t = readTemplateSheet(s)
    if (t) { plans.push(t.plan); sheets.push(t.sheet); continue }
    const g = readGridRegister(s)
    if (g) { grids.push(...g); gridRows += g.length; continue }
    forAi.push(s); sheets.push(s)
  }
  const rows = sheets.reduce((x, s) => x + Math.max(0, s.rows.length - 1), 0) + gridRows
  return { plans, sheets, forAi, rows, grids }
}

/**
 * What the AI sees of a tab: the usual sample, plus every row with one cell filled. The
 * sample stops after 15 rows, and an area heading ("Merton") can be anywhere.
 */
export function mapSample(s: SheetData): string {
  const lone = s.rows.map((r, i) => ({ i, cells: r.filter(c => String(c ?? '').trim()) })).filter(x => x.cells.length === 1)
  if (!lone.length) return sheetSample(s)
  return `${sheetSample(s)}\n-- rows with one cell filled (row index: text) --\n${lone.slice(0, 200).map(x => `${x.i}: ${String(x.cells[0]).slice(0, 120)}`).join('\n')}\n-- end of tab --\n`
}

/**
 * The plans in the AI's answer. It's told to send only JSON but can add a remark, or think
 * again and send a corrected answer after it: the last complete one with plans is used.
 */
type PlansAnswer = { plans?: SheetPlan<ImpactImportCategory>[] }
export function readPlansJson(txt: string): PlansAnswer | null {
  let found: PlansAnswer | null = null
  for (let i = txt.indexOf('{'); i >= 0;) {
    let depth = 0, quoted = false, end = -1
    for (let j = i; j < txt.length; j++) {
      const c = txt[j]
      if (quoted) { if (c === '\\') j++; else if (c === '"') quoted = false }
      else if (c === '"') quoted = true
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) { end = j; break }
    }
    let next = i + 1
    if (end > 0) try {
      const o = JSON.parse(txt.slice(i, end + 1)) as PlansAnswer
      if (Array.isArray(o.plans)) found = o
      next = end + 1
    } catch { /* not JSON: look further on */ }
    i = txt.indexOf('{', next)
  }
  return found
}

// ── Grid registers ──────────────────────────────────────────────────────────
const PRESENT = /^(✓|✔|☑|y|yes|1|p|present|here|\/)$/i
const ABSENT = /^(✗|✘|x|n|no|0|a|abs|absent|away)$/i
const columnDate = (v: unknown): { full: string } | { dayMonth: string } | null => {
  const s = String(v ?? '').trim()
  if (!s) return null
  const full = toIsoDate(s)
  if (full) return { full }
  const dm = readDayMonth(s)
  return dm ? { dayMonth: dm } : null
}

/** A names-down-the-side, dates-across-the-top register as register entries, or null if the tab isn't one. */
export function readGridRegister(s: SheetData): Rec[] | null {
  const rows = s.rows
  for (let h = 0; h < Math.min(rows.length, 15); h++) {
    const dates = rows[h].map((c, i) => ({ i, d: i === 0 ? null : columnDate(c) })).filter(x => x.d)
    if (dates.length < 2) continue
    const nameCol = rows[h].findIndex((c, i) => i < dates[0].i && /\p{L}/u.test(String(c ?? ''))) >= 0
      ? rows[h].findIndex((c, i) => i < dates[0].i && /\p{L}/u.test(String(c ?? ''))) : 0
    const commentCol = rows[h].findIndex(c => /^(comments?|notes?)$/i.test(String(c ?? '').trim()))
    const out: Rec[] = []
    let people = 0
    for (let r = h + 1; r < rows.length; r++) {
      const name = String(rows[r][nameCol] ?? '').trim()
      if (!name || !IMPACT_IMPORT_SCHEMA.isPersonName?.(name)) continue
      const marks = dates.map(({ i, d }) => ({ d: d!, v: String(rows[r][i] ?? '').trim() })).filter(x => PRESENT.test(x.v) || ABSENT.test(x.v))
      if (!marks.length) continue
      people++
      const comment = commentCol >= 0 ? String(rows[r][commentCol] ?? '').trim() : ''
      for (const m of marks) {
        const rec = cleanRecord(IMPACT_IMPORT_SCHEMA, 'registers', {
          child_name: name, present: PRESENT.test(m.v) ? 'yes' : 'no', kind: 'school',
          ...('full' in m.d ? { session_date: m.d.full } : { day_month: m.d.dayMonth }),
          ...(comment ? { notes: comment } : {}),
        })
        if (rec) out.push(rec)
      }
    }
    // Two or more pupils with marks: a register. Anything less is left to the usual reading.
    if (people >= 2 && out.length) return out
  }
  return null
}

export function applyPlans(sheets: SheetData[], plans: SheetPlan<ImpactImportCategory>[], into: Found, skipped: string[]): SheetData[] {
  const leftover: SheetData[] = []
  for (const s of sheets) {
    const mine = plans.filter(p => p.sheet === s.name)
    let got = 0
    for (const p of mine) {
      if (p.category === 'skip') { got = -1; continue }
      if (p.irregular) continue
      // The AI can take a school for a heading, which would lose it. So a row is only skipped when
      // the AI says so AND it's an area we know; any other stays, and the plan flags the doubtful ones.
      const headings = p.category === 'schools' ? (p.headings ?? []).filter(isAreaName) : []
      const recs = applyPlan(IMPACT_IMPORT_SCHEMA, { ...p, headings }, s.rows, s.banners, skipped)
      into[p.category].push(...recs)
      got += recs.length
    }
    // An empty template tab is simply empty; anything else that gave nothing is read by the AI.
    if (got === 0 && mine.length && !mine.some(p => p.reason === TEMPLATE_REASON)) leftover.push(s)
  }
  return leftover
}
