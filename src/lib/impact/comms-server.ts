// Communications, server side: loading an org's audience data and newsletter facts, and
// sending a newsletter. Shared by the HQ routes (/api/impact/comms/*) and the scheduler
// (/api/cron/impact-comms) so a scheduled send is the same as "Send now".
//
// Every query matches hq_id, including those made with the service role.
//
// IMPACT_COMMS_DRY=on (local testing only, never set on the server) sends nothing to
// Resend: each email gets a made-up provider id instead, so statuses and webhooks can
// be tested end to end without mailing anyone.
//
// IMPACT_SENDING_OFF=ten-project,…  orgs that may build newsletters and automations and
// send themselves tests, but send nothing to families: no newsletter, no automation (until
// they move over from their old mailing tool). Server-side only: nothing in the portal can
// change it. (The old name, IMPACT_NEWSLETTER_SENDING_OFF, is still read too.)
//
// Every send to families first checks the Resend account's allowance (email-quota.ts):
// one that would go over it is refused before anything is sent.

import { venuePlace } from './venue-place'
import type { SupabaseClient } from '@supabase/supabase-js'
import { audienceMembers, parseAudience, type Audience, type AudienceData, type AudienceFamily } from './audiences'
import { planRecipients, runBatches, countStatuses, type OutEmail } from './campaign-send'
import { unsubscribeToken, verifiedSender } from './comms-rules'
import { impactReplyTo } from './inbound'
import { cleanSections, footerAddress, renderNewsletter, type NewsletterDraft } from './newsletter'
import { cleanWeekly, renderWeekly, weeklyProblem, type WeeklyData } from './weekly'
import { loadWeeklyData } from './weekly-server'
import { brandFor, type ImpactOrgSettings } from './org'
import { addDays } from './comms-settings'
import type { NewsletterFacts } from './ai-prompt'
import { allowanceBlock, allowanceProblem, emailAllowance, RESERVE } from './email-quota'
import { formatDayTime } from './session-time'
import type { Purpose } from './comms-consent'
import { isTestAddress } from './comms-consent'

export const SITE = 'https://www.lumiosports.com'
export const commsDry = () => process.env.IMPACT_COMMS_DRY === 'on'

/** May this org send newsletters to families? (Tests to the HQ are always allowed.) */
const offList = () => [process.env.IMPACT_SENDING_OFF, process.env.IMPACT_NEWSLETTER_SENDING_OFF].flatMap(v => (v ?? '').split(',')).map(x => x.trim()).filter(Boolean)
/** May this org send newsletters or automations to families? (Tests to the HQ are always allowed.) */
export const sendingAllowed = (slug: string) => !offList().includes(slug)
export const SENDING_OFF_MESSAGE = 'Sending to families is switched off for this organisation for now: no newsletters and no automated emails go out. You can still build them and send yourself tests. Lumio will switch sending on when you move over from your old mailing tool.'

/** Would sending `count` emails now fit the account's allowance? Null if so, else why not. Dry runs skip it unless a test usage is set. */
export async function allowanceCheck(count: number): Promise<string | null> {
  if (commsDry() && !process.env.IMPACT_COMMS_DRY_USAGE) return null
  const a = await emailAllowance(true)
  if ('error' in a) return `Not sent: ${a.error} Nothing was sent; try again in a few minutes.`
  return allowanceProblem(a, count)
}

/**
 * Automations: may a run of `count` emails go now? Null if so; otherwise why not, and
 * until when it waits. Over the allowance (after the reserve), the whole run is held
 * until the next daily reset, then tried again: never a partial batch. Held state is
 * kept in this process; a restart just checks again.
 */
const automationHolds = new Map<string, { until: number; reason: string }>()
export async function automationHold(hqId: string, count: number, opts: { dry?: boolean; now?: number } = {}): Promise<{ reason: string; until: string | null } | null> {
  if (!count) return null
  if (commsDry() && !process.env.IMPACT_COMMS_DRY_USAGE) return null
  const now = opts.now ?? Date.now()
  const held = automationHolds.get(hqId)
  if (held && held.until > now) return { reason: held.reason, until: new Date(held.until).toISOString() }
  const a = await emailAllowance(true)
  if ('error' in a) return { reason: `${a.error} Automations wait until it can be checked.`, until: null }
  const b = allowanceBlock(a, count)
  if (!b) { automationHolds.delete(hqId); return null }
  const fits = b.limit - b.reserve
  const reason = `Held: ${count} automation ${count === 1 ? 'email' : 'emails'} due, but only ${b.left} of ${b.period === 'daily' ? 'today’s' : 'this month’s'} allowance is left for bulk email (the last ${b.reserve} are kept for sign-in codes and other essential emails). None were sent; they’ll be tried again tomorrow.`
    + (count > fits ? ` This run is bigger than a whole ${b.period === 'daily' ? 'day’s' : 'month’s'} allowance for bulk email (${fits}), so it can’t go until fewer are due.` : '')
  // Retry after Resend's next daily reset (just before midnight UTC); never sooner than an hour.
  const daily = Date.parse(a.daily.resetsAt ?? '')
  const until = Math.max(now + 3_600_000, Number.isFinite(daily) ? daily + 1000 : now + 86_400_000)
  if (!opts.dry) automationHolds.set(hqId, { until, reason })
  return { reason, until: new Date(until).toISOString() }
}
export const BULK_RESERVE = RESERVE

