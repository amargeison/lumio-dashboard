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

test('allowance: fits → null; over today’s or this month’s → refused whole, with the numbers', () => {
  const a = Q.parseUsage(reply(37, 103))
  assert.equal(Q.allowanceProblem(a, 63), null, 'exactly what’s left fits')
  const day = Q.allowanceProblem(a, 64)
  assert.match(day, /^Not sent: this newsletter would go to 64 families, but the email account has 63 of today’s 100 emails left/)
  assert.match(day, /Nothing was sent/)
  assert.match(day, /shared with Lumio’s other services/)
  assert.match(day, /resets on Sunday 29 November at 00:00 UK time/)
  const month = Q.allowanceProblem(Q.parseUsage(reply(0, 2990)), 20)
  assert.match(month, /has 10 of this month’s 3,000 emails left/)
  assert.match(month, /resets on Tuesday 1 December at 00:00 UK time/)
  assert.match(Q.allowanceProblem(Q.parseUsage(reply(100, 200)), 1), /would go to 1 family, but the email account has 0 of today’s/)
  assert.equal(Q.allowanceProblem(Q.parseUsage(reply(500, 9000, [null, null])), 5000), null, 'a paid plan has no limit')
})
