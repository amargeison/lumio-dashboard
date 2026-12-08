'use client'

import React, { useEffect, useState, useRef } from 'react'
import { Heart, AlertCircle, Info, TrendingUp, Users, School, ClipboardList, ShieldCheck, PoundSterling, BarChart3, LayoutDashboard, MapPin, Settings, Send, Share2, Package, Landmark, Target, HeartHandshake } from 'lucide-react'
import { Card, SectionTitle, Stat, Pill, Thermometer, EmptyState } from './ui'
import Insights from './Insights'
import { CoachesTab, TenorsTab } from './PeopleViews'
import SchoolsTab, { SCHOOL_GROUPS } from './SchoolsTab'
import VenuesTab from './VenuesTab'
import SettingsTab from './SettingsTab'
import CommsTab from './CommsTab'
import SocialTab from './SocialTab'
import LeadsTab from './LeadsTab'
import EquipmentTab from './EquipmentTab'
import SportNetworkTab from './SportNetworkTab'
import FamiliesTab from './FamiliesTab'
import CommunityTab from './CommunityTab'
import WebsiteTab from './WebsiteTab'
import { openFunderDoc } from '../_lib/funder-docs'
import { TP_RED, TP_DARK } from '@/data/tenproject/demo-data'
import { useImpact } from './ImpactDataContext'
import { moduleOn } from '@/lib/impact/org'
import { isoToday } from '@/lib/impact/compliance'
import { lowStockLines, packStats } from '@/lib/impact/packs'
import { termOf } from '@/lib/impact/term'
import { usePackAccess, usePackChildren } from './PackIssue'
import { formatDayTime } from '@/lib/impact/session-time'
import ImpactGettingStarted from './ImpactGettingStarted'
import { WeekendFootnote, WeekendMeasureRows } from './WeekendConversion'

const STATUS_TONE: Record<string, 'red' | 'green' | 'amber' | 'grey' | 'dark'> = {
  running: 'green',
  fundraising: 'red',
  confirmed: 'dark',
  enquiry: 'grey',
  complete: 'amber',
}

export type HqTab = 'overview' | 'insights' | 'schools' | 'community' | 'venues' | 'families' | 'coaches' | 'tenors' | 'comms' | 'social' | 'website' | 'leads' | 'equipment' | 'network' | 'settings'

export const HQ_SECTIONS: { id: HqTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'insights', label: 'Insights' },
  { id: 'schools', label: 'Schools' },
  { id: 'community', label: 'Community' },
  { id: 'venues', label: 'Venues' },
  { id: 'coaches', label: 'Coaches' },
  { id: 'tenors', label: 'TENORs' },
  { id: 'comms', label: 'Comms' },
  { id: 'social', label: 'Social' },
  { id: 'leads', label: 'Leads' },
  { id: 'equipment', label: 'Equipment & Kit' },
  { id: 'network', label: 'Sport Network' },
  { id: 'settings', label: 'Settings' },
]

