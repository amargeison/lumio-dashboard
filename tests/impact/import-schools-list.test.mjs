// The 22 Dec fix round, from Harry's first try with Schools.xlsx (his own layout, so mapped by
// AI): 70 schools all asked about, "Kings Oak" linked to "Kingston" — an area heading in the
// same file — and an import refused every time as "something in Lumio changed". The list here
// is made up, with short names, two area headings and a few schools like ones in Lumio.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as B from './brackenmoor.mjs'

const { planImport, cleanForPlan, emptyExisting, outcomeLine, bulkAnswers } = B.plan
const { schoolCandidates, sameSchoolName, maybeHeadings, MAYBE_HEADING } = await import('../../src/lib/impact/import-match.ts')
const { mapSample, readPlansJson } = await import('../../src/lib/impact/import-read.ts')
const { seenNow, readSeen, changesSince, importsSince, whoName } = await import('../../src/lib/impact/import-changes.ts')

const ROWS = [['School'], ['Kingston'], ["King's Oak"], ['Coombe Hill'], ['Alexandra'], ["St Agatha's"], ['Corpus Christi'], ['Tolbrook'], ['Ellerton'], ['Burrow Hill'], ['Latchford'], ['Larch Grove'],
  ['Merton'], ['Hollinsmere'], ['Priory Lane'], ['Wimblecote'], ['Abbots Green'], ['Hatherley'], ['Dunmore'], ['Pelham Rise'], ['Fernhollow'], ["St Wendreda's Primary"], ['Garfield Road']]
const mapped = headings => ({ sheet: 'Sheet1', category: 'schools', header_row: 0, first_data_row: 1, columns: { name: 0 }, headings, confidence: 'high' })
const sheets = () => [{ name: 'Sheet1', rows: structuredClone(ROWS), banners: [] }]
const lumio = () => ({ ...emptyExisting(), schools: [
  { id: 's-fern', name: 'Fernhollow Primary', postcode: 'FH2 4QA', created_at: '2026-12-01T09:00:00Z' },
  { id: 's-wen', name: 'St Wendreda’s C of E Primary', postcode: 'FH1 7LD', created_at: '2026-12-01T09:00:00Z' },
  { id: 's-mead', name: 'Kingsmead Junior School', postcode: 'BK4 6LP', created_at: '2026-12-01T09:00:00Z' },
] })
// Random ids, as the live route makes them: a plan has to come out the same every time regardless.
const plan = (records, existing, extra = {}) => planImport(cleanForPlan(records), existing, B.ctx({ aiRead: true, newId: randomUUID, ...extra }))
const read = headings => B.readRecords(sheets(), [mapped(headings)])
const schools = p => p.tables.find(t => t.key === 'schools')
const added = p => p.ops.filter(o => o.kind === 'insert' && o.table === 'tp_schools').map(o => o.row.name)
const answers = p => p.decisions.map(d => [d.key, d.value])

test('1. nothing in Lumio yet (ten-project): every school is plain new, none asked about', () => {
  const p = plan(B.payload(read(['Kingston', 'Merton']).found), emptyExisting())
  assert.equal(p.decisions.length, 0)
  assert.deepEqual(schools(p).counts, { new: 20, updated: 0, skipped: 0, review: 0 })
  assert.equal(added(p).length, 20)
})

test('1. with schools in Lumio, only the close ones are asked about', () => {
  const p = plan(B.payload(read(['Kingston', 'Merton']).found), lumio())
  assert.deepEqual(p.decisions.map(d => d.name).sort(), ['Fernhollow', "King's Oak", "St Wendreda's Primary"])
  assert.deepEqual(schools(p).counts, { new: 17, updated: 0, skipped: 0, review: 3 })
})

test('1. both bulk buttons: all as new; or Lumio’s matches, never one on a similar name alone', () => {
  const records = B.payload(read(['Kingston', 'Merton']).found)
  const first = plan(records, lumio())
  const asNew = plan(records, lumio(), { decisions: bulkAnswers(first.decisions, 'new') })
  assert.equal(added(asNew).length, 20)
  assert.deepEqual(schools(asNew).counts, { new: 20, updated: 0, skipped: 0, review: 0 }, 'answered, so nothing left to check')
  assert.ok(asNew.decisions.every(d => d.answered))
  // From there, back to the matches: King's Oak isn't touched.
  const use = bulkAnswers(asNew.decisions, 'suggested')
  assert.deepEqual(use, { 'school:fernhollow': 's-fern', "school:st wendreda's primary": 's-wen' })
  const matched = plan(records, lumio(), { decisions: { ...bulkAnswers(first.decisions, 'new'), ...use } })
  assert.equal(schools(matched).outcome.linked, 2); assert.equal(added(matched).length, 18)
})

