// Publishing to disk: a complete release folder first, then an atomic switch of
// "current"; a failed write leaves "current" alone and no half folder; the last 10 kept
// (and always the live one); "Withdraw photo" removes the image from every release; the
// ZIP for "Download site" is a valid archive.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readlinkSync, existsSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import './brackenmoor.mjs'

const F = await import('../../src/lib/impact/site-files.ts')
const IMG = '33333333-3333-4333-8333-333333333333'
const files = (n, img = false) => new Map([['index.html', `<h1>v${n}</h1>`], ['about/index.html', `about ${n}`], ['assets/site.css', 'x'], ...(img ? [[`media/${IMG}.webp`, new Uint8Array([1, 2, 3])]] : [])])
const at = i => new Date(Date.UTC(2026, 10, 28, 10, 0, i))

test('release then atomic switch; names are ours; current reads the new site', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sites-'))
  const r1 = await F.writeRelease(root, 'brackenmoor', files(1), at(1))
  assert.match(r1, /^20261128T100001Z-[a-z0-9]{6}$/)
  assert.equal(await F.currentRelease(root, 'brackenmoor'), null, 'nothing is live until the switch')
  await F.switchCurrent(root, 'brackenmoor', r1)
  assert.equal(readFileSync(join(root, 'brackenmoor/current/index.html'), 'utf8'), '<h1>v1</h1>')
  assert.equal(readlinkSync(join(root, 'brackenmoor/current')), join('releases', r1), 'a relative link')
  const r2 = await F.writeRelease(root, 'brackenmoor', files(2), at(2))
  assert.equal(readFileSync(join(root, 'brackenmoor/current/index.html'), 'utf8'), '<h1>v1</h1>', 'a written release isn’t live yet')
  await F.switchCurrent(root, 'brackenmoor', r2)
  assert.equal(readFileSync(join(root, 'brackenmoor/current/index.html'), 'utf8'), '<h1>v2</h1>')
  assert.ok(!readdirSync(join(root, 'brackenmoor')).some(n => n.startsWith('.current-')), 'no stray temporary links')
  // Restore / switch back: just the pointer.
  await F.switchCurrent(root, 'brackenmoor', r1)
  assert.equal(readFileSync(join(root, 'brackenmoor/current/index.html'), 'utf8'), '<h1>v1</h1>')
})

test('a failed write: no half folder, current untouched; bad names refused', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sites-'))
  const r1 = await F.writeRelease(root, 'site-a', files(1), at(1))
  await F.switchCurrent(root, 'site-a', r1)
  await assert.rejects(F.writeRelease(root, 'site-a', new Map([['index.html', 'x'], ['../../escape.html', 'x']]), at(2)), /Refused file name/)
  await assert.rejects(F.writeRelease(root, 'site-a', new Map([['index.html', 'x'], ['about/../../x/index.html', 'x']]), at(3)), /Refused file name/)
  assert.deepEqual(await F.listReleases(root, 'site-a'), [r1], 'the failed releases were removed')
  assert.equal(await F.currentRelease(root, 'site-a'), r1)
  assert.ok(!existsSync(join(root, 'escape.html')))
  await assert.rejects(F.writeRelease(root, '../x', files(1)), /Bad site name/)
  await assert.rejects(F.switchCurrent(root, 'site-a', '../../etc'), /Bad release name/)
  await assert.rejects(F.switchCurrent(root, 'site-a', '20991231T000000Z-zzzzzz'), /ENOENT/, 'a release that doesn’t exist can’t go live')
  assert.equal(await F.currentRelease(root, 'site-a'), r1)
})

test('the release cap: the newest 10 kept, and always the live one', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sites-'))
  const names = []
  for (let i = 0; i < 13; i++) names.push(await F.writeRelease(root, 's1', files(i), at(i)))
  await F.switchCurrent(root, 's1', names[0])   // live: the oldest (switched back to)
  const gone = await F.pruneReleases(root, 's1')
  const left = await F.listReleases(root, 's1')
  assert.equal(left.length, 11, '10 newest + the live one')
  assert.ok(left.includes(names[0]))
  assert.deepEqual(gone.sort(), names.slice(1, 3).sort())
  await F.switchCurrent(root, 's1', names[12])
  await F.pruneReleases(root, 's1')
  assert.deepEqual(await F.listReleases(root, 's1'), names.slice(3), 'exactly the newest 10')
})

test('withdraw photo: gone from every kept release', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sites-'))
  const a = await F.writeRelease(root, 's2', files(1, true), at(1))
  const b = await F.writeRelease(root, 's2', files(2, true), at(2))
  await F.writeRelease(root, 's2', files(3), at(3))
  assert.equal(await F.removeMediaEverywhere(root, 's2', IMG), 2)
  assert.ok(![a, b].some(r => existsSync(join(root, 's2/releases', r, `media/${IMG}.webp`))))
  assert.equal(await F.removeMediaEverywhere(root, 's2', IMG), 0)
  await assert.rejects(F.removeMediaEverywhere(root, 's2', '../x'), /Bad image id/)
})

test('Download site: a valid ZIP of the release', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sites-'))
  const r = await F.writeRelease(root, 's3', files(1, true), at(1))
  const z = F.zip(await F.releaseFiles(root, 's3', r))
  const out = join(mkdtempSync(join(tmpdir(), 'zip-')), 'site.zip')
  writeFileSync(out, z)
  const list = execFileSync('unzip', ['-Z1', out], { encoding: 'utf8' }).trim().split('\n').sort()
  assert.deepEqual(list, ['about/index.html', 'assets/site.css', 'index.html', `media/${IMG}.webp`])
  assert.match(execFileSync('unzip', ['-t', out], { encoding: 'utf8' }), /No errors detected/)
  assert.equal(execFileSync('unzip', ['-p', out, 'index.html'], { encoding: 'utf8' }), '<h1>v1</h1>')
})
