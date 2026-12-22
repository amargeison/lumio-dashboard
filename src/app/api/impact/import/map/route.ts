import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { importGate, recordImportSpend } from '@/lib/import-engine/guard'
import { serviceDb } from '@/lib/impact/invite-send'
import { aiGate, logAiUsage } from '@/lib/impact/ai-usage'
import { IMPACT_IMPORT_FIELDS, IMPACT_IMPORT_CATEGORIES, IMPACT_ENUMS, IMPACT_MEANINGS } from '@/lib/impact/import-schema'
import { impactHq } from '@/lib/impact/import-auth'
import { trace } from '@/lib/impact/import-run'
import { readPlansJson } from '@/lib/impact/import-read'

export const runtime = 'nodejs'
export const maxDuration = 120

// Lumio Impact bulk import — works out what each spreadsheet tab holds from a
// sample (the browser then maps every row itself). Same approach as Tennis
// Coach's map step; Impact's own schema, prompt, guards and auth.

const PROMPT = `You are setting up a schools sport-programme organisation's portal from their own spreadsheet. Below is a sample of each tab: the first rows (row index: cells separated by " | ") and, per column, some of the different values found in that column.

For EVERY tab, decide what ONE ROW represents, and how its columns map to these fields:
${IMPACT_IMPORT_CATEGORIES.map(c => `  ${c}: ${IMPACT_IMPORT_FIELDS[c].join(', ')}`).join('\n')}

${IMPACT_MEANINGS}

Allowed values for enumerated fields:
${Object.entries(IMPACT_ENUMS).map(([k, v]) => `  ${k}: ${v.join(' | ')}`).join('\n')}

Return ONLY JSON, no commentary:
{"plans":[{"sheet":"<exact tab name>","category":"${IMPACT_IMPORT_CATEGORIES.join('|')}|skip","confidence":"high|medium|low","reason":"<one short sentence>","header_row":<0-based row index of the column headings, -1 if none>,"first_data_row":<row index of the first record>,"columns":{"<field>":<column index> or [column indexes to join]},"notes_columns":[<other useful column indexes>],"values":{"<field>":{"<value as written>":"<allowed value>"}},"default":{"<field>":"<value for every row>"},"headings":["<exact text of each section heading row>"],"irregular":false}]}

Rules:
- The category is what ONE ROW is. One plan per tab, in the order given.
- A tab listing children with their parents' details is "children" (guardian_name/email/phone come from the parent columns). A mixed contacts list with tags/roles is "contacts".
- Never "fix" values in "values" maps beyond mapping to an allowed enumerated value.
- confidence: "high" only when obvious; the user confirms anything else.
- "irregular": true ONLY when there is no heading row with one record per row below it AND the tab still holds schools/programmes. Use sparingly.
- "headings": only for a list of schools: rows holding nothing but the name of a real place — a borough, town or district — over that place's schools ("Kingston" above King's Oak, Coombe Hill…). Copy each exactly as written. The "rows with one cell filled" list shows every candidate, in order. This holds even when the schools' own rows also have one cell filled (a list of just names): pick out the place names among them — "Kingston" and "Merton" are places, "King's Oak", "Coombe Hill" and "Corpus Christi" are schools. Use [] when there are none.
- For enumerated fields add a "values" entry for every sample value that is not already allowed.
- Map by meaning, not exact heading. Do not invent columns.`

export async function POST(req: NextRequest) {
  const hq = await impactHq()
  if (hq instanceof NextResponse) return hq
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return NextResponse.json({ error: 'Reading files with AI isn’t available right now. Use the import template instead — it needs no AI.' }, { status: 503 })
  const limited = importGate(hq.hqId, { accountSpend: false })
  if (limited) { trace('ai map refused: daily cap', { hqId: hq.hqId }); return limited }
  const service = serviceDb()
  const { data: orgRow } = await service.from('impact_orgs').select('slug').eq('hq_id', hq.hqId).maybeSingle()
  const allowance = await aiGate(service, { hqId: hq.hqId, slug: (orgRow?.slug as string) ?? '' }, hq.user.id, 'import')
  if (!allowance.ok) return NextResponse.json({ error: allowance.status === 429 ? 'You’ve used today’s AI allowance for your organisation, so files can’t be read with AI until midnight. The import template needs no AI.' : allowance.error }, { status: allowance.status })

  const body = await req.json().catch(() => ({})) as { fileName?: string; sheets?: { name: string; sample: string }[] }
  const sheets = (Array.isArray(body.sheets) ? body.sheets : []).filter(s => s && typeof s.name === 'string' && typeof s.sample === 'string').slice(0, 20)
  if (!sheets.length) return NextResponse.json({ error: 'No tabs to read' }, { status: 400 })
  const text = `File: ${String(body.fileName || 'workbook').slice(0, 200)}\n\n${sheets.map(s => s.sample.slice(0, 16000)).join('\n\n')}`

  try {
    trace('ai map', { hqId: hq.hqId, tabs: sheets.length })
    const res = await new Anthropic({ apiKey }).messages.create({
      model: 'claude-sonnet-4-6', max_tokens: 6000,
      messages: [{ role: 'user', content: [{ type: 'text', text }, { type: 'text', text: PROMPT }] }],
    })
    recordImportSpend(hq.hqId, res.usage, 'claude-sonnet-4-6', 'impact')
    await logAiUsage(service, hq.hqId, hq.user.id, 'import', 'claude-sonnet-4-6', res.usage)
    let txt = ''
    for (const b of res.content) if (b.type === 'text') txt += b.text
    const parsed = readPlansJson(txt)
    if (!parsed) return NextResponse.json({ error: 'The AI couldn’t work out what your tabs hold. Try the import template instead.' }, { status: 422 })
    const names = new Set(sheets.map(s => s.name))
    const cats = new Set<string>([...IMPACT_IMPORT_CATEGORIES, 'skip'])
    const isIdx = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 500
    const norm = (n: unknown) => String(n ?? '').trim().toLowerCase()
    const realName = (n: unknown) => [...names].find(x => norm(x) === norm(n))
    const plans = (parsed.plans || []).filter(p => p && realName(p.sheet) && cats.has(p.category)).map(p => ({
      ...p,
      sheet: realName(p.sheet)!,
      confidence: p.confidence === 'high' || p.confidence === 'low' ? p.confidence : 'medium',
      reason: typeof p.reason === 'string' ? p.reason.slice(0, 200) : undefined,
      header_row: typeof p.header_row === 'number' ? p.header_row : -1,
      columns: Object.fromEntries(Object.entries(p.columns || {}).filter(([, c]) => Array.isArray(c) ? c.every(isIdx) : isIdx(c))),
      notes_columns: (p.notes_columns || []).filter(isIdx),
      headings: (Array.isArray(p.headings) ? p.headings : []).filter((h): h is string => typeof h === 'string' && !!h.trim()).map(h => h.slice(0, 200)).slice(0, 200),
    }))
    return NextResponse.json({ plans })
  } catch (err) {
    const e = err as { message?: string; status?: number }
    trace('ai map failed', { hqId: hq.hqId, status: e?.status, error: e?.message })
    return NextResponse.json({ error: `The AI couldn’t work out what your tabs hold just now (${e?.message ?? 'no reason given'}). Try again in a minute, or use the import template.` }, { status: 502 })
  }
}