test('2. a similar name alone is never pre-selected: King’s Oak is added, with Kingston offered', () => {
  const ex = { ...emptyExisting(), schools: [{ id: 's-king', name: 'Kingston' }] }
  const p = plan({ schools: [{ name: 'Kings Oak' }] }, ex)
  const [d] = p.decisions
  assert.equal(d.suggested, 'new'); assert.equal(d.value, 'new'); assert.equal(d.answered, false)
  assert.ok(d.options.some(o => o.value === 's-king'))
  assert.match(d.why, /Closest: Kingston \(only the name is similar\)/)
  assert.deepEqual(added(p), ['Kings Oak'])
})

test('2. corroborated: the same postcode, email, or name once Primary / C of E / punctuation are set aside', () => {
  const ex = [{ id: 'a', name: 'St. Wendreda’s C of E Primary School', postcode: 'FH1 7LD', contact_email: 'office@wendreda.example' }]
  const sure = (...a) => schoolCandidates(a[0], ex, a[1], a[2])[0]?.corroborated
  assert.equal(sure('St Wendredas'), true)
  assert.equal(sure('Saint Wendreda’s RC Infant'), true)
  assert.equal(sure('St Wendred'), false)
  assert.equal(sure('St Wendred', 'fh17ld'), true)
  assert.equal(sure('St Wendred', null, 'Office@Wendreda.example'), true)
  assert.equal(sameSchoolName('Kingston Academy', 'Kingston Primary'), false)
  // Two schools on one site, not one.
  assert.equal(schoolCandidates('Oakfield Infant School', [{ name: 'Oakfield Junior School', postcode: 'A1 1AA' }], 'A1 1AA')[0].corroborated, false)
  // Every "St …" isn't close to every other.
  assert.equal(schoolCandidates("St Mary's", [{ name: "St Paul's" }]).length, 0)
})

test('2. Lumio’s suggestion is called that; an answer is called theirs', () => {
  const rows = [{ name: 'Fernhollow' }]
  const before = schools(plan({ schools: rows }, lumio()))
  assert.match(before.rows.review[0].match, /^Linked to Fernhollow Primary \(Lumio’s suggestion\)/)
  const after = schools(plan({ schools: rows }, lumio(), { decisions: { 'school:fernhollow': 's-fern' } }))
  assert.equal(after.counts.review, 0)
  assert.match(after.rows.skipped[0].match, /^Linked to Fernhollow Primary \(your choice\)/)
})

test('2. a row of the same file is never offered as a match, and the plan is the same every time', () => {
  const records = B.payload(read([]).found)   // the AI missed the headings: "Kingston" is a row, as Harry had it
  for (const ex of [emptyExisting(), lumio()]) {
    const ids = new Set(ex.schools.map(s => s.id))
    const a = plan(records, ex), b = plan(records, ex)
    for (const d of a.decisions) for (const o of d.options) assert.ok(o.value === 'new' || ids.has(o.value), `${d.name} → ${o.label}`)
    assert.deepEqual(answers(a), answers(b), 'or the import is refused as changed')
  }
  assert.ok(added(plan(records, emptyExisting())).includes("King's Oak"))
})

test('2. the same for children and links: in-file names link quietly or say why, with no unstable choice', () => {
  const records = { schools: [{ name: "King's Oak Primary", postcode: 'KT2 5PE' }],
    children: [{ name: 'Zara Rahman', date_of_birth: '2018-09-30', school_name: 'Kings Oak' }],
    registers: [{ child_name: 'Zara Rahmen', session_date: '2026-11-03', present: 'Yes' }] }
  const p = plan(records, emptyExisting())
  assert.equal(p.decisions.length, 0)
  const id = p.ops.find(o => o.table === 'tp_schools').row.id
  assert.equal(p.ops.find(o => o.table === 'tp_children').row.school_id, id)
  assert.match(p.tables.find(t => t.key === 'registers').rows.review[0].notes[0], /This file adds Zara Rahman/)
})

