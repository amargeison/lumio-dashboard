'use client'

// HQ Weekend Venues tab — everything about each community venue in one place:
// access, storage, sessions, TENOR team, attendance, feeder schools, actions.

import { venuePlace } from '@/lib/impact/venue-place'
import React, { useEffect, useState } from 'react'
import { ArrowLeft, MapPin, Users, Package, TrendingUp, ClipboardList, ExternalLink, KeyRound } from 'lucide-react'
import { Card, SectionTitle, Pill, EmptyState } from './ui'
import { TP_RED, TP_DARK, type DemoVenue } from '@/data/tenproject/demo-data'
import { useImpact } from './ImpactDataContext'
import { RecordFormModal } from './RecordForms'
import WeekendRegister from './WeekendRegister'
import { Pencil, ClipboardCheck } from 'lucide-react'
import { createBrowserClient } from '@supabase/ssr'
import { moduleOn } from '@/lib/impact/org'
import { currentHq } from '@/lib/impact/org-scope'
import { formatDayTime, nextSessionDates, recentSessionDates, ukToday } from '@/lib/impact/session-time'

const STATUS_PILL: Record<string, { tone: 'green' | 'amber' | 'grey'; label: string }> = {
  running: { tone: 'green', label: 'RUNNING' }, coming_soon: { tone: 'amber', label: 'COMING SOON' }, paused: { tone: 'grey', label: 'PAUSED' },
}
/** "3" → "3 courts", "1" → "1 court"; anything worded ("2 tennis courts", "Sports hall") as written; blank or "—" → null. */
const courtsLabel = (c: string | null | undefined) => {
  const t = (c ?? '').trim()
  if (!t || t === '—') return null
  return /^\d+$/.test(t) ? `${t} ${t === '1' ? 'court' : 'courts'}` : t
}
const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/** A venue's "no session" dates (live). */
function useNoSession(venueId: string | null, live: boolean) {
  const [off, setOff] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!venueId || !live) return
    let stop = false
    ;(async () => {
      const db = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
      const hq = await currentHq(db)
      const { data } = await db.from('tp_venue_exceptions').select('on_date').eq('hq_id', hq).eq('venue_id', venueId)
      if (!stop) setOff(new Set((data ?? []).map(x => x.on_date as string)))
    })()
    return () => { stop = true }
  }, [venueId, live])
  return off
}

