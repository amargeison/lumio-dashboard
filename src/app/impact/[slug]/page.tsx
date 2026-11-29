'use client'

// ─── LUMIO IMPACT PORTAL ─────────────────────────────────────────────────────
// URL: /impact/[slug]
//   /impact/demo        — the demo: fictional Northvale Sport Foundation /
//                         "Rally Ten" data (src/data/impact), Lumio Impact chrome
//   /impact/<any other> — a live programme portal (e.g. /impact/ten-project)
// The URL decides demo vs live via isDemoSlug(slug, 'impact') — same rule as
// the sport portals (src/lib/config/demo-slugs.ts), never the session.
//
// House demo pattern: SportsDemoGate (email → OTP) captures leads into
// sports_demo_leads and sends the per-sport welcome email like every other
// portal. Five roles, four surfaces — HQ dashboard, School fundraising,
// Parent app, Coach + volunteer registers — rendered by the shared views in
// src/app/tenproject/[slug]/_components, fed through ImpactDataProvider.
// The legacy /tenproject route renders the same views with Ten Project data.
// Standard portal zoom 0.9 — sidebar compensates with calc(100vh / 0.9).

import React, { use, useEffect, useState } from 'react'
import { Heart, LayoutDashboard, School, Smartphone, ClipboardList, Users, LogOut, BarChart3, MapPin, ShieldCheck, Send, Share2, Package, Settings, PoundSterling, CalendarDays, BookOpen, Pin, PinOff, TrendingUp, Landmark, Target, HeartHandshake, Globe } from 'lucide-react'
import { TP_RED, TP_DARK, TP_BLACK, TP_PAPER } from '@/data/tenproject/demo-data'
import { isDemoSlug } from '@/lib/config/demo-slugs'
import { ImpactDataProvider, useImpact, type ImpactBrand, type ImpactCopy, type ImpactPortalContext } from '@/app/tenproject/[slug]/_components/ImpactDataContext'
import { IMPACT_DEMO_CONTEXT } from '@/data/impact/demo-context'
import { useLiveImpact } from '@/lib/impact/use-live-impact'
import { moduleOn } from '@/lib/impact/org'
import { createBrowserClient } from '@supabase/ssr'
import { SportsDemoGate } from '@/components/sports-demo'
import type { SportsDemoSession } from '@/components/sports-demo'
import { clearDemoSession, markDemoSignedOut } from '@/lib/demo-session/clear'
import HQView, { type HqTab } from '@/app/tenproject/[slug]/_components/HQView'
import SchoolView, { type SchoolSection } from '@/app/tenproject/[slug]/_components/SchoolView'
import ParentApp from '@/app/tenproject/[slug]/_components/ParentApp'
import { CoachView, TenorView, type CoachSection, type TenorSection } from '@/app/tenproject/[slug]/_components/RegisterViews'
import { useCommsUnread } from '@/app/tenproject/[slug]/_components/LiveComms'
import { CoachMessages } from '@/app/tenproject/[slug]/_components/CoachMessages'
import WebsiteTab from '@/app/tenproject/[slug]/_components/WebsiteTab'

// Roles offered by SportsDemoGate's wizard (it wants emoji icons). Mirrors
// rolesFor() below one-for-one; that keeps the lucide icons the chrome uses.
function gateRolesFor(brand: ImpactBrand) {
  return [
    { id: 'hq',     label: brand.hq,        icon: '📊', description: 'Programme health & oversight' },
    { id: 'school', label: 'School',        icon: '🏫', description: 'Fundraising & programme'      },
    { id: 'parent', label: 'Parent',        icon: '📱', description: 'The family app'               },
    { id: 'coach',  label: 'Coach',         icon: '📋', description: 'Sessions & registers'         },
    { id: 'tenor',  label: brand.volunteer, icon: '👥', description: 'Weekend venue & QR scan-in'   },
  ]
}

// Exit demo — the house idiom (see src/app/coach/[slug]/page.tsx). Clearing the
// session alone is not enough: the gate rebuilds one from the survivors on its
// next mount, so the marker is what parks it back on the email screen.
function signOutImpact(slug: string) {
  if (typeof window === 'undefined') return
  clearDemoSession('impact')
  markDemoSignedOut('impact')
  window.location.href = `/impact/${slug}`
}

async function signOutToLogin() {
  await createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!).auth.signOut()
  window.location.href = '/sports-login'
}

type Role = 'hq' | 'school' | 'parent' | 'coach' | 'tenor'

type RoleDef = { id: Role; label: string; desc: string; icon: React.ComponentType<{ size?: number | string; style?: React.CSSProperties }> }