test('a register name is matched for HQ only when the school agrees too', () => {
  const ex = { ...lumio(), children: [{ id: 'c-zara', name: 'Zara Rahman', school_id: 's-fern' }] }
  const reg = school_name => plan({ registers: [{ child_name: 'Zara Rahmen', session_date: '2026-11-03', present: 'Yes', school_name }] }, ex).decisions[0]
  assert.equal(reg(undefined).suggested, 'none')
  assert.equal(reg('Fernhollow').suggested, 'c-zara')
  assert.equal(reg('Kingsmead').suggested, 'none')
})

test('3. headings the AI names are skipped, said so, and become the borough of the schools below', () => {
  const r = read(['kingston', 'Merton'])
  assert.equal(r.found.schools.length, 20)
  const borough = n => r.found.schools.find(s => s.name === n).borough
  assert.equal(borough("King's Oak"), 'Kingston'); assert.equal(borough('Larch Grove'), 'Kingston'); assert.equal(borough('Hollinsmere'), 'Merton')
  assert.deepEqual(r.skipped, ['“Kingston” (a heading, not a record)', '“Merton” (a heading, not a record)'])
  // A row with anything else on it is a record, whatever its name.
  const two = B.readRecords([{ name: 'Sheet1', rows: [['School', 'Postcode'], ['Kingston', 'KT1 1AA'], ['Tolbrook', 'KT2 2BB']], banners: [] }], [{ ...mapped(['Kingston']), columns: { name: 0, postcode: 1 } }])
  assert.deepEqual(two.found.schools.map(s => s.name), ['Kingston', 'Tolbrook'])
})

test('3. a heading above the first record counts too; a school the AI calls a heading is never lost', () => {
  const r = B.readRecords(sheets(), [{ ...mapped(['Kingston', "King's Oak", 'Corpus Christi']), first_data_row: 2 }])
  const f = n => r.found.schools.find(s => s.name === n)
  assert.ok(f("King's Oak") && f('Corpus Christi')); assert.equal(f('Kingston'), undefined)
  assert.equal(f("King's Oak").borough, 'Kingston')
  // Only a list of schools has area headings: nobody is dropped from any other tab.
  const people = B.readRecords([{ name: 'Sheet1', rows: [['Name'], ['Paul Kingston'], ['Merton']], banners: [] }], [{ sheet: 'Sheet1', category: 'families', header_row: 0, columns: { guardian_name: 0 }, headings: ['Merton'] }])
  assert.equal(people.found.families.length, 2)
})

test('3. the AI is shown every one-cell row, not just the first 15', () => {
  assert.match(mapSample(sheets()[0]), /rows with one cell filled[\s\S]*\n1: Kingston\n[\s\S]*\n12: Merton\n/)
  assert.ok(!/one cell filled/.test(mapSample({ name: 'x', rows: [['School', 'Postcode'], ['A', 'B']] })))
})

test('3. the AI’s plans are read whatever it says around them; a corrected answer wins', () => {
  const j = h => JSON.stringify({ plans: [{ sheet: 'Sheet1', category: 'schools', reason: 'a "}" in text', headings: h }] })
  assert.deepEqual(readPlansJson('```json\n' + j(['A']) + '\n```').plans[0].headings, ['A'])
  assert.deepEqual(readPlansJson(j(['A', 'B']) + '\n\nWait, {let me} reconsider.\n' + j(['A'])).plans[0].headings, ['A'])
  assert.deepEqual(readPlansJson(j(['A']) + '\nOnly A is an area.').plans[0].headings, ['A'])
  assert.equal(readPlansJson('No tabs here.'), null); assert.equal(readPlansJson(j(['A']).slice(0, -3)), null)
})

