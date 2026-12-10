// The weekend and conversation queries moved out of the portal's components into
// src/lib/impact (weekend-actions.ts, thread-actions.ts, member-actions.ts), so the web
// portal and the iPhone app's routes share them. These pin what they ask the database
// for and how they read the answer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const src = fileURLToPath(new URL('../../src/', import.meta.url))
registerHooks({
  resolve(spec, ctx, next) {
    const base = spec.startsWith('@/') ? src + spec.slice(2) : spec.startsWith('./') && ctx.parentURL?.includes('/src/') ? fileURLToPath(new URL(spec, ctx.parentURL)) : null
    if (base && !/\.tsx?$/.test(base) && existsSync(`${base}.ts`)) return next(pathToFileURL(`${base}.ts`).href, ctx)
    return base ? next(pathToFileURL(base).href, ctx) : next(spec, ctx)
  },
})
const W = await import('../../src/lib/impact/weekend-actions.ts')
const T = await import('../../src/lib/impact/thread-actions.ts')
const M = await import('../../src/lib/impact/member-actions.ts')

/** A stand-in for supabase-js: rpc answers from `rpcs`, tables from `tables`; every call is recorded. */
export function fakeDb({ rpcs = {}, tables = {}, errors = {} } = {}) {
  const calls = []
  const rpc = (name, args) => {
    calls.push(['rpc', name, args])
    if (errors[name]) return Promise.resolve({ data: null, error: { message: errors[name] } })
    const v = rpcs[name]
    return Promise.resolve({ data: typeof v === 'function' ? v(args) : v ?? null, error: null })
  }
  const from = table => {
    const q = { table, ops: [] }
    const b = {}
    for (const op of ['select', 'eq', 'in', 'is', 'not', 'order', 'limit', 'range', 'update', 'upsert', 'insert', 'delete', 'gte', 'lte', 'gt', 'lt']) b[op] = (...a) => { q.ops.push([op, ...a]); return b }
    b.maybeSingle = () => { q.single = true; return b }
    b.then = (ok, ko) => {
      calls.push(['from', table, q.ops])
      if (errors[table]) return Promise.resolve({ data: null, error: { message: errors[table] }, count: null }).then(ok, ko)
      let rows = tables[table] ?? []
      for (const [op, c, v] of q.ops) if (op === 'eq') rows = rows.filter(r => r[c] === v)
      const data = q.single ? rows[0] ?? null : rows
      return Promise.resolve({ data, error: null, count: rows.length }).then(ok, ko)
    }
    return b
  }
  return { rpc, from, calls }
}

const venue = { id: 'v1', name: 'Hartley Park', address: '1 Park Rd', postcode: 'ht1 2ab', session_day: 'Saturday', session_time: '10:00' }
const fam = (o = {}) => ({ family_id: 'f1', checkin_code: 'ABCD1234', waitlisted: false, venue, intents: [], ...o })

test('loadParentWeekend: no weekend row → null', async () => {
  assert.equal(await W.loadParentWeekend(fakeDb({ rpcs: { impact_parent_weekend: [] } }), '2026-12-12'), null)
  assert.equal(await W.loadParentWeekend(fakeDb({ rpcs: { impact_parent_weekend: [fam({ venue: null })] } }), '2026-12-12'), null)
})

test('loadParentWeekend: waiting list → no dates, no venue lookups', async () => {
  const db = fakeDb({ rpcs: { impact_parent_weekend: [fam({ waitlisted: true })] } })
  const r = await W.loadParentWeekend(db, '2026-12-12')
  assert.deepEqual({ status: r.status, upcoming: r.upcoming, hereOpen: r.hereOpen }, { status: 'running', upcoming: [], hereOpen: false })
  assert.equal(db.calls.length, 1)
})

