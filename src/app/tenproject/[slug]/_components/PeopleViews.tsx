'use client'

// HQ Coaches + TENORs tabs — mapped from the Lumio Tennis Coach "Coaches"
// module (stat tiles row, attention banner, filter chips, people cards),
// re-themed to Ten Project red/black light style. Cards open full profile
// views (PersonDetail); Add coach is live and appends to the roster.

import React, { useState } from 'react'
import { AlertTriangle, Phone, Mail, UserPlus, ShieldCheck } from 'lucide-react'
import { Card, SectionTitle, Pill, EmptyState } from './ui'
import { PersonDetailView, AddCoachModal } from './PersonDetail'
import { RecordFormModal } from './RecordForms'
import { TP_RED, TP_DARK, type TpCoach, type TpTenor, type TpPersonDetail } from '@/data/tenproject/demo-data'
import { useImpact } from './ImpactDataContext'
import { InviteButton, useMembers } from './MembersCard'
import { certText, dbsValidNoDate, needsAction, type Certificate } from '@/lib/impact/compliance'

const DBS_PILL: Record<string, { tone: 'green' | 'amber' | 'red' | 'grey'; label: string }> = {
  'valid': { tone: 'green', label: 'DBS VALID' },
  'due-soon': { tone: 'amber', label: 'DBS DUE SOON' },
  'expired': { tone: 'red', label: 'DBS EXPIRED' },
  'missing': { tone: 'red', label: 'DBS MISSING' },
  'pending': { tone: 'amber', label: 'DBS PENDING' },
  'n/a': { tone: 'grey', label: 'DBS N/A' },
}

// Fallback profile for coaches added live in the demo
function fallbackDetail(name: string, emailDomain: string): TpPersonDetail {
  return {
    email: `${name.split(' ')[0].toLowerCase()}@${emailDomain}`,
    phone: '07700 900000',
    availability: 'To be confirmed at onboarding',
    dbsNumber: '— onboarding in progress', dbsIssued: '—', dbsExpiry: '—',
    safeguardingDate: 'to be booked', firstAid: 'to be verified', insurance: 'to be verified',
    assignments: [],
    cal: [],
  }
}

function initials(name: string) { return name.split(' ').map(w => w[0]).slice(0, 2).join('') }

function Avatar({ name, online }: { name: string; online?: boolean }) {
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <div style={{ width: 40, height: 40, borderRadius: '50%', background: TP_DARK, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 900 }}>
        {initials(name)}
      </div>
      {online && <div style={{ position: 'absolute', bottom: 0, right: 0, width: 10, height: 10, borderRadius: '50%', background: '#22C55E', border: '2px solid #fff' }} />}
    </div>
  )
}

// Live cards only: the demo has no certificates, so it renders nothing here.
/** The DBS pill, read from the same certificate as the badges and Compliance: a DBS marked
 *  valid with no renewal date says so, rather than "valid" beside "not recorded". */
function dbsPill(dbs: keyof typeof DBS_PILL, certificates?: Certificate[]) {
  if (dbsValidNoDate(dbs, certificates)) return { tone: 'amber' as const, label: 'DBS VALID · NO DATE' }
  return DBS_PILL[dbs]
}

// The DBS pill beside these already says the DBS state (from the same certificate), so it isn't repeated here.
function CertBadges({ certificates }: { certificates?: Certificate[] }) {
  if (!certificates) return null
  const rest = certificates.filter(c => c.name !== 'DBS')
  const missing = rest.filter(c => c.state === 'not recorded').map(c => c.name)
  return (
    <>
      {rest.filter(needsAction).map(c => <Pill key={c.name} tone={c.state === 'expired' ? 'red' : 'amber'}>{certText(c).toUpperCase()}</Pill>)}
      {missing.length > 0 && <Pill tone="grey">NOT RECORDED: {missing.join(', ').toUpperCase()}</Pill>}
    </>
  )
}

function StatsRow({ items }: { items: { label: string; value: string }[] }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 }}>
      {items.map(s => (
        <Card key={s.label} style={{ padding: '13px 16px' }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: '#8A847E', letterSpacing: 0.8 }}>{s.label}</div>
          <div style={{ fontSize: 23, fontWeight: 900, color: TP_DARK, marginTop: 3 }}>{s.value}</div>
        </Card>
      ))}
    </div>
  )
}

