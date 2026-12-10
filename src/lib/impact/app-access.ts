// Who gets what in the Lumio Impact iPhone app. The decision for one org is the web
// portal's own (resolvePortal); this only narrows it to the app's three sides and says
// no to anything the app doesn't do. Never wider than the website.
//
//   hq      the org's own HQ login, or an office user (role 'hq')
//   coach   a coach member with a staff record (volunteers have no login of their own:
//           on the web the volunteer view is HQ's, so the app has no volunteer side)
//   parent  a parent member with a family record
//
// Lumio admin logins (role 'admin', acting for an org) stay on the website: the app
// never lists those orgs and every route refuses them. School and website-editor logins
// are listed with their web page only (no native side in v1).
//
// No database in the decisions, so the tests run them directly.

import { brandFor, moduleOn, type ImpactOrgSettings } from './org'
import { isActive, type MemberRole, type MemberRow } from './members'
import type { ResolvedAccess } from './portal-access'

export type AppSide = 'hq' | 'coach' | 'parent'
export const APP_SIDES: readonly AppSide[] = ['hq', 'coach', 'parent']
/** Roles that open their web page inside the app, with no native screens. */
export type WebOnlyRole = 'school' | 'website'

/** The org a request is for: the app sends the org's hq id in this header, the same one the website's /api/impact routes read. */
export { ORG_HEADER } from './org-scope'

export type AppGate =
  | { ok: true; side: AppSide; hqId: string; userId: string; email: string; settings: ImpactOrgSettings; staffId: string | null; familyId: string | null }
  | { ok: false; status: number; error: string }

/** The web portal's decision for this person at this org, narrowed to the side a route serves. */
export function appGate(access: ResolvedAccess, side: AppSide): AppGate {
  if (access.kind === 'private') return { ok: false, status: 403, error: 'This account doesn’t have access to that organisation.' }
  if (access.kind === 'hq' && access.admin) return { ok: false, status: 403, error: 'Lumio admin logins use the website, not the app.' }
  const base = { hqId: access.org.hqId, userId: access.user.id, email: access.user.email, settings: access.org.settings ?? {} }
  if (side === 'hq') {
    return access.kind === 'hq' ? { ok: true, side, ...base, staffId: null, familyId: null } : { ok: false, status: 403, error: 'Only this organisation’s HQ can open this.' }
  }
  if (access.kind !== 'member') return { ok: false, status: 403, error: side === 'coach' ? 'This login isn’t a coach here.' : 'This login isn’t a parent here.' }
  const m = access.member
  if (side === 'coach') return m.role === 'coach' && m.staff_id ? { ok: true, side, ...base, staffId: m.staff_id, familyId: null } : { ok: false, status: 403, error: 'This login isn’t a coach here.' }
  return m.role === 'parent' && m.family_id ? { ok: true, side, ...base, staffId: null, familyId: m.family_id } : { ok: false, status: 403, error: 'This login isn’t a parent here.' }
}

/** The ?view= the web portal would be asked for, so a coach who is also a parent gets the side the route serves. */
export const wantedRole = (side: AppSide): MemberRole => side

// ── "Who am I": the orgs and sides the app shows ──────────────────────────

export interface AppOrgRow { hq_id: string; slug: string; settings: ImpactOrgSettings | null }

export interface AppOrg {
  hqId: string
  slug: string
  /** Native sides, in the order the web portal ranks them (hq, coach, parent). */
  sides: AppSide[]
  /** Roles with no native side: open `webPath` in the signed-in sheet. */
  webOnly: WebOnlyRole[]
  webPath: string
  brand: { name: string; volunteer: string; volunteers: string; logoUrl: string | null; iconUrl: string; colours: { dark: string; accent: string; paper: string } }
  modules: Record<'qr_checkin' | 'packs' | 'comms' | 'families' | 'coaches' | 'community', boolean>
}

/**
 * Impact has no per-org colours yet: every portal draws in the same dark, red and paper.
 * The app uses the same, so it matches the website. (A colours setting would go in
 * impact_orgs.settings, a JSON column: no migration.)
 */
export const PORTAL_COLOURS = { dark: '#1B1B21', accent: '#D7262C', paper: '#F7F5F2' } as const

const MODULE_IDS = ['qr_checkin', 'packs', 'comms', 'families', 'coaches', 'community'] as const

/**
 * Every org this login opens in the app. `orgs` is what impact_orgs returns to them
 * (RLS: their own orgs, any role); `members` their own impact_members rows.
 * An org reached only as a Lumio admin is left out.
 */
export function appOrgs(userId: string, orgs: AppOrgRow[], members: MemberRow[], version: (s: ImpactOrgSettings | null) => string = () => ''): AppOrg[] {
  const out: AppOrg[] = []
  for (const o of orgs) {
    const mine = members.filter(m => m.user_id === userId && m.hq_id === o.hq_id && isActive(m))
    const sides = new Set<AppSide>()
    if (o.hq_id === userId || mine.some(m => m.role === 'hq')) sides.add('hq')
    if (mine.some(m => m.role === 'coach' && m.staff_id)) sides.add('coach')
    if (mine.some(m => m.role === 'parent' && m.family_id)) sides.add('parent')
    const webOnly = (['school', 'website'] as const).filter(r => mine.some(m => m.role === r))
    if (!sides.size && !webOnly.length) continue
    const b = brandFor(o.slug, o.settings)
    const v = version(o.settings)
    const q = v ? `?v=${encodeURIComponent(v)}` : ''
    out.push({
      hqId: o.hq_id, slug: o.slug,
      sides: APP_SIDES.filter(s => sides.has(s)),
      webOnly: [...webOnly],
      webPath: webOnly.includes('website') && !webOnly.includes('school') ? `/impact/${o.slug}/editor` : `/impact/${o.slug}`,
      brand: {
        name: b.org, volunteer: b.volunteer, volunteers: b.volunteers,
        logoUrl: o.settings?.logoPath ? `/api/impact/logo/${o.slug}${q}` : null,
        iconUrl: `/api/impact/icon/${o.slug}/180${q}`,
        colours: { ...PORTAL_COLOURS },
      },
      modules: Object.fromEntries(MODULE_IDS.map(id => [id, moduleOn(o.settings, id)])) as AppOrg['modules'],
    })
  }
  return out.sort((a, b) => a.brand.name.localeCompare(b.brand.name))
}

// ── Small checks the routes share ─────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)
export const isIsoDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`))
/** A family's check-in code, as printed under their QR (spaces allowed). */
export const cleanCheckinCode = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const c = v.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  return /^[A-Z0-9]{4,40}$/.test(c) ? c : null
}
/** A message body: trimmed, at most `max` characters. */
export const messageText = (v: unknown, max = 4000): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t && t.length <= max ? t : null
}
