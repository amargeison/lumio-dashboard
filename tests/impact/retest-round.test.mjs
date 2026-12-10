// Arron's full re-test on Lumio Test (8 Dec): long dialogs keep Save on screen, the venue's town
// shows wherever its address does, the family app gives session times, erased families are never
// offered, and the test-newsletter step ticks from a server record.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { venuePlace, venueNameTown } from '../../src/lib/impact/venue-place.ts'
import { sessionWhen, sessionTimeRange } from '../../src/lib/impact/session-time.ts'
import './brackenmoor.mjs'   // registers the @/ import hooks
const { pickableFamilies } = await import('../../src/lib/impact/community.ts')
const G = await import('../../src/lib/impact/getting-started.ts')

const C = 'src/app/tenproject/[slug]/_components/'
const src = p => readFileSync(p, 'utf8')

test('1. dialogs: the body scrolls inside the window and the Save bar is pinned to the bottom', () => {
  const ui = src(C + 'ui.tsx')
  const modal = ui.slice(ui.indexOf('export function Modal('), ui.indexOf('export function ModalFooter('))
  assert.match(modal, /maxHeight: '100%'/)
  assert.match(modal, /overflowY: 'auto'/)
  assert.doesNotMatch(modal, /padding: '5vh 16px', overflowY: 'auto'/, 'the overlay itself no longer scrolls the whole dialog')
  const footer = ui.slice(ui.indexOf('export function ModalFooter('))
  assert.match(footer, /position: 'sticky', bottom: 0/)
  // Every Add/Edit dialog with a Save/submit puts it in the pinned footer.
  const forms = ['RecordForms.tsx', 'KitEditor.tsx', 'WelcomePackSettings.tsx', 'PackStockPanel.tsx', 'PackIssue.tsx', 'PersonDetail.tsx']
  for (const f of forms) {
    const s = src(C + f)
    const opened = (s.match(/<Modal\b/g) ?? []).length
    assert.ok(opened > 0, f)
    assert.ok((s.match(/<ModalFooter\b/g) ?? []).length >= (f === 'WelcomePackSettings.tsx' ? 2 : opened), `${f}: each dialog's buttons are in a ModalFooter`)
  }
  // No hand-rolled overlay left for a record form.
  assert.doesNotMatch(src(C + 'PersonDetail.tsx'), /position: 'fixed', inset: 0/)
})