// ─── COACHES ────────────────────────────────────────────────────────────────
export function CoachesTab() {
  const { brand, data, mode, org } = useImpact()
  const { TP_COACHES, TP_COACH_STATS_ROW, TP_COACH_ATTENTION, COACH_DETAILS } = data
  const logins = useMembers()
  const [filter, setFilter] = useState<'All' | TpCoach['role']>('All')
  const [added, setAdded] = useState<TpCoach[]>([])
  const roster = [...TP_COACHES, ...added]
  const [picked, setSelected] = useState<TpCoach | null>(null)
  const selected = picked ? roster.find(c => c.id === picked.id) ?? picked : null
  const [showAdd, setShowAdd] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const coaches = filter === 'All' ? roster : roster.filter(c => c.role === filter)
  const canEdit = mode === 'live' && !!org?.canEdit
  const editModal = (editId || (showAdd && canEdit)) && <RecordFormModal cat="coaches" id={editId} onClose={() => { setEditId(null); setShowAdd(false) }} onSaved={() => logins.reload()} />

  if (selected) {
    return (
      <>
        <PersonDetailView
          person={selected}
          detail={COACH_DETAILS[selected.id] ?? fallbackDetail(selected.name, brand.emailDomain)}
          kind="coach"
          onBack={() => setSelected(null)}
          onEdit={canEdit ? () => setEditId(selected.id) : undefined}
        />
        {editModal}
      </>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -50, marginBottom: 4, position: 'relative', zIndex: 1 }}>
        {(mode !== 'live' || canEdit) && <button onClick={() => setShowAdd(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: TP_RED, color: '#fff', border: 'none', borderRadius: 9, padding: '9px 14px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>
          <UserPlus size={14} /> Add coach
        </button>}
      </div>

      <StatsRow items={TP_COACH_STATS_ROW} />

      {TP_COACH_ATTENTION && <div style={{ background: '#FCF1DC', border: '1px solid #E8CD9A', borderRadius: 12, padding: '12px 15px', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <AlertTriangle size={16} style={{ color: '#9A6A0B', flexShrink: 0, marginTop: 1 }} />
        <div>
          <div style={{ fontSize: 12.5, fontWeight: 900, color: '#9A6A0B' }}>DBS & certification attention needed</div>
          <div style={{ fontSize: 12, color: '#6B5A2E', marginTop: 2 }}>{TP_COACH_ATTENTION}</div>
        </div>
      </div>}

      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
        {(['All', 'Lead', 'Coach', 'Assistant', 'Apprentice'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)}
            style={{ background: filter === f ? TP_DARK : '#fff', color: filter === f ? '#fff' : TP_DARK, border: '1px solid #E7E2DC', borderRadius: 999, padding: '6px 14px', fontSize: 11.5, fontWeight: 800, cursor: 'pointer' }}>
            {f}
          </button>
        ))}
      </div>

      {roster.length === 0 && <Card><EmptyState icon={ShieldCheck} title="No coaches yet" sub="Add your coaching team — DBS, safeguarding, First Aid and insurance are tracked with expiry alerts from day one." /></Card>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
        {coaches.map(c => {
          const d = COACH_DETAILS[c.id] ?? fallbackDetail(c.name, brand.emailDomain)
          return (
            <Card key={c.id} style={{ padding: 16, cursor: 'pointer' }}>
              <div onClick={() => setSelected(c)}>
                <div style={{ display: 'flex', gap: 11, alignItems: 'center' }}>
                  <Avatar name={c.name} online={c.online} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 900, color: TP_DARK }}>{c.name} <Pill tone={c.role === 'Lead' ? 'red' : 'grey'}>{c.role.toUpperCase()}</Pill></div>
                    <div style={{ fontSize: 11, color: '#6B6560', marginTop: 2 }}>{c.qual}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <a href={`tel:${d.phone.replace(/\s/g, '')}`} onClick={e => e.stopPropagation()} aria-label="Call" style={{ background: '#F7F5F2', borderRadius: 8, padding: 7, color: TP_RED, display: 'inline-flex' }}><Phone size={14} /></a>
                    <a href={`mailto:${d.email}`} onClick={e => e.stopPropagation()} aria-label="Contact" style={{ background: '#F7F5F2', borderRadius: 8, padding: 7, color: TP_DARK, display: 'inline-flex' }}><Mail size={14} /></a>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                  <Pill tone={dbsPill(c.dbs, c.certificates).tone}>{dbsPill(c.dbs, c.certificates).label}</Pill>
                  <CertBadges certificates={c.certificates} />
                  {c.specialisms.map(s => <Pill key={s} tone="grey">{s}</Pill>)}
                </div>
                <div style={{ fontSize: 11, color: '#6B6560', marginTop: 8 }}>
                  DBS {c.dbsNote} · First Aid {c.firstAid}
                </div>
                {logins.on && logins.loaded && <div onClick={e => e.stopPropagation()} style={{ marginTop: 8 }}><InviteButton role="coach" targetId={c.id} label="Invite coach" hasEmail={!!logins.emails[c.id]?.trim()} lines={logins.lines} onDone={logins.reload} /></div>}
                <div style={{ display: 'flex', gap: 14, marginTop: 10, borderTop: '1px solid #F0EBE5', paddingTop: 10, alignItems: 'center' }}>
                  {[
                    [c.sessionsWeek, 'THIS WEEK'],
                    [c.childrenCovered, 'CHILDREN'],
                  ].map(([v, l]) => (
                    <div key={l as string}>
                      <div style={{ fontSize: 16, fontWeight: 900, color: TP_RED }}>{v}</div>
                      <div style={{ fontSize: 8.5, color: '#8A847E', fontWeight: 800, letterSpacing: 0.5 }}>{l}</div>
                    </div>
                  ))}
                  <div style={{ flex: 1, fontSize: 11, color: '#6B6560' }}>{c.schools}</div>
                  <div style={{ fontSize: 11, fontWeight: 900, color: TP_RED, flexShrink: 0 }}>View →</div>
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      {showAdd && mode !== 'live' && <AddCoachModal onClose={() => setShowAdd(false)} onAdd={c => setAdded(prev => [...prev, c])} />}
      {editModal}
    </div>
  )
}

// ─── TENORS ─────────────────────────────────────────────────────────────────
export function TenorsTab() {
  const { brand, data } = useImpact()
  const { TP_TENORS, TP_TENOR_STATS_ROW, TP_VENUE_READINESS, TENOR_DETAILS } = data
  const [selected, setSelected] = useState<TpTenor | null>(null)

  if (selected) {
    return (
      <PersonDetailView
        person={{ name: selected.name, dbs: selected.dbs, sessionsCovered: selected.sessionsCovered, inducted: selected.inducted }}
        detail={TENOR_DETAILS[selected.id] ?? fallbackDetail(selected.name, brand.emailDomain)}
        kind="tenor"
        onBack={() => setSelected(null)}
      />
    )
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -50, marginBottom: 4, position: 'relative', zIndex: 1 }}>
        <button style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: TP_RED, color: '#fff', border: 'none', borderRadius: 9, padding: '9px 14px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>
          <UserPlus size={14} /> Invite {brand.volunteer}
        </button>
      </div>

      <StatsRow items={TP_TENOR_STATS_ROW} />

      <Card>
        <SectionTitle sub={`Minimum two inducted ${brand.volunteers} per venue for a session to run`}>
          <ShieldCheck size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Venue readiness
        </SectionTitle>
        {TP_VENUE_READINESS.length === 0 && <EmptyState compact title="No venues to cover yet" sub={`Each weekend venue shows whether it has enough inducted ${brand.volunteers} to run.`} />}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {TP_VENUE_READINESS.map(v => (
            <div key={v.venue} style={{ background: '#F7F5F2', borderRadius: 10, padding: '11px 13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: TP_DARK }}>{v.venue}</div>
                <Pill tone={v.ready ? 'green' : 'red'}>{v.ready ? 'READY' : 'AT RISK'}</Pill>
              </div>
              <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 4 }}>{v.tenors} {v.tenors === 1 ? brand.volunteer : brand.volunteers} (min {v.min}){v.note ? ` — ${v.note}` : ''}</div>
            </div>
          ))}
        </div>
      </Card>

      {TP_TENORS.length === 0 && <Card><EmptyState icon={UserPlus} title={`No ${brand.volunteers} yet`} sub="Invite volunteer parents — inductions, DBS and the venues they cover are tracked here." /></Card>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
        {TP_TENORS.map(t => {
          const d = TENOR_DETAILS[t.id] ?? fallbackDetail(t.name, brand.emailDomain)
          return (
            <Card key={t.id} style={{ padding: 16, cursor: 'pointer' }}>
              <div onClick={() => setSelected(t)}>
                <div style={{ display: 'flex', gap: 11, alignItems: 'center' }}>
                  <Avatar name={t.name} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 900, color: TP_DARK }}>{t.name}</div>
                    <div style={{ fontSize: 11, color: '#6B6560', marginTop: 2 }}>{t.venue} · since {t.since}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <a href={`tel:${d.phone.replace(/\s/g, '')}`} onClick={e => e.stopPropagation()} aria-label="Call" style={{ background: '#F7F5F2', borderRadius: 8, padding: 7, color: TP_RED, display: 'inline-flex' }}><Phone size={14} /></a>
                    <a href={`mailto:${d.email}`} onClick={e => e.stopPropagation()} aria-label="Contact" style={{ background: '#F7F5F2', borderRadius: 8, padding: 7, color: TP_DARK, display: 'inline-flex' }}><Mail size={14} /></a>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                  <Pill tone={t.inducted ? 'green' : 'amber'}>{t.inducted ? 'INDUCTED' : 'INDUCTION PENDING'}</Pill>
                  <Pill tone={dbsPill(t.dbs, t.certificates).tone}>{dbsPill(t.dbs, t.certificates).label}</Pill>
                  <CertBadges certificates={t.certificates} />
                </div>
                <div style={{ display: 'flex', gap: 14, marginTop: 10, borderTop: '1px solid #F0EBE5', paddingTop: 10, alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 900, color: TP_RED }}>{t.sessionsCovered}</div>
                    <div style={{ fontSize: 8.5, color: '#8A847E', fontWeight: 800, letterSpacing: 0.5 }}>SESSIONS COVERED</div>
                  </div>
                  {t.note && <div style={{ flex: 1, fontSize: 11, color: '#6B6560' }}>{t.note}</div>}
                  <div style={{ fontSize: 11, fontWeight: 900, color: TP_RED, flexShrink: 0, marginLeft: 'auto' }}>View →</div>
                </div>
              </div>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
