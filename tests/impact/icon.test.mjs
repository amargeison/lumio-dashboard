// Per-org browser icons: where each org's icon comes from, Lumio's last; nothing from the
// request becomes a path; the manifest link can't be guessed.
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'   // registers the @/ import hooks

process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-secret'
const I = await import('../../src/lib/impact/icon.ts')
const HQ = '0b4c1d2e-0000-4000-8000-000000000001'

test('icon sources: the icon mark comes before the favicon, which the portal’s logo chips keep', () => {
  assert.deepEqual(I.iconSources(HQ, { icon: '/tenproject-icon-32.png', favicon: '/tenproject-favicon-64.png' }).slice(0, 3), [
    { kind: 'public', file: '/tenproject-icon-512.png', pad: false },
    { kind: 'public', file: '/tenproject-icon-32.png', pad: false },
    { kind: 'public', file: '/tenproject-favicon-512.png', pad: false },
  ])
  assert.notEqual(I.iconVersion({ icon: '/a.png' }), I.iconVersion({ icon: '/b.png' }))
})

test('icon sources: square mark first (with its 512 copy), then the uploaded logo, then Lumio', () => {
  assert.deepEqual(I.iconSources(HQ, { favicon: '/tenproject-favicon-64.png', logo: '/tenproject_logo.png' }), [
    { kind: 'public', file: '/tenproject-favicon-512.png', pad: false },
    { kind: 'public', file: '/tenproject-favicon-64.png', pad: false },
    { kind: 'public', file: '/tenproject_logo.png', pad: true },
    { kind: 'lumio' },
  ])
  assert.deepEqual(I.iconSources(HQ, { logoPath: `${HQ}/logo-1.png`, logo: '/api/impact/logo/x?v=1' }), [{ kind: 'upload', path: `${HQ}/logo-1.png`, pad: true }, { kind: 'lumio' }])
  assert.deepEqual(I.iconSources(HQ, {}), [{ kind: 'lumio' }])
  assert.deepEqual(I.iconSources(HQ, null), [{ kind: 'lumio' }])
})

test('icon sources: never a path outside /public or another org’s folder', () => {
  for (const favicon of ['/../.env.png', '../x.png', '/a/b.png', 'https://evil.example/x.png', '/x.svg', '/%2e%2e.png'])
    assert.deepEqual(I.iconSources(HQ, { favicon }), [{ kind: 'lumio' }], favicon)
  assert.deepEqual(I.iconSources(HQ, { logoPath: 'someone-else/logo-1.png' }), [{ kind: 'lumio' }])
  assert.deepEqual(I.iconSources(HQ, { logoPath: `${HQ}/../x/logo.png` }), [{ kind: 'lumio' }])
})

test('icon sizes: only the fixed list', () => {
  assert.equal(I.iconSize('32'), 32)
  assert.equal(I.iconSize('512'), 512)
  for (const s of ['0', '33', '4096', 'x', '32.0x']) assert.equal(I.iconSize(s), null, s)
})

test('manifest link: signed per org, so a guessed slug gets nothing', () => {
  const k = I.manifestKey('ten-project')
  assert.equal(I.manifestKeyOk('ten-project', k), true)
  assert.equal(I.manifestKeyOk('lumio-test', k), false)
  assert.equal(I.manifestKeyOk('ten-project', null), false)
  assert.equal(I.manifestKeyOk('ten-project', k.slice(1)), false)
  const u = I.orgIconUrls('ten-project', 'abc')
  assert.equal(u.manifest, `/impact/ten-project/manifest.webmanifest?k=${k}`)
  assert.deepEqual(u.icon.map(i => i.sizes), ['16x16', '32x32', '48x48'])
  assert.equal(u.apple[0].url, '/api/impact/icon/ten-project/180?v=abc')
})