/** Before "Send now" claims a newsletter: how many emails it would send, or why it can't go. Changes nothing. */
export async function sendPreflight(service: SupabaseClient, org: OrgRow, audience: unknown): Promise<{ count: number } | { error: string }> {
  if (!sendingAllowed(org.slug)) return { error: SENDING_OFF_MESSAGE }
  const a = parseAudience(audience) as Audience | null
  if (!a) return { error: 'Choose who this is for.' }
  const data = await loadAudienceData(service, org.hq_id)
  const count = planRecipients(audienceMembers(a, data, ukToday())).filter(p => p.status === 'queued').length
  if (!count) return { error: 'Nobody in this audience can be emailed.' }
  const problem = await allowanceCheck(count)
  return problem ? { error: problem } : { count }
}

export const FAMILY_COLS = 'id, guardian_name, email, phone, consent_data, opt_in_email, opt_in_sms, opt_in_app, unsubscribed_at, marketing_unsubscribed_at, data_consent_self_at, email_bounced_at, source, community_venue_id, created_at, signed_up_at, lapsed_at, waitlisted_at, import_batch_id'

async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, label: string): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999)
    if (error) throw new Error(`${label}: ${error.message}`)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}

/** Each family's first weekend visit (a child marked present at a weekend session), YYYY-MM-DD:
 *  when an imported family joined (community.joinedDate). */
export async function loadFirstVisits(db: SupabaseClient, hqId: string, children: { id: string; family_id: string | null }[]): Promise<Map<string, string>> {
  const sessions = await all<{ id: string; session_date: string }>((a, b) => db.from('tp_sessions').select('id, session_date').eq('hq_id', hqId).eq('kind', 'weekend').order('id').range(a, b), 'tp_sessions')
  const dateOf = new Map(sessions.map(s => [s.id, s.session_date]))
  const familyOf = new Map(children.map(c => [c.id, c.family_id]))
  const out = new Map<string, string>()
  const ids = sessions.map(s => s.id)
  for (let i = 0; i < ids.length; i += 200) {
    const marks = await all<{ session_id: string; child_id: string }>((a, b) => db.from('tp_attendance').select('session_id, child_id').eq('hq_id', hqId).eq('present', true).in('session_id', ids.slice(i, i + 200)).order('id').range(a, b), 'tp_attendance')
    for (const m of marks) {
      const fam = familyOf.get(m.child_id), d = dateOf.get(m.session_id)
      if (fam && d && (!out.has(fam) || d < out.get(fam)!)) out.set(fam, d)
    }
  }
  return out
}

export async function loadAudienceData(db: SupabaseClient, hqId: string): Promise<AudienceData> {
  const [families, children, members, schools, venues, last, orgRow] = await Promise.all([
    all<AudienceFamily>((a, b) => db.from('tp_families').select(FAMILY_COLS).eq('hq_id', hqId).is('erased_at', null).order('id').range(a, b), 'tp_families'),
    all<{ id: string; family_id: string | null; school_id: string | null }>((a, b) => db.from('tp_children').select('id, family_id, school_id').eq('hq_id', hqId).order('id').range(a, b), 'tp_children'),
    all<{ family_id: string | null }>((a, b) => db.from('impact_members').select('family_id').eq('hq_id', hqId).eq('role', 'parent').not('accepted_at', 'is', null).is('revoked_at', null).order('id').range(a, b), 'impact_members'),
    db.from('tp_schools').select('id, name').eq('hq_id', hqId).order('name'),
    db.from('tp_venues').select('id, name').eq('hq_id', hqId).order('name'),
    db.from('impact_campaigns').select('id').eq('hq_id', hqId).eq('kind', 'newsletter').eq('status', 'sent').order('sent_at', { ascending: false }).limit(1),
    db.from('impact_orgs').select('settings').eq('hq_id', hqId).maybeSingle(),
  ])
  let openedLast = new Set<string>()
  const lastId = last.data?.[0]?.id as string | undefined
  if (lastId) {
    const opened = await all<{ family_id: string | null }>((a, b) => db.from('impact_campaign_recipients').select('family_id').eq('hq_id', hqId).eq('campaign_id', lastId).in('status', ['opened', 'unsubscribed']).order('id').range(a, b), 'impact_campaign_recipients')
    openedLast = new Set(opened.map(r => r.family_id).filter((x): x is string => !!x))
  }
  const firstVisit = await loadFirstVisits(db, hqId, children)
  return {
    families, children, firstVisit,
    loggedIn: new Set(members.map(m => m.family_id).filter((x): x is string => !!x)),
    openedLast,
    schools: (schools.data ?? []) as { id: string; name: string }[],
    venues: (venues.data ?? []) as { id: string; name: string }[],
    termDates: (orgRow.data?.settings as { termDates?: unknown } | null)?.termDates,
  }
}

