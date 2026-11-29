// The Resend account's sending allowance: read from Resend's usage reply, and a
// newsletter that wouldn't fit what's left is refused whole (never a partial send).
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'   // registers the @/ import hooks

const Q = await import('../../src/lib/impact/email-quota.ts')

const reply = (daily, monthly, limits = [100, 3000]) => ({ object: 'usage', emails: {
  daily: { used: daily, limit: limits[0], sent: daily, received: 0, resets_at: '2026-11-28T23:59:59.999Z' },
  monthly: { used: monthly, limit: limits[1], sent: monthly, received: 0, resets_at: '2026-11-30T23:59:59.999Z' } } })

test('usage: Resend’s reply read; anything else is not an allowance', () => {
  const a = Q.parseUsage(reply(2, 103))
  assert.deepEqual(a.daily, { used: 2, limit: 100, resetsAt: '2026-11-28T23:59:59.999Z' })
  assert.equal(a.monthly.used, 103)
  assert.equal(Q.parseUsage({}), null)
  assert.equal(Q.parseUsage({ emails: { daily: { used: 'lots' }, monthly: { used: 1 } } }), null)
  assert.equal(Q.parseUsage(null), null)
  const paid = Q.parseUsage(reply(500, 9000, [null, null]))
  assert.equal(paid.daily.limit, null)
  assert.equal(Q.allowanceLeft(paid.daily), Infinity)
})

test('allowance: the reserve is kept for essential emails; bulk that won’t fit is refused whole, with the numbers', () => {
  assert.deepEqual(Q.RESERVE, { daily: 25, monthly: 300 })
  const a = Q.parseUsage(reply(37, 103))
  assert.equal(Q.bulkLeft(a), 38, '100 − 25 kept back − 37 used')
  assert.equal(Q.allowanceProblem(a, 38), null, 'exactly what’s left for bulk fits')
  const day = Q.allowanceProblem(a, 39)
  assert.match(day, /^Not sent: this newsletter would go to 39 families, but only 38 of today’s 100 emails are left for newsletters/)
  assert.match(day, /the last 25 are kept for sign-in codes and other essential emails/)
  assert.match(day, /Nothing was sent/)
  assert.match(day, /resets on Sunday 29 November at 00:00 UK time/)
  const month = Q.allowanceProblem(Q.parseUsage(reply(0, 2690)), 20)
  assert.match(month, /only 10 of this month’s 3,000 emails are left for newsletters \(the last 300 are kept/)
  assert.match(month, /resets on Tuesday 1 December at 00:00 UK time/)
  assert.match(Q.allowanceProblem(Q.parseUsage(reply(75, 200)), 1), /would go to 1 family, but only 0 of today’s/, 'at 75 used, the last 25 are off limits')
  assert.deepEqual(Q.allowanceBlock(Q.parseUsage(reply(80, 200)), 1), { period: 'daily', left: 0, limit: 100, reserve: 25, resetsAt: '2026-11-28T23:59:59.999Z' })
  assert.equal(Q.allowanceBlock(Q.parseUsage(reply(10, 200)), 0), null)
  assert.equal(Q.allowanceProblem(Q.parseUsage(reply(500, 9000, [null, null])), 5000), null, 'a paid plan has no limit')
  assert.equal(Q.bulkLeft(Q.parseUsage(reply(500, 9000, [null, null]))), Infinity)
})
