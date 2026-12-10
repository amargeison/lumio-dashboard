// Automations, server side: load what selectAutomations needs for one org, and (for the
// scheduler) send what it chose. Reads work with the HQ's own session (the preview) or
// the service role (the scheduler); every query matches hq_id.
//
// Sending is claim-then-send: a row goes into impact_automation_sends first ('claimed'),
// and its two unique indexes — one per automation+family+step, one per family per UK
// day — mean a step can't go twice and a family can't get two in a day, even if two
// runs overlapped. Only then is the email sent, logged in impact_messages (so it shows
// in the family's thread and app), and the claim marked sent or failed.
//
// Before any of that, the run's emails must fit what the Resend account has left for bulk
// email (after the reserve kept for sign-in codes and other essential emails). If they
// don't, none are sent: the run is held, logged, and tried again after the daily reset.

import type { SupabaseClient } from '@supabase/supabase-js'
import { selectAutomations, AUTOMATION_PURPOSE, type AutomationKind, type AutomationRow, type AutomationWorld, type Selection } from './automations'
import { FAMILY_COLS, loadFirstVisits, SENDING_OFF_MESSAGE, automationHold, mailerFor, sendingAllowed, ukToday, type OrgRow } from './comms-server'
import { addDays, ukClock } from './comms-settings'
import { brandFor } from './org'
import { emailBrandFor } from './email-brand-server'
import type { EmailBrand } from './email-brand'
import type { AudienceFamily } from './audiences'
import { familyPush, pushToFamilies } from './push'
import { cleanVenueRow } from './session-time'

export async function loadAutomations(db: SupabaseClient, hqId: string): Promise<AutomationRow[]> {
  const { data, error } = await db.from('impact_automations').select('id, kind, enabled, config').eq('hq_id', hqId)
  if (error) throw new Error(`impact_automations: ${error.message}`)
  return (data ?? []).map(r => ({ id: r.id as string, kind: r.kind as AutomationKind, enabled: !!r.enabled, config: (r.config ?? {}) as AutomationRow['config'] }))
}

