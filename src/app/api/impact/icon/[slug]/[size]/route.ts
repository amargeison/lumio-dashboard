import { NextRequest, NextResponse } from 'next/server'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { serviceDb } from '@/lib/impact/invite-send'
import { iconSize, iconSources, LUMIO_ICON, type IconSource } from '@/lib/impact/icon'
import { logoKind } from '@/lib/impact/logo'
import type { ImpactOrgSettings } from '@/lib/impact/org'

export const runtime = 'nodejs'

// GET /api/impact/icon/<slug>/<size>: an org's square icon as a PNG (rules in icon.ts).
// Public, like /api/impact/logo/<slug>. An unknown org gets Lumio's icon, the same as an
// org without one, so this can't be used to find out which orgs exist.

const PUBLIC_DIR = path.join(process.cwd(), 'public')
const cache = new Map<string, { at: number; png: Buffer }>()
const TTL = 10 * 60_000

async function readSource(src: IconSource): Promise<Buffer | null> {
  try {
    if (src.kind === 'lumio') return await readFile(path.join(PUBLIC_DIR, LUMIO_ICON))
    if (src.kind === 'public') {
      const file = path.join(PUBLIC_DIR, src.file)
      if (!file.startsWith(PUBLIC_DIR + path.sep)) return null
      return await readFile(file)
    }
    const { data } = await serviceDb().storage.from('impact-org-assets').download(src.path)
    if (!data) return null
    const bytes = Buffer.from(await data.arrayBuffer())
    return logoKind(new Uint8Array(bytes)) ? bytes : null
  } catch {
    return null
  }
}

async function render(input: Buffer, size: number, pad: boolean): Promise<Buffer> {
  const sharp = (await import('sharp')).default
  const inner = pad ? Math.round(size * 0.84) : size
  const fitted = await sharp(input).resize(inner, inner, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).png().toBuffer()
  return sharp({ create: { width: size, height: size, channels: 3, background: '#ffffff' } })
    .composite([{ input: fitted, gravity: 'centre' }]).png({ compressionLevel: 9 }).toBuffer()
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ slug: string; size: string }> }) {
  const { slug, size: raw } = await ctx.params
  const size = iconSize(raw)
  if (!size) return new NextResponse('Not found', { status: 404 })
  let settings: ImpactOrgSettings | null = null, hqId = ''
  if (/^[a-z0-9-]{1,60}$/.test(slug)) {
    const { data } = await serviceDb().from('impact_orgs').select('hq_id, settings').eq('slug', slug).maybeSingle()
    if (data) { settings = (data.settings as ImpactOrgSettings | null) ?? {}; hqId = data.hq_id as string }
  }
  const sources = settings ? iconSources(hqId, settings) : [{ kind: 'lumio' } as IconSource]
  const key = `${slug}:${size}:${JSON.stringify(sources[0])}`
  const hit = cache.get(key)
  let png = hit && Date.now() - hit.at < TTL ? hit.png : null
  if (!png) {
    for (const src of sources) {
      const input = await readSource(src)
      if (!input) continue
      try { png = await render(input, size, src.kind !== 'lumio' && src.pad); break } catch { /* try the next one */ }
    }
    if (!png) return new NextResponse('Not found', { status: 404 })
    cache.set(key, { at: Date.now(), png })
  }
  return new NextResponse(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" },
  })
}
