import { NextRequest, NextResponse } from 'next/server'
import { impactHq } from '@/lib/impact/import-auth'
import { AUTOMATION_KINDS, AUTOMATION_META, AUTOMATION_PURPOSE, programmeWeekNotes, sampleFor, testNote, welcomeImportNotes, type AutomationKind, type AutomationRow } from '@/lib/impact/automations'
import { loadWorld, previewAutomations } from '@/lib/impact/automation-server'
import { brandFor, type ImpactOrgSettings } from '@/lib/impact/org'
import { allowanceCheck, mailerFor, type OrgRow } from '@/lib/impact/comms-server'
import { serviceDb } from '@/lib/impact/invite-send'
import { rateLimit } from '@/lib/rate-limit'
import { emailBrandFor } from '@/lib/impact/email-brand-server'
import { footerAddress, renderNewsletter } from '@/lib/impact/newsletter'

export const runtime = 'nodejs'

// "Who would receive it today": the automation as it stands (or as edited, unsaved),
// worked out by the same selectAutomations the scheduler uses — including the
// one-a-day cap across all the org's switched-on automations. Sends nothing.
// Returns names, never addresses.
//
// { action: 'test', kind, step?, config? }: "Send me a test": that email, filled from the
// org's own records (a family due it today, or the first running venue, programme and
// booklet week), to the signed-in person's own address only, marked [Test]. Works while
// the org's sending to families is switched off.

export async function POST(req: NextRequest) {
  const auth = await impactHq('preview automations')
  if (auth instanceof NextResponse) return auth
  const { db, hqId } = auth
  const raw = (await req.json().catch(() => ({}))) as { kind?: unknown; config?: unknown; action?: unknown; step?: unknown }
  const kind = String(raw.kind) as AutomationKind
  if (!AUTOMATION_KINDS.includes(kind)) return NextResponse.json({ error: 'Unknown automation.' }, { status: 400 })
  const { data: org } = await db.from('impact_orgs').select('slug, settings').eq('hq_id', hqId).maybeSingle()
  if (!org) return NextResponse.json({ error: 'This login isn’t linked to an organisation yet.' }, { status: 403 })
  const { data: saved } = await db.from('impact_automations').select('id, kind, enabled, config').eq('hq_id', hqId)
  const rows: AutomationRow[] = (saved ?? []).map(r => ({ id: r.id as string, kind: r.kind as AutomationKind, enabled: !!r.enabled, config: (r.config ?? {}) as AutomationRow['config'] }))
  // The one previewed counts as on, with its edited config; welcome previews from today if never switched on.
  const config = (raw.config && typeof raw.config === 'object' ? raw.config : rows.find(r => r.kind === kind)?.config ?? {}) as AutomationRow['config']
  const own: AutomationRow = { id: rows.find(r => r.kind === kind)?.id ?? 'preview', kind, enabled: true, config: kind === 'welcome' && !config.since ? { ...config, since: new Date().toISOString() } : config }
  const list = [...rows.filter(r => r.kind !== kind), own]
  const orgName = brandFor(org.slug as string, org.settings as ImpactOrgSettings).org

  if (raw.action === 'test') {
    const to = auth.user.email
    if (!to) return NextResponse.json({ error: 'Your login has no email address to send a test to.' }, { status: 400 })
    if (!rateLimit(`impact-automation-test:${hqId}`, 20, 60 * 60_000).ok) return NextResponse.json({ error: 'That’s a lot of tests this hour. Try again later.' }, { status: 429 })
    const steps = AUTOMATION_META[kind].steps.map(s => s.id)
    const step = typeof raw.step === 'string' && steps.includes(raw.step) ? raw.step : steps[0]
    const mailer = await mailerFor({ hq_id: hqId, slug: org.slug as string, settings: org.settings as ImpactOrgSettings } as OrgRow)
    if ('error' in mailer) return NextResponse.json({ error: mailer.error }, { status: 503 })
    const over = await allowanceCheck(1)
    if (over) return NextResponse.json({ error: over.replace('this newsletter would go to 1 family', 'a test is 1 email') }, { status: 429 })
    try {
      const world = await loadWorld(db, hqId, orgName, new Date(), org.settings as Parameters<typeof loadWorld>[4])
      const { data: me } = await serviceDb().from('sports_profiles').select('display_name').eq('id', auth.user.id).maybeSingle()
      const m = sampleFor(kind, step, config, world, String(me?.display_name ?? '').includes('@') ? 'there' : String(me?.display_name ?? 'there'))
      const subject = `[Test] ${m.subject}`.slice(0, 160)
      const header = kind === 'welcome' ? await emailBrandFor(serviceDb(), hqId, org.settings as ImpactOrgSettings, orgName) : null
      const mail = mailer.buildWith({ id: auth.user.id, email: to } as Parameters<typeof mailer.buildWith>[0], subject, () => {
        return renderNewsletter({ subject, preheader: '', sections: [{ headline: '', body: [testNote(m.missing), m.body].filter(Boolean).join('\n\n'), ...(m.button ? { button: m.button } : {}) }], header }, { org: orgName, address: footerAddress((org.settings ?? {}) as ImpactOrgSettings), sender: mailer.from.replace(/^.*<|>$/g, '') }, null, AUTOMATION_PURPOSE[kind])
      })
      const res = await mailer.send([{ ...mail, to, headers: {} }])
      if ('error' in res || !res.ids[0]) return NextResponse.json({ error: `The test couldn’t be sent: ${'error' in res ? res.error : 'no id came back'}` }, { status: 502 })
      console.log('[impact/comms/automations] test sent', JSON.stringify({ hq: hqId, kind, step, from: m.from }))
      return NextResponse.json({ ok: true, to, from: m.from })
    } catch (e) {
      console.error('[impact/comms/automations] test failed', e instanceof Error ? e.message : e)
      return NextResponse.json({ error: 'The test couldn’t be sent just now. Please try again.' }, { status: 503 })
    }
  }

  try {
    const sel = await previewAutomations(db, hqId, orgName, list, org.settings as Parameters<typeof loadWorld>[4])
    const mine = <T extends { kind: string }>(xs: T[]) => xs.filter(x => x.kind === kind)
    // Programme week finding nobody says why, per programme.
    const notes = kind === 'programme_week' && !mine(sel.send).length
      ? programmeWeekNotes(await loadWorld(db, hqId, orgName, new Date(), org.settings as Parameters<typeof loadWorld>[4]), list.find(a => a.kind === kind)?.config)
      // Welcome: which imported families it leaves out, so the rule can be checked.
      : kind === 'welcome' ? welcomeImportNotes(await loadWorld(db, hqId, orgName, new Date(), org.settings as Parameters<typeof loadWorld>[4])) : []
    return NextResponse.json({
      notes,
      send: mine(sel.send).map(c => ({ name: c.guardian, step: c.step, subject: c.subject, body: c.body })),
      waiting: mine(sel.waiting).map(c => ({ name: c.guardian, step: c.step, because: c.because })),
      skipped: mine(sel.skipped).map(c => ({ name: c.guardian, step: c.step, reason: c.reason })),
    })
  } catch (e) {
    console.error('[impact/comms/automations]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'The preview couldn’t be worked out just now. Please try again.' }, { status: 503 })
  }
}
