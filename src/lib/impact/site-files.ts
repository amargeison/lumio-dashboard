// The published sites on disk. Server only.
//
//   <IMPACT_SITES_ROOT>/<site slug>/releases/<release>/   one complete copy of the site
//   <IMPACT_SITES_ROOT>/<site slug>/current               → releases/<release> (a symlink)
//
// A publish writes a whole new release folder first; only when every file is written is
// "current" switched to it, by renaming a new link over the old one (rename is atomic),
// so visitors see the old site or the new one, never a mix. The last KEEP releases are
// kept; the one "current" points at is never removed. Folder and file names are built
// only from checked slugs, ids and our own timestamps: nothing typed becomes a path.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'

export const KEEP = 10
const SLUG = /^[a-z0-9][a-z0-9-]{1,40}$/
const RELEASE = /^[0-9]{8}T[0-9]{6}Z-[a-z0-9]{6}$/
const MEDIA = /^[0-9a-f-]{36}$/

/** Where sites are published on this server, or null if publishing isn't set up here. */
export const sitesRoot = () => {
  const r = process.env.IMPACT_SITES_ROOT?.trim()
  return r && path.isAbsolute(r) ? path.resolve(r) : null
}

function siteDir(root: string, slug: string) {
  if (!SLUG.test(slug)) throw new Error('Bad site name.')
  return path.join(root, slug)
}

/**
 * A new release name: UTC time to the second, then the milliseconds (2 base-36 characters,
 * so names sort in the order they were made) and 4 random characters.
 */
export function releaseName(at = new Date()): string {
  const t = at.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const ms = at.getUTCMilliseconds().toString(36).padStart(2, '0')
  const r = randomBytes(6).toString('base64').toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(4, '0').slice(0, 4)
  return `${t}-${ms}${r}`
}

/** A file inside a release: only these shapes are allowed. */
const SAFE_FILE = /^(index\.html|[a-z0-9]+(-[a-z0-9]+)*\/index\.html|assets\/site\.(css|js)|assets\/fonts\/[a-z]+-[0-9]{3}\.woff2|media\/[0-9a-f-]{36}\.webp|sitemap\.xml|robots\.txt)$/

/** Writes a complete release folder. Returns its name. On any failure the half-written folder is removed. */
export async function writeRelease(root: string, slug: string, files: Map<string, string | Uint8Array>, at = new Date()): Promise<string> {
  const dir = path.join(siteDir(root, slug), 'releases')
  await fs.mkdir(dir, { recursive: true })
  const name = releaseName(at)
  const target = path.join(dir, name)
  await fs.mkdir(target)
  try {
    for (const [rel, body] of files) {
      if (!SAFE_FILE.test(rel)) throw new Error(`Refused file name: ${rel}`)
      const out = path.join(target, rel)
      await fs.mkdir(path.dirname(out), { recursive: true })
      await fs.writeFile(out, body)
    }
    return name
  } catch (e) {
    await fs.rm(target, { recursive: true, force: true })
    throw e
  }
}

/** Points "current" at a release in one atomic step. */
export async function switchCurrent(root: string, slug: string, release: string): Promise<void> {
  if (!RELEASE.test(release)) throw new Error('Bad release name.')
  const dir = siteDir(root, slug)
  await fs.access(path.join(dir, 'releases', release, 'index.html'))
  const tmp = path.join(dir, `.current-${randomBytes(4).toString('hex')}`)
  await fs.symlink(path.join('releases', release), tmp)
  try { await fs.rename(tmp, path.join(dir, 'current')) } catch (e) { await fs.rm(tmp, { force: true }); throw e }
}

export async function currentRelease(root: string, slug: string): Promise<string | null> {
  try {
    const t = await fs.readlink(path.join(siteDir(root, slug), 'current'))
    const name = path.basename(t)
    return RELEASE.test(name) ? name : null
  } catch { return null }
}

export async function listReleases(root: string, slug: string): Promise<string[]> {
  try { return (await fs.readdir(path.join(siteDir(root, slug), 'releases'))).filter(n => RELEASE.test(n)).sort() } catch { return [] }
}

/** Keeps the newest KEEP releases (and always the current one); removes the rest. Returns what was removed. */
export async function pruneReleases(root: string, slug: string, keep = KEEP): Promise<string[]> {
  const all = await listReleases(root, slug)
  const cur = await currentRelease(root, slug)
  const keepSet = new Set(all.slice(-keep))
  if (cur) keepSet.add(cur)
  const gone = all.filter(n => !keepSet.has(n))
  for (const n of gone) await fs.rm(path.join(siteDir(root, slug), 'releases', n), { recursive: true, force: true })
  return gone
}

/** "Withdraw photo": deletes the image from every kept release of a site. Returns how many copies went. */
export async function removeMediaEverywhere(root: string, slug: string, mediaId: string): Promise<number> {
  if (!MEDIA.test(mediaId)) throw new Error('Bad image id.')
  let n = 0
  for (const r of await listReleases(root, slug)) {
    const f = path.join(siteDir(root, slug), 'releases', r, 'media', `${mediaId}.webp`)
    try { await fs.rm(f); n++ } catch { /* not in this release */ }
  }
  return n
}

/** Every file of a release, for "Download site". */
export async function releaseFiles(root: string, slug: string, release: string): Promise<{ name: string; data: Buffer }[]> {
  if (!RELEASE.test(release)) throw new Error('Bad release name.')
  const base = path.join(siteDir(root, slug), 'releases', release)
  const out: { name: string; data: Buffer }[] = []
  const walk = async (rel: string) => {
    for (const e of await fs.readdir(path.join(base, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) await walk(r)
      else if (e.isFile()) out.push({ name: r, data: await fs.readFile(path.join(base, r)) })
    }
  }
  await walk('')
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/** A plain ZIP (deflate), no dependencies. */
export function zip(files: { name: string; data: Buffer }[], at = new Date()): Buffer {
  const dosTime = ((at.getHours() << 11) | (at.getMinutes() << 5) | Math.floor(at.getSeconds() / 2)) & 0xffff
  const dosDate = (((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate()) & 0xffff
  const locals: Buffer[] = [], centrals: Buffer[] = []
  let offset = 0
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8')
    const packed = deflateRawSync(f.data)
    const crc = crc32(f.data) >>> 0
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8)
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10)
    central.writeUInt16LE(dosTime, 12); central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(f.data.length, 24); central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, name, packed)
    centrals.push(central, name)
    offset += local.length + name.length + packed.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}