test('3. a missed heading is flagged "might be a heading"; a names-only list isn’t flagged throughout', () => {
  const p = plan(B.payload(read([]).found), emptyExisting())
  assert.deepEqual(schools(p).counts, { new: 20, updated: 0, skipped: 0, review: 2 })
  assert.deepEqual(schools(p).rows.review.map(r => [r.label, r.notes[0]]), [['Kingston', MAYBE_HEADING], ['Merton', MAYBE_HEADING]])
  // Where the others have details, one with none stands out even if Lumio doesn't know the area.
  const rows = [{ name: 'Northvale' }, { name: 'Tolbrook', postcode: 'A1 1AA' }, { name: 'Ellerton', contact_email: 'a@b.example' }, { name: 'Dunmore Primary' }]
  assert.deepEqual([...maybeHeadings(rows)].map(r => r.name), ['Northvale'])
  // A template is never second-guessed.
  assert.equal(schools(plan({ schools: [{ name: 'Kingston' }] }, emptyExisting(), { aiRead: false })).counts.new, 1)
})

test('4. what changed is named: how many, when (UK time) and who ran the import', () => {
  const ex = lumio()
  const seen = readSeen(JSON.parse(JSON.stringify(seenNow(ex, '2026-12-17T12:35:00.000Z'))))
  assert.deepEqual(changesSince(ex, seen), [], 'nothing changed: only their own choices can differ, so no warning')
  const add = (name, at, batch) => ex.schools.push({ id: randomUUID(), name, created_at: at, import_batch_id: batch ?? null })
  add('One', '2026-12-17T12:41:05Z', 'imp-1'); add('Two', '2026-12-17T12:41:06Z', 'imp-1')
  assert.deepEqual(importsSince(ex, seen), ['imp-1'])
  assert.deepEqual(changesSince(ex, seen, { 'imp-1': 'Harry' }), ['2 schools were added at 12:41 by Harry'])
  add('Three', '2026-12-17T12:50:00Z'); ex.schools[0].updated_at = '2026-12-17T12:44:00Z'; ex.schools.splice(1, 1)
  assert.deepEqual(changesSince(ex, seen, { 'imp-1': 'Harry' }), ['2 schools were added at 12:41 by Harry', '1 school was added at 12:50', '1 school was edited at 12:44', '1 school was removed'])
  const summer = seenNow(emptyExisting(), '2026-07-01T10:00:00Z')
  assert.deepEqual(changesSince({ ...emptyExisting(), venues: [{ id: 'v', created_at: '2026-07-01T11:41:00Z' }] }, summer), ['1 venue was added at 12:41'])
  assert.equal(readSeen({ at: 'nope', rows: {} }), null); assert.equal(readSeen(undefined), null)
})

test('4. names: their own, else from the email, else none guessed', () => {
  assert.equal(whoName({ email: 'harry@example.com' }), 'Harry'); assert.equal(whoName({ email: 'harry.smith@example.com' }), 'Harry Smith')
  assert.equal(whoName({ email: 'x@y.z', user_metadata: { full_name: 'Harry S' } }), 'Harry S')
  assert.equal(whoName({ email: 'info@example.com' }), 'someone in your organisation'); assert.equal(whoName(null), 'someone in your organisation')
})

test('5. one breakdown: it adds up, and what’s written is what the button says', () => {
  const p = plan(B.payload(read([]).found), lumio())
  const o = schools(p).outcome
  assert.equal(o.added + o.updated, p.writes)
  assert.equal(o.added + o.updated + o.linked + o.unchanged + o.left, 22)
  assert.equal(outcomeLine(p.tables), '20 will be added · 2 linked to schools already in Lumio (not added)')
  assert.equal(outcomeLine(p.tables, true), '20 added · 2 linked to schools already in Lumio (not added)')
})

test('5. … for every table of the Brackenmoor file, first import and again', async () => {
  const { found } = B.readRecords(await B.readWorkbook(await B.workbookFile(B.asTemplate(await B.fixtureSheets()))))
  const total = (p, k) => p.tables.reduce((n, t) => n + t.outcome[k], 0)
  const first = plan(B.payload(found), emptyExisting(), { aiRead: false })
  assert.equal(total(first, 'added') + total(first, 'updated'), first.writes)
  const again = plan(B.payload(found), B.existingAfter(first), { aiRead: false })
  assert.equal(again.writes, 0)
  assert.match(outcomeLine(again.tables), /^\d+ already in Lumio, nothing to change/)
  for (const t of [...first.tables, ...again.tables]) assert.equal(Object.values(t.outcome).reduce((a, b) => a + b), Object.values(t.counts).reduce((a, b) => a + b), t.key)
})