export const ukToday = (at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(at)

/** The facts the newsletter AI may use: real sessions, venues, booklet week, pack, key dates. No people. */
export async function newsletterFacts(db: SupabaseClient, hqId: string, org: string, today = ukToday()): Promise<NewsletterFacts> {
  const [sessions, venues, schools, programmes, booklet, items, network] = await Promise.all([
    db.from('tp_sessions').select('session_date, kind, venue_id, programme_id').eq('hq_id', hqId).gte('session_date', addDays(today, -14)).lte('session_date', addDays(today, 21)).order('session_date').limit(200),
    db.from('tp_venues').select('id, name, address, town, postcode, session_day, session_time').eq('hq_id', hqId).order('name'),
    db.from('tp_schools').select('id, name').eq('hq_id', hqId),
    db.from('tp_programmes').select('id, school_id, venue_id, current_week, status').eq('hq_id', hqId),
    db.from('tp_booklet').select('weeks').eq('hq_id', hqId).maybeSingle(),
    db.from('tp_pack_items').select('name').eq('hq_id', hqId).eq('active', true).order('sort'),
    db.from('impact_reference_content').select('content').eq('key', 'sport_network').maybeSingle(),
  ])
  const vName = new Map((venues.data ?? []).map(v => [v.id as string, v.name as string]))
  const sName = new Map((schools.data ?? []).map(s => [s.id as string, s.name as string]))
  const progs = (programmes.data ?? []) as { id: string; school_id: string | null; venue_id: string | null; current_week: number | null; status: string | null }[]
  const line = (s: { session_date: string; kind: string; venue_id: string | null; programme_id: string | null }) => {
    const p = progs.find(x => x.id === s.programme_id)
    return { date: s.session_date, kind: (s.kind === 'weekend' ? 'weekend' : 'school') as 'school' | 'weekend', venue: vName.get(s.venue_id ?? p?.venue_id ?? '') ?? null, school: p?.school_id ? sName.get(p.school_id) ?? null : null }
  }
  const rows = (sessions.data ?? []) as { session_date: string; kind: string; venue_id: string | null; programme_id: string | null }[]
  const week = Math.max(0, ...progs.filter(p => p.status !== 'complete').map(p => p.current_week ?? 0))
  const weeks = ((booklet.data?.weeks ?? []) as { week?: number; title?: string; focus?: string; home_task?: string }[])
  const b = week ? weeks.find(w => w.week === week) : undefined
  const timeline = ((network.data?.content as { timeline?: { when?: unknown; label?: unknown }[] } | null)?.timeline ?? [])
  return {
    org, today,
    ran: rows.filter(s => s.session_date < today).map(line).slice(-12),
    coming: rows.filter(s => s.session_date >= today).map(line).slice(0, 12),
    venues: (venues.data ?? []).map(v => ({ name: v.name as string, when: formatDayTime(v.session_day as string | null, v.session_time as string | null) || null, where: venuePlace(v as { address: string | null; town: string | null; postcode: string | null }) || null })),
    booklet: b ? { week, title: String(b.title ?? '').slice(0, 120), focus: String(b.focus ?? '').slice(0, 200), homeTask: String(b.home_task ?? '').slice(0, 300) } : null,
    pack: (items.data ?? []).map(i => String(i.name)).slice(0, 12),
    keyDates: timeline.filter(t => typeof t.when === 'string' && typeof t.label === 'string').map(t => ({ when: String(t.when).slice(0, 40), label: String(t.label).slice(0, 160) })).slice(0, 8),
  }
}

/** A family's own link: k=m turns off marketing only; k=all (a service email's "Stop these emails") all non-essential email. */
export const unsubscribeUrlFor = (familyId: string, secret: string, purpose: Purpose) =>
  `${SITE}/api/impact/unsubscribe?t=${encodeURIComponent(unsubscribeToken(familyId, secret))}&k=${purpose === 'service' ? 'all' : 'm'}`

export interface OrgRow { hq_id: string; slug: string; settings: ImpactOrgSettings | null }

export interface Mailer {
  from: string
  replyTo: string | null
  /** One email per family: its own unsubscribe link (marketing: news only; service: "Stop these emails"). */
  build: (f: AudienceFamily, d: NewsletterDraft, purpose?: Purpose) => OutEmail
  /** One email per family from any renderer, with the family's own unsubscribe link. */
  buildWith: (f: AudienceFamily, subject: string, render: (unsubscribeUrl: string) => { html: string; text: string }, purpose?: Purpose) => OutEmail
  send: (batch: OutEmail[]) => Promise<{ ids: (string | null)[] } | { error: string }>
}

/** How this org sends email from this server, or why it can't. */
export async function mailerFor(org: OrgRow): Promise<Mailer | { error: string }> {
  const brand = brandFor(org.slug, org.settings)
  const dry = commsDry()
  const address = verifiedSender(org.slug, process.env.IMPACT_EMAIL_SENDERS) ?? (dry ? 'dry-run@example.invalid' : null)
  if (!address) return { error: 'No verified sending address for this organisation yet.' }
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) return { error: 'Unsubscribe links aren’t set up on this server.' }
  const key = process.env.RESEND_API_KEY
  if (!key && !dry) return { error: 'Email is not set up on this server.' }
  const from = `${brand.org.replace(/["<>\\]/g, '')} <${address}>`
  const replyTo = impactReplyTo(org.slug)
  const footer = { org: brand.org, address: footerAddress(org.settings ?? {}), sender: address }
  const buildWith: Mailer['buildWith'] = (f, subject, render, purpose = 'marketing') => {
    const unsubscribe = unsubscribeUrlFor(f.id, secret, purpose)
    const { html, text } = render(unsubscribe)
    return { to: (f.email ?? '').trim(), subject, html, text, headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }
  }
  const build = (f: AudienceFamily, d: NewsletterDraft, purpose: Purpose = 'marketing'): OutEmail => buildWith(f, d.subject, u => renderNewsletter(d, footer, u, purpose), purpose)
  const resend = key && !dry ? new (await import('resend')).Resend(key) : null
  const send: Mailer['send'] = async batch => {
    if (!resend) return { ids: batch.map(() => `dry_${crypto.randomUUID()}`) }
    // Test addresses (example.com, .test…) are never sent to: they get a placeholder id.
    const real = batch.map((m, i) => ({ m, i })).filter(x => !isTestAddress(x.m.to))
    const out: (string | null)[] = batch.map(m => (isTestAddress(m.to) ? `test_${crypto.randomUUID()}` : null))
    if (!real.length) return { ids: out }
    const { data, error } = await resend.batch.send(real.map(({ m }) => ({ from, to: m.to, subject: m.subject, html: m.html, text: m.text, headers: m.headers, ...(replyTo ? { replyTo } : {}) })))
    if (error) return { error: error.message }
    const ids = ((data as { data?: { id?: string }[] } | null)?.data ?? []).map(x => x?.id ?? null)
    real.forEach(({ i }, n) => { out[i] = ids[n] ?? null })
    return { ids: out }
  }
  return { from, replyTo, build, buildWith, send }
}

