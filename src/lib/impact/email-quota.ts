// The Resend account's sending allowance, across everything that uses it (Coach, Impact
// and Lumio's other services share one account), read from Resend's own usage API, so
// sends made anywhere on the account count. On the free plan that's 100 a day and 3,000
// a month (received emails count too); a paid plan reports no limit.
//
// Bulk email (newsletters and automations) may not use the last RESERVE of either
// allowance: that headroom is kept for sign-in codes, invites, replies and contact forms,
// which never call this check and are never blocked by it. A newsletter (or a run of
// automations) that would go over what's left is refused whole: never a partial send. If
// the allowance can't be read, bulk email isn't sent either.
//
// IMPACT_COMMS_DRY_USAGE='{"daily":95,"monthly":10}' (local dry runs only, ignored unless
// IMPACT_COMMS_DRY=on) stands in for Resend's figures, with the free plan's limits.

export interface AllowancePeriod { used: number; limit: number | null; resetsAt: string | null }
export interface Allowance { daily: AllowancePeriod; monthly: AllowancePeriod; checkedAt: string; simulated?: boolean }

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null)
const period = (v: unknown): AllowancePeriod | null => {
  const o = (v ?? null) as Record<string, unknown> | null
  if (!o || typeof o !== 'object') return null
  const used = num(o.used)
  if (used === null) return null
  return { used, limit: num(o.limit), resetsAt: typeof o.resets_at === 'string' ? o.resets_at : null }
}

/** Reads Resend's GET /usage reply into an Allowance, or null if it isn't one. */
export function parseUsage(j: unknown, at = new Date()): Allowance | null {
  const e = ((j ?? {}) as { emails?: { daily?: unknown; monthly?: unknown } }).emails
  const daily = period(e?.daily), monthly = period(e?.monthly)
  return daily && monthly ? { daily, monthly, checkedAt: at.toISOString() } : null
}

let cache: { at: number; value: Allowance } | null = null

/** The account's allowance now (cached for 20 seconds), or why it couldn't be read. */
export async function emailAllowance(fresh = false): Promise<Allowance | { error: string }> {
  if (process.env.IMPACT_COMMS_DRY === 'on' && process.env.IMPACT_COMMS_DRY_USAGE) {
    try {
      const f = JSON.parse(process.env.IMPACT_COMMS_DRY_USAGE) as { daily?: number; monthly?: number }
      return { daily: { used: f.daily ?? 0, limit: 100, resetsAt: null }, monthly: { used: f.monthly ?? 0, limit: 3000, resetsAt: null }, checkedAt: new Date().toISOString(), simulated: true }
    } catch { return { error: 'IMPACT_COMMS_DRY_USAGE isn’t valid JSON.' } }
  }
  if (!fresh && cache && Date.now() - cache.at < 20_000) return cache.value
  const key = process.env.RESEND_API_KEY
  if (!key) return { error: 'Email is not set up on this server.' }
  try {
    const res = await fetch('https://api.resend.com/usage', { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (!res.ok) return { error: `Resend didn’t give the sending allowance (${res.status}).` }
    const value = parseUsage(await res.json())
    if (!value) return { error: 'Resend’s sending allowance couldn’t be read.' }
    cache = { at: Date.now(), value }
    return value
  } catch {
    return { error: 'Resend couldn’t be reached to check the sending allowance.' }
  }
}

/** Kept back from bulk email for essential emails (sign-in codes, invites, replies, contact forms). */
export const RESERVE = { daily: 25, monthly: 300 } as const

/** What's left of a period; with `reserve`, what's left for bulk email after keeping that back. */
export const allowanceLeft = (p: AllowancePeriod, reserve = 0) => (p.limit === null ? Infinity : Math.max(0, p.limit - reserve - p.used))
/** What bulk email may still send now: the smaller of today's and this month's, after the reserve. */
export const bulkLeft = (a: Allowance) => Math.min(allowanceLeft(a.daily, RESERVE.daily), allowanceLeft(a.monthly, RESERVE.monthly))

const resetText = (iso: string | null, monthly: boolean) => {
  if (!iso) return monthly ? 'at the start of next month' : 'at midnight (UTC)'
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return monthly ? 'at the start of next month' : 'at midnight (UTC)'
  // Resend resets just before midnight UTC; say the moment after.
  const next = new Date(d.getTime() + 1000)
  return `on ${next.toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })} UK time`
}

/** The period that stops `count` bulk emails now (today's first), or null if they fit after the reserve. */
export function allowanceBlock(a: Allowance, count: number): { period: 'daily' | 'monthly'; left: number; limit: number; reserve: number; resetsAt: string | null } | null {
  const n = Math.max(0, Math.floor(count))
  for (const period of ['daily', 'monthly'] as const) {
    const p = a[period], left = allowanceLeft(p, RESERVE[period])
    if (n > left) return { period, left, limit: p.limit!, reserve: RESERVE[period], resetsAt: p.resetsAt }
  }
  return null
}

/** Why sending this newsletter to `count` families now would go over what bulk email may use, or null if it fits. */
export function allowanceProblem(a: Allowance, count: number): string | null {
  const b = allowanceBlock(a, count)
  if (!b) return null
  const n = Math.max(0, Math.floor(count))
  const fam = `${n.toLocaleString('en-GB')} ${n === 1 ? 'family' : 'families'}`
  const label = b.period === 'daily' ? 'today’s' : 'this month’s'
  return `Not sent: this newsletter would go to ${fam}, but only ${b.left.toLocaleString('en-GB')} of ${label} ${b.limit.toLocaleString('en-GB')} emails are left for newsletters `
    + `(the last ${b.reserve.toLocaleString('en-GB')} are kept for sign-in codes and other essential emails, and the account is shared with Lumio’s other services). `
    + `Nothing was sent. Choose a smaller audience, or send it after the allowance resets ${resetText(b.resetsAt, b.period === 'monthly')}.`
}
