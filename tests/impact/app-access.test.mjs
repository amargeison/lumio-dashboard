// The Lumio Impact iPhone app's server side: who gets which side of the app
// (app-access.ts), what each screen is sent (app-views.ts), and the sign-in fix that
// passes an Impact member's sport on (native-auth.ts memberSport).
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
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
const A = await import('../../src/lib/impact/app-access.ts')
const V = await import('../../src/lib/impact/app-views.ts')
const { memberSport } = await import('../../src/lib/app/native-auth.ts')
const { NATIVE_UA } = await import('../../src/lib/app/native.ts')
const { fakeDb } = await import('./fake-db.mjs')

const ORG = { hqId: 'hq-a', settings: { org: 'Ten Project', modules: { packs: false } } }
const who = { id: 'u1', email: 'p@a.test' }
const member = (o = {}) => ({ id: 'm1', user_id: 'u1', hq_id: 'hq-a', role: 'parent', staff_id: null, family_id: 'f1', school_id: null, invited_email: 'p@a.test', invited_at: '2026-11-01', accepted_at: '2026-11-02', revoked_at: null, ...o })

// ── appGate: the web's decision, narrowed to one side ──

test('appGate: nobody gets in who the web portal would not let in', () => {
  for (const side of A.APP_SIDES) assert.deepEqual(A.appGate({ kind: 'private', email: 'x@y.z' }, side).ok, false)
})

test('appGate: Lumio admins stay on the website, whatever the side', () => {
  for (const side of A.APP_SIDES) {
    const g = A.appGate({ kind: 'hq', user: who, org: ORG, admin: true }, side)
    assert.equal(g.ok, false); assert.equal(g.status, 403); assert.match(g.error, /website/)
  }
})

test('appGate: HQ (owner or office user) is the hq side only', () => {
  const hq = { kind: 'hq', user: who, org: ORG, admin: false }
  assert.deepEqual(A.appGate(hq, 'hq'), { ok: true, side: 'hq', hqId: 'hq-a', userId: 'u1', email: 'p@a.test', settings: ORG.settings, staffId: null, familyId: null })
  assert.equal(A.appGate(hq, 'coach').ok, false)
  assert.equal(A.appGate(hq, 'parent').ok, false)
})

test('appGate: a coach needs a staff record, a parent a family; neither is HQ', () => {
  const coach = { kind: 'member', user: who, org: ORG, member: member({ role: 'coach', staff_id: 's1', family_id: null }), otherRole: null }
  assert.equal(A.appGate(coach, 'coach').staffId, 's1')
  assert.equal(A.appGate(coach, 'parent').ok, false)
  assert.equal(A.appGate(coach, 'hq').ok, false)
  const parent = { kind: 'member', user: who, org: ORG, member: member(), otherRole: null }
  assert.equal(A.appGate(parent, 'parent').familyId, 'f1')
  assert.equal(A.appGate(parent, 'coach').ok, false)
  // School and website-editor logins have no native side.
  for (const role of ['school', 'website']) assert.equal(A.appGate({ ...parent, member: member({ role, family_id: null, school_id: role === 'school' ? 'sc1' : null }) }, 'parent').ok, false)
})

// ── appOrgs: what "who am I" lists ──

const org = (hq_id, slug, settings = null) => ({ hq_id, slug, settings })

test('appOrgs: the owner is HQ; a coach-and-parent gets both sides in the web’s order', () => {
  const list = A.appOrgs('u1', [org('u1', 'own-org', { org: 'Own Org' }), org('hq-b', 'ten-project', { org: 'Ten Project' })], [
    member({ hq_id: 'hq-b', role: 'parent' }),
    member({ id: 'm2', hq_id: 'hq-b', role: 'coach', staff_id: 's1', family_id: null }),
  ])
  assert.deepEqual(list.map(o => [o.slug, o.sides]), [['own-org', ['hq']], ['ten-project', ['coach', 'parent']]])
  assert.equal(list[1].brand.name, 'Ten Project')
  assert.equal(list[1].webPath, '/impact/ten-project')
})

test('appOrgs: an org reached only as a Lumio admin is not listed; revoked and unaccepted memberships count for nothing', () => {
  const list = A.appOrgs('u1', [org('hq-a', 'a'), org('hq-b', 'b'), org('hq-c', 'c')], [
    member({ hq_id: 'hq-a', role: 'admin', family_id: null }),
    member({ hq_id: 'hq-b', revoked_at: '2026-11-05' }),
    member({ hq_id: 'hq-c', accepted_at: null }),
  ])
  assert.deepEqual(list, [])
})

