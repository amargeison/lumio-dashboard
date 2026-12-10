// Push to the Lumio Impact app (branch impact-push; needs migration 250 applied first):
// one topic per app, devices looked up by app, and the three events only, to families
// who ticked app notifications.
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
const P = await import('../../src/lib/impact/push.ts')
const { topicFor, APP_BUNDLE_ID, IMPACT_BUNDLE_ID } = await import('../../src/lib/app/apns.ts')
const { pushToUsers, pushToEmail } = await import('../../src/lib/app/push.ts')
const { fakeDb } = await import('./fake-db.mjs')

test('each app’s tokens go under its own bundle id', () => {
  assert.equal(topicFor('impact'), IMPACT_BUNDLE_ID)
  assert.equal(topicFor('coach'), APP_BUNDLE_ID)
  assert.equal(topicFor(null), APP_BUNDLE_ID, 'a row from before migration 250 is Tennis Coach’s')
  assert.equal(IMPACT_BUNDLE_ID, 'com.lumiosports.impact')
})

test('device look-ups name the app: Tennis Coach unless said', async () => {
  const keep = { ...process.env }
  Object.assign(process.env, { APNS_KEY_ID: 'K', APNS_TEAM_ID: 'T', APNS_PRIVATE_KEY: 'x' })
  try {
    const db = fakeDb({ tables: { lumio_push_devices: [] } })
    await pushToUsers(db, ['u1'], { body: 'hi' })
    await pushToEmail(db, 'P@A.test', { body: 'hi' })
    await pushToUsers(db, ['u1'], { body: 'hi' }, 'impact')
    const apps = db.calls.map(c => c[2].find(o => o[0] === 'eq' && o[1] === 'app')?.[2])
    assert.deepEqual(apps, ['coach', 'coach', 'impact'])
  } finally { process.env = keep }
})

test('which HQ message gets a push: cancellations and changes say so; never a mail-out to a group', () => {
  assert.equal(P.messagePushKind('service', 'cancellation', 40), 'cancelled')
  assert.equal(P.messagePushKind('service', 'venue_time_change', 40), 'changed')
  assert.equal(P.messagePushKind('service', 'safety', 2), 'message')
  assert.equal(P.messagePushKind('marketing', null, 1), 'message', 'a reply in one conversation')
  assert.equal(P.messagePushKind('marketing', null, 2), null, 'a marketing message to a group is a mail-out')
})

test('only families who ticked app notifications, are subscribed and not erased', () => {
  assert.deepEqual(P.familiesWantingPush([
    { id: 'a', opt_in_app: true, unsubscribed_at: null },
    { id: 'b', opt_in_app: false, unsubscribed_at: null },
    { id: 'c', opt_in_app: null, unsubscribed_at: null },
    { id: 'd', opt_in_app: true, unsubscribed_at: '2026-11-01' },
    { id: 'e', opt_in_app: true, unsubscribed_at: null, erased_at: '2026-11-02' },
  ]), ['a'])
})

test('a family’s parent logins; HQ’s own and office logins, never a Lumio admin', () => {
  const m = (user_id, role, family_id = null, o = {}) => ({ user_id, role, family_id, accepted_at: '2026-11-01', revoked_at: null, ...o })
  assert.deepEqual(P.parentUsers([m('p1', 'parent', 'f1'), m('p2', 'parent', 'f2'), m('p3', 'parent', 'f1', { revoked_at: '2026-11-03' }), m('p4', 'parent', 'f1', { accepted_at: null }), m('c1', 'coach')], ['f1']), ['p1'])
  assert.deepEqual(P.hqUsers('hq1', [m('o1', 'hq'), m('a1', 'admin'), m('o2', 'hq', null, { revoked_at: '2026-11-03' })]), ['hq1', 'o1'])
})

test('what the phone shows: the org, the words, and the screen to open', () => {
  assert.deepEqual(P.familyPush('cancelled', 'Ten Project', 'ten-project', 'No session this Saturday because of the weather.'), { title: 'Ten Project: session cancelled', body: 'No session this Saturday because of the weather.', url: '/impact/ten-project#sessions', thread: 'impact:ten-project' })
  assert.equal(P.familyPush('message', 'Ten Project', 'ten-project', 'x').url, '/impact/ten-project#messages')
  assert.ok(P.familyPush('message', 'O', 's', 'y'.repeat(500)).body.length <= 170)
})

test('the three hooks are in place, and nothing else sends an Impact push', () => {
  const read = p => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8')
  assert.match(read('app/api/impact/message/send/route.ts'), /messagePushKind\(purpose, reason, targets\.length\)/)
  assert.match(read('lib/impact/automation-server.ts'), /c\.kind === 'session_reminder'\) void pushToFamilies/)
  assert.match(read('app/api/app/v1/impact/family/messages/reply/route.ts'), /pushToHq\(/)
  // Newsletters and campaigns never push.
  for (const f of ['lib/impact/comms-server.ts', 'lib/impact/campaign-send.ts', 'lib/impact/newsletter.ts']) assert.doesNotMatch(read(f), /pushTo(Families|Hq|Users|Email)/, f)
  // The app registers its token as 'impact'; anything else (Tennis Coach) stays 'coach'.
  assert.match(read('app/api/app/push/route.ts'), /const app = b\.app === 'impact' \? 'impact' : 'coach'/)
})