function rolesFor(brand: ImpactBrand, copy: ImpactCopy): RoleDef[] {
  return [
    { id: 'hq', label: brand.hq, desc: 'Programme health, schools, funnel, fundraising oversight', icon: LayoutDashboard },
    { id: 'school', label: 'School', desc: copy.portal.schoolRoleDesc || 'Fundraising dashboard & events', icon: School },
    { id: 'parent', label: 'Parent', desc: 'The family app — booklet, sessions, messages', icon: Smartphone },
    { id: 'coach', label: 'Coach', desc: 'In-school session, one-tap register, skill taps', icon: ClipboardList },
    { id: 'tenor', label: brand.volunteer, desc: 'Weekend venue, QR scan-in, live count', icon: Users },
  ]
}

function roleTitlesFor(brand: ImpactBrand, copy: ImpactCopy): Record<Role, { title: string; sub: string }> {
  const p = copy.portal
  return {
    hq: { title: 'HQ — Programme Health', sub: 'Everything across schools, coaches, venues and funders' },
    school: { title: p.schoolTitle || 'School view', sub: p.schoolSub || 'Your programme, results and fundraising' },
    parent: { title: 'Parent app', sub: p.parentSub || 'The family app — booklet, sessions, messages' },
    coach: { title: p.coachTitle || 'Coach', sub: 'Today’s in-school session and register' },
    tenor: { title: p.tenorTitle || brand.volunteer, sub: p.tenorSub || 'Weekend family sessions and registers' },
  }
}

// The landing section per role keeps the role title; every other section shows
// its own name as the page headline.
const LANDING_SECTION: Record<Role, string> = { hq: 'overview', school: 'programme', coach: 'stats', tenor: 'session', parent: 'app' }

const SECTION_HEADERS: Record<string, Record<string, { title: string; sub: string }>> = {
  hq: {
    insights: { title: 'Insights', sub: 'Participation, conversion, impact and social value — funder-ready' },
    schools: { title: 'Schools', sub: 'Every partner school — profile, programme, stats and actions in one place' },
    community: { title: 'Community', sub: 'Families at the weekend sessions — sign-ups, visits, check-in and the waiting list' },
    families: { title: 'Families', sub: 'Every household and its children — contacts, consents, medical flags, fees and comms opt-outs' },
    venues: { title: 'Weekend venues', sub: 'Every weekend community venue — access, sessions, teams and attendance in one place' },
    coaches: { title: 'Coaches', sub: 'Your coaching team at a glance — accreditations, compliance and workload across the programme' },
    tenors: { title: 'Volunteers', sub: 'Your volunteer parents — inductions, venue cover and the “can this session run?” view' },
    comms: { title: 'Communications', sub: 'One inbox, newsletters and automations — replacing your email tools' },
    social: { title: 'Social', sub: 'Plan, schedule, publish and measure across every channel' },
    leads: { title: 'Leads', sub: 'Schools and funders, from first contact to partnered' },
    equipment: { title: 'Equipment & Kit', sub: 'Everything across venues, school bags and welcome-pack stock — edit inline, restock in one click' },
    website: { title: 'Website', sub: 'Edit your website’s pages, preview them, and publish. Nothing changes on the live site until you press Publish' },
    network: { title: 'PE & School Sport Partnership Network', sub: 'Which schools are on track to qualify for the new funding — readiness, key dates and the latest DfE guidance, in one place' },
    settings: { title: 'Settings', sub: 'Organisation, branding, integrations, comms and data' },
  },
  school: {
    insights: { title: 'Insights', sub: 'Your impact dashboard — built for governors, sponsors and your Sports Premium return' },
    fundraising: { title: 'Fundraising', sub: 'Your 2026/27 campaign — thermometer, events and donations' },
  },
  coach: {
    today: { title: 'Schools', sub: 'Your schools and today’s in-school session' },
    weekend: { title: 'Weekend sessions', sub: 'Your Saturday and Sunday family sessions' },
    resources: { title: 'Resources', sub: 'Session plans, videos and guides' },
    messages: { title: 'Messages', sub: 'Family conversations your HQ has passed to you' },
  },
  tenor: {
    resources: { title: 'Resources', sub: 'Videos, session cards, guides and who to call' },
  },
}