export async function loadWorld(db: SupabaseClient, hqId: string, orgName: string, at = new Date(), settings?: { newsletter?: { whyCome?: unknown } } | null): Promise<AutomationWorld> {
  const today = ukToday(at)
  const clock = ukClock(at)
  const q = async <T,>(label: string, p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => {
    const { data, error } = await p
    if (error) throw new Error(`${label}: ${error.message}`)
    return (data ?? []) as T[]
  }
  const [families, children, programmes, sessions, packIssues, venues, booklet, sends, schools, exceptions, items] = await Promise.all([
    q<AudienceFamily>('tp_families', db.from('tp_families').select(FAMILY_COLS).eq('hq_id', hqId).is('erased_at', null).limit(20000)),
    q<AutomationWorld['children'][number]>('tp_children', db.from('tp_children').select('id, family_id, programme_id, school_id').eq('hq_id', hqId).limit(50000)),
    q<AutomationWorld['programmes'][number]>('tp_programmes', db.from('tp_programmes').select('id, school_id, current_week, status, start_date').eq('hq_id', hqId)),
    q<AutomationWorld['sessions'][number]>('tp_sessions', db.from('tp_sessions').select('id, kind, programme_id, venue_id, session_date').eq('hq_id', hqId).gte('session_date', addDays(today, -60)).lte('session_date', addDays(today, 7)).limit(5000)),
    q<{ id: string; child_id: string; issued_at: string; item_id: string | null }>('tp_pack_issues', db.from('tp_pack_issues').select('id, child_id, issued_at, item_id').eq('hq_id', hqId).gte('issued_at', `${addDays(today, -3)}T00:00:00Z`).limit(5000)),
    q<AutomationWorld['venues'][number]>('tp_venues', db.from('tp_venues').select('id, name, session_time, session_day, status, town, external_url').eq('hq_id', hqId)),
    db.from('tp_booklet').select('weeks').eq('hq_id', hqId).maybeSingle(),
    q<{ automation_id: string; family_id: string; step: string; status: string; send_date: string }>('impact_automation_sends', db.from('impact_automation_sends').select('automation_id, family_id, step, status, send_date').eq('hq_id', hqId).gte('created_at', new Date(at.getTime() - 120 * 86_400_000).toISOString()).limit(50000)),
    q<{ id: string; name: string }>('tp_schools', db.from('tp_schools').select('id, name').eq('hq_id', hqId)),
    q<{ venue_id: string; on_date: string }>('tp_venue_exceptions', db.from('tp_venue_exceptions').select('venue_id, on_date').eq('hq_id', hqId).gte('on_date', addDays(today, -60)).lte('on_date', addDays(today, 28)).limit(5000)),
    q<{ id: string; name: string }>('tp_pack_items', db.from('tp_pack_items').select('id, name').eq('hq_id', hqId)),
  ])
  const sessionIds = sessions.map(s => s.id)
  const attendance: AutomationWorld['attendance'] = []
  for (let i = 0; i < sessionIds.length; i += 200) {
    attendance.push(...await q<AutomationWorld['attendance'][number]>('tp_attendance', db.from('tp_attendance').select('session_id, child_id, present, via').eq('hq_id', hqId).in('session_id', sessionIds.slice(i, i + 200)).limit(20000)))
  }
  return {
    today, weekday: clock.weekday, org: orgName,
    families, children, firstVisit: await loadFirstVisits(db, hqId, children), programmes, schools, sessions, attendance, venues: venues.map(cleanVenueRow),
    packIssues: packIssues.map(p => ({ id: p.id, child_id: p.child_id, issued_at: p.issued_at, item: items.find(i => i.id === p.item_id)?.name ?? null })),
    noSession: new Set(exceptions.map(e => `${e.venue_id}|${e.on_date}`)),
    whyCome: (Array.isArray(settings?.newsletter?.whyCome) ? settings!.newsletter!.whyCome as unknown[] : []).map(x => String(x)),
    bookletWeeks: ((booklet.data?.weeks ?? []) as AutomationWorld['bookletWeeks']),
    done: new Set(sends.map(s => `${s.automation_id}|${s.family_id}|${s.step}`)),
    usedToday: new Set(sends.filter(s => s.send_date === today && s.status !== 'skipped').map(s => s.family_id)),
  }
}

export async function previewAutomations(db: SupabaseClient, hqId: string, orgName: string, rows: AutomationRow[], settings?: Parameters<typeof loadWorld>[4]): Promise<Selection> {
  return selectAutomations(rows, await loadWorld(db, hqId, orgName, new Date(), settings))
}

/** The scheduler's step for one org. dry → what would happen, nothing written or sent. */
export async function runAutomations(service: SupabaseClient, org: OrgRow, opts: { dry: boolean; max?: number }): Promise<{ sent: number; failed: number; skipped: number; waiting: number; would?: { kind: string; step: string; family: string }[]; error?: string; held?: { reason: string; until: string | null }; sendingOff?: boolean }> {
  const rows = (await loadAutomations(service, org.hq_id)).filter(a => a.enabled)
  if (!rows.length) return { sent: 0, failed: 0, skipped: 0, waiting: 0 }
  // Sending to families switched off for this org (IMPACT_SENDING_OFF): nothing is worked
  // out or recorded, so nothing piles up to go the moment it's switched on.
  if (!sendingAllowed(org.slug)) {
    console.log('[impact/automations] skipped: sending switched off', JSON.stringify({ org: org.slug, on: rows.map(r => r.kind) }))
    return { sent: 0, failed: 0, skipped: 0, waiting: 0, sendingOff: true, held: { reason: SENDING_OFF_MESSAGE, until: null } }
  }
  const brand = brandFor(org.slug, org.settings)
  const world = await loadWorld(service, org.hq_id, brand.org, new Date(), org.settings as Parameters<typeof loadWorld>[4])
  const sel = selectAutomations(rows, world)
  const max = opts.max ?? 300
  if (opts.dry) {
    const wouldHold = await automationHold(org.hq_id, Math.min(sel.send.length, max), { dry: true })
    return { sent: 0, failed: 0, skipped: sel.skipped.length, waiting: sel.waiting.length, would: sel.send.slice(0, max).map(c => ({ kind: c.kind, step: c.step, family: c.familyId })), ...(wouldHold ? { held: wouldHold } : {}) }
  }

  // Skips are recorded so they aren't re-checked every five minutes; they don't use the day.
  for (const s of sel.skipped) {
    await service.from('impact_automation_sends').insert({ hq_id: org.hq_id, automation_id: s.automationId, family_id: s.familyId, step: s.step, send_date: world.today, status: 'skipped', detail: s.reason })
  }
  if (!sel.send.length) return { sent: 0, failed: 0, skipped: sel.skipped.length, waiting: sel.waiting.length }
  // The whole run goes, or none of it: more than one run's worth is held, never split.
  if (sel.send.length > max) {
    const reason = `Held: ${sel.send.length} automation emails are due at once, more than the ${max} one run may send. None were sent.`
    console.log('[impact/automations] held', JSON.stringify({ org: org.slug, due: sel.send.length, max }))
    return { sent: 0, failed: 0, skipped: sel.skipped.length, waiting: sel.waiting.length + sel.send.length, held: { reason, until: null } }
  }
  // The whole run fits the allowance (after the reserve), or none of it goes today.
  const held = await automationHold(org.hq_id, sel.send.length)
  if (held) {
    console.log('[impact/automations] held', JSON.stringify({ org: org.slug, due: Math.min(sel.send.length, max), until: held.until }))
    return { sent: 0, failed: 0, skipped: sel.skipped.length, waiting: sel.waiting.length + sel.send.length, held }
  }
  const mailer = await mailerFor(org)
  if ('error' in mailer) return { sent: 0, failed: 0, skipped: sel.skipped.length, waiting: sel.waiting.length + sel.send.length, error: mailer.error }
  const fams = new Map(world.families.map(f => [f.id, f]))
  // The welcome emails carry the org's logo (or name) at the top; made once per run.
  let header: EmailBrand | null = null
  if (sel.send.slice(0, max).some(c => c.kind === 'welcome')) header = await emailBrandFor(service, org.hq_id, org.settings, brand.org)
  let sent = 0, failed = 0
  for (const c of sel.send.slice(0, max)) {
    // The claim. A unique-index clash means another run (or an earlier step today) got there first.
    const { data: claim, error: claimErr } = await service.from('impact_automation_sends')
      .insert({ hq_id: org.hq_id, automation_id: c.automationId, family_id: c.familyId, step: c.step, send_date: world.today, status: 'claimed' }).select('id').single()
    if (claimErr || !claim) continue
    const f = fams.get(c.familyId)!
    const mail = mailer.build(f, { subject: c.subject, preheader: '', sections: [{ headline: '', body: c.body, ...(c.button ? { button: c.button } : {}) }], ...(c.kind === 'welcome' ? { header } : {}) }, AUTOMATION_PURPOSE[c.kind])
    const res = await mailer.send([mail])
    const providerId = 'ids' in res ? res.ids[0] : null
    const ok = !!providerId
    const { data: msg } = await service.from('impact_messages').insert({
      hq_id: org.hq_id, thread_key: `family:${f.id}`, family_id: f.id, channel: 'email', direction: 'out', subject: c.subject, body: c.body,
      status: ok ? 'sent' : 'failed', detail: ok ? `Automation: ${c.kind}` : ('error' in res ? res.error : 'No id came back').slice(0, 500), provider_id: providerId,
    }).select('id').single()
    await service.from('impact_automation_sends').update({ status: ok ? 'sent' : 'failed', message_id: msg?.id ?? null, detail: ok ? null : ('error' in res ? res.error.slice(0, 300) : 'No id came back') }).eq('id', claim.id).eq('hq_id', org.hq_id)
    if (ok) sent++; else failed++
    // The Lumio Impact app: the reminder on their phone too, if they ticked app notifications.
    if (ok && c.kind === 'session_reminder') void pushToFamilies(service, org.hq_id, [f.id], familyPush('reminder', brand.org, org.slug, c.subject))
  }
  return { sent, failed, skipped: sel.skipped.length, waiting: sel.waiting.length + Math.max(0, sel.send.length - max) }
}