test('loadParentWeekend: next dates skip "no session" days, today dropped once it has ended', async () => {
  const db = fakeDb({ rpcs: {
    impact_parent_weekend: [fam()],
    impact_weekend_venues: [{ id: 'v1', as: 'parent', status: 'running', session_minutes: 60, town: 'Hartley', no_session: ['2026-12-19'] }],
  } })
  // Saturday 12 Dec 2026, 14:00 UK: the 10:00–11:00 session is over.
  const r = await W.loadParentWeekend(db, '2026-12-12', undefined, new Date('2026-12-12T14:00:00Z'))
  assert.deepEqual(r.upcoming.slice(0, 2), ['2026-12-26', '2027-01-02'])
  assert.equal(r.town, 'Hartley')
  assert.equal(r.hereOpen, false)
  assert.equal(r.tapped, null)
  // During the session: today is first and "We're here" is open.
  const during = await W.loadParentWeekend(db, '2026-12-12', undefined, new Date('2026-12-12T10:15:00Z'))
  assert.equal(during.upcoming[0], '2026-12-12')
  assert.equal(during.hereOpen, true)
})

test('loadParentWeekend: a family id picks that family (a parent at two orgs)', async () => {
  const db = fakeDb({ rpcs: { impact_parent_weekend: [fam(), fam({ family_id: 'f2', checkin_code: 'ZZZZ9999' })], impact_weekend_venues: [] } })
  assert.equal((await W.loadParentWeekend(db, '2026-12-12')).w.checkin_code, 'ABCD1234')
  assert.equal((await W.loadParentWeekend(db, '2026-12-12', 'f2')).w.checkin_code, 'ZZZZ9999')
  assert.equal(await W.loadParentWeekend(db, '2026-12-12', 'nope'), null)
})

test('weekend writes call the same RPCs with the same arguments', async () => {
  const db = fakeDb()
  await W.setParentIntent(db, 'f1', '2026-12-12', true)
  await W.sayWereHere(db, 'v1', ['c1'])
  await W.pickParentVenue(db, 'v1')
  await W.loadWeekendRegister(db, 'v1', '2026-12-12')
  await W.weekendMark(db, 's1', 'c1', false)
  await W.registerChildDetails(db, 's1', 'c1')
  await W.weekendWalkIn(db, 's1', 'Sam Lee', 'sam@example.test', [' Ada Lee ', '', 'Bo Lee'])
  assert.deepEqual(db.calls.map(c => c.slice(1)), [
    ['impact_parent_set_intent', { p_family: 'f1', p_date: '2026-12-12', p_coming: true }],
    ['impact_weekend_here', { p_venue: 'v1', p_children: ['c1'] }],
    ['impact_parent_pick_venue', { p_venue: 'v1' }],
    ['impact_weekend_register', { p_venue: 'v1', p_date: '2026-12-12' }],
    ['impact_weekend_mark', { p_session: 's1', p_child: 'c1', p_present: false }],
    ['impact_register_child', { p_session: 's1', p_child: 'c1' }],
    ['impact_weekend_walk_in', { p_session: 's1', p_guardian: 'Sam Lee', p_email: 'sam@example.test', p_children: ['Ada Lee', 'Bo Lee'] }],
  ])
})

test('loadVenueChoices: an error reads as none', async () => {
  assert.deepEqual(await W.loadVenueChoices(fakeDb({ errors: { impact_parent_venue_choices: 'x' } })), [])
})

test('loadWeekendVenues: a coach gets only the venues they run, with "no session" dates', async () => {
  const db = fakeDb({ rpcs: { impact_weekend_venues: [
    { id: 'v1', name: 'A', session_day: 'Saturday 10:00', session_time: 'Saturday 10:00', as: 'coach', no_session: ['2026-12-19'], status: 'running' },
    { id: 'v2', name: 'B', session_day: 'Sunday', session_time: '09:00', as: 'parent', no_session: [], status: 'running' },
  ] } })
  const r = await W.loadWeekendVenues(db, 'hq1', true)
  assert.deepEqual(r.venues.map(v => [v.id, v.session_day, v.session_time]), [['v1', 'Saturday', '10:00']])
  assert.deepEqual([...r.off], ['v1|2026-12-19'])
  assert.deepEqual(db.calls[0].slice(1), ['impact_weekend_venues', { p_hq: 'hq1' }])
  assert.deepEqual(await W.loadWeekendVenues(fakeDb({ errors: { impact_weekend_venues: 'no' } }), 'hq1', true), { error: 'Your venues couldn’t be loaded.' })
})