export default function VenuesTab({ initialId }: { initialId?: string }) {
  const { brand, data, mode, org } = useImpact()
  const { VENUES, VENUE_DETAILS } = data
  const [picked, setSelected] = useState<DemoVenue | null>(
    initialId ? VENUES.find(v => v.id === initialId) ?? null : null,
  )
  const selected = picked ? VENUES.find(v => v.id === picked.id) ?? picked : null
  const live = mode === 'live'
  const canEdit = live && !!org?.canEdit
  // Volunteers switched off: no volunteer counts or teams anywhere on the page.
  const vols = !live || moduleOn(org?.settings, 'tenors')
  const [form, setForm] = useState<{ id: string | null } | null>(null)
  const [registerDate, setRegisterDate] = useState<string | null>(null)
  const noSession = useNoSession(selected?.id ?? null, live)
  const formModal = form && <RecordFormModal cat="venues" id={form.id} onClose={() => setForm(null)} />

  if (selected && registerDate) return <WeekendRegister venueId={selected.id} date={registerDate} onClose={() => setRegisterDate(null)} />

  if (selected) {
    const running = (selected.status ?? 'running') === 'running'
    const today = ukToday()
    const next = running ? nextSessionDates(selected.day, today, 1, noSession)[0] : undefined
    const recent = running ? recentSessionDates(selected.day, today, 7, noSession) : []
    const d = VENUE_DETAILS[selected.id]
    const maxAtt = Math.max(...(d?.attendanceTrend.length ? d.attendanceTrend : [1]))
    return (
      <div style={{ display: 'grid', gap: 16 }}>
        <button onClick={() => setSelected(null)} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: '#fff', color: TP_DARK, border: '1px solid #E7E2DC', borderRadius: 9, padding: '8px 14px', fontSize: 12, fontWeight: 800, cursor: 'pointer', width: 'fit-content' }}>
          <ArrowLeft size={14} /> All venues
        </button>
        {formModal}
        {canEdit && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: -8 }}>
            <button onClick={() => setForm({ id: selected.id })} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: '#fff', color: TP_DARK, border: '1px solid #E7E2DC', borderRadius: 9, padding: '8px 14px', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}><Pencil size={13} /> Edit venue</button>
            {recent.map(d => (
              <button key={d} onClick={() => setRegisterDate(d)} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: d === today ? TP_RED : '#fff', color: d === today ? '#fff' : TP_DARK, border: d === today ? 'none' : '1px solid #E7E2DC', borderRadius: 9, padding: '8px 14px', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>
                <ClipboardCheck size={13} /> {d === today ? 'Take today’s register' : `Register: ${shortDate(d)}`}
              </button>
            ))}
          </div>
        )}

        {/* Header */}
        <Card style={{ background: TP_DARK, border: 'none' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ color: '#fff', fontSize: 19, fontWeight: 900 }}>
                <MapPin size={17} style={{ verticalAlign: '-2px', marginRight: 8, color: TP_RED }} />{selected.name}
                {live && <span style={{ marginLeft: 8 }}><Pill tone={STATUS_PILL[selected.status ?? 'running'].tone}>{STATUS_PILL[selected.status ?? 'running'].label}</Pill></span>}
                {d?.inclusive && <span style={{ marginLeft: 8 }}><Pill tone="green">INCLUSIVE SESSIONS</Pill></span>}
                {selected.external && <span style={{ marginLeft: 8 }}><Pill tone="grey">LINKED VENUE</Pill></span>}
              </div>
              <div style={{ color: '#C9C4BE', fontSize: 12.5, marginTop: 5 }}>{venuePlace(d, ' · ')}</div>
              <div style={{ color: '#C9C4BE', fontSize: 12, marginTop: 4 }}>{[courtsLabel(d?.courts), d?.surface].filter(x => x && x !== '—').join(' · ')}</div>
            </div>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
              {([
                [selected.lastCount ?? '—', selected.lastDate ? `LAST REGISTER · ${shortDate(selected.lastDate).toUpperCase()}` : 'LAST REGISTER'],
                [d?.familiesRegistered ?? '—', 'FAMILIES REGISTERED'],
                ...(vols ? [[d?.tenorTeam.length ?? '—', brand.volunteersUpper]] : []),
              ] as [string | number, string][]).map(([v, l]) => (
                <div key={l} style={{ background: '#22222A', borderRadius: 10, padding: '10px 15px', textAlign: 'center' }}>
                  <div style={{ fontSize: 19, fontWeight: 900, color: TP_RED }}>{v}</div>
                  <div style={{ fontSize: 8.5, color: '#8A847E', fontWeight: 800, letterSpacing: 0.5 }}>{l}</div>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          {/* Sessions + team */}
          <Card>
            <SectionTitle>Sessions & team</SectionTitle>
            <div style={{ display: 'grid', gap: 8 }}>
              {d?.sessions.map(s => (
                <div key={s.time} style={{ background: running ? '#FDE8E8' : '#F7F5F2', borderRadius: 10, padding: '11px 13px' }}>
                  <div style={{ fontSize: 13, fontWeight: 900, color: running ? TP_RED : '#5B554F' }}>{formatDayTime(s.day, s.time)}</div>
                  <div style={{ fontSize: 11.5, color: '#5B554F', marginTop: 2 }}>{s.type}</div>
                  {live && <div style={{ fontSize: 11.5, color: TP_DARK, marginTop: 4, fontWeight: 700 }}>{running ? (next ? `Next: ${shortDate(next)}` : 'No date coming up') : selected.status === 'paused' ? 'Paused: no sessions for now' : 'Coming soon: no dates yet'}</div>}
                </div>
              ))}
            </div>
            <div style={{ marginTop: 12, fontSize: 12.5, color: '#5B554F' }}>
              <strong>{live ? 'Coaches' : 'Lead coach'}:</strong> {d?.leadCoach}
            </div>
            {vols && <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 900, color: TP_DARK, letterSpacing: 0.5, marginBottom: 6 }}>
                <Users size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />{brand.volunteerUpper} TEAM
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {d?.tenorTeam.map(t => <Pill key={t} tone="grey">{t}</Pill>)}
              </div>
            </div>}
            {selected.external && d?.external && (
              <a href={d.external.url} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 12, fontSize: 12, fontWeight: 800, color: TP_DARK, border: '1.5px solid #D9D3CC', borderRadius: 8, padding: '8px 13px', textDecoration: 'none' }}>
                <ExternalLink size={13} /> Bookings via {d.external.partner}
              </a>
            )}
          </Card>

          {/* Access + kit + attendance */}
          <Card>
            <SectionTitle>Access, kit & attendance</SectionTitle>
            <div style={{ display: 'grid', gap: 8, fontSize: 12.5, color: '#5B554F' }}>
              <div style={{ background: '#F7F5F2', borderRadius: 9, padding: '9px 12px' }}>
                <KeyRound size={13} style={{ verticalAlign: '-2px', marginRight: 6 }} /><strong>Access:</strong> {d?.access}
              </div>
              <div style={{ background: '#F7F5F2', borderRadius: 9, padding: '9px 12px' }}>
                <Package size={13} style={{ verticalAlign: '-2px', marginRight: 6 }} /><strong>Storage:</strong> {d?.storage}
              </div>
              <div style={{ background: '#F7F5F2', borderRadius: 9, padding: '9px 12px' }}>
                <Package size={13} style={{ verticalAlign: '-2px', marginRight: 6 }} /><strong>Kit:</strong> {d?.kit}
              </div>
            </div>
            {d && d.attendanceTrend.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 900, color: TP_DARK, letterSpacing: 0.5, marginBottom: 7 }}>
                  <TrendingUp size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />CHILDREN PER SESSION (RECENT WEEKS)
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 5, height: 60 }}>
                  {d.attendanceTrend.map((v, i) => (
                    <div key={i} style={{ flex: 1, height: `${(v / maxAtt) * 100}%`, background: i === d.attendanceTrend.length - 1 ? TP_RED : '#E8B4B3', borderRadius: '3px 3px 0 0' }} title={`${v} children`} />
                  ))}
                </div>
              </div>
            )}
            <div style={{ marginTop: 12, fontSize: 12, color: '#5B554F' }}>
              <strong>Feeder schools:</strong> {d?.feederSchools.join(' · ') || '—'}
            </div>
          </Card>
        </div>

        {/* Notes + actions */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <Card>
            <SectionTitle>Notes</SectionTitle>
            <div style={{ display: 'grid', gap: 6 }}>
              {d?.notes.map(n => <div key={n} style={{ fontSize: 12.5, color: '#5B554F', background: '#F7F5F2', borderRadius: 9, padding: '9px 12px' }}>{n}</div>)}
            </div>
          </Card>
          <Card>
            <SectionTitle>
              <ClipboardList size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Next actions
            </SectionTitle>
            <div style={{ display: 'grid', gap: 6 }}>
              {d?.nextActions.map(n => <div key={n} style={{ fontSize: 12.5, color: TP_DARK, background: '#FDE8E8', borderRadius: 9, padding: '9px 12px', fontWeight: 600 }}>→ {n}</div>)}
            </div>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -50, marginBottom: 4, position: 'relative', zIndex: 1 }}>
        {(!live || canEdit) && <button onClick={() => canEdit && setForm({ id: null })} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: TP_RED, color: '#fff', border: 'none', borderRadius: 9, padding: '9px 14px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>
          <MapPin size={14} /> Add venue
        </button>}
      </div>
      {formModal}

      {VENUES.length === 0 && <Card><EmptyState icon={MapPin} title="No weekend venues yet" sub={`Add a community venue to run free family sessions — access, storage, ${brand.volunteer} team, QR check-in and attendance in one place.`} /></Card>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {VENUES.map(v => {
          const d = VENUE_DETAILS[v.id]
          return (
            <Card key={v.id} style={{ padding: 16, cursor: 'pointer' }}>
              <div onClick={() => setSelected(v)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ fontSize: 14, fontWeight: 900, color: TP_DARK }}>
                    <MapPin size={14} style={{ verticalAlign: '-2px', marginRight: 6, color: TP_RED }} />{v.name}
                  </div>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {live && v.status && v.status !== 'running' && <Pill tone={STATUS_PILL[v.status].tone}>{STATUS_PILL[v.status].label}</Pill>}
                    {d?.inclusive && <Pill tone="green">INCLUSIVE</Pill>}
                    {v.external && <Pill tone="grey">LINKED</Pill>}
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 4 }}>{[formatDayTime(v.day, v.time), venuePlace({ town: d?.town, postcode: d?.postcode }), live ? (v.coaches?.length ? v.coaches.join(', ') : 'no coach yet') : `lead: ${d?.leadCoach}`].filter(Boolean).join(' · ')}</div>
                <div style={{ fontSize: 12, color: '#5B554F', marginTop: 8, background: '#F7F5F2', borderRadius: 9, padding: '8px 11px' }}>
                  {[courtsLabel(d?.courts), vols ? `${v.tenors} ${v.tenors === 1 ? brand.volunteer : brand.volunteers}` : null, `${d?.familiesRegistered ?? 0} ${d?.familiesRegistered === 1 ? 'family' : 'families'} registered`].filter(x => x && x !== '—').join(' · ')}
                </div>
                <div style={{ display: 'flex', gap: 16, marginTop: 10, borderTop: '1px solid #F0EBE5', paddingTop: 10, alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 900, color: TP_RED }}>{v.lastCount}</div>
                    <div style={{ fontSize: 8, color: '#8A847E', fontWeight: 800, letterSpacing: 0.5 }}>{v.lastDate ? `LAST REGISTER · ${shortDate(v.lastDate).toUpperCase()}` : 'LAST REGISTER'}</div>
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 900, color: TP_RED, marginLeft: 'auto' }}>View →</div>
                </div>
              </div>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