export default function HQView({ section, onSectionChange }: {
  /** Controlled mode — the portal sidebar drives the section and the internal tab bar is hidden. */
  section?: HqTab
  onSectionChange?: (s: HqTab) => void
}) {
  const ctx = useImpact()
  const { brand } = ctx
  const { SCHOOLS, VENUES, HQ_STATS, FUNNEL, IMPACT_AREAS, NEEDS_ATTENTION, CAMPAIGN } = ctx.data
  const [showRegisters, setShowRegisters] = useState(false)
  const { ready: packsReady, packs } = usePackAccess()
  const packChildIds = usePackChildren().map(c => c.id)
  const packTile = packsReady ? packStats(packs, packChildIds, termOf(isoToday(), ctx.org?.settings.termDates)) : null
  const attention = packsReady ? [...NEEDS_ATTENTION, ...lowStockLines(packs)] : NEEDS_ATTENTION
  const registers = HQ_STATS.outstandingRegisters ?? []
  const schoolsTotal = HQ_STATS.schoolsTotal ?? 0
  const ofSchools = `of ${schoolsTotal} ${schoolsTotal === 1 ? 'school' : 'schools'}`
  const [tab, setTabState] = useState<HqTab>(section ?? 'overview')
  const [openId, setOpenId] = useState<string | undefined>(undefined)
  const [schoolFilter, setSchoolFilter] = useState<string | undefined>(undefined)
  const controlled = section !== undefined
  // The section this view moved to itself: the sidebar echoing it back mustn't drop the deep link.
  const movedTo = useRef<HqTab | null>(null)

  useEffect(() => {
    if (section === undefined) return
    setTabState(section)
    if (movedTo.current !== section) { setOpenId(undefined); setSchoolFilter(undefined) }
    movedTo.current = null
  }, [section])

  function setTab(t: HqTab) {
    setSchoolFilter(undefined)
    setTabState(t)
    onSectionChange?.(t)
  }

  // Overview sections deep-link into tabs (click a school → that school's page; a tile → its list, filtered)
  function goTo(target: HqTab, id?: string, filter?: string) {
    setOpenId(id)
    setSchoolFilter(filter)
    setTabState(target)
    movedTo.current = target
    onSectionChange?.(target)
  }
  const tile = (target: HqTab, label: string, filter?: string) => ({ role: 'link' as const, tabIndex: 0, title: `Open ${label}`, onClick: () => goTo(target, undefined, filter), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goTo(target, undefined, filter) } }, style: { cursor: 'pointer', display: 'grid' } })

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {ctx.loadError && (
        <div role="alert" style={{ background: '#FDECEC', border: '1px solid #F3B9B9', color: '#8A1C1C', borderRadius: 10, padding: '10px 14px', fontSize: 12.5, fontWeight: 700 }}>
          Couldn’t load your data — {ctx.loadError}
        </div>
      )}
      {/* HQ tabs (hidden when the sidebar drives sections) */}
      {!controlled && (
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {([
          { id: 'overview' as const, label: 'Overview', icon: LayoutDashboard },
          { id: 'insights' as const, label: 'Insights', icon: BarChart3 },
          { id: 'schools' as const, label: 'Schools', icon: School },
          { id: 'community' as const, label: 'Community', icon: HeartHandshake },
          { id: 'venues' as const, label: 'Venues', icon: MapPin },
          ...(ctx.org ? [{ id: 'families' as const, label: 'Families', icon: Heart }] : []),
          { id: 'coaches' as const, label: 'Coaches', icon: ShieldCheck },
          { id: 'tenors' as const, label: brand.volunteers, icon: Users },
          { id: 'comms' as const, label: 'Communications', icon: Send },
          { id: 'social' as const, label: 'Social', icon: Share2 },
          ...(ctx.org ? [{ id: 'leads' as const, label: 'Leads', icon: Target }] : []),
          { id: 'equipment' as const, label: 'Equipment', icon: Package },
          { id: 'network' as const, label: 'Sport Network', icon: Landmark },
          { id: 'settings' as const, label: 'Settings', icon: Settings },
        ]).filter(t => moduleOn(ctx.org?.settings, t.id)).map(t => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              onClick={() => { setOpenId(undefined); setTab(t.id) }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: active ? TP_DARK : '#fff', color: active ? '#fff' : TP_DARK, border: '1px solid #E7E2DC', borderRadius: 10, padding: '9px 16px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}
            >
              <Icon size={14} /> {t.label}
            </button>
          )
        })}
      </div>
      )}

      {tab === 'insights' && <Insights />}
      {tab === 'schools' && <SchoolsTab key={`${openId}|${schoolFilter}`} initialId={openId} initialStatus={schoolFilter} />}
      {tab === 'community' && <CommunityTab />}
      {tab === 'coaches' && <CoachesTab />}
      {tab === 'tenors' && <TenorsTab />}
      {tab === 'venues' && <VenuesTab initialId={openId} />}
      {tab === 'families' && <FamiliesTab />}
      {tab === 'comms' && <CommsTab key={schoolFilter ?? ''} initialSub={schoolFilter === 'newsletters' ? 'newsletters' : undefined} />}
      {tab === 'social' && <SocialTab />}
      {tab === 'website' && <WebsiteTab />}
      {tab === 'leads' && <LeadsTab />}
      {tab === 'equipment' && <EquipmentTab />}
      {tab === 'network' && <SportNetworkTab />}
      {tab === 'settings' && <SettingsTab />}

      {tab === 'overview' && (<>
      {ctx.mode === 'live' && <ImpactGettingStarted onNavigate={t => { if (t === 'website') window.location.href = `/impact/${ctx.org?.slug}/editor`; else { const [tabId, sub] = t.split(':'); goTo(tabId as HqTab, undefined, sub) } }} />}
      {/* Programme health stats */}
      {ctx.mode === 'live' ? (
        // At most four across, so seven tiles wrap 4 + 3 instead of squeezing their text.
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(max(130px, calc(25% - 12px)), 1fr))', gap: 12 }}>
          {/* Each tile opens its page, filtered to what it counts. */}
          <div {...tile(ctx.org ? 'families' : 'schools', 'Families')}><Stat label="Children reached this term" value={HQ_STATS.childrenThisTerm ?? 0} accent /></div>
          <div {...tile('schools', 'active schools', SCHOOL_GROUPS.active)}><Stat label="Active schools" value={HQ_STATS.schoolsActive ?? 0} sub={ofSchools} /></div>
          <div {...tile('schools', 'schools in the pipeline', SCHOOL_GROUPS.pipeline)}><Stat label="Schools in pipeline" value={HQ_STATS.schoolsPipeline} sub={ofSchools} /></div>
          <div {...tile('schools', 'complete and renewal schools', SCHOOL_GROUPS.complete)}><Stat label="Complete / renewal" value={HQ_STATS.schoolsComplete ?? 0} sub={ofSchools} /></div>
          <div {...tile('community', 'Community')}><Stat label="Weekend visits this term" value={HQ_STATS.weekendVisitsThisTerm} /></div>
          <button onClick={() => setShowRegisters(v => !v)} disabled={!registers.length} aria-expanded={showRegisters} style={{ all: 'unset', cursor: registers.length ? 'pointer' : 'default', display: 'grid' }}>
            <Stat label="Registers outstanding" value={HQ_STATS.registersOutstanding} accent sub={registers.length ? 'Tap to see them' : undefined} />
          </button>
          <div {...tile('coaches', 'Coaches')}><Stat label="Certificates expiring or expired" value={HQ_STATS.dbsExpiring} /></div>
          {packTile && <div {...tile('equipment', 'Equipment')}><Stat label="Welcome packs issued" value={packTile.issuedThisTerm} sub={`of ${packTile.children} ${packTile.children === 1 ? 'child' : 'children'} this term`} /></div>}
        </div>
      ) : (
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <Stat label="Children reached this week" value={HQ_STATS.childrenThisWeek} accent />
        <Stat label="Programmes running" value={HQ_STATS.schoolsRunning} />
        <Stat label="Schools in pipeline" value={HQ_STATS.schoolsPipeline} />
        <Stat label="Weekend visits this term" value={HQ_STATS.weekendVisitsThisTerm} />
        <Stat label="Registers outstanding" value={HQ_STATS.registersOutstanding} accent />
        <Stat label="DBS/certs expiring soon" value={HQ_STATS.dbsExpiring} />
        {packTile && <Stat label="Welcome packs issued" value={packTile.issuedThisTerm} sub={`of ${packTile.children} children this term`} />}
      </div>
      )}

      {showRegisters && registers.length > 0 && (
        <Card>
          <SectionTitle sub="Sessions in the last 14 days with no marks at all">Registers outstanding</SectionTitle>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, color: TP_DARK }}>
              <thead><tr style={{ textAlign: 'left', color: '#8A847E', fontSize: 10.5 }}>
                <th style={{ padding: '5px 8px 5px 0' }}>School</th><th style={{ padding: '5px 8px 5px 0' }}>Date</th><th style={{ padding: '5px 0' }}>Coach</th>
              </tr></thead>
              <tbody>
                {registers.map(r => (
                  <tr key={r.id} style={{ borderTop: '1px solid #F0EBE5' }}>
                    <td style={{ padding: '9px 8px 9px 0', fontWeight: 800 }}>{r.school}</td>
                    <td style={{ padding: '9px 8px 9px 0', whiteSpace: 'nowrap' }}>{r.dateLabel}</td>
                    <td style={{ padding: '9px 0' }}>{r.coach}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Needs attention */}
      <Card>
        <SectionTitle sub="The programme-health briefing — registers, renewals, compliance and fundraising triggers in one list">
          Needs attention
        </SectionTitle>
        {attention.length === 0 && <EmptyState compact icon={Info} title="Nothing needs attention yet" sub="Missing registers, renewals, DBS/certificate expiries and fundraising triggers land here automatically once programmes are running." />}
        <div style={{ display: 'grid', gap: 8 }}>
          {attention.map(item => (
            <button key={item.id} onClick={() => 'id' in item.target && item.target.id === 'registers' ? setShowRegisters(true) : goTo(item.target.tab as HqTab, 'id' in item.target ? item.target.id : undefined)} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: item.kind === 'warn' ? '#FDF3F3' : '#F7F5F2', border: 'none', borderRadius: 10, padding: '10px 12px', cursor: 'pointer', textAlign: 'left', width: '100%', fontFamily: 'inherit' }}>
              {item.kind === 'warn'
                ? <AlertCircle size={16} style={{ color: TP_RED, flexShrink: 0, marginTop: 1 }} />
                : <Info size={16} style={{ color: '#6B6560', flexShrink: 0, marginTop: 1 }} />}
              <div style={{ flex: 1, fontSize: 13, color: TP_DARK }}>{item.text}</div>
              <span style={{ fontSize: 11, fontWeight: 900, color: TP_RED, flexShrink: 0 }}>Open →</span>
            </button>
          ))}
        </div>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 16 }}>
        {/* Schools & programmes */}
        <Card>
          <SectionTitle sub="Enquiry → fundraising → confirmed → running → complete → renewal">
            <School size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Schools & programmes
          </SectionTitle>
          {SCHOOLS.length === 0 ? (
            <EmptyState icon={School} title="No schools yet" sub="Add your first partner school — its programme, cohorts, registers and fundraising all build from there." />
          ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, color: TP_DARK }}>
            <thead>
              <tr style={{ textAlign: 'left', color: '#6B6560', fontSize: 11 }}>
                <th style={{ padding: '6px 4px' }}>School</th>
                <th style={{ padding: '6px 4px' }}>Status</th>
                <th style={{ padding: '6px 4px' }}>Children</th>
                <th style={{ padding: '6px 4px' }}>Activation</th>
                <th style={{ padding: '6px 4px' }}>Note</th>
              </tr>
            </thead>
            <tbody>
              {SCHOOLS.map(s => (
                <tr key={s.id} onClick={() => goTo('schools', s.id)} style={{ borderTop: '1px solid #F0EBE5', cursor: 'pointer' }}>
                  <td style={{ padding: '8px 4px', fontWeight: 700, color: TP_DARK }}>{s.name} <span style={{ color: TP_RED, fontWeight: 900, fontSize: 11 }}>→</span><div style={{ fontWeight: 400, fontSize: 11, color: '#8A847E' }}>{s.borough} · {s.headTeacher}</div></td>
                  <td style={{ padding: '8px 4px' }}><Pill tone={STATUS_TONE[s.status]}>{s.status.toUpperCase()}</Pill></td>
                  <td style={{ padding: '8px 4px' }}>{s.children ?? '—'}</td>
                  <td style={{ padding: '8px 4px' }}>{s.activation != null ? `${s.activation}%` : '—'}</td>
                  <td style={{ padding: '8px 4px', color: '#6B6560' }}>{s.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </Card>

        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          {/* Conversion funnel */}
          <Card>
            <SectionTitle sub={ctx.mode === 'live' ? 'School → weekend, all schools: signed up for weekends, and attended a weekend session (per school on Insights)' : 'School → weekend — the metric that matters (per school in the full build)'}>
              <TrendingUp size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Conversion funnel
            </SectionTitle>
            {ctx.mode === 'live' && ctx.insights && !ctx.insights.conversion.need ? (
              // Live: both measures across every school (signed up first), as on Insights.
              <button onClick={() => goTo('insights')} style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }}>
                <WeekendMeasureRows m={ctx.insights.conversion.total} />
                <WeekendFootnote />
              </button>
            ) : FUNNEL.length === 0 && <EmptyState compact title="No conversion data yet" sub="Builds from school children, weekend sign-ups and weekend registers." />}
            <div style={{ display: 'grid', gap: 7 }}>
              {FUNNEL.map(f => (
                <div key={f.stage}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 3 }}>
                    <span style={{ fontWeight: 600, color: TP_DARK }}>{f.stage}</span>
                    <span style={{ color: '#6B6560' }}>{f.n} · {f.pct}%</span>
                  </div>
                  <div style={{ background: '#EFEBE6', borderRadius: 999, height: 8 }}>
                    <div style={{ width: `${f.pct}%`, height: '100%', background: TP_RED, borderRadius: 999 }} />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Fundraising oversight */}
          <Card>
            <SectionTitle sub="Campaigns across unfunded schools, with match-funding triggers">
              <PoundSterling size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Fundraising oversight
            </SectionTitle>
            {!CAMPAIGN.school ? <EmptyState compact icon={PoundSterling} title="No live campaigns" sub="When an unfunded school starts fundraising, its thermometer and match-funding triggers show here." /> : (<>
            <button onClick={() => goTo('schools', ctx.copy.hq.campaignSchoolId || SCHOOLS.find(s => s.name === CAMPAIGN.school)?.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 12.5, fontWeight: 700, color: TP_DARK, marginBottom: 8, fontFamily: 'inherit' }}>{CAMPAIGN.school} <span style={{ color: TP_RED, fontWeight: 900, fontSize: 11 }}>→</span></button>
            <Thermometer raised={CAMPAIGN.raised} target={CAMPAIGN.target} height={16} />
            <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 8 }}>{CAMPAIGN.matchNote}</div>
            </>)}
          </Card>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {/* Weekend venues */}
        <Card>
          <SectionTitle sub={`Community sessions, ${brand.volunteer} cover and last register counts`}>
            <Users size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Weekend venues
          </SectionTitle>
          {VENUES.length === 0 && <EmptyState compact icon={MapPin} title="No weekend venues yet" sub="Add a community venue to run free family sessions." />}
          <div style={{ display: 'grid', gap: 8 }}>
            {VENUES.map(v => (
              <button key={v.id} onClick={() => goTo('venues', v.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F7F5F2', border: 'none', borderRadius: 10, padding: '10px 12px', cursor: 'pointer', textAlign: 'left', width: '100%', fontFamily: 'inherit' }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: TP_DARK }}>{v.name} {v.external && <Pill tone="grey">LINKED VENUE</Pill>} <span style={{ color: TP_RED, fontWeight: 900, fontSize: 11 }}>→</span></div>
                  <div style={{ fontSize: 11.5, color: '#6B6560' }}>{[formatDayTime(v.day, v.time), moduleOn(ctx.org?.settings, 'tenors') || ctx.mode !== 'live' ? `${v.tenors} ${v.tenors === 1 ? brand.volunteer : brand.volunteers}` : null, ctx.mode === 'live' && v.status && v.status !== 'running' ? (v.status === 'paused' ? 'paused' : 'coming soon') : null].filter(Boolean).join(' · ')}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 17, fontWeight: 900, color: TP_RED }}>{v.lastCount}</div>
                  <div style={{ fontSize: 10.5, color: '#8A847E' }}>last register</div>
                </div>
              </button>
            ))}
          </div>
        </Card>

        {/* Impact snapshot */}
        <Card>
          <SectionTitle sub="AI-drafted, funder-ready reports built from registers and family feedback">
            <ShieldCheck size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Impact & funder reporting
          </SectionTitle>
          <div style={{ fontSize: 12.5, color: TP_DARK, marginBottom: 10 }}>
            Family-reported impact areas this term:
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {IMPACT_AREAS.map(a => <Pill key={a} tone="grey">{a}</Pill>)}
          </div>
          <button onClick={() => openFunderDoc('term-report', ctx)} style={{ marginTop: 14, background: TP_DARK, color: '#fff', border: 'none', borderRadius: 9, padding: '9px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <ClipboardList size={14} /> Draft term report for funders{ctx.mode === 'live' ? '' : ' (AI)'}
          </button>
        </Card>
      </div>
      </>)}
    </div>
  )
}