test('loadWeekendVenues: HQ reads its own venue rows and exceptions only', async () => {
  const db = fakeDb({ tables: {
    tp_venues: [{ id: 'v1', hq_id: 'hq1', name: 'A', session_day: 'Saturday', session_time: '10:00' }, { id: 'v9', hq_id: 'other', name: 'Z' }],
    tp_venue_exceptions: [{ hq_id: 'hq1', venue_id: 'v1', on_date: '2026-12-26' }],
  } })
  const r = await W.loadWeekendVenues(db, 'hq1', false)
  assert.deepEqual(r.venues.map(v => v.id), ['v1'])
  assert.deepEqual([...r.off], ['v1|2026-12-26'])
})

test('loadVenuePlace: HQ row first, else the coach’s own venue', async () => {
  assert.deepEqual(await W.loadVenuePlace(fakeDb({ tables: { tp_venues: [{ id: 'v1', address: '1 Rd', town: 'T', postcode: 'P' }] } }), 'v1'), { id: 'v1', address: '1 Rd', town: 'T', postcode: 'P' })
  assert.deepEqual(await W.loadVenuePlace(fakeDb({ rpcs: { impact_weekend_venues: [{ id: 'v1', address: '2 Rd', town: null, postcode: null }] } }), 'v1'), { id: 'v1', address: '2 Rd', town: null, postcode: null })
})

test('coach threads: only theirs at this org; no keys → no message query', async () => {
  const db = fakeDb({ tables: { impact_threads: [], impact_messages: [] } })
  assert.deepEqual(await T.loadCoachThreads(db, 'hq1', 's1'), [])
  assert.deepEqual(await T.loadCoachThreadMessages(db, 'hq1', []), [])
  assert.equal(db.calls.length, 1)
  const ops = db.calls[0][2]
  assert.deepEqual(ops.filter(o => o[0] === 'eq'), [['eq', 'hq_id', 'hq1'], ['eq', 'assigned_staff_id', 's1']])
  await assert.rejects(T.loadCoachThreads(fakeDb({ errors: { impact_threads: 'denied' } }), 'hq1', 's1'), /denied/)
})

test('HQ inbox: unread count and mark read stay inside the org', async () => {
  const db = fakeDb({ tables: { impact_messages: [{ hq_id: 'hq1', direction: 'in' }, { hq_id: 'hq1', direction: 'in' }, { hq_id: 'hq2', direction: 'in' }] } })
  assert.equal(await T.unreadCount(db, 'hq1'), 2)
  await T.markThreadRead(db, 'hq1', 'fam:f1', new Date('2026-12-10T09:00:00Z'))
  const ops = db.calls.at(-1)[2]
  assert.deepEqual(ops[0], ['update', { read_at: '2026-12-10T09:00:00.000Z' }])
  assert.deepEqual(ops.filter(o => o[0] === 'eq').map(o => o[1]), ['hq_id', 'thread_key', 'direction'])
})

test('parent: messages for this org and family, reply and consents', async () => {
  const db = fakeDb({ rpcs: { impact_parent_consents: [{ opt_in_email: true }, { opt_in_email: false }] } })
  await M.loadParentMessages(db, 'hq1', 'f1')
  assert.deepEqual(db.calls[0][2].filter(o => o[0] === 'eq'), [['eq', 'hq_id', 'hq1'], ['eq', 'family_id', 'f1']])
  await M.parentReply(db, 'f1', 'Hello')
  assert.deepEqual(db.calls[1].slice(1), ['impact_parent_reply', { p_family: 'f1', p_body: 'Hello' }])
  assert.deepEqual(await M.loadParentConsents(db), { opt_in_email: true })
  await assert.rejects(M.parentReply(fakeDb({ errors: { impact_parent_reply: 'nope' } }), 'f1', 'x'), /nope/)
})