test('2. the venue town, everywhere the address or postcode shows', () => {
  assert.equal(venuePlace({ address: '1 Park Rd', town: 'Hartley', postcode: 'ht1 2ab' }), '1 Park Rd, Hartley, HT1 2AB')
  assert.equal(venuePlace({ address: '1 Park Rd, Hartley', town: 'Hartley', postcode: 'HT1 2AB' }), '1 Park Rd, Hartley, HT1 2AB', 'town not twice')
  assert.equal(venuePlace({ address: null, town: 'Hartley', postcode: null }), 'Hartley', 'no address: the town still shows')
  assert.equal(venuePlace({ address: '—', town: '', postcode: 'HT1' }), 'HT1')
  assert.equal(venuePlace({ address: 'A', town: 'B', postcode: 'C' }, ' · '), 'A · B · C')
  assert.equal(venueNameTown('Fernhollow Park', { town: 'Hartley', postcode: 'ht1 2ab' }), 'Fernhollow Park, Hartley, HT1 2AB')
  // The sign-up page, its confirmation, the newsletter AI's venue list and the register read the town.
  // The register's queries live in weekend-actions.ts (shared with the iPhone app).
  for (const f of ['src/lib/impact/join-page.ts', 'src/app/api/impact/join/[slug]/route.ts', 'src/lib/impact/comms-server.ts', 'src/lib/impact/weekend-actions.ts'])
    assert.match(src(f), /address, town, postcode/, f)
  for (const f of ['VenuesTab.tsx', 'RegisterViews.tsx', 'CommunityTab.tsx', 'WeekendRegister.tsx', 'ParentWeekend.tsx', 'ParentApp.tsx'])
    assert.match(src(C + f), /venuePlace\(/, f)
  assert.match(src('src/lib/impact/weekly.ts'), /venuePlace\(\{ town: l\.town, postcode: l\.postcode \}\)/)
  // The register screen's header: from tp_venues (HQ) or impact_weekend_venues (a coach), as the RPC has no address.
  const reg = src(C + 'WeekendRegister.tsx')
  assert.match(src('src/lib/impact/weekend-actions.ts'), /select\('address, town, postcode'\)\.eq\('id', venueId\)/)
  assert.match(reg, /loadVenuePlace\(/)
  assert.match(reg, /\{place && <div/)
  // The family app takes the town from impact_weekend_venues (237's impact_parent_weekend has none).
  assert.match(src('src/lib/impact/weekend-actions.ts'), /town: v\?\.town \?\? null/)
})

test('3. family app session times: "Sat 12 Dec, 10:00–11:00" from either format', () => {
  assert.equal(sessionWhen('2026-12-12', '10:00-11:00'), 'Sat 12 Dec, 10:00–11:00')
  assert.equal(sessionWhen('2026-12-12', '10am-11am'), 'Sat 12 Dec, 10:00–11:00')
  assert.equal(sessionWhen('2026-12-13', 'Sun 1.30pm-2.30pm'), 'Sun 13 Dec, 13:30–14:30')
  assert.equal(sessionWhen('2026-12-12', 'Saturday 10:00', 90), 'Sat 12 Dec, 10:00–11:30', 'start only: the venue length')
  assert.equal(sessionWhen('2026-12-12', '10:00'), 'Sat 12 Dec, 10:00–11:00', 'start only, no length: an hour')
  assert.equal(sessionWhen('2026-12-12', null), 'Sat 12 Dec', 'no time: just the date')
  assert.equal(sessionTimeRange('1-2pm'), '13:00–14:00')
  // Home, the sessions list and "We're here" all use it.
  const app = src(C + 'ParentApp.tsx'), wk = src(C + 'ParentWeekend.tsx')
  assert.equal((app.match(/fw!\.whenOf\(/g) ?? []).length, 3)
  assert.match(wk, /next: \$\{fw\.whenOf\(next\)\}/)
  assert.match(wk, /<WereHere venueId=\{v\.id\} when=\{fw\.whenOf\(todayIso\(\)\)\}/)
})

test('4. erased families are never offered: parent preview, send message, Families, Community, audiences', () => {
  const fams = [{ id: 'a', community: {} }, { id: 'x', community: { erased: true } }, { id: 'b' }]
  assert.deepEqual(pickableFamilies(fams).map(f => f.id), ['a', 'b'])
  assert.deepEqual(pickableFamilies(null), [])
  assert.match(src('src/app/impact/[slug]/page.tsx'), /pickableFamilies\(ctx\.people\?\.families\)/)
  for (const f of ['LiveSendWizard.tsx', 'FamiliesTab.tsx', 'CommunityTab.tsx']) assert.match(src(C + f), /pickableFamilies\(/, f)
  for (const f of ['src/lib/impact/comms-server.ts', 'src/lib/impact/automation-server.ts'])
    assert.match(src(f), /from\('tp_families'\)\.select\(FAMILY_COLS\)\.eq\('hq_id', hqId\)\.is\('erased_at', null\)/, f)
  // The record form's family picker and the erase picker already filter.
  assert.match(src(C + 'RecordForms.tsx'), /is\('erased_at', null\)/)
})

test('5. "Send yourself a test newsletter": ticked by a server record of any test, and links to Newsletters', () => {
  const step = G.gettingStartedSteps({ settings: {}, venues: 0, schools: 0, families: 0, team: 0, senderVerified: false, newsletter: false, websitePublished: false }).find(s => s.id === 'newsletter')
  assert.deepEqual([step.nav, step.cta], ['comms:newsletters', 'Open Newsletters'])
  const route = src('src/app/api/impact/comms/campaign/route.ts')
  const testBranch = route.slice(route.indexOf("if (raw.action === 'test')"), route.indexOf("if (raw.action !== 'send')"))
  assert.match(testBranch, /impact_settings_log'\)\.insert\(\{ hq_id: hqId, actor_id: user\.id, section: 'messaging', source: 'server', diff: \{ newsletterTest: id \} \}\)/)
  const gs = src(C + 'ImpactGettingStarted.tsx')
  assert.match(gs, /eq\('section', 'messaging'\)\.not\('diff->newsletterTest', 'is', null\)/)
  assert.match(gs, /\(t\.count \?\? 0\) > 0/)
  assert.match(gs, /impact:newsletter-test/)
  assert.match(src(C + 'NewslettersTab.tsx'), /dispatchEvent\(new Event\('impact:newsletter-test'\)\)/)
  assert.match(src(C + 'HQView.tsx'), /initialSub=\{schoolFilter === 'newsletters'/)
})