// The Parent app. Demo: the demo family. Live: there are no parent logins yet,
// so HQ picks a household and sees a clearly-labelled, read-only PREVIEW of
// what that family would see — never presented as a live parent login.
function ParentPreview({ fullScreen = false }: { fullScreen?: boolean }) {
  const ctx = useImpact()
  const families = (ctx.people?.families ?? []).filter(f => f.children.length)
  const [familyId, setFamilyId] = useState<string>('')
  if (ctx.mode !== 'live') return <ParentApp fullScreen={fullScreen} />
  const fam = families.find(f => f.id === familyId) ?? families[0]
  const blankVenue = { id: '', name: '', day: '', time: '', tenors: 0 }
  const preview = fam ? {
    ...ctx,
    data: {
      ...ctx.data,
      PARENT: {
        name: fam.guardian,
        children: fam.children.map(c => ({ id: c.id, name: c.name.split(' ')[0], age: c.age ?? 0, school: c.school ?? '', stickers: c.stickers })),
        venue: ctx.data.VENUES[0] ?? blankVenue,
        consents: { data: fam.consentData ?? false, photo: fam.consentPhoto ?? false, emergency: '—' },
      },
      PARENT_MESSAGES: [],
    },
  } : ctx
  return (
    <div style={{ display: 'grid', gap: 10, justifyItems: 'center' }}>
      <div style={{ width: '100%', maxWidth: 560, background: '#FCF8EE', border: '1px solid #E8CD9A', borderRadius: 11, padding: '10px 12px', fontSize: 11.5, color: '#6B5A2E' }}>
        <strong>Preview of what this family sees</strong> — not a live parent login. Parents get their own sign-in in a later phase; nothing here can be changed from this view.
        {families.length > 0 && (
          <select value={fam?.id ?? ''} onChange={e => setFamilyId(e.target.value)} style={{ display: 'block', marginTop: 8, width: '100%', border: '1px solid #E7E2DC', borderRadius: 8, padding: '7px 9px', fontSize: 12, background: '#fff', color: TP_DARK }}>
            {families.map(f => <option key={f.id} value={f.id}>{f.guardian} — {f.children.map(c => c.name.split(' ')[0]).join(' & ')}</option>)}
          </select>
        )}
      </div>
      <ImpactDataProvider value={preview}>
        <ParentApp fullScreen={fullScreen} />
      </ImpactDataProvider>
    </div>
  )
}

function headerFor(role: Role, section: string, titles: Record<Role, { title: string; sub: string }>, brand: ImpactBrand): { title: string; sub: string } {
  if (section === LANDING_SECTION[role]) return titles[role]
  const h = SECTION_HEADERS[role]?.[section]
  if (role === 'hq' && section === 'tenors' && h) return { ...h, title: brand.volunteers }
  return h ?? titles[role]
}

