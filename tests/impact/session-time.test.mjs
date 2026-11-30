import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanDayTime, formatDayTime, sessionWindow, hhmm, onDay, nextSessionDates, hereOpen, readDay, timeReadable } from '../../src/lib/impact/session-time.ts'

test('the day never prints twice (the Lumio Test import: "Saturday 11:00" in both fields)', () => {
  assert.equal(formatDayTime('Saturday 11:00', 'Saturday 11:00'), 'Saturday 11:00')
  assert.equal(formatDayTime('Saturday', '11:00'), 'Saturday 11:00')
  assert.equal(formatDayTime('', 'Sat 10am-11am'), 'Saturday 10am-11am')
  assert.equal(formatDayTime('Sunday', '1pm-2pm'), 'Sunday 1pm-2pm')
  assert.equal(formatDayTime('Wednesdays', ''), 'Wednesday')
  assert.equal(formatDayTime(null, null), '')
  assert.deepEqual(cleanDayTime('Sunday 10:30', 'Sunday 10:30'), { day: 'Sunday', time: '10:30' })
  assert.equal(formatDayTime('Saturday', '10:00', ' · '), 'Saturday · 10:00')
})

test('days read in any common form', () => {
  for (const [v, d] of [['Saturday', 'Saturday'], ['sat', 'Saturday'], ['Saturdays', 'Saturday'], ['Wednesday', 'Wednesday'], ['Thurs', 'Thursday'], ['Tue', 'Tuesday'], ['Sun.', 'Sunday']]) assert.equal(readDay(v), d, v)
  assert.equal(readDay('10:00'), null)
})

test('session windows read the way Ten Project writes times (same as the database)', () => {
  const w = t => { const x = sessionWindow(t.time, t.mins); return x && `${hhmm(x.start)}-${hhmm(x.end)}` }
  assert.equal(w({ time: '1.30pm-2.30pm' }), '13:30-14:30')
  assert.equal(w({ time: '10am-11am' }), '10:00-11:00')
  assert.equal(w({ time: '11.30am-12.30pm' }), '11:30-12:30')
  assert.equal(w({ time: '1-2pm' }), '13:00-14:00')
  assert.equal(w({ time: '11:00', mins: 45 }), '11:00-11:45')
  assert.equal(w({ time: '9.30am' }), '09:30-10:30')
  assert.equal(w({ time: '' }), null)
  assert.equal(timeReadable('Saturday 10:00'), true)
  assert.equal(timeReadable('mornings'), false)
})

test('session dates: the venue’s weekday, skipping "no session" dates', () => {
  assert.equal(onDay('Saturday', '2026-12-05'), true)
  assert.equal(onDay('Saturday', '2026-12-06'), false)
  assert.deepEqual(nextSessionDates('Saturday', '2026-12-01', 3), ['2026-12-05', '2026-12-12', '2026-12-19'])
  assert.deepEqual(nextSessionDates('Sat', '2026-12-05', 2, new Set(['2026-12-12'])), ['2026-12-05', '2026-12-19'])
  assert.deepEqual(nextSessionDates(null, '2026-12-01', 3), [])
})

test('"We’re here" opens 30 minutes before the start and closes at the end (UK time)', () => {
  const at = hm => new Date(`2026-12-05T${hm}:00Z`)   // December: UK time = UTC
  assert.equal(hereOpen('10am-11am', null, at('09:29')), false)
  assert.equal(hereOpen('10am-11am', null, at('09:30')), true)
  assert.equal(hereOpen('10am-11am', null, at('11:00')), true)
  assert.equal(hereOpen('10am-11am', null, at('11:01')), false)
  assert.equal(hereOpen('11:00', 45, at('11:44')), true)
  assert.equal(hereOpen('', null, at('10:00')), false)
  // Summer: UK time is UTC+1.
  assert.equal(hereOpen('10am-11am', null, new Date('2026-06-06T09:15:00Z')), true)
  assert.equal(hereOpen('10am-11am', null, new Date('2026-06-06T08:15:00Z')), false)
})

test('the importer splits "Saturday 10:00" into day and time, from either column', async () => {
  await import('./brackenmoor.mjs')
  const { cleanForPlan } = await import('../../src/lib/impact/import-plan.ts')
  const v = cleanForPlan({ venues: [
    { name: 'Both Columns', session_day: 'Saturday 10:00', session_time: 'Saturday 10:00' },
    { name: 'Day Only', session_day: 'Sunday 10:30' },
    { name: 'Plain', session_day: 'Saturday', session_time: '11am-12pm' },
  ] }).venues
  const by = n => v.find(x => x.name === n)
  assert.deepEqual([by('Both Columns').session_day, by('Both Columns').session_time], ['Saturday', '10:00'])
  assert.deepEqual([by('Day Only').session_day, by('Day Only').session_time], ['Sunday', '10:30'])
  assert.deepEqual([by('Plain').session_day, by('Plain').session_time], ['Saturday', '11am-12pm'])
})

test('recent session dates: up to today, newest first, skipping "no session" dates', async () => {
  const { recentSessionDates } = await import('../../src/lib/impact/session-time.ts')
  assert.deepEqual(recentSessionDates('Saturday', '2026-12-12', 14), ['2026-12-12', '2026-12-05', '2026-11-28'])
  assert.deepEqual(recentSessionDates('Saturday', '2026-12-11', 7, new Set(['2026-12-05'])), [])
  assert.deepEqual(recentSessionDates('Sunday', '2026-12-12', 7), ['2026-12-06'])
})