test('appOrgs: an office user is HQ; school and website logins open their web page', () => {
  const list = A.appOrgs('u1', [org('hq-a', 'a'), org('hq-b', 'b'), org('hq-c', 'c')], [
    member({ hq_id: 'hq-a', role: 'hq', family_id: null }),
    member({ hq_id: 'hq-b', role: 'school', family_id: null, school_id: 'sc1' }),
    member({ hq_id: 'hq-c', role: 'website', family_id: null }),
  ])
  assert.deepEqual(list.map(o => [o.slug, o.sides, o.webOnly, o.webPath]), [
    ['a', ['hq'], [], '/impact/a'],
    ['b', [], ['school'], '/impact/b'],
    ['c', [], ['website'], '/impact/c/editor'],
  ])
})

test('appOrgs: modules and logo follow the org’s settings', () => {
  const [o] = A.appOrgs('u1', [org('u1', 'a', { org: 'A', logoPath: 'u1/logo.png', modules: { qr_checkin: false } })], [], () => 'v1')
  assert.equal(o.modules.qr_checkin, false)
  assert.equal(o.modules.packs, true)
  assert.equal(o.brand.logoUrl, '/api/impact/logo/a?v=v1')
  assert.equal(o.brand.iconUrl, '/api/impact/icon/a/180?v=v1')
  assert.deepEqual(o.brand.colours, A.PORTAL_COLOURS)
  assert.equal(A.appOrgs('u1', [org('u1', 'b', { org: 'B' })], [])[0].brand.logoUrl, null)
})

test('small checks: ids, dates, codes, message text', () => {
  assert.equal(A.isUuid('0daaebe5-dc75-45b0-9ea9-60403acf0e87'), true)
  assert.equal(A.isUuid('nope'), false)
  assert.equal(A.isIsoDate('2026-12-12'), true)
  assert.equal(A.isIsoDate('12/12/2026'), false)
  assert.equal(A.cleanCheckinCode('abcd 1234'), 'ABCD1234')
  assert.equal(A.cleanCheckinCode('ab'), null)
  assert.equal(A.messageText('  hi  '), 'hi')
  assert.equal(A.messageText('   '), null)
  assert.equal(A.messageText('x'.repeat(4001)), null)
})

// ── Views ──

const g = (o = {}) => ({ ok: true, side: 'parent', hqId: 'hq-a', userId: 'u1', email: 'p@a.test', settings: {}, staffId: null, familyId: 'f1', ...o })
const venue = { id: 'v1', name: 'Hartley Park', address: '1 Park Rd', postcode: 'ht1 2ab', session_day: 'Saturday', session_time: '10:00' }

test('familySessionsView: the QR code only when QR check-in is on; their own family only', async () => {
  const rpcs = {
    impact_parent_weekend: [{ family_id: 'f9', checkin_code: 'OTHER999', waitlisted: false, venue, intents: [] }, { family_id: 'f1', checkin_code: 'ABCD1234', waitlisted: false, venue, intents: [{ session_date: '2026-12-19', coming: false }] }],
    impact_weekend_venues: [{ id: 'v1', as: 'parent', status: 'running', session_minutes: 60, town: 'Hartley', no_session: [] }],
    impact_parent_venue_choices: [],
  }
  const at = new Date('2026-12-12T14:00:00Z')
  const on = await V.familySessionsView(fakeDb({ rpcs }), g(), '2026-12-12', at)
  assert.equal(on.checkinCode, 'ABCD1234')
  assert.equal(on.venue.place, '1 Park Rd, Hartley, HT1 2AB')
  assert.deepEqual(on.upcoming[0], { date: '2026-12-19', when: 'Sat 19 Dec, 10:00–11:00', coming: false })
  const off = await V.familySessionsView(fakeDb({ rpcs }), g({ settings: { modules: { qr_checkin: false } } }), '2026-12-12', at)
  assert.equal(off.checkinCode, null)
})

test('familySessionsView: no venue yet → the venues to pick from, for this family only', async () => {
  const db = fakeDb({ rpcs: {
    impact_parent_weekend: [],
    impact_parent_venue_choices: [{ family_id: 'f2', hq_id: 'hq-b', venues: [{ id: 'x' }] }, { family_id: 'f1', hq_id: 'hq-a', venues: [{ id: 'v1', name: 'Hartley Park', status: 'running', address: null, town: 'Hartley', postcode: null }] }],
  } })
  const r = await V.familySessionsView(db, g(), '2026-12-12')
  assert.deepEqual(r.pickVenue, [{ id: 'v1', name: 'Hartley Park', status: 'running', place: 'Hartley' }])
  assert.equal(r.venue, null)
})

