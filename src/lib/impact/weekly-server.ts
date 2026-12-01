// Loads what the weekly newsletter reads (server only, service key: the caller has
// already checked who is asking). Images come back as signed preview links for the
// portal, or as public copies for an email that is actually being sent.

import type { SupabaseClient } from '@supabase/supabase-js'
import { brandFor, type ImpactOrgSettings } from './org'
import { footerAddress } from './newsletter'
import { previewUrl, publicCopies } from './media-server'
import { weeklyMediaIds, httpsUrl, type WeeklyContent, type WeeklyData, type WeeklyImage, type WeeklySocial, type VenueStatus } from './weekly'
import { cleanVenueRow } from './session-time'

export interface NewsletterSettings { registerUrl?: string; whyCome?: string[]; optInReason?: string; colour?: string; preheader?: string }
export const newsletterSettings = (s: ImpactOrgSettings | null | undefined) => ((s as { newsletter?: NewsletterSettings } | null)?.newsletter ?? {}) as NewsletterSettings
export const socialSettings = (s: ImpactOrgSettings | null | undefined) => ((s as { social?: WeeklySocial } | null)?.social ?? {}) as WeeklySocial

export const DEFAULT_OPT_IN = (org: string) => `You’re getting this because you signed up to hear from ${org}.`

/** The UK date and time of a moment: what "today" and "already started" mean for the email. */
export function ukClock(at: Date): { today: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(p => [p.type, p.value]))
  return { today: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

/** When a newsletter will go out: its scheduled time if that is still ahead (within 60 days), else now. */
export function sendMoment(v: unknown, now = new Date()): Date {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isFinite(t) && t > now.getTime() && t - now.getTime() < 60 * 86_400_000 ? new Date(t) : now
}

/** `at`: when the email goes out (a UK date alone means the start of that day). */
export async function loadWeeklyData(service: SupabaseClient, org: { hq_id: string; slug: string; settings: ImpactOrgSettings | null }, at: Date | string, images: 'preview' | 'public', content?: WeeklyContent | null): Promise<WeeklyData> {
  const { today, time } = typeof at === 'string' ? { today: at, time: undefined } : ukClock(at)
  const hq = org.hq_id
  const s = org.settings ?? {}
  const brand = brandFor(org.slug, s)
  const n = newsletterSettings(s)
  const horizon = new Date(Date.parse(`${today}T12:00:00Z`) + 8 * 86_400_000).toISOString().slice(0, 10)
  const [venues, exceptions, partners, reviews] = await Promise.all([
    service.from('tp_venues').select('id, name, town, postcode, session_day, session_time, status, partner_id, external_url, inclusive').eq('hq_id', hq).order('name'),
    service.from('tp_venue_exceptions').select('venue_id, on_date').eq('hq_id', hq).gte('on_date', today).lte('on_date', horizon),
    service.from('impact_partners').select('id, name, url, description, logo_media_id').eq('hq_id', hq).is('archived_at', null).order('name'),
    service.from('impact_reviews').select('id, quote, first_name, review_date, venue_id').eq('hq_id', hq).is('archived_at', null).eq('permission', true).order('created_at', { ascending: false }).limit(40),
  ])
  for (const r of [venues, exceptions, partners, reviews]) if (r.error) throw new Error(r.error.message)
  const venueName = new Map((venues.data ?? []).map(v => [v.id as string, v.name as string]))

  // Images: the newsletter's own, plus partner logos.
  const ids = [...(content ? weeklyMediaIds(content) : []), ...(partners.data ?? []).map(p => p.logo_media_id as string | null).filter((x): x is string => !!x)]
  let imgs: Record<string, WeeklyImage> = {}
  if (images === 'public') imgs = await publicCopies(service, hq, ids)
  else if (ids.length) {
    const { data } = await service.from('impact_media').select('id, alt, width, height, withdrawn_at').eq('hq_id', hq).in('id', [...new Set(ids)])
    for (const m of data ?? []) if (!m.withdrawn_at) imgs[m.id as string] = { url: previewUrl(m.id as string), alt: m.alt as string, width: m.width as number, height: m.height as number }
  }
  // The org's own logo from Settings (never Lumio's in an org's newsletter): a full web
  // address, or one of ours made absolute for email.
  const own = (s.logo ?? '').trim()
  const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://lumiosports.com').replace(/\/+$/, '')
  const logo: WeeklyImage | null = /^https:\/\//.test(own) ? { url: own, alt: brand.org, width: 220, height: 90 }
    : own.startsWith('/') && !own.startsWith('//') ? { url: `${site}${own}`, alt: brand.org, width: 220, height: 90 } : null

  return {
    org: brand.org,
    colour: /^#[0-9a-f]{6}$/i.test(n.colour ?? '') ? n.colour! : '#1f2937',
    logo,
    registerUrl: httpsUrl(n.registerUrl),
    whyCome: (Array.isArray(n.whyCome) ? n.whyCome : []).map(w => String(w).trim().slice(0, 200)).filter(Boolean).slice(0, 10),
    optInReason: (n.optInReason ?? '').trim().slice(0, 300) || DEFAULT_OPT_IN(brand.org),
    address: footerAddress(s),
    social: socialSettings(s),
    today,
    ...(time ? { time } : {}),
    venues: (venues.data ?? []).map(cleanVenueRow).map(v => ({
      id: v.id as string, name: v.name as string, town: (v.town as string | null) ?? null, postcode: (v.postcode as string | null) ?? null,
      day: (v.session_day as string | null) ?? null, time: (v.session_time as string | null) ?? null, status: (v.status as VenueStatus) ?? 'running',
      partnerId: (v.partner_id as string | null) ?? null, bookingUrl: (v.external_url as string | null) ?? null, inclusive: !!v.inclusive,
    })),
    noSession: new Set((exceptions.data ?? []).map(e => `${e.venue_id}|${e.on_date}`)),
    partners: (partners.data ?? []).map(p => ({ id: p.id as string, name: p.name as string, url: (p.url as string | null) ?? null, description: (p.description as string) ?? '', logo: (p.logo_media_id as string | null) ?? null })),
    reviews: (reviews.data ?? []).map(r => ({ id: r.id as string, quote: r.quote as string, firstName: r.first_name as string, venue: r.venue_id ? venueName.get(r.venue_id as string) ?? null : null, date: (r.review_date as string | null) ?? null })),
    images: imgs,
  }
}