function ImpactPortalInner({ session, slug, onSignOut, lockTo, switchTo }: { session: SportsDemoSession; slug: string; onSignOut?: () => void; lockTo?: Role; switchTo?: string }) {
  const { brand, copy, mode, org } = useImpact()
  // Per-org modules (Settings → Modules). Off = gone from the sidebar, and a
  // role view whose module is off (School / Coach / volunteer) is hidden too.
  const on = (id: string) => moduleOn(org?.settings, id)
  const ROLE_MODULE: Partial<Record<Role, string>> = { school: 'schools', coach: 'coaches', tenor: 'tenors' }
  const roleOn = (r: Role) => !ROLE_MODULE[r] || on(ROLE_MODULE[r]!)
  // Live: a real HQ signs out of Supabase; a gated visitor leaves the portal.
  const exitPortal = onSignOut ?? (() => signOutImpact(slug))
  const exitLabel = mode === 'live' ? 'Sign out' : 'Exit demo'
  const ROLES = rolesFor(brand, copy).filter(r => roleOn(r.id))
  const ROLE_TITLES = roleTitlesFor(brand, copy)
  // Role starts unset so the programme's role picker still fronts the portal,
  // exactly as it did behind the PIN.
  const [role, setRole] = useState<Role | null>(lockTo ?? null)
  const [lockedRole, setLockedRole] = useState<Role | null>(lockTo ?? null)
  const [isMobile, setIsMobile] = useState(false)
  // Sidebar-driven sections per role (tennis-portal pattern)
  const [hqSection, setHqSection] = useState<HqTab>('overview')
  const [schoolSection, setSchoolSection] = useState<SchoolSection>('programme')
  const [coachSection, setCoachSection] = useState<CoachSection | 'messages'>('stats')
  // Unread replies in Communications, for the sidebar (live HQ only).
  const commsUnread = useCommsUnread(mode === 'live' && role === 'hq')
  const [tenorSection, setTenorSection] = useState<TenorSection>('session')

  // A module switched off while it's open → back to Overview (Coach idiom);
  // a role view switched off → back to HQ.
  const modulesKey = JSON.stringify(org?.settings?.modules ?? {})
  useEffect(() => {
    // A signed-in member stays in their role whatever the modules say.
    if (role && !roleOn(role) && !lockTo) { setRole(lockedRole && roleOn(lockedRole) ? lockedRole : 'hq'); return }
    if (!on(hqSection)) setHqSection('overview')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modulesKey, role, hqSection])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(max-width: 760px)')
    const update = () => setIsMobile(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  // Theme — paper is the default; Settings → Appearance → "Dark mode" opts in.
  const [dark, setDark] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const sync = () => setDark(localStorage.getItem('tp_dark') === '1')
    sync()
    window.addEventListener('tp-theme', sync)
    return () => window.removeEventListener('tp-theme', sync)
  }, [])

  // Sidebar pin — floating rail that expands on hover when unpinned.
  const [pinned, setPinned] = useState(true)
  const [railHover, setRailHover] = useState(false)
  useEffect(() => {
    if (typeof window !== 'undefined') setPinned(localStorage.getItem('tp_sidebar_pin') !== '0')
  }, [])
  function togglePin() {
    setPinned(p => {
      localStorage.setItem('tp_sidebar_pin', p ? '0' : '1')
      return !p
    })
  }

  // Content-area inversion keeps every component untouched; images re-invert
  // so logos, crests and photos stay true-colour. Sidebar/top bar already dark.
  // Main bg is #EEEEEB when dark — its inverse is exactly the chrome #111114.
  const darkStyle = dark ? (
    <style>{`
      .tp-theme-dark { filter: invert(1) hue-rotate(180deg); }
      .tp-theme-dark img { filter: invert(1) hue-rotate(180deg); }
    `}</style>
  ) : null
  const contentClass = dark ? 'tp-theme-dark' : undefined
  const mainBg = dark ? '#EEEEEB' : TP_PAPER

  useEffect(() => {
    if (typeof window === 'undefined' || lockTo) return
    // Deep-link support: /impact/demo?role=parent lands straight on that
    // role after the gate AND locks the session to it — a parent following the
    // website CTA never sees HQ/School/Coach/volunteer (mirrors real role-based
    // access). The unrestricted demo stays at /impact/demo with no param.
    const wanted = new URLSearchParams(window.location.search).get('role')
    if (wanted && ROLES.some(r => r.id === wanted)) {
      setRole(wanted as Role)
      setLockedRole(wanted as Role)
    }
  }, [])

  const navRoles = lockedRole ? rolesFor(brand, copy).filter(r => r.id === lockedRole) : ROLES

  // ── Role picker ──
  if (!role) {
    return (
      <div className={contentClass} style={{ minHeight: '100vh', background: mainBg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        {darkStyle}
        <div style={{ maxWidth: 680, width: '100%' }}>
          <div style={{ textAlign: 'center', marginBottom: 26 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={brand.logo} alt={brand.logoAlt} style={{ width: 190, height: 'auto', display: 'block', margin: '0 auto 10px', borderRadius: 10 }} />
            <div style={{ fontSize: 15, fontWeight: 900, color: TP_DARK, letterSpacing: 2 }}>PORTAL</div>
            <div style={{ color: '#6B6560', fontSize: 13.5, marginTop: 6 }}>
              One platform · five roles. Pick a view to explore.
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            {ROLES.map(r => {
              const Icon = r.icon
              return (
                <button
                  key={r.id}
                  onClick={() => setRole(r.id)}
                  style={{ background: '#fff', border: '1px solid #E7E2DC', borderRadius: 14, padding: 18, cursor: 'pointer', textAlign: 'left', transition: 'transform .1s' }}
                >
                  <Icon size={22} style={{ color: TP_RED }} />
                  <div style={{ fontSize: 14.5, fontWeight: 900, color: TP_DARK, marginTop: 8 }}>{r.label}</div>
                  <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 4 }}>{r.desc}</div>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  // ── Portal shell ──
  const meta = ROLE_TITLES[role]

  // Mobile: slim top bar instead of the sidebar; parent app renders full-bleed.
  if (isMobile) {
    return (
      <div style={{ minHeight: '100dvh', background: TP_PAPER, display: 'flex', flexDirection: 'column' }}>
        <div style={{ height: 52, background: TP_BLACK, display: 'flex', alignItems: 'center', gap: 10, padding: '0 12px', flexShrink: 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brand.logoDark} alt={brand.logoAlt} style={{ height: 24, width: 'auto' }} />
          {!lockedRole ? (
            <div style={{ flex: 1, display: 'flex', gap: 6, overflowX: 'auto' }}>
              {ROLES.map(r => (
                <button key={r.id} onClick={() => setRole(r.id)}
                  style={{ background: role === r.id ? TP_RED : '#22222A', color: role === r.id ? '#fff' : '#C9C4BE', border: 'none', borderRadius: 999, padding: '6px 12px', fontSize: 11, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {r.label}
                </button>
              ))}
            </div>
          ) : (
            <div style={{ flex: 1, color: '#C9C4BE', fontSize: 12, fontWeight: 700 }}>{ROLES.find(r => r.id === lockedRole)?.label}</div>
          )}
          {switchTo && <a href={`/impact/${slug}?view=${switchTo}`} style={{ display: 'block', color: '#C9C4BE', fontSize: 11.5, fontWeight: 700, marginBottom: 8 }}>Switch to {switchTo} view</a>}
          <button
            onClick={exitPortal}
            aria-label={exitLabel}
            style={{ background: 'none', color: '#8A847E', border: 'none', cursor: 'pointer', padding: 4, flexShrink: 0 }}
          >
            <LogOut size={16} />
          </button>
        </div>
        {darkStyle}
        {role === 'parent' ? (
          <div className={contentClass}><ParentPreview fullScreen /></div>
        ) : (
          <main className={`tp-resp ${contentClass ?? ''}`} style={{ flex: 1, minWidth: 0, padding: '14px 12px 30px', background: mainBg }}>
            {/* Mobile responsiveness: flatten fixed two-column grids, make the
                7-day calendar a swipeable strip, let wide tables scroll.
                Scoped to .tp-resp so desktop keeps its exact layout. */}
            <style>{`
              .tp-resp [style*="1.4fr"], .tp-resp [style*="1.3fr"], .tp-resp [style*="1.2fr"],
              .tp-resp [style*="grid-template-columns: 1fr 1fr"], .tp-resp [style*="grid-template-columns:1fr 1fr"] {
                grid-template-columns: 1fr !important;
              }
              .tp-resp [style*="repeat(7"] {
                display: flex !important;
                overflow-x: auto;
                -webkit-overflow-scrolling: touch;
                padding-bottom: 6px;
              }
              .tp-resp [style*="repeat(7"] > div { min-width: 132px; flex-shrink: 0; }
              .tp-resp table { display: block; overflow-x: auto; }
            `}</style>
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 17, fontWeight: 900, color: TP_DARK }}>{meta.title}</div>
              <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 2 }}>{meta.sub}</div>
            </div>
            {role === 'hq' && <HQView />}
            {role === 'school' && <SchoolView />}
            {role === 'coach' && <CoachView />}
            {role === 'tenor' && <TenorView />}
          </main>
        )}
      </div>
    )
  }

  // Grouped, icon-led sidebar nav per role (tennis-coach style)
  type NavIcon = React.ComponentType<{ size?: number | string; style?: React.CSSProperties }>
  const NAV_GROUPS: { group: string; items: { id: string; label: string; icon: NavIcon }[] }[] =
    role === 'hq' ? [
      { group: 'PROGRAMME', items: [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'insights', label: 'Insights', icon: BarChart3 },
      ] },
      { group: 'NETWORK', items: [
        { id: 'schools', label: 'Schools', icon: School },
        { id: 'community', label: 'Community', icon: HeartHandshake },
        { id: 'venues', label: 'Venues', icon: MapPin },
        { id: 'families', label: 'Families', icon: Heart },
      ] },
      { group: 'TEAM', items: [
        { id: 'coaches', label: 'Coaches', icon: ShieldCheck },
        { id: 'tenors', label: brand.volunteers, icon: Users },
      ] },
      { group: 'ENGAGE', items: [
        { id: 'comms', label: 'Communications', icon: Send },
        { id: 'social', label: 'Social', icon: Share2 },
        { id: 'website', label: 'Website', icon: Globe },
      ] },
      { group: 'GROWTH', items: [
        { id: 'leads', label: 'Leads', icon: Target },
      ] },
      { group: 'OPERATIONS', items: [
        { id: 'equipment', label: 'Equipment & Kit', icon: Package },
        { id: 'network', label: 'Sport Network', icon: Landmark },
        { id: 'settings', label: 'Settings', icon: Settings },
      ] },
    ]
    : role === 'school' ? [
      { group: 'YOUR SCHOOL', items: [
        { id: 'programme', label: 'Our programme', icon: BarChart3 },
        { id: 'insights', label: 'Insights', icon: TrendingUp },
        { id: 'fundraising', label: 'Fundraising', icon: PoundSterling },
      ] },
    ]
    : role === 'coach' ? [
      { group: 'COACHING', items: [
        { id: 'stats', label: 'My stats', icon: BarChart3 },
        { id: 'today', label: 'Schools', icon: School },
        { id: 'weekend', label: 'Weekend sessions', icon: CalendarDays },
        { id: 'resources', label: 'Resources', icon: BookOpen },
        ...(mode === 'live' ? [{ id: 'messages', label: 'Messages', icon: Send }] : []),
      ] },
    ]
    : role === 'tenor' ? [
      { group: 'VOLUNTEERING', items: [
        { id: 'session', label: 'Today’s session', icon: ClipboardList },
        { id: 'resources', label: 'Resources', icon: BookOpen },
      ] },
    ]
    : [
      { group: 'FAMILY', items: [{ id: 'app', label: 'The family app', icon: Smartphone }] },
    ]
  const VISIBLE_NAV = role === 'hq'
    ? NAV_GROUPS.map(g => ({ ...g, items: g.items.filter(i => on(i.id)) })).filter(g => g.items.length > 0)
    : NAV_GROUPS
  const activeSection =
    role === 'hq' ? hqSection : role === 'school' ? schoolSection : role === 'coach' ? coachSection : role === 'tenor' ? tenorSection : 'app'
  function setSection(id: string) {
    if (role === 'hq') setHqSection(id as HqTab)
    else if (role === 'school') setSchoolSection(id as SchoolSection)
    else if (role === 'coach') setCoachSection(id as CoachSection | 'messages')
    else if (role === 'tenor') setTenorSection(id as TenorSection)
  }
  const expanded = pinned || railHover
  const sidebarWidth = expanded ? 232 : 64

  return (
    <div style={{ zoom: 0.9, minHeight: 'calc(100vh / 0.9)', background: TP_PAPER, display: 'flex' }}>
      {/* Sidebar — black chrome, floating rail with pin, grouped icon menu */}
      {!pinned && <div style={{ width: 64, flexShrink: 0 }} />}
      <aside
        onMouseEnter={() => setRailHover(true)}
        onMouseLeave={() => setRailHover(false)}
        style={{
          width: sidebarWidth, transition: 'width .16s ease', background: TP_BLACK,
          display: 'flex', flexDirection: 'column', minHeight: 0, flexShrink: 0, overflow: 'hidden',
          ...(pinned
            ? { position: 'sticky' as const, top: 0, height: 'calc(100vh / 0.9)' }
            : { position: 'fixed' as const, left: 0, top: 0, height: 'calc(100vh / 0.9)', zIndex: 50, boxShadow: expanded ? '10px 0 34px #00000066' : 'none' }),
        }}
      >
        <div style={{ padding: expanded ? '18px 16px 12px' : '18px 0 12px', display: 'flex', alignItems: 'flex-start', justifyContent: expanded ? 'space-between' : 'center', gap: 8 }}>
          {expanded ? (
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={brand.logoDark} alt={brand.logoAlt} style={{ width: 108, height: 'auto', display: 'block', borderRadius: 6 }} />
              <div style={{ fontSize: 9.5, color: '#8A847E', marginTop: 6, letterSpacing: 1 }}>{mode === 'live' ? 'PORTAL' : 'PORTAL · DEMO'}</div>
              {session.userName && (
                <div style={{ fontSize: 10, color: '#C9C4BE', marginTop: 4, maxWidth: 108, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{session.userName}</div>
              )}
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.favicon64} alt={brand.faviconAlt} style={{ width: 30, height: 30, borderRadius: 7 }} />
          )}
          {expanded && (
            <button onClick={togglePin} title={pinned ? 'Unpin — sidebar floats and expands on hover' : 'Pin sidebar open'}
              style={{ background: pinned ? '#22222A' : TP_RED, color: pinned ? '#8A847E' : '#fff', border: 'none', borderRadius: 7, padding: 6, cursor: 'pointer', display: 'inline-flex' }}>
              {pinned ? <Pin size={13} /> : <PinOff size={13} />}
            </button>
          )}
        </div>
        <nav style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: expanded ? '2px 10px' : '2px 8px' }}>
          {VISIBLE_NAV.map(g => (
            <div key={g.group} style={{ marginBottom: 8 }}>
              {expanded && (
                <div style={{ fontSize: 9, fontWeight: 800, color: '#6B6560', letterSpacing: 1.4, padding: '6px 12px 4px' }}>{g.group}</div>
              )}
              {g.items.map(s => {
                const Icon = s.icon
                const active = activeSection === s.id
                return (
                  <button
                    key={s.id}
                    onClick={() => setSection(s.id)}
                    title={s.label}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: expanded ? 'flex-start' : 'center', gap: 10, width: '100%', background: active ? TP_RED : 'none', color: active ? '#fff' : '#C9C4BE', border: 'none', borderRadius: 9, padding: expanded ? '8px 12px' : '9px 0', fontSize: 12.5, fontWeight: active ? 800 : 600, cursor: 'pointer', marginBottom: 2, textAlign: 'left', whiteSpace: 'nowrap' }}
                  >
                    <Icon size={15} style={{ flexShrink: 0 }} />
                    {expanded && s.label}
                    {s.id === 'comms' && role === 'hq' && commsUnread > 0 && <span aria-label={`${commsUnread} unread`} style={{ marginLeft: expanded ? 'auto' : -8, background: active ? '#fff' : TP_RED, color: active ? TP_RED : '#fff', borderRadius: 999, fontSize: 9.5, fontWeight: 900, padding: '1px 6px' }}>{commsUnread}</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>
        {/* Switch view */}
        {expanded && !lockedRole && (
          <div style={{ padding: '10px 10px 4px', borderTop: '1px solid #33333B' }}>
            <div style={{ fontSize: 9.5, fontWeight: 800, color: '#6B6560', letterSpacing: 1.2, padding: '2px 12px 6px' }}>SWITCH VIEW</div>
            {navRoles.map(r => {
              const Icon = r.icon
              const active = role === r.id
              return (
                <button
                  key={r.id}
                  onClick={() => setRole(r.id)}
                  style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', background: active ? '#22222A' : 'none', color: active ? '#fff' : '#8A847E', border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 11.5, fontWeight: active ? 800 : 600, cursor: 'pointer', marginBottom: 2, textAlign: 'left' }}
                >
                  <Icon size={14} style={{ color: active ? TP_RED : undefined }} /> {r.label} {active && <span style={{ marginLeft: 'auto', color: TP_RED }}>✓</span>}
                </button>
              )
            })}
          </div>
        )}
        {expanded && (
        <div style={{ padding: 12 }}>
          {switchTo && <a href={`/impact/${slug}?view=${switchTo}`} style={{ display: 'block', color: '#C9C4BE', fontSize: 11.5, fontWeight: 700, marginBottom: 8 }}>Switch to {switchTo} view</a>}
          <button
            onClick={exitPortal}
            style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', background: 'none', color: '#8A847E', border: '1px solid #33333B', borderRadius: 9, padding: '9px 12px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
          >
            <LogOut size={14} /> {exitLabel}
          </button>
        </div>
        )}
      </aside>

      {/* Main */}
      {darkStyle}
      <main className={contentClass} style={{ flex: 1, minWidth: 0, padding: '22px 26px 40px', background: mainBg }}>
        {(() => { const hm = role === 'parent' ? meta : headerFor(role, activeSection, ROLE_TITLES, brand); return (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 21, fontWeight: 900, color: TP_DARK }}>{hm.title}</div>
          <div style={{ fontSize: 12.5, color: '#6B6560', marginTop: 3 }}>{hm.sub}</div>
        </div>
        ) })()}
        {role === 'hq' && <HQView section={hqSection} onSectionChange={setHqSection} />}
        {role === 'school' && <SchoolView section={schoolSection} />}
        {role === 'parent' && <ParentPreview />}
        {role === 'coach' && (coachSection === 'messages' ? <CoachMessages /> : <CoachView section={coachSection} />)}
        {role === 'tenor' && <TenorView section={tenorSection} />}
      </main>
    </div>
  )
}

// ─── Main Page ──────────────────────────────────────────────────────────────
// SportsDemoGate fronts the portal exactly as it does for the other sports
// (see src/app/nonleague/[slug]/page.tsx): email → OTP → the portal below.
export default function ImpactPortal({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  // Keyed, so nothing loaded for one org is still there on another's address.
  return <PortalAt key={slug} slug={slug} />
}

// Generic on purpose: no org name, logo or anything else that says who is here.
function PrivatePortal({ slug, signedInAs, error }: { slug: string; signedInAs: string | null; error?: string }) {
  return (
    <div style={{ minHeight: '100vh', background: TP_PAPER, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ maxWidth: 440, background: '#fff', border: '1px solid #E7E2DC', borderRadius: 14, padding: 24, textAlign: 'center' }}>
        <div style={{ fontSize: 16, fontWeight: 900, color: TP_DARK }}>This portal is private — sign in</div>
        {signedInAs && <div style={{ fontSize: 12.5, color: '#6B6560', marginTop: 8, lineHeight: 1.55 }}>You’re signed in as {signedInAs}, which doesn’t have access here.</div>}
        {error && <div role="alert" style={{ fontSize: 12.5, color: TP_RED, marginTop: 8, lineHeight: 1.55 }}>{error}</div>}
        <a href={`/sports-login?redirectTo=${encodeURIComponent(`/impact/${slug}`)}`} style={{ display: 'inline-block', marginTop: 14, background: TP_RED, color: '#fff', borderRadius: 9, padding: '10px 16px', fontSize: 12.5, fontWeight: 800, textDecoration: 'none' }}>Sign in</a>
        {signedInAs && <div style={{ marginTop: 12 }}><button onClick={signOutToLogin} style={{ background: 'none', border: 'none', color: TP_RED, fontSize: 12.5, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Sign out</button></div>}
      </div>
    </div>
  )
}

function AdminStrip() {
  const { actingAsAdmin, brand } = useImpact()
  if (!actingAsAdmin) return null
  return <div role="status" style={{ position: 'sticky', top: 0, zIndex: 40, background: '#FCE9C8', borderBottom: '2px solid #9A6A0B', color: '#5F4207', padding: '8px 16px', fontSize: 12.5, fontWeight: 800, textAlign: 'center' }}>Acting as admin for {brand.org}</div>
}

function PortalAt({ slug }: { slug: string }) {
  // URL decides demo vs live (see src/lib/config/demo-slugs.ts) — never the
  // session. Live portals load their HQ's Supabase data, or stay empty.
  const isDemo = isDemoSlug(slug, 'impact')
  const live = useLiveImpact(slug, !isDemo)
  const ctx: ImpactPortalContext = isDemo ? IMPACT_DEMO_CONTEXT : live.ctx

  if (!live.ready) return (
    <div style={{ minHeight: '100vh', background: TP_PAPER, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ fontSize: 11, color: '#8A847E', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Loading…</div>
    </div>
  )

  // A signed-in coach, parent or school: their own view, with no picker.
  if (!isDemo && live.member) {
    const m = live.member
    if (m.error || m.role === 'school') {
      return (
        <div style={{ minHeight: '100vh', background: TP_PAPER, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ maxWidth: 440, background: '#fff', border: '1px solid #E7E2DC', borderRadius: 14, padding: 24, textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 900, color: TP_DARK }}>{m.error ? 'Your portal couldn’t load' : 'Your school view is on its way'}</div>
            <div style={{ fontSize: 12.5, color: '#6B6560', marginTop: 8, lineHeight: 1.55 }}>{m.error ?? `${ctx.brand.org} will let you know when it’s ready.`}</div>
            <button onClick={signOutToLogin} style={{ marginTop: 14, background: 'none', border: 'none', color: TP_RED, fontSize: 12.5, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Sign out</button>
          </div>
        </div>
      )
    }
    if (m.role === 'website') {
      // A website editor: the Website section only, nothing else of the org.
      return (
        <ImpactDataProvider value={ctx}>
          <div style={{ background: TP_DARK, height: 52, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', boxSizing: 'border-box' }}>
            <span style={{ color: '#fff', fontSize: 13, fontWeight: 800 }}>{ctx.brand.org} · Website</span>
            <button onClick={signOutToLogin} style={{ background: 'none', border: 'none', color: '#C9C4BE', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Sign out</button>
          </div>
          <div style={{ background: TP_PAPER, minHeight: 'calc(100vh - 52px)', padding: 16 }}><WebsiteTab /></div>
        </ImpactDataProvider>
      )
    }
    if (m.role === 'parent') {
      return (
        <ImpactDataProvider value={ctx}>
          <div style={{ background: TP_DARK, height: 52, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', boxSizing: 'border-box' }}>
            <span style={{ color: '#fff', fontSize: 13, fontWeight: 800 }}>{ctx.brand.org}</span>
            <span style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              {m.otherRole && <a href={`/impact/${slug}?view=${m.otherRole}`} style={{ color: '#C9C4BE', fontSize: 12, fontWeight: 700 }}>Switch to {m.otherRole} view</a>}
              <button onClick={signOutToLogin} style={{ background: 'none', border: 'none', color: '#C9C4BE', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Sign out</button>
            </span>
          </div>
          <ParentApp fullScreen />
        </ImpactDataProvider>
      )
    }
    const session: SportsDemoSession = {
      email: m.email, userName: ctx.brand.org, clubName: ctx.brand.org, role: 'coach',
      photoDataUrl: null, logoDataUrl: null, sport: 'impact', verifiedAt: new Date().toISOString(), isDemoShell: false,
    }
    return (
      <ImpactDataProvider value={ctx}>
        <ImpactPortalInner session={session} slug={slug} onSignOut={signOutToLogin} lockTo="coach" switchTo={m.otherRole ?? undefined} />
      </ImpactDataProvider>
    )
  }

  // Signed-in Impact HQ of this org → straight into their portal (Tennis pattern).
  if (!isDemo && live.hq) {
    const hq = live.hq
    const session: SportsDemoSession = {
      email: hq.email, userName: hq.name, clubName: ctx.brand.org, role: 'hq',
      photoDataUrl: null, logoDataUrl: null, sport: 'impact', verifiedAt: new Date().toISOString(), isDemoShell: false,
    }
    return (
      <ImpactDataProvider value={ctx}>
        <AdminStrip />
        <ImpactPortalInner session={session} slug={slug} onSignOut={signOutToLogin} />
      </ImpactDataProvider>
    )
  }

  // A live org's page is private: nobody else gets anything but this card, whether or
  // not there's an org at this address.
  if (!isDemo) return <PrivatePortal slug={slug} signedInAs={live.signedInAs} error={ctx.loadError} />

  return (
    <ImpactDataProvider value={ctx}>
    <SportsDemoGate
      sport="impact"
      defaultClubName={ctx.brand.org}
      defaultSlug={slug}
      accentColor="#D7262C"
      accentColorLight="#F87171"
      sportEmoji="🏫"
      sportLabel="Lumio Impact"
      roles={gateRolesFor(ctx.brand)}
      // Straight from OTP into the portal. The wizard's profile step renders a
      // six-attribute FIFA-style player card (SPORT_STATS), which is the wrong
      // artefact for a programme platform — and with no 'impact' entry it would
      // fall back to football's. The portal has its own role picker anyway.
      skipWizard
    >
      {(session) => <ImpactPortalInner session={session} slug={slug} />}
    </SportsDemoGate>
    </ImpactDataProvider>
  )
}
