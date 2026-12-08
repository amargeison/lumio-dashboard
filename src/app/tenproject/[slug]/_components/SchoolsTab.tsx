'use client'

// HQ Schools tab — every school in one place: profile, contacts, programme,
// cohorts, stats, kit, fundraising and next actions. Card list → deep-dive.

import React, { useState } from 'react'
import { ArrowLeft, School, Phone, Mail, ShieldCheck, Package, PoundSterling, MapPin, TrendingUp, ClipboardList } from 'lucide-react'
import { Card, SectionTitle, Pill, Thermometer, EmptyState } from './ui'
import { SchoolReadinessCard } from './SportNetworkTab'
import { TP_RED, TP_DARK, type DemoSchool } from '@/data/tenproject/demo-data'
import { useImpact } from './ImpactDataContext'
import { sessionBar, withCoach } from '@/lib/impact/school-card'
import { SchoolPackLine, SchoolPacks } from './PackIssue'
import { RecordFormModal } from './RecordForms'
import { Pencil } from 'lucide-react'
import { WEEKEND_DEFINITIONS, WEEKEND_LABELS } from '@/lib/impact/readiness'

const STATUS_ORDER = ['enquiry', 'fundraising', 'confirmed', 'running', 'complete', 'renewal']
/** The Overview's groups (the same as its tiles count). */
export const SCHOOL_GROUPS = { active: 'running', pipeline: 'enquiry,fundraising,confirmed', complete: 'complete,renewal' } as const
const GROUP_LABEL: Record<string, string> = { 'enquiry,fundraising,confirmed': 'In the pipeline', 'complete,renewal': 'Complete / renewal' }
const STATUS_TONE: Record<string, 'red' | 'green' | 'amber' | 'grey' | 'dark'> = {
  running: 'green', fundraising: 'red', confirmed: 'dark', enquiry: 'grey', complete: 'amber',
}

