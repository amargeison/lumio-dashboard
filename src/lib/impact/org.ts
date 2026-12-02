// ─── LUMIO IMPACT — PER-ORG SETTINGS ─────────────────────────────────────────
// Each live portal (/impact/<slug>) is an org with its own saved settings in
// impact_orgs (supabase/drafts/211_impact_orgs.sql): name, contact email,
// logo, volunteer term and which modules are on. Nothing org-specific is
// hard-coded here — a fresh org gets GENERIC_BRAND and all modules on.
//
// The one exception is a safety net: 'ten-project' (a founder-member portal)
// falls back to Ten Project's brand if its settings row is ever missing, so
// that portal can never render blank.

import { TEN_PROJECT_BRAND } from '@/data/tenproject/portal-copy'
import type { ImpactBrand } from '@/app/tenproject/[slug]/_components/ImpactDataContext'
import type { MessagingSettings } from './comms-settings'

/** What an org saves. Every field optional — blank means "not set yet". */
export interface ImpactOrgSettings {
  org?: string
  legal?: string
  hq?: string
  email?: string
  address?: string
  town?: string
  domain?: string
  logo?: string
  /** Where an uploaded logo sits in the impact-org-assets bucket (set by the upload route). */
  logoPath?: string
  logoDark?: string
  favicon?: string
  /** Square mark for the browser tab, home-screen and install icons only (see icon.ts). */
  icon?: string
  /** Small (32px) favicon for generated documents; defaults to `favicon`. */
  favicon32?: string
  volunteer?: string
  volunteers?: string
  tagline?: string
  hashtag?: string
  socialHandle?: string
  /** The org's own help links, in place of Lumio's (lumio_settings 'impact.help'); https only. */
  help?: { gettingStarted?: string; faq?: string }
  /** The org's privacy policy (https). Until it is set, /join stays closed. */
  privacyUrl?: string
  /** Module id → false when switched off. Missing = on. */
  modules?: Record<string, boolean>
  /** Settings → Messaging: quiet hours and brand voice (see comms-settings.ts). */
  messaging?: MessagingSettings
  /** Phone number for families and schools to call. */
  phone?: string
  /** Registered charity number, optional; shown in the newsletter footer when set. */
  charityNumber?: string
  /** Registered company number, optional (a company, CIC or a charity that's also a company); footer when set. */
  companyNumber?: string
  /** How long a safeguarding course lasts before it's due again, 1–5 years (default 3): Compliance and Needs attention. */
  safeguardingYears?: number
  /** The org's safeguarding lead. */
  safeguarding?: { name?: string; contact?: string }
  /** The org's own term dates (see term.ts). */
  termDates?: { name: string; start: string; end: string }[]
  /** Getting started: hidden by HQ (reopened from Settings → Help), and when a newsletter test was sent. */
  onboarding?: { dismissed?: boolean; newsletterTestAt?: string }
  /** Settings → AI: features switched off (feature → true). Missing = on. */
  ai?: { off?: Partial<Record<string, boolean>> }
}

/** Is this AI feature switched on for the org? (Settings → AI) */
export const aiFeatureOn = (s: ImpactOrgSettings | null | undefined, feature: string) => s?.ai?.off?.[feature] !== true
/** May this org send texts? (Settings → Messaging; on unless switched off) */
export const smsOn = (s: ImpactOrgSettings | null | undefined) => s?.messaging?.sms !== false

export const FOUNDER_FALLBACK: Record<string, ImpactBrand> = {
  'ten-project': TEN_PROJECT_BRAND,
}

// A fresh org: Lumio Impact chrome, neutral wording, no contact details.
export const GENERIC_BRAND: ImpactBrand = {
  org: 'Your organisation',
  orgUpper: 'YOUR ORGANISATION',
  legal: 'Your organisation',
  portal: 'Lumio Impact portal',
  hq: 'HQ',
  volunteer: 'Volunteer',
  volunteers: 'Volunteers',
  volunteerUpper: 'VOLUNTEER',
  volunteersUpper: 'VOLUNTEERS',
  logo: '/lumio-impact-logo-web.png',
  logoDark: '/lumio-impact-logo-web.png',
  logoAlt: 'Lumio Impact',
  favicon32: '/lumio-impact-icon-64.png',
  favicon64: '/lumio-impact-icon-64.png',
  faviconAlt: 'LI',
  domain: '',
  emailDomain: '',
  town: '',
  address: '',
  tagline: '',
  hashtag: '',
  socialHandle: '',
}

const set = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined)
const initials = (s: string) => s.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()