test('readParentDetails: types checked; no privacy policy → data consent can be withdrawn, not newly given', () => {
  const home = { unsubscribed_at: null, opt_in_email: true, consent_data: null }
  const ok = V.readParentDetails({ email: 'p@a.test', phone: '07700 900000', emergencyContact: '', consentData: true, consentPhoto: false, optInEmail: true, optInSms: false, optInApp: true }, home, 'https://org.example/privacy')
  assert.deepEqual(ok, { email: 'p@a.test', phone: '07700 900000', emergency_contact: null, consent_data: true, consent_photo: false, opt_in_email: true, opt_in_sms: false, opt_in_app: true, resubscribe: false })
  assert.equal(V.readParentDetails({ consentData: true }, home, null).consent_data, null, 'not newly given')
  assert.equal(V.readParentDetails({ consentData: false }, { ...home, consent_data: true }, null).consent_data, false, 'withdrawn')
  assert.equal(V.readParentDetails({ consentData: true }, { ...home, consent_data: true }, null).consent_data, true, 'kept')
  assert.equal(V.readParentDetails({ email: 'not an email' }, home, null), null)
  assert.equal(V.readParentDetails({ optInApp: 'yes' }, home, null), null)
  // Ticking news by email again after an unsubscribe opts them back in, as on the web.
  assert.equal(V.readParentDetails({ optInEmail: true }, { ...home, unsubscribed_at: '2026-11-01' }, null).resubscribe, true)
})

test('inboxThreadList: one line per conversation, newest first, with unread counts', () => {
  const m = (id, key, dir, at, o = {}) => ({ id, thread_key: key, family_id: key.slice(7), channel: 'email', direction: dir, subject: null, body: id, status: 'sent', detail: null, created_at: at, read_at: null, from_address: null, ...o })
  const list = V.inboxThreadList([
    m('a1', 'family:f1', 'out', '2026-12-01T10:00:00Z'),
    m('a2', 'family:f1', 'in', '2026-12-02T10:00:00Z'),
    m('b1', 'family:f2', 'in', '2026-12-03T10:00:00Z', { read_at: '2026-12-03T11:00:00Z' }),
  ], [{ thread_key: 'family:f1', family_id: 'f1', assigned_staff_id: 's1', closed_at: null }], id => ({ f1: 'Sam Lee', f2: 'Jo Park' })[id] ?? '?')
  assert.deepEqual(list.map(t => [t.threadKey, t.family, t.unread, t.lastText, t.lastFromFamily, t.assignedStaffId]), [
    ['family:f2', 'Jo Park', 0, 'b1', true, null],
    ['family:f1', 'Sam Lee', 1, 'a2', true, 's1'],
  ])
})

test('coachMessagesView: read-only threads with family names from the coach’s own families', async () => {
  const db = fakeDb({
    rpcs: { impact_coach_home: { hq_id: 'hq-a', schools: [], programmes: [], venues: [], children: [], families: [{ id: 'f1', guardian_name: 'Sam Lee' }], sessions: [], attendance: [], paid: [] } },
    tables: {
      impact_threads: [{ hq_id: 'hq-a', assigned_staff_id: 's1', thread_key: 'family:f1', family_id: 'f1', closed_at: null }],
      impact_messages: [{ hq_id: 'hq-a', id: 'x', thread_key: 'family:f1', family_id: 'f1', channel: 'app', direction: 'in', body: 'Hi', subject: null, created_at: '2026-12-01' }],
    },
  })
  const r = await V.coachMessagesView(db, g({ side: 'coach', staffId: 's1', familyId: null }))
  assert.deepEqual(r, [{ threadKey: 'family:f1', family: 'Sam Lee', done: false, messages: [{ id: 'x', fromFamily: true, channel: 'app', at: '2026-12-01', text: 'Hi' }] }])
})

// ── Sign-in and the web view ──

test('memberSport: an Impact member’s code is asked for under impact, everyone else under coach', () => {
  assert.equal(memberSport('impact'), 'impact')
  for (const s of ['coach', undefined, null, 'tennis', 'IMPACT']) assert.equal(memberSport(s), 'coach')
})