export default function SchoolsTab({ initialId, initialStatus }: { initialId?: string; initialStatus?: string }) {
  const { copy, data, mode, org } = useImpact()
  const { SCHOOLS, SCHOOL_DETAILS } = data
  const [picked, setSelected] = useState<DemoSchool | null>(
    initialId ? SCHOOLS.find(s => s.id === initialId) ?? null : null,
  )
  // After an edit the list reloads: show the fresh record.
  const selected = picked ? SCHOOLS.find(s => s.id === picked.id) ?? picked : null
  const canEdit = mode === 'live' && !!org?.canEdit
  const [form, setForm] = useState<{ id: string | null } | null>(null)
  const [status, setStatus] = useState<string>(initialStatus ?? 'all')
  const formModal = form && <RecordFormModal cat="schools" id={form.id} onClose={() => setForm(null)} />

  if (selected) {
    const d = SCHOOL_DETAILS[selected.id]
    const maxAtt = Math.max(1, ...(d?.attendanceTrend ?? []))
    return (
      <div style={{ display: 'grid', gap: 16 }}>
        <button onClick={() => setSelected(null)} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: '#fff', color: TP_DARK, border: '1px solid #E7E2DC', borderRadius: 9, padding: '8px 14px', fontSize: 12, fontWeight: 800, cursor: 'pointer', width: 'fit-content' }}>
          <ArrowLeft size={14} /> All schools
        </button>
        {canEdit && <button onClick={() => setForm({ id: selected.id })} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: '#fff', color: TP_DARK, border: '1px solid #E7E2DC', borderRadius: 9, padding: '8px 14px', fontSize: 12, fontWeight: 800, cursor: 'pointer', width: 'fit-content', marginTop: -8 }}><Pencil size={13} /> Edit school</button>}
        {formModal}

        {/* Header */}
        <Card style={{ background: TP_DARK, border: 'none' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ color: '#fff', fontSize: 19, fontWeight: 900 }}>
                <School size={17} style={{ verticalAlign: '-2px', marginRight: 8, color: TP_RED }} />{selected.name} <Pill tone={STATUS_TONE[selected.status]}>{selected.status.toUpperCase()}</Pill>
              </div>
              <div style={{ color: '#C9C4BE', fontSize: 12.5, marginTop: 5 }}>
                {[
                  // The postcode after the address, unless the address already ends with it.
                  [d?.address, d?.postcode && !(d.address ?? '').replace(/\s+/g, '').toUpperCase().includes(d.postcode.replace(/\s+/g, '').toUpperCase()) ? d.postcode : ''].filter(Boolean).join(', '),
                  selected.borough, selected.note,
                ].filter(Boolean).join(' · ')}
              </div>
              <div style={{ color: '#C9C4BE', fontSize: 12, marginTop: 6 }}>
                <ShieldCheck size={12} style={{ verticalAlign: '-1px', marginRight: 5, color: TP_RED }} />Safeguarding lead: {d?.safeguardingLead} · Funding: {d?.funding}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
              {([
                [selected.children ?? '—', 'CHILDREN'],
                [d?.activationPct != null ? `${d.activationPct}%` : '—', 'PARENT ACTIVATION'],
                [d?.conversionPct != null ? `${d.conversionPct}%` : '—', WEEKEND_LABELS.signedUp.toUpperCase(),
                  d?.weekend ? `${d.weekend.signedUp} of ${d.weekend.children}${d.weekend.noVenue ? ` · ${d.weekend.noVenue} no venue yet` : ''}` : undefined, WEEKEND_DEFINITIONS.signedUp],
                [d?.weekend?.attendedPct != null ? `${d.weekend.attendedPct}%` : '—', WEEKEND_LABELS.attended.toUpperCase(),
                  d?.weekend ? `${d.weekend.attended} of ${d.weekend.children}` : undefined, WEEKEND_DEFINITIONS.attended],
              ] as [string | number, string, string?, string?][]).map(([v, l, sub, tip]) => (
                <div key={l} title={tip} style={{ background: '#22222A', borderRadius: 10, padding: '10px 15px', textAlign: 'center', cursor: tip ? 'help' : undefined }}>
                  <div style={{ fontSize: 19, fontWeight: 900, color: TP_RED }}>{v}</div>
                  <div style={{ fontSize: 8.5, color: '#8A847E', fontWeight: 800, letterSpacing: 0.5 }}>{l}</div>
                  {sub && <div style={{ fontSize: 9.5, color: '#C9C4BE', marginTop: 2 }}>{sub}</div>}
                </div>
              ))}
            </div>
          </div>
        </Card>

        <SchoolPacks schoolId={selected.id} />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          {/* Contacts */}
          <Card>
            <SectionTitle>Contacts</SectionTitle>
            <div style={{ display: 'grid', gap: 9 }}>
              {d?.contacts.map(c => (
                <div key={c.name} style={{ background: '#F7F5F2', borderRadius: 10, padding: '11px 13px' }}>
                  <div style={{ fontSize: 13, fontWeight: 900, color: TP_DARK }}>{c.name} <span style={{ fontWeight: 600, color: '#8A847E', fontSize: 11.5 }}>— {c.role}</span></div>
                  <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 4, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                    <a href={`mailto:${c.email}`} style={{ color: TP_RED, fontWeight: 700, textDecoration: 'none' }}><Mail size={11} style={{ verticalAlign: '-1px', marginRight: 4 }} />{c.email}</a>
                    <a href={`tel:${c.phone.replace(/\s/g, '')}`} style={{ color: TP_DARK, fontWeight: 700, textDecoration: 'none' }}><Phone size={11} style={{ verticalAlign: '-1px', marginRight: 4 }} />{c.phone}</a>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 12, fontSize: 12, color: '#5B554F', background: '#F7F5F2', borderRadius: 10, padding: '10px 12px' }}>
              <Package size={13} style={{ verticalAlign: '-2px', marginRight: 6 }} /><strong>Kit:</strong> {d?.kit}
            </div>
            {d?.weekendVenue && (
              <div style={{ marginTop: 8, fontSize: 12, color: '#5B554F', background: '#FDE8E8', borderRadius: 10, padding: '10px 12px' }}>
                <MapPin size={13} style={{ verticalAlign: '-2px', marginRight: 6, color: TP_RED }} /><strong>Linked weekend venue:</strong> {d.weekendVenue}
              </div>
            )}
          </Card>

          {/* Cohorts + attendance */}
          <Card>
            <SectionTitle>Cohorts & attendance</SectionTitle>
            {d && d.cohorts.length > 0 ? (
              <div style={{ display: 'grid', gap: 8 }}>
                {d.cohorts.map(c => {
                  // Live cohorts carry a label from programme status; the demo reads it off the week.
                  const done = c.label ? c.label === 'Complete' : c.week === 10
                  const idle = c.label ? c.label === 'Not started' : c.week === 0
                  return (
                  <div key={c.name} style={{ background: '#F7F5F2', borderRadius: 10, padding: '10px 12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 800, color: TP_DARK }}>
                      <span>{c.name}</span>
                      <span style={{ color: done ? '#187A3C' : idle ? '#8A847E' : TP_RED }}>{c.label ?? (done ? 'COMPLETE' : idle ? 'NOT STARTED' : `Week ${c.week}`)}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 3 }}>{withCoach(`${c.children} children`, c.coach)}</div>
                    <div style={{ background: '#EFEBE6', borderRadius: 999, height: 6, marginTop: 7 }}>
                      <div style={{ width: `${(c.week / 10) * 100}%`, height: '100%', background: done ? '#187A3C' : TP_RED, borderRadius: 999 }} />
                    </div>
                  </div>
                  )
                })}
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: '#8A847E' }}>No cohorts yet — {selected.status === 'enquiry' ? 'enquiry stage' : 'awaiting programme start'}.</div>
            )}
            {d && d.attendanceTrend.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 900, color: TP_DARK, letterSpacing: 0.5, marginBottom: 7 }}>
                  <TrendingUp size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />{d.sessionTips ? 'SCHOOL SESSION ATTENDANCE' : 'ATTENDANCE BY WEEK (%)'}
                </div>
                {d.sessionTips && (
                  <div style={{ fontSize: 10.5, color: '#8A847E', marginTop: -4, marginBottom: 6 }}>
                    One bar per school session: the share of children on that register marked present (hover for the date). Weekend sessions aren’t included.
                  </div>
                )}
                {d.sessionTips ? (
                  <div style={{ position: 'relative', paddingTop: 13 }}>
                    <div style={{ position: 'absolute', top: 0, right: 0, fontSize: 9, fontWeight: 700, lineHeight: '12px', color: '#8A847E' }}>100% line</div>
                    <div style={{ position: 'absolute', top: 13, left: 0, right: 0, borderTop: '1px solid #E7E2DC' }} />
                    <div style={{ display: 'flex', gap: 4, height: 64 }}>
                      {d.attendanceTrend.map((v, i) => (
                        // The tooltip sits on the full-height column so a 0% session can still be hovered.
                        <div key={i} title={d.sessionTips?.[i]} style={{ flex: 1, display: 'flex', alignItems: 'flex-end' }}>
                          <div style={{ ...sessionBar(v), width: '100%', background: i === d.attendanceTrend.length - 1 ? TP_RED : '#E8B4B3', borderRadius: '3px 3px 0 0' }} />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 64 }}>
                    {d.attendanceTrend.map((v, i) => (
                      <div key={i} style={{ flex: 1, height: `${(v / maxAtt) * 100}%`, background: i === d.attendanceTrend.length - 1 ? TP_RED : '#E8B4B3', borderRadius: '3px 3px 0 0' }} title={`W${i + 1}: ${v}%`} />
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>

        {/* Fundraising (when applicable) */}
        {d?.fundraising && (
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <SectionTitle sub={`${d.fundraising.supporters} supporters — feeds the public page and match-funding triggers`}>
                <PoundSterling size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Fundraising campaign
              </SectionTitle>
              <a href={copy.school.publicPageUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 800, color: '#fff', background: TP_RED, borderRadius: 8, padding: '8px 13px', textDecoration: 'none' }}>View public page</a>
            </div>
            <Thermometer raised={d.fundraising.raised} target={d.fundraising.target} height={16} />
          </Card>
        )}

        {/* PE & School Sport Partnership Network readiness */}
        <SchoolReadinessCard schoolId={selected.id} />

        {/* Notes + actions */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <Card>
            <SectionTitle>Notes</SectionTitle>
            <div style={{ display: 'grid', gap: 6 }}>
              {d && d.notes.length === 0 && <div style={{ fontSize: 12.5, color: '#8A847E' }}>No notes yet.</div>}
              {d?.notes.map(n => <div key={n} style={{ fontSize: 12.5, color: '#5B554F', background: '#F7F5F2', borderRadius: 9, padding: '9px 12px' }}>{n}</div>)}
            </div>
          </Card>
          <Card>
            <SectionTitle>
              <ClipboardList size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Next actions
            </SectionTitle>
            <div style={{ display: 'grid', gap: 6 }}>
              {d && d.nextActions.length === 0 && <div style={{ fontSize: 12.5, color: '#8A847E' }}>No actions yet.</div>}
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
        {(mode !== 'live' || canEdit) && <button onClick={() => canEdit && setForm({ id: null })} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: TP_RED, color: '#fff', border: 'none', borderRadius: 9, padding: '9px 14px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>
          <School size={14} /> Add school
        </button>}
      </div>
      {formModal}
      {SCHOOLS.length > 0 && (
        <div role="group" aria-label="Filter by status" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {status.includes(',') && <button aria-pressed style={{ border: `1px solid ${TP_DARK}`, background: TP_DARK, color: '#fff', borderRadius: 999, padding: '6px 12px', fontSize: 12, fontWeight: 800 }}>{GROUP_LABEL[status] ?? status} ({SCHOOLS.filter(x => status.split(',').includes(x.status)).length})</button>}
          {['all', ...STATUS_ORDER.filter(st => SCHOOLS.some(x => x.status === st))].map(st => (
            <button key={st} onClick={() => setStatus(st)} aria-pressed={status === st} style={{ border: `1px solid ${status === st ? TP_DARK : '#E7E2DC'}`, background: status === st ? TP_DARK : '#fff', color: status === st ? '#fff' : TP_DARK, borderRadius: 999, padding: '6px 12px', fontSize: 12, fontWeight: 800, cursor: 'pointer', textTransform: 'capitalize' }}>
              {st === 'all' ? `All (${SCHOOLS.length})` : `${st} (${SCHOOLS.filter(x => x.status === st).length})`}
            </button>
          ))}
        </div>
      )}

      {SCHOOLS.length === 0 && <Card><EmptyState icon={School} title="No schools yet" sub="Add a partner school to track its profile, contacts, programme, cohorts, kit, fundraising and next actions in one place." /></Card>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {SCHOOLS.filter(s => status === 'all' || status.split(',').includes(s.status)).map(s => {
          const d = SCHOOL_DETAILS[s.id]
          return (
            <Card key={s.id} style={{ padding: 16, cursor: 'pointer' }}>
              <div onClick={() => setSelected(s)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ fontSize: 14, fontWeight: 900, color: TP_DARK }}>
                    <School size={14} style={{ verticalAlign: '-2px', marginRight: 6, color: TP_RED }} />{s.name}
                  </div>
                  <Pill tone={STATUS_TONE[s.status]}>{s.status.toUpperCase()}</Pill>
                </div>
                <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 4 }}>{s.borough} · {s.headTeacher} · {d?.funding.split('—')[0]}</div>
                {s.note?.trim() && <div style={{ fontSize: 12, color: '#5B554F', marginTop: 8, background: '#F7F5F2', borderRadius: 9, padding: '8px 11px' }}>{s.note}</div>}
                {s.progress && <div style={{ fontSize: 11.5, fontWeight: 700, color: TP_DARK, marginTop: 8 }}>{withCoach(s.progress, s.coach)}</div>}
                <SchoolPackLine schoolId={s.id} />
                <div style={{ display: 'flex', gap: 16, marginTop: 10, borderTop: '1px solid #F0EBE5', paddingTop: 10, alignItems: 'center' }}>
                  {([
                    [s.children ?? '—', 'CHILDREN'],
                    [d?.activationPct != null ? `${d.activationPct}%` : '—', 'ACTIVATED'],
                    [d?.conversionPct != null ? `${d.conversionPct}%` : '—', 'SIGNED UP', WEEKEND_DEFINITIONS.signedUp],
                    [d?.weekend?.attendedPct != null ? `${d.weekend.attendedPct}%` : '—', 'ATTENDED', WEEKEND_DEFINITIONS.attended],
                  ] as [string | number, string, string?][]).map(([v, l, tip]) => (
                    <div key={l} title={tip}>
                      <div style={{ fontSize: 15, fontWeight: 900, color: TP_RED }}>{v}</div>
                      <div style={{ fontSize: 8, color: '#8A847E', fontWeight: 800, letterSpacing: 0.5 }}>{l}</div>
                    </div>
                  ))}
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
