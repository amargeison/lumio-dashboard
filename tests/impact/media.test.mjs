// The image pipeline: a photo with GPS and camera data comes out as WebP with no metadata
// at all, no wider than 2,000 px, the right way up; only real JPEG/PNG/WebP files are
// accepted; preview links are signed and expire.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import './brackenmoor.mjs'   // registers the @/ import hooks

process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-secret'
const M = await import('../../src/lib/impact/media-server.ts')
const sharp = createRequire(import.meta.url)('sharp')

// A 3000×2000 JPEG carrying GPS (a real-looking London position), camera make and model,
// a description and an orientation tag saying "rotate 90°".
async function gpsPhoto() {
  return sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 200, g: 40, b: 50 } } })
    .jpeg({ quality: 90 })
    .withExif({
      IFD0: { Make: 'SecretCam', Model: 'Model X', ImageDescription: 'Sam at the park' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 24/1 1234/100', GPSLongitudeRef: 'W', GPSLongitude: '0/1 11/1 3000/100' },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer()
}
// The GPS block's pointer tag (0x8825) in the EXIF, either byte order.
const hasGps = buf => { for (let i = 0; i < buf.length - 1; i++) if ((buf[i] === 0x88 && buf[i + 1] === 0x25) || (buf[i] === 0x25 && buf[i + 1] === 0x88)) return true; return false }

test('a photo with GPS: the input really has it', async () => {
  const meta = await sharp(await gpsPhoto()).metadata()
  assert.ok(meta.exif && meta.exif.length > 0)
  const exif = meta.exif.toString('latin1')
  assert.ok(exif.includes('SecretCam') && exif.includes('Sam at the park'))
  assert.ok(hasGps(meta.exif), 'GPS block present')
  assert.equal(meta.orientation, 6)
})

test('processImage: WebP, ≤ 2,000 px, turned upright, and every bit of metadata gone', async () => {
  const input = await gpsPhoto()
  const out = await M.processImage(new Uint8Array(input))
  const meta = await sharp(out.bytes).metadata()
  assert.equal(meta.format, 'webp')
  // Orientation 6 (90°) applied: 3000×2000 becomes 2000×3000, then capped at 2,000 wide.
  assert.equal(out.width, 2000)
  assert.equal(out.height, 3000)
  assert.equal(meta.width, 2000)
  assert.equal(meta.exif, undefined, 'no EXIF (so no GPS)')
  assert.equal(meta.xmp, undefined, 'no XMP')
  assert.equal(meta.iptc, undefined, 'no IPTC')
  assert.equal(meta.icc, undefined, 'no ICC profile')
  assert.equal(meta.orientation, undefined)
  const raw = out.bytes.toString('latin1')
  for (const s of ['Exif', 'GPS', 'SecretCam', 'Model X', 'Sam at the park', 'XMP'])
    assert.ok(!raw.includes(s), `"${s}" is not in the file`)
  // WebP chunks: only image data, no EXIF/XMP/ICCP chunks.
  for (const chunk of ['EXIF', 'XMP ', 'ICCP']) assert.ok(!raw.includes(chunk), `no ${chunk} chunk`)
})

test('processImage: small photos aren’t enlarged; PNG and WebP accepted', async () => {
  const png = await sharp({ create: { width: 640, height: 480, channels: 4, background: '#00aa00' } }).png().toBuffer()
  const out = await M.processImage(new Uint8Array(png))
  assert.equal(out.width, 640)
  const webp = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#0000ff' } }).webp().toBuffer()
  assert.equal((await M.processImage(new Uint8Array(webp))).width, 300)
})

test('processImage: only real images, by their bytes', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  await assert.rejects(M.processImage(new Uint8Array(svg)), e => e.status === 415)
  await assert.rejects(M.processImage(new Uint8Array(Buffer.from('GIF89a....'))), e => e.status === 415)
  // A file that starts like a JPEG but isn't one.
  await assert.rejects(M.processImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5])), e => e.status === 415)
  await assert.rejects(M.processImage(new Uint8Array(M.MAX_UPLOAD + 1)), e => e.status === 413)
})

test('alt text: required, one line, capped', () => {
  assert.equal(M.cleanAlt('  '), null)
  assert.equal(M.cleanAlt(null), null)
  assert.equal(M.cleanAlt(' Two  children\nplaying '), 'Two children playing')
  assert.equal(M.cleanAlt('x'.repeat(400)).length, 250)
})

test('consent: an image can’t be saved without the tick', async () => {
  await assert.rejects(M.saveImage({}, { hqId: 'h', siteId: null, by: 'u', alt: 'x', consent: false, image: { bytes: Buffer.from(''), width: 1, height: 1 } }), /photo consent/)
})

test('preview links: signed per image, expire', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const now = Date.now()
  const u = new URL(M.previewUrl(id, now), 'https://x.example')
  assert.equal(M.previewOk(id, u.searchParams.get('e'), u.searchParams.get('s'), now), true)
  assert.equal(M.previewOk('22222222-2222-4222-8222-222222222222', u.searchParams.get('e'), u.searchParams.get('s'), now), false, 'another image')
  assert.equal(M.previewOk(id, u.searchParams.get('e'), 'forged', now), false)
  assert.equal(M.previewOk(id, u.searchParams.get('e'), u.searchParams.get('s'), now + 2 * 3600_000), false, 'expired')
  assert.equal(M.previewOk(id, String(Math.floor(now / 1000) + 999999), u.searchParams.get('s'), now), false, 'a far-future expiry')
})
