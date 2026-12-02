// Getting started for an Impact HQ: each step from the org's own records.
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'
const G = await import('../../src/lib/impact/getting-started.ts')

const facts = x => ({ settings: {}, venues: 0, schools: 0, families: 0, team: 0, senderVerified: false, newsletter: false, websitePublished: false, ...x })
const done = steps => Object.fromEntries(steps.map(s => [s.id, s.done]))

test('a new org: every step not yet done, website only when its module is on', () => {
  const s = G.gettingStartedSteps(facts())
  assert.deepEqual(s.map(x => x.id), ['organisation', 'privacy', 'team', 'venues', 'people', 'sender', 'newsletter'])
  assert.ok(s.every(x => !x.done))
  assert.ok(G.gettingStartedSteps(facts({ settings: { modules: { website: true } } })).some(x => x.id === 'website'))
})

test('steps tick themselves off from the records', () => {
  const settings = { org: 'Lumio Test', email: 'hq@x.org', logoPath: 'a/logo.png', privacyUrl: 'https://x.org/privacy', termDates: [{ name: 'Autumn', start: '2026-09-01', end: '2026-12-18' }], messaging: { voice: { tone: 'warm' } } }
  const s = G.gettingStartedSteps(facts({ settings, venues: 3, schools: 2, families: 10, team: 1, senderVerified: true, newsletter: true }))
  assert.deepEqual(done(s), { organisation: true, privacy: true, team: true, venues: true, people: true, sender: true, newsletter: true })
  assert.equal(G.showGettingStarted(settings, s), false, 'finished: it goes away')
})

test('half-done steps stay open: venues without term dates, sender without a voice, schools but no families', () => {
  const s = done(G.gettingStartedSteps(facts({ settings: { messaging: {} }, venues: 2, schools: 1, families: 0, senderVerified: true })))
  assert.deepEqual([s.venues, s.sender, s.people], [false, false, false])
})

test('it can be hidden, and comes back when unhidden', () => {
  const steps = G.gettingStartedSteps(facts())
  assert.equal(G.showGettingStarted({ onboarding: { dismissed: true } }, steps), false)
  assert.equal(G.showGettingStarted({ onboarding: { dismissed: false } }, steps), true)
})

test('"Publish your website" ticks only for a publish at the public address, not /site-preview/', () => {
  const live = { live_publish_id: 'p1', noindex: false, public_url: 'https://www.tenproject.org/' }
  assert.equal(G.sitePublishedPublicly(live), true)
  assert.equal(G.sitePublishedPublicly({ ...live, public_url: 'https://www.lumiosports.com/site-preview/ten-project/' }), false)
  assert.equal(G.sitePublishedPublicly({ ...live, noindex: true }), false)
  assert.equal(G.sitePublishedPublicly({ ...live, live_publish_id: null }), false)
  assert.equal(G.sitePublishedPublicly({ live_publish_id: 'p1' }), false)
})