export interface CampaignRow { id: string; hq_id: string; status: string; subject: string | null; preheader: string | null; sections: unknown; audience: unknown; scheduled_at: string | null; layout?: string | null; content?: unknown }
export const CAMPAIGN_COLS = 'id, hq_id, status, subject, preheader, sections, audience, scheduled_at, layout, content'

/**
 * Sends (or carries on sending) one newsletter with the service role. The campaign must
 * already be 'sending' — the caller claimed it. First call: works out the audience and
 * writes the recipient rows. Every call: sends up to `max` of the queued rows. When none
 * are left: 'sent', with counts. Returns what it did.
 */
export async function continueSend(service: SupabaseClient, org: OrgRow, c: CampaignRow, max = 1000): Promise<{ sent: number; failed: number; skipped: number; left: number; done: boolean; error?: string }> {
  const fail = async (error: string) => {
    await service.from('impact_campaigns').update({ status: 'failed', error: error.slice(0, 500), updated_at: new Date().toISOString() }).eq('id', c.id).eq('hq_id', org.hq_id)
    return { sent: 0, failed: 0, skipped: 0, left: 0, done: true, error }
  }
  if (!sendingAllowed(org.slug)) return fail(SENDING_OFF_MESSAGE)
  const audience = parseAudience(c.audience) as Audience | null
  if (!audience) return fail('The audience for this newsletter isn’t valid.')
  const mailer = await mailerFor(org)
  if ('error' in mailer) return fail(mailer.error)
  const draft: NewsletterDraft = { subject: (c.subject ?? '').trim(), preheader: (c.preheader ?? '').trim(), sections: cleanSections(c.sections) }
  // The weekly newsletter reads this week's sessions, reviews and partners once, as it
  // sends, with public copies of its images; each family's email adds their own venue.
  let render: (f: AudienceFamily) => OutEmail = f => mailer.build(f, draft)
  if (c.layout === 'weekly') {
    const content = cleanWeekly(c.content)
    let weekly: WeeklyData
    try { weekly = await loadWeeklyData(service, org, new Date(), 'public', content) } catch (e) { return fail(`This week’s sessions couldn’t be read: ${e instanceof Error ? e.message : e}`) }
    const problem = weeklyProblem(draft.subject, content, weekly, draft.preheader)
    if (problem) return fail(problem)
    render = f => mailer.buildWith(f, draft.subject, u => renderWeekly(draft.subject, draft.preheader, content, weekly, { venueId: f.community_venue_id ?? null, unsubscribeUrl: u }))
  } else if (!draft.subject || !draft.sections.length) return fail('This newsletter has no subject or no sections.')

  const data = await loadAudienceData(service, org.hq_id)
  const { count: existing } = await service.from('impact_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', c.id).eq('hq_id', org.hq_id)
  if (!existing) {
    const plan = planRecipients(audienceMembers(audience, data, ukToday()))
    if (!plan.length) return fail('Nobody is in this audience.')
    // The whole newsletter must fit the account's allowance, or none of it goes.
    const over = await allowanceCheck(plan.filter(p => p.status === 'queued').length)
    if (over) return fail(over)
    for (let i = 0; i < plan.length; i += 500) {
      const { error } = await service.from('impact_campaign_recipients').upsert(plan.slice(i, i + 500).map(p => ({ ...p, hq_id: org.hq_id, campaign_id: c.id })), { onConflict: 'campaign_id,family_id,channel', ignoreDuplicates: true })
      if (error) return fail(`Recipients couldn’t be saved: ${error.message}`)
    }
  }
  const { data: queued, error: qErr } = await service.from('impact_campaign_recipients').select('id, family_id').eq('campaign_id', c.id).eq('hq_id', org.hq_id).eq('status', 'queued').order('id').limit(max + 1)
  if (qErr) return fail(qErr.message)
  const families = new Map(data.families.map(f => [f.id, f]))
  const run = await runBatches({ queued: (queued ?? []) as { id: string; family_id: string | null }[], families, render, send: mailer.send, max })
  const now = new Date().toISOString()
  for (const u of run.updates) {
    await service.from('impact_campaign_recipients').update({ status: u.status, provider_id: u.provider_id ?? null, error: u.error ?? null, skip_reason: u.skip_reason ?? null, sent_at: u.sent_at ?? null, updated_at: now }).eq('id', u.id).eq('hq_id', org.hq_id)
  }
  const left = run.left
  if (!left) {
    const { data: rows } = await service.from('impact_campaign_recipients').select('status').eq('campaign_id', c.id).eq('hq_id', org.hq_id).limit(20000)
    const counts = countStatuses((rows ?? []) as { status: string }[])
    const status = counts.sent === 0 && counts.failed > 0 ? 'failed' : 'sent'
    await service.from('impact_campaigns').update({ status, sent_at: now, counts, error: status === 'failed' ? 'No emails could be sent.' : null, updated_at: now }).eq('id', c.id).eq('hq_id', org.hq_id)
  }
  const n = (s: string) => run.updates.filter(u => u.status === s).length
  return { sent: n('sent'), failed: n('failed'), skipped: n('skipped'), left, done: !left }
}

/** Claims a draft or scheduled newsletter for sending: one update, so only one caller wins. */
export async function claimCampaign(service: SupabaseClient, hqId: string, id: string, from: ('draft' | 'scheduled')[]): Promise<CampaignRow | null> {
  const { data } = await service.from('impact_campaigns').update({ status: 'sending', updated_at: new Date().toISOString() })
    .eq('id', id).eq('hq_id', hqId).in('status', from).select(CAMPAIGN_COLS).maybeSingle()
  return (data as CampaignRow | null) ?? null
}
