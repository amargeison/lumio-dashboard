'use client'

// HQ Families — every household and its children in one place: who the
// guardian is, how to reach them, consents, medical flags, fees and whether
// they've opted out of comms. Live portals read tp_families + tp_children
// (via ctx.people); the demo derives its households from the demo dataset.
// Live portals: HQ adds and edits families and children here too (RecordForms, read
// and checked the importer's way, every save logged), as well as the importer and
// registration; and ticks "coming at weekends too" (school families; migration 239).

import React, { useMemo, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { Users, Search, HeartPulse, Camera, CameraOff, MailX, Phone, Mail } from 'lucide-react'
import { Card, SectionTitle, Pill, EmptyState } from './ui'
import { TP_RED, TP_DARK } from '@/data/tenproject/demo-data'
import { pickableFamilies, useImpact, type ImpactFamily } from './ImpactDataContext'
import { ukDay } from '@/lib/impact/parent-view'
import { ChildPackSummary } from './PackIssue'
import { BulkInvite, InviteButton, useMembers } from './MembersCard'
import { setWeekendToo } from '@/lib/impact/community-actions'
import { currentHq } from '@/lib/impact/org-scope'
import { RecordFormModal, AddButton } from './RecordForms'
import { Pencil, UserPlus } from 'lucide-react'

const FEE_TONE: Record<string, 'green' | 'amber' | 'red' | 'grey'> = { paid: 'green', deposit: 'amber', due: 'red', waived: 'grey', unknown: 'grey' }

export default function FamiliesTab() {
  const { people, data, mode, org, reload } = useImpact()
  const canEdit = mode === 'live' && !!org?.canEdit
  const [q, setQ] = useState('')
  const logins = useMembers()
  const [form, setForm] = useState<{ cat: 'families' | 'children'; id: string | null; familyId?: string } | null>(null)
  const formModal = form && <RecordFormModal cat={form.cat} id={form.id} preset={form.familyId ? { family_id: form.familyId } : undefined} onClose={() => setForm(null)} />
  const small: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, background: '#fff', color: TP_DARK, border: '1px solid #E7E2DC', borderRadius: 8, padding: '5px 9px', fontSize: 11.5, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }

  // Demo: households from the demo's weekend register (no live tables there).
  const families: ImpactFamily[] = useMemo(() => (people ? pickableFamilies(people.families) : null) ?? data.WEEKEND_FAMILIES.map(f => ({
    id: f.id, guardian: `${f.family} family`, email: null, phone: null, consentData: true, consentPhoto: true, unsubscribed: false,
    children: f.children.split('+').map((n, i) => ({ id: `${f.id}-${i}`, name: `${n.trim()} ${f.family}`, age: null, yearGroup: null, school: null, medical: null, photoConsent: true, feeStatus: 'unknown', stickers: 0 })),
  })), [people, data.WEEKEND_FAMILIES])
  const unlinked = people?.unlinkedChildren ?? []

  const shown = families.filter(f => !q || `${f.guardian} ${f.email ?? ''} ${f.children.map(c => c.name).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
  const kids = families.flatMap(f => f.children).concat(unlinked)
  const stats: [string, number][] = [
    ['FAMILIES', families.length],
    ['CHILDREN', kids.length],
    ['MEDICAL FLAGS', kids.filter(c => c.medical && !/^(none|no|n\/?a|na|-|ok)$/i.test(c.medical.trim())).length],
    ['NO PHOTO CONSENT', kids.filter(c => c.photoConsent !== true).length],
    ['OPTED OUT OF COMMS', families.filter(f => f.unsubscribed).length],
    ...(families.some(f => f.community?.weekendToo) ? [['WEEKENDS TOO', families.filter(f => f.community?.weekendToo).length] as [string, number]] : []),
    ...(families.some(f => f.emailBounced) ? [['NEED A NEW EMAIL', families.filter(f => f.emailBounced).length] as [string, number]] : []),
  ]

  const addBar = canEdit && (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
      <AddButton label="Add family" icon={<UserPlus size={14} />} onClick={() => setForm({ cat: 'families', id: null })} />
    </div>
  )
  if (!families.length && !unlinked.length) {
    return <div style={{ display: 'grid', gap: 12 }}>{addBar}{formModal}<Card><EmptyState icon={Users} title="No families yet" sub="Households and their children appear here once families register, you add them, or you import them (Settings → Import data)." /></Card></div>
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {addBar}
      {formModal}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 }}>
        {stats.map(([l, v]) => (
          <Card key={l} style={{ padding: '13px 16px' }}>
            <div style={{ fontSize: 10, fontWeight: 800, color: '#8A847E', letterSpacing: 0.8 }}>{l}</div>
            <div style={{ fontSize: 23, fontWeight: 900, color: TP_DARK, marginTop: 3 }}>{v}</div>
          </Card>
        ))}
      </div>

      {logins.on && logins.loaded && <BulkInvite families={families} lines={logins.lines} onDone={logins.reload} />}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '1px solid #E7E2DC', borderRadius: 10, padding: '8px 12px' }}>
        <Search size={14} style={{ color: '#8A847E' }} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search guardians, children or emails" style={{ flex: 1, border: 'none', outline: 'none', fontSize: 12.5, background: 'transparent', color: TP_DARK }} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {shown.map(f => (
          <Card key={f.id} style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ fontSize: 13.5, fontWeight: 900, color: TP_DARK }}>{f.guardian}</div>
              {f.unsubscribed ? <Pill tone="grey"><MailX size={10} style={{ verticalAlign: '-1px', marginRight: 3 }} />STOPPED ALL EMAILS{f.consent?.stoppedAt ? ` ${ukDay(f.consent.stoppedAt)}` : ''}</Pill>
                : f.resubscribedAt ? <Pill tone="green">Opted back in {ukDay(f.resubscribedAt)}</Pill> : null}
            </div>
            <div style={{ fontSize: 11, color: '#6B6560', marginTop: 4, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {f.email && <span><Mail size={11} style={{ verticalAlign: '-1px', marginRight: 4 }} />{f.email}</span>}
              {f.email && f.emailBounced && <span title={f.emailBounced.reason ?? undefined}><Pill tone="red">Needs a new email</Pill> bounced {ukDay(f.emailBounced.at)}</span>}
              {f.phone && <span><Phone size={11} style={{ verticalAlign: '-1px', marginRight: 4 }} />{f.phone}</span>}
              {!f.email && !f.phone && <span>No contact details yet</span>}
            </div>
            {canEdit && (
              <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                <button onClick={() => setForm({ cat: 'families', id: f.id })} style={small}><Pencil size={11} /> Edit family</button>
                <button onClick={() => setForm({ cat: 'children', id: null, familyId: f.id })} style={small}><UserPlus size={11} /> Add child</button>
              </div>
            )}
            {f.consent && !f.unsubscribed && (
              <div style={{ fontSize: 10.5, color: '#6B6560', marginTop: 5, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span>{f.consent.emailOptIn ? `News by email: yes${f.consent.emailOptInAt ? ` since ${ukDay(f.consent.emailOptInAt)}` : ''}${f.consent.emailOptInSource ? ` (${f.consent.emailOptInSource})` : ''}` : f.consent.newsOffAt ? `Unsubscribed from news ${ukDay(f.consent.newsOffAt)}` : 'News by email: not opted in'}</span>
                {f.consentData === true && !f.consent.ownConsentAt && (f.community?.hasSchoolChild || f.community?.source === 'school') && <span title="School programme and service emails need data consent the parent gave themselves (sign-up, walk-in or the family app)">· Parent’s own consent: not yet</span>}
              </div>
            )}
            {(f.community?.hasSchoolChild || f.community?.weekendToo) && <WeekendToo family={f} canEdit={canEdit} onSaved={() => reload?.()} />}
            {logins.on && logins.loaded && !f.unsubscribed && <div style={{ marginTop: 8 }}><InviteButton role="parent" targetId={f.id} label="Invite parent" hasEmail={!!f.email?.trim()} lines={logins.lines} onDone={logins.reload} /></div>}
            <div style={{ display: 'grid', gap: 6, marginTop: 10, borderTop: '1px solid #F0EBE5', paddingTop: 10 }}>
              {f.children.length === 0 && <div style={{ fontSize: 11.5, color: '#8A847E' }}>No children linked</div>}
              {f.children.map(c => (
                <div key={c.id} style={{ background: '#F7F5F2', borderRadius: 9, padding: '8px 10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: 12.5, fontWeight: 800, color: TP_DARK }}>{c.name}</span>
                    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                      {canEdit && <button onClick={() => setForm({ cat: 'children', id: c.id })} aria-label={`Edit ${c.name}`} style={{ ...small, padding: '3px 7px' }}><Pencil size={10} /> Edit</button>}
                      <Pill tone={FEE_TONE[c.feeStatus] ?? 'grey'}>{c.feeStatus.toUpperCase()}</Pill>
                    </span>
                  </div>
                  <div style={{ fontSize: 10.5, color: '#6B6560', marginTop: 3, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {[c.age !== null ? `${c.age} yrs` : null, c.yearGroup, c.school].filter(Boolean).join(' · ') || 'Details not recorded'}
                    <span style={{ color: c.photoConsent === true ? '#187A3C' : TP_RED, fontWeight: 700 }}>
                      {c.photoConsent === true ? <><Camera size={10} style={{ verticalAlign: '-1px', marginRight: 3 }} />Photos OK</> : <><CameraOff size={10} style={{ verticalAlign: '-1px', marginRight: 3 }} />No photos</>}
                    </span>
                  </div>
                  {c.medical && !/^(none|no|n\/?a|na|-|ok)$/i.test(c.medical.trim()) && (
                    <div style={{ fontSize: 10.5, color: '#9A6A0B', marginTop: 3, fontWeight: 700 }}><HeartPulse size={10} style={{ verticalAlign: '-1px', marginRight: 3 }} />{c.medical}</div>
                  )}
                  <ChildPackSummary child={c} />
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>

      {unlinked.length > 0 && (
        <Card>
          <SectionTitle sub="Children imported without a guardian we could match — link them when the family registers">Children without a family</SectionTitle>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{unlinked.map(c => canEdit
            ? <button key={c.id} onClick={() => setForm({ cat: 'children', id: c.id })} style={small}><Pencil size={10} /> {c.name}</button>
            : <Pill key={c.id} tone="grey">{c.name}</Pill>)}</div>
        </Card>
      )}
      <div style={{ fontSize: 11, color: '#8A847E' }}>No photo consent recorded is treated as <strong style={{ color: TP_RED }}>no photos</strong> until a guardian confirms.</div>
    </div>
  )
}

/** "Coming at weekends too": a school family who'll also come to the weekend sessions. Counted in Insights as school → weekend intent. */
function WeekendToo({ family, canEdit, onSaved }: { family: ImpactFamily; canEdit: boolean; onSaved: () => void }) {
  const [on, setOn] = useState(!!family.community?.weekendToo)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function flip(next: boolean) {
    setBusy(true); setError(null); setOn(next)
    try {
      const db = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
      const r = await setWeekendToo(db, await currentHq(db), family.id, next)
      if (!r.ok) { setOn(!next); setError(r.error) } else onSaved()
    } catch (e) { setOn(!next); setError(e instanceof Error ? e.message : 'Please sign in again.') }
    finally { setBusy(false) }
  }
  return (
    <div style={{ marginTop: 8, fontSize: 11.5, color: TP_DARK }}>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: canEdit && !busy ? 'pointer' : 'default' }}>
        <input type="checkbox" checked={on} disabled={!canEdit || busy} onChange={e => flip(e.target.checked)} />
        Coming at weekends too
      </label>
      {error && <div role="alert" style={{ color: TP_RED, fontWeight: 700, marginTop: 3 }}>{error}</div>}
    </div>
  )
}