/** The brand a live portal renders: saved settings over the generic base. */
export function brandFor(slug: string, settings: ImpactOrgSettings | null): ImpactBrand {
  if (!settings) return FOUNDER_FALLBACK[slug] ?? GENERIC_BRAND
  const s = settings
  const org = set(s.org)
  const volunteer = set(s.volunteer)
  const volunteers = set(s.volunteers) ?? (volunteer ? `${volunteer}s` : undefined)
  const email = set(s.email)
  const logo = set(s.logo)
  return {
    ...GENERIC_BRAND,
    ...(org ? { org, orgUpper: org.toUpperCase(), logoAlt: org, faviconAlt: initials(org) } : {}),
    ...(set(s.legal) ?? org ? { legal: set(s.legal) ?? org! } : {}),
    ...(set(s.hq) ?? org ? { hq: set(s.hq) ?? `${org} HQ` } : {}),
    ...(org ? { portal: `${org} Portal` } : {}),
    ...(volunteer ? { volunteer, volunteerUpper: volunteer.toUpperCase() } : {}),
    ...(volunteers ? { volunteers, volunteersUpper: volunteers.toUpperCase() } : {}),
    ...(logo ? { logo, logoDark: set(s.logoDark) ?? logo } : {}),
    ...(set(s.favicon) ? { favicon32: set(s.favicon32) ?? set(s.favicon)!, favicon64: set(s.favicon)! } : {}),
    ...(set(s.domain) ? { domain: set(s.domain)! } : {}),
    ...(email ? { emailDomain: email.split('@')[1] ?? '' } : set(s.domain) ? { emailDomain: set(s.domain)! } : {}),
    ...(set(s.town) ? { town: set(s.town)! } : {}),
    ...(set(s.address) ? { address: set(s.address)! } : {}),
    ...(set(s.tagline) ? { tagline: set(s.tagline)! } : {}),
    ...(set(s.hashtag) ? { hashtag: set(s.hashtag)! } : {}),
    ...(set(s.socialHandle) ? { socialHandle: set(s.socialHandle)! } : {}),
  }
}

// ─── Modules (mirrors Tennis Coach's sidebar show/hide) ─────────────────────
export interface ImpactModule { id: string; label: string; locked?: boolean; desc: string }

export function impactModules(brand: ImpactBrand): ImpactModule[] {
  return [
    { id: 'overview', label: 'Overview', locked: true, desc: 'Programme health, needs-attention and the snapshot' },
    { id: 'insights', label: 'Insights', desc: 'Participation, conversion, impact and social value' },
    { id: 'schools', label: 'Schools', desc: 'Partner schools — and the School view' },
    { id: 'community', label: 'Community', desc: 'Families at the weekend sessions — sign-ups, visits and the waiting list' },
    { id: 'qr_checkin', label: 'QR check-in', desc: 'Family QR codes in the parent app and welcome email, venue QR posters and gate check-in. Coaches’ tap registers are unaffected' },
    { id: 'venues', label: 'Venues', desc: 'Weekend community venues' },
    { id: 'families', label: 'Families', desc: 'Households and children — consents, medical flags, fees and opt-outs' },
    { id: 'coaches', label: 'Coaches', desc: 'Coaching team, compliance — and the Coach view' },
    // "Volunteer TENORs" reads fine; "Volunteer volunteers" doesn't.
    { id: 'tenors', label: brand.volunteers, desc: /^volunteers?$/i.test(brand.volunteers.trim()) ? `${brand.volunteers} — and the ${brand.volunteer} view` : `Volunteer ${brand.volunteers.toLowerCase()} — and the ${brand.volunteer} view` },
    { id: 'comms', label: 'Communications', desc: 'Inbox, newsletters, automations, audiences' },
    { id: 'social', label: 'Social', desc: 'Scheduling, publishing and analytics' },
    { id: 'website', label: 'Website', desc: 'Edit and publish your website, page by page. Off unless Lumio has set up a site for you' },
    { id: 'leads', label: 'Leads', desc: 'Schools, funders, and coaches & providers pipelines — from first contact to agreed' },
    { id: 'public_fundraising', label: 'Public fundraising pages', desc: 'A public page per school fundraising campaign (/fundraise/…). Off: those links show “not found”' },
    { id: 'packs', label: 'Welcome packs', desc: 'Stock, issuing and payments on Equipment, Schools, Families and the parent app' },
    { id: 'equipment', label: 'Equipment & Kit', desc: 'Inventory, restock and kit lists' },
    { id: 'network', label: 'Sport Network', desc: 'PE & School Sport Partnerships Network readiness' },
    { id: 'settings', label: 'Settings', locked: true, desc: 'Organisation, modules, integrations and data' },
  ]
}

export const ALWAYS_ON = ['overview', 'settings']
/** Modules that are off until switched on (every other module is on until switched off). */
export const OFF_BY_DEFAULT = ['website']

export function moduleOn(settings: ImpactOrgSettings | null | undefined, id: string): boolean {
  if (ALWAYS_ON.includes(id)) return true
  if (OFF_BY_DEFAULT.includes(id)) return settings?.modules?.[id] === true
  return settings?.modules?.[id] !== false
}

/** The privacy policy link, only when it is a real https address. Until there is one, /join stays closed. */
export function privacyUrlOf(s: ImpactOrgSettings | null | undefined): string | null {
  const v = s?.privacyUrl?.trim()
  if (!v) return null
  try { const u = new URL(v); return u.protocol === 'https:' && u.hostname.includes('.') ? u.toString() : null } catch { return null }
}