test('the app’s sign-in routes pass the member’s sport on (no hard-coded coach)', () => {
  for (const f of ['start', 'verify']) {
    const s = readFileSync(new URL(`../../src/app/api/app/v1/auth/${f}/route.ts`, import.meta.url), 'utf8')
    assert.match(s, /sport: memberSport\(w\.sport\), purpose: 'member'/, f)
    assert.doesNotMatch(s, /sport: 'coach', purpose: 'member'/, f)
  }
})

test('the website knows both apps’ web views', () => {
  assert.match('Mozilla/5.0 (iPhone) AppleWebKit LumioTennisCoachApp/2.0 Native', NATIVE_UA)
  assert.match('Mozilla/5.0 (iPhone) AppleWebKit LumioImpactApp/1.0 Native', NATIVE_UA)
  assert.doesNotMatch('Mozilla/5.0 (iPhone) Safari', NATIVE_UA)
})

test('universal links: the Impact app gets org portals, never the demo, the public sign-up page or the editor; no path is claimed by both apps', () => {
  const s = readFileSync(new URL('../../src/app/.well-known/apple-app-site-association/route.ts', import.meta.url), 'utf8')
  const impact = s.slice(s.indexOf('IMPACT_BUNDLE_ID}`'))
  const coach = s.slice(s.indexOf('APP_BUNDLE_ID}`'), s.indexOf('IMPACT_BUNDLE_ID}`'))
  for (const p of ['/impact/demo', '/impact/*/join', '/impact/*/editor']) assert.match(impact, new RegExp(`'${p.replace(/[*/]/g, '\\$&')}', exclude: true`), p)
  // Excludes come before the catch-all, as Apple reads them in order.
  assert.ok(impact.indexOf("'/impact/*', comment") > impact.lastIndexOf('exclude: true'))
  assert.doesNotMatch(coach, /\/impact/)
})

test('universal links: the support page and every non-org page under /impact/ stay on the web', async () => {
  const s = readFileSync(new URL('../../src/app/.well-known/apple-app-site-association/route.ts', import.meta.url), 'utf8')
  const impact = s.slice(s.indexOf('IMPACT_BUNDLE_ID}`'))
  const excluded = p => new RegExp(`'${p.replace(/[*/.]/g, '\\$&')}', exclude: true`).test(impact)
  for (const p of ['/impact-app', '/impact-app/*', '/impact', '/impact/']) assert.ok(excluded(p), p)
  // Every page folder beside [slug] (a fixed path such as /impact/demo) and under it
  // (/impact/<slug>/join, editor, …) must be excluded, or the app would claim it.
  const { readdirSync } = await import('node:fs')
  const dir = new URL('../../src/app/impact/', import.meta.url)
  const top = readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== '[slug]').map(d => `/impact/${d.name}`)
  const under = readdirSync(new URL('[slug]/', dir), { withFileTypes: true }).filter(d => d.isDirectory() || d.name.includes('.webmanifest')).map(d => `/impact/*/${d.name}`)
  for (const p of [...top, ...under]) assert.ok(excluded(p), `${p} is not excluded`)
  assert.ok(excluded('/impact/demo'))
})

test('QR check-in: switched off for the org means no count and no check-in (GET and POST)', () => {
  const s = readFileSync(new URL('../../src/app/api/app/v1/impact/coach/checkin/route.ts', import.meta.url), 'utf8')
  for (const verb of ['GET', 'POST']) {
    const body = s.slice(s.indexOf(`export async function ${verb}`))
    const gate = body.indexOf("moduleOn(") , work = body.search(/weekendDay\(|checkIn\(/)
    assert.ok(gate > 0 && gate < work, `${verb} checks qr_checkin before doing anything`)
  }
})

test('coach register in the app: medical and SEND notes only for today’s session', () => {
  const k = { year_group: 'Y3', medical_notes: 'Asthma', send: true, consent_photo: false }
  const on = V.registerChild({ id: 'c1', name: 'Kid One' }, k, true, true)
  assert.equal(on.medical, 'Asthma'); assert.equal(on.send, true); assert.equal(on.noPhotos, true); assert.equal(on.present, true)
  const off = V.registerChild({ id: 'c1', name: 'Kid One' }, k, false, false)
  assert.equal(off.medical, null); assert.equal(off.send, false)
  assert.equal(off.noPhotos, true, 'the photo flag is not health data and always goes')
  assert.equal(V.registerChild({ id: 'c2', name: 'Kid Two' }, undefined, false, true).medical, null)
})
