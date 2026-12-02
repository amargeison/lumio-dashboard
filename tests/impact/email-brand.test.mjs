import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { existsSync } from 'node:fs'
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
const { brandHeaderHtml, logoSize } = await import('../../src/lib/impact/email-brand.ts')
const { resolveHelpLinks, helpLinksHtml, hasHelpLinks } = await import('../../src/lib/impact/help-links.ts')
const { inviteEmail } = await import('../../src/lib/impact/invites.ts')
const { welcomeEmail, alreadyEmail } = await import('../../src/lib/impact/community-email.ts')
const { renderNewsletter } = await import('../../src/lib/impact/newsletter.ts')
const { localLogoFile } = await import('../../src/lib/impact/email-brand-server.ts')

const LOGO = { url: 'https://x.supabase.co/storage/v1/object/public/impact-media-public/h/email-logo-abc.png', width: 360, height: 166 }
const brand = { org: 'Ten <Project>', logo: LOGO }
const HELP = { gettingStarted: 'https://claude.ai/artifact/guide', faq: 'https://claude.ai/artifact/faq' }

test('logo: 180 px wide, height to match, alt text the org name (escaped)', () => {
  const h = brandHeaderHtml(brand)
  assert.match(h, /<img src="https:\/\/x\.supabase\.co\/[^"]+email-logo-abc\.png"/)
  assert.match(h, /alt="Ten &lt;Project&gt;"/)
  assert.match(h, /width="180" height="83"/)
  assert.deepEqual(logoSize({ width: 200, height: 100 }), { width: 100, height: 50 })   // a small logo isn't stretched
  assert.deepEqual(logoSize({ width: 360, height: 0 }), { width: 180, height: null })
  assert.ok(!brandHeaderHtml({ org: 'X', logo: { url: 'https://x/l.png', width: 360, height: 0 } }).includes('height="'))
})
test('no logo: the org name as text, never Lumio’s logo', () => {
  const h = brandHeaderHtml({ org: 'Ten Project Foundation', logo: null })
  assert.ok(!h.includes('<img')); assert.match(h, /Ten Project Foundation/)
  assert.ok(!/lumio/i.test(h))
  assert.ok(!brandHeaderHtml({ org: 'X', logo: { url: 'http://insecure/l.png', width: 360, height: 100 } }).includes('<img'))
  assert.equal(brandHeaderHtml(null), '')
})
test('help links: Lumio’s, with the org’s own in their place; https only', () => {
  assert.deepEqual(resolveHelpLinks(HELP, null), HELP)
  assert.deepEqual(resolveHelpLinks(HELP, { faq: 'https://org.example/faq' }), { gettingStarted: HELP.gettingStarted, faq: 'https://org.example/faq' })
  assert.deepEqual(resolveHelpLinks({ gettingStarted: 'javascript:alert(1)', faq: 'http://x' }, null), { gettingStarted: null, faq: null })
  assert.equal(hasHelpLinks(resolveHelpLinks(null, null)), false)
  assert.equal(helpLinksHtml({ gettingStarted: null, faq: null }), '')
  assert.match(helpLinksHtml(HELP), /New to the portal\? Start with the <a href="https:\/\/claude\.ai\/artifact\/guide"[^>]*>getting started guide<\/a> and the <a href="https:\/\/claude\.ai\/artifact\/faq"[^>]*>FAQ<\/a>\./)
  assert.match(helpLinksHtml({ gettingStarted: null, faq: HELP.faq }), /Start with the <a[^>]*>FAQ<\/a>\./)
})
test('office-user invite: new wording, logo, help links', () => {
  const m = inviteEmail({ org: 'Ten Project', role: 'hq', link: 'https://www.lumiosports.com/sports-login?invite=t', brand: { org: 'Ten Project', logo: LOGO }, help: HELP })
  assert.equal(m.subject, 'Your Ten Project login')
  assert.match(m.html, /Welcome to the Ten Project portal\. Your login is ready, with full HQ access\./)
  assert.ok(m.html.indexOf('<img') < m.html.indexOf('Welcome to'))
  assert.match(m.html, /getting started guide/); assert.match(m.html, /FAQ/)
  assert.match(m.html, /Open your login/); assert.match(m.html, /7 days/)
})
test('website-editor invite: "with access to edit the website", help links', () => {
  const m = inviteEmail({ org: 'Ten Project', role: 'website', link: 'https://x.test/', brand: { org: 'Ten Project', logo: null }, help: HELP })
  assert.match(m.html, /Welcome to the Ten Project portal\. Your login is ready, with access to edit the website\./)
  assert.match(m.html, /getting started guide/)
})
test('parent and coach invites: no help links, wording unchanged', () => {
  for (const role of ['parent', 'coach']) {
    const m = inviteEmail({ org: 'Ten Project', role, link: 'https://x.test/', brand: { org: 'Ten Project', logo: LOGO }, help: HELP })
    assert.ok(!m.html.includes('getting started guide') && !m.html.includes('FAQ'), role)
    assert.match(m.html, /Ten Project has set up a login for you/)
  }
})
test('family welcome and "already with us": logo at the top, no help links', () => {
  const w = welcomeEmail({ org: 'Ten Project', guardian: 'Chris Doyle', children: ['Ben'], venue: { name: 'Kingsmead' }, waitlisted: false, appLink: 'https://x.test/app', qrCid: null, brand: { org: 'Ten Project', logo: LOGO } })
  assert.ok(w.html.indexOf('<img') < w.html.indexOf('Hi Chris'))
  assert.match(w.html, /alt="Ten Project"/)
  assert.ok(!w.html.includes('getting started guide'))
  const a = alreadyEmail({ org: 'Ten Project', link: 'https://x.test/', isInvite: false, brand: { org: 'Ten Project', logo: null } })
  assert.match(a.html, /^<div[^>]*><div[^>]*>Ten Project<\/div>/)
})
test('welcome automation: header row only when given', () => {
  const foot = { org: 'Ten Project', address: '1 Road', sender: 'hello@x.test' }
  const d = { subject: 'Welcome', preheader: '', sections: [{ headline: '', body: 'Hi' }] }
  assert.ok(!renderNewsletter(d, foot, null, 'service').html.includes('<img'))
  const h = renderNewsletter({ ...d, header: { org: 'Ten Project', logo: LOGO } }, foot, null, 'service').html
  assert.ok(h.indexOf('email-logo-abc.png') > 0 && h.indexOf('email-logo-abc.png') < h.indexOf('>Hi<'))
})
test('logo files of ours: only image files under public/', () => {
  assert.equal(localLogoFile('/tenproject_logo.png?v=2', '/app'), '/app/public/tenproject_logo.png')
  for (const bad of ['/api/impact/logo/x', '//evil.example/l.png', '/../secret.png', '/a/../../b.png', '/x.svg', 'https://x/l.png', '', null, '/%2e%2e/x.png'])
    assert.equal(localLogoFile(bad, '/app'), null, String(bad))
})
