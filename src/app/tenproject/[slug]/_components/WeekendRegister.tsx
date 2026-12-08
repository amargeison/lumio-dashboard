'use client'

// The weekend register (migration 245): one venue, one date. Works with QR check-in and
// Volunteers both off. Coaches see it for the venues they run (Coach view and the coach
// app), HQ for every venue (the venue page).
//   · Only that venue's families: signed up there, said they're coming, or a child marked
//     present there before.
//   · Below them, collapsed: "Weekends too, no venue yet" (migration 248), school families
//     who said they'd come at weekends but haven't picked a venue. Shown as first name,
//     surname initial and year group only; a child's medical notes, photo flag and
//     emergency contact show when the coach opens them (logged). Only Present can be
//     marked there, and it puts the family on this venue's register.
//   · Families who tapped "We're here" in their app are at the top, as "Says they're
//     here", until the session ends. Nobody counts as present until the coach confirms.
//   · One tap per child: Present or Absent. Nothing is marked for you: an unconfirmed
//     "We're here" stays unconfirmed, never absent.
//   · "Add a walk-in" for a family not on the list. An email already on file never
//     changes that family here: HQ checks any new children.
//   · A coach can change it up to 7 days later; every change is logged with who and when.

import { venuePlace, type VenuePlaceParts } from '@/lib/impact/venue-place'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { Check, X, UserPlus, Hand, Search, AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react'
import { TP_DARK, TP_RED } from '@/data/tenproject/demo-data'
import { formField, formLabel, buttonPrimary, buttonSecondary } from './ui'
import { formatDayTime, cleanDayTime, recentSessionDates as recentDates, nextSessionDates as nextDates, ukToday as ukTodayIso } from '@/lib/impact/session-time'

const cleanVenue = (v: { session_day: string | null; session_time: string | null }) => { const c = cleanDayTime(v.session_day, v.session_time); return { session_day: c.day || null, session_time: c.time || null } }
import { useImpact } from './ImpactDataContext'
import { currentHq } from '@/lib/impact/org-scope'

const sb = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
const GREEN = '#187A3C'

interface RegChild { id: string; name: string; year_group: string | null; medical_notes: string | null; send: boolean | null; photo_consent: boolean; present: boolean | null; says_here: boolean }
interface RegFamily { id: string; guardian_name: string; phone: string | null; emergency_contact: string | null; here_at: string | null; children: RegChild[] }
interface SpareChild { id: string; name: string; year_group: string | null; present: boolean | null }
interface SpareFamily { id: string; guardian_name: string; children: SpareChild[] }
interface Register { session_id: string; date: string; editable: boolean; ends: string | null; venue: { id: string; name: string; day: string | null; time: string | null }; families: RegFamily[]; unplaced?: SpareFamily[] }
interface ChildDetails { id: string; medical_notes: string | null; send: boolean | null; photo_consent: boolean; emergency_contact: string | null }

const niceDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const clock = (t: string) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
const friendly = (m?: string) => (m ?? 'Something went wrong. Please try again.').replace(/^.*?: /, '')

export default function WeekendRegister({ venueId, date, onClose }: { venueId: string; date: string; onClose?: () => void }) {
  const { reload } = useImpact()
  const [reg, setReg] = useState<Register | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [walkIn, setWalkIn] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)
  // Where the venue is, for the header: the register RPC (245/248) has no address fields. HQ reads
  // tp_venues; a coach gets their own venues' address, town and postcode from impact_weekend_venues.
  const [place, setPlace] = useState('')
  useEffect(() => {
    let stop = false
    ;(async () => {
      const db = sb()
      const { data } = await db.from('tp_venues').select('address, town, postcode').eq('id', venueId).maybeSingle()
      let row = data as VenuePlaceParts | null
      if (!row) {
        const { data: vs } = await db.rpc('impact_weekend_venues')
        row = ((vs ?? []) as (VenuePlaceParts & { id: string })[]).find(v => v.id === venueId) ?? null
      }
      if (!stop) setPlace(venuePlace(row))
    })()
    return () => { stop = true }
  }, [venueId])

  const load = useCallback(async () => {
    const { data, error } = await sb().rpc('impact_weekend_register', { p_venue: venueId, p_date: date })
    if (error) { setErr(friendly(error.message)); return }
    setErr(null); setReg(data as Register)
  }, [venueId, date])
  useEffect(() => { load() }, [load])
  // Leaving the register: the portal's figures (Community, Last register, Insights) catch up.
  useEffect(() => () => { if (changed) reload?.() }, [changed, reload])

  const ended = reg?.ends ? Date.now() > new Date(reg.ends).getTime() : false
  async function mark(childId: string, present: boolean) {
    if (!reg) return
    setBusy(childId)
    const { error } = await sb().rpc('impact_weekend_mark', { p_session: reg.session_id, p_child: childId, p_present: present })
    setBusy(null)
    if (error) { setErr(friendly(error.message)); return }
    setChanged(true)
    setReg(r => r && { ...r, families: r.families.map(f => ({ ...f, children: f.children.map(c => c.id === childId ? { ...c, present } : c) })) })
  }
  async function confirmAll() {
    if (!reg) return
    for (const f of reg.families) for (const c of f.children) if (c.says_here && c.present !== true) await mark(c.id, true)
  }

  const families = useMemo(() => {
    if (!reg) return []
    const s = q.trim().toLowerCase()
    const list = reg.families.filter(f => !s || f.guardian_name.toLowerCase().includes(s) || f.children.some(c => c.name.toLowerCase().includes(s)))
    // "Says they're here" first (until the session ends), then everyone else by name.
    const tapped = (f: RegFamily) => !ended && f.children.some(c => c.says_here && c.present !== true)
    return [...list].sort((a, b) => Number(tapped(b)) - Number(tapped(a)) || a.guardian_name.localeCompare(b.guardian_name))
  }, [reg, q, ended])

  if (err && !reg) return <div role="alert" style={{ background: '#FDECEC', border: '1px solid #F5C2C2', borderRadius: 10, padding: 12, fontSize: 13, color: '#9B1C1C' }}>{err}{onClose && <div style={{ marginTop: 8 }}><button onClick={onClose} style={buttonSecondary}>Back</button></div>}</div>
  if (!reg) return <div style={{ fontSize: 12, color: '#8A847E', padding: 12 }}>Loading the register…</div>

  const kids = reg.families.flatMap(f => f.children)
  const present = kids.filter(c => c.present === true).length
  const waiting = ended ? 0 : kids.filter(c => c.says_here && c.present !== true).length

  return (
    <div style={{ display: 'grid', gap: 12, color: TP_DARK }}>
      <div style={{ background: TP_DARK, color: '#fff', borderRadius: 14, padding: '14px 16px', display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 800, color: TP_RED, letterSpacing: 0.6 }}>WEEKEND REGISTER</div>
          <div style={{ fontSize: 17, fontWeight: 900, marginTop: 2 }}>{reg.venue.name}</div>
          <div style={{ fontSize: 12.5, color: '#C9C4BE', marginTop: 2 }}>{niceDate(reg.date)}{reg.venue.time ? ` · ${formatDayTime(null, reg.venue.time)}` : ''}</div>
          {place && <div style={{ fontSize: 12, color: '#C9C4BE', marginTop: 2 }}>{place}</div>}
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div style={{ textAlign: 'center' }}><div style={{ fontSize: 22, fontWeight: 900, color: TP_RED }}>{present}</div><div style={{ fontSize: 9, color: '#8A847E', fontWeight: 800 }}>PRESENT</div></div>
          {onClose && <button onClick={onClose} style={{ ...buttonSecondary, padding: '7px 11px' }}>Done</button>}
        </div>
      </div>

      {!reg.editable && <div style={{ background: '#F7F5F2', borderRadius: 10, padding: '9px 12px', fontSize: 12.5, color: '#5B554F' }}>This register is more than 7 days old, so it can only be changed by HQ.</div>}
      {err && <div role="alert" style={{ background: '#FDECEC', borderRadius: 10, padding: '9px 12px', fontSize: 12.5, color: '#9B1C1C' }}>{err}</div>}
      {note && <div role="status" style={{ background: '#E9F6EE', borderRadius: 10, padding: '9px 12px', fontSize: 12.5, color: '#14532D' }}>{note}</div>}

      {waiting > 0 && reg.editable && (
        <div style={{ background: '#FFF7E6', border: '1px solid #F2D9A6', borderRadius: 10, padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 12.5, color: '#7A5200' }}><Hand size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />{waiting} {waiting === 1 ? 'child says they’re' : 'children say they’re'} here. Confirm each one you can see.</div>
          <button onClick={confirmAll} disabled={!!busy} style={{ ...buttonPrimary, background: GREEN }}><Check size={14} /> Confirm all</button>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ position: 'relative', flex: 1, minWidth: 180 }}>
          <span className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Search the register</span>
          <Search size={14} style={{ position: 'absolute', left: 9, top: 10, color: '#8A847E' }} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a family or child" style={{ ...formField, paddingLeft: 28 }} />
        </label>
        {reg.editable && <button onClick={() => setWalkIn(w => !w)} style={buttonSecondary}><UserPlus size={14} /> Add a walk-in</button>}
      </div>

      {walkIn && reg.editable && <WalkIn sessionId={reg.session_id} onDone={async msg => { setWalkIn(false); setNote(msg); setChanged(true); await load() }} />}

      {!reg.families.length && <div style={{ background: '#fff', border: '1px solid #E7E2DC', borderRadius: 12, padding: 16, fontSize: 13, color: '#5B554F' }}>No families have signed up at this venue yet. Add anyone who comes as a walk-in.</div>}

      <div style={{ display: 'grid', gap: 8 }}>
        {families.map(f => {
          const tapped = !ended && f.children.some(c => c.says_here)
          return (
            <div key={f.id} style={{ background: '#fff', border: `1px solid ${tapped ? '#F2D9A6' : '#E7E2DC'}`, borderRadius: 12, padding: '10px 12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ fontSize: 13, fontWeight: 900 }}>{f.guardian_name}</div>
                {tapped && f.here_at && <span style={{ fontSize: 11, fontWeight: 800, color: '#7A5200', background: '#FFF7E6', borderRadius: 999, padding: '2px 8px' }}>Says they’re here · {clock(f.here_at)}</span>}
              </div>
              <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                {f.children.map(c => (
                  <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 120 }}>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>{c.name}{c.year_group ? <span style={{ color: '#8A847E', fontWeight: 600 }}> · {c.year_group}</span> : null}</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                        {!ended && c.says_here && c.present !== true && <span style={{ fontSize: 10.5, fontWeight: 800, color: '#7A5200' }}>SAYS THEY’RE HERE</span>}
                        {c.medical_notes && <span style={{ fontSize: 10.5, fontWeight: 800, color: '#9B1C1C' }}><AlertTriangle size={11} style={{ verticalAlign: '-1px' }} /> {c.medical_notes}</span>}
                        {c.send && <span style={{ fontSize: 10.5, fontWeight: 800, color: '#5B554F' }}>SEND</span>}
                        {!c.photo_consent && <span style={{ fontSize: 10.5, fontWeight: 800, color: '#8A847E' }}>NO PHOTOS</span>}
                      </div>
                    </div>
                    <button aria-pressed={c.present === true} disabled={!reg.editable || busy === c.id} onClick={() => mark(c.id, true)}
                      style={{ border: `1px solid ${c.present === true ? GREEN : '#E7E2DC'}`, background: c.present === true ? GREEN : '#fff', color: c.present === true ? '#fff' : TP_DARK, borderRadius: 9, padding: '8px 12px', fontSize: 12.5, fontWeight: 800, cursor: reg.editable ? 'pointer' : 'default', minWidth: 96 }}>
                      <Check size={13} style={{ verticalAlign: '-2px' }} /> {c.says_here && c.present !== true && !ended ? 'Confirm' : 'Present'}
                    </button>
                    <button aria-pressed={c.present === false} disabled={!reg.editable || busy === c.id} onClick={() => mark(c.id, false)}
                      style={{ border: `1px solid ${c.present === false ? TP_DARK : '#E7E2DC'}`, background: c.present === false ? TP_DARK : '#fff', color: c.present === false ? '#fff' : TP_DARK, borderRadius: 9, padding: '8px 12px', fontSize: 12.5, fontWeight: 800, cursor: reg.editable ? 'pointer' : 'default', minWidth: 86 }}>
                      <X size={13} style={{ verticalAlign: '-2px' }} /> Absent
                    </button>
                  </div>
                ))}
                {!f.children.length && <div style={{ fontSize: 12, color: '#8A847E' }}>No children on file for this family.</div>}
              </div>
              {(f.emergency_contact || f.phone) && <div style={{ fontSize: 11, color: '#8A847E', marginTop: 6 }}>Emergency: {f.emergency_contact || f.phone}</div>}
            </div>
          )
        })}
      </div>
      {!!reg.unplaced?.length && (
        <Unplaced sessionId={reg.session_id} families={reg.unplaced} editable={reg.editable} search={q}
          onPresent={async () => { setChanged(true); await load() }} onError={m => setErr(m)} />
      )}
      <div style={{ fontSize: 11.5, color: '#8A847E' }}>Each tap is saved straight away and logged with your name and the time. Anyone not marked stays not recorded.</div>
    </div>
  )
}

// "Weekends too, no venue yet": collapsed until opened (or a search matches someone in it).
function Unplaced({ sessionId, families, editable, search, onPresent, onError }: {
  sessionId: string; families: SpareFamily[]; editable: boolean; search: string; onPresent: () => Promise<void>; onError: (m: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [details, setDetails] = useState<Record<string, ChildDetails>>({})
  const s = search.trim().toLowerCase()
  const shown = families.filter(f => !s || f.guardian_name.toLowerCase().includes(s) || f.children.some(c => c.name.toLowerCase().includes(s)))
  const expanded = open || (!!s && shown.length > 0)
  const count = families.reduce((n, f) => n + f.children.length, 0)

  async function openChild(id: string) {
    if (details[id]) { setDetails(d => { const n = { ...d }; delete n[id]; return n }); return }
    setBusy(id)
    const { data, error } = await sb().rpc('impact_register_child', { p_session: sessionId, p_child: id })
    setBusy(null)
    if (error) { onError(friendly(error.message)); return }
    setDetails(d => ({ ...d, [id]: data as ChildDetails }))
  }
  async function present(id: string) {
    setBusy(id)
    const { error } = await sb().rpc('impact_weekend_mark', { p_session: sessionId, p_child: id, p_present: true })
    setBusy(null)
    if (error) { onError(friendly(error.message)); return }
    await onPresent()
  }

  return (
    <div style={{ background: '#FAF8F5', border: '1px dashed #D9D2C9', borderRadius: 12 }}>
      <button onClick={() => setOpen(o => !o)} aria-expanded={expanded}
        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: 'none', border: 0, padding: '10px 12px', cursor: 'pointer', color: TP_DARK, textAlign: 'left' }}>
        <span style={{ fontSize: 13, fontWeight: 900 }}>Weekends too, no venue yet <span style={{ color: '#8A847E', fontWeight: 700 }}>· {count} {count === 1 ? 'child' : 'children'}</span></span>
        {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {expanded && (
        <div style={{ padding: '0 12px 12px', display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 12, color: '#5B554F' }}>School families who said they’d come at weekends but haven’t picked a venue yet. If a child is here, mark them present: that adds their family to this venue’s register.</div>
          {shown.map(f => (
            <div key={f.id} style={{ background: '#fff', border: '1px solid #E7E2DC', borderRadius: 10, padding: '8px 10px' }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#5B554F' }}>{f.guardian_name}</div>
              <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                {f.children.map(c => {
                  const d = details[c.id]
                  return (
                    <div key={c.id}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ flex: 1, minWidth: 120, fontSize: 13, fontWeight: 700 }}>{c.name}{c.year_group ? <span style={{ color: '#8A847E', fontWeight: 600 }}> · {c.year_group}</span> : null}</div>
                        <button onClick={() => openChild(c.id)} disabled={busy === c.id} aria-expanded={!!d}
                          style={{ ...buttonSecondary, padding: '7px 10px', fontSize: 12 }}>{d ? 'Hide details' : 'Details'}</button>
                        <button disabled={!editable || busy === c.id || c.present === true} onClick={() => present(c.id)}
                          style={{ border: `1px solid ${c.present === true ? GREEN : '#E7E2DC'}`, background: c.present === true ? GREEN : '#fff', color: c.present === true ? '#fff' : TP_DARK, borderRadius: 9, padding: '8px 12px', fontSize: 12.5, fontWeight: 800, cursor: editable ? 'pointer' : 'default', minWidth: 96 }}>
                          <Check size={13} style={{ verticalAlign: '-2px' }} /> Present
                        </button>
                      </div>
                      {d && (
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4, fontSize: 11.5 }}>
                          {d.medical_notes ? <span style={{ fontWeight: 800, color: '#9B1C1C' }}><AlertTriangle size={11} style={{ verticalAlign: '-1px' }} /> {d.medical_notes}</span> : <span style={{ color: '#8A847E' }}>No medical notes</span>}
                          {d.send && <span style={{ fontWeight: 800, color: '#5B554F' }}>SEND</span>}
                          {!d.photo_consent && <span style={{ fontWeight: 800, color: '#8A847E' }}>NO PHOTOS</span>}
                          <span style={{ color: '#5B554F' }}>Emergency: {d.emergency_contact || 'none on file'}</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
          {!shown.length && <div style={{ fontSize: 12, color: '#8A847E' }}>No one here matches your search.</div>}
          <div style={{ fontSize: 11, color: '#8A847E' }}>Opening a child’s details is logged with your name and the time.</div>
        </div>
      )}
    </div>
  )
}

function WalkIn({ sessionId, onDone }: { sessionId: string; onDone: (message: string) => void }) {
  const [guardian, setGuardian] = useState('')
  const [email, setEmail] = useState('')
  const [kids, setKids] = useState<string[]>([''])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [matched, setMatched] = useState<{ children: { id: string; first_name: string }[]; pending: number } | null>(null)

  async function save() {
    setBusy(true); setErr(null)
    const { data, error } = await sb().rpc('impact_weekend_walk_in', { p_session: sessionId, p_guardian: guardian, p_email: email, p_children: kids.map(k => k.trim()).filter(Boolean) })
    setBusy(false)
    if (error) { setErr(friendly(error.message)); return }
    const r = data as { matched: boolean; children?: { id: string; first_name: string }[]; pending?: number; children_added?: number }
    if (!r.matched) { onDone(`Saved. ${r.children_added} ${r.children_added === 1 ? 'child is' : 'children are'} marked present, with consent recorded as given in person today.`); return }
    setMatched({ children: r.children ?? [], pending: r.pending ?? 0 })
  }

  if (matched) return (
    <div style={{ background: '#fff', border: '1px solid #E7E2DC', borderRadius: 12, padding: 12, fontSize: 12.5, color: TP_DARK }}>
      <div style={{ fontWeight: 900 }}>That email is already registered with us.</div>
      {matched.children.length > 0
        ? <div style={{ marginTop: 6 }}>Their children on this register: <strong>{matched.children.map(c => c.first_name).join(', ')}</strong>. Mark them present in the list.</div>
        : <div style={{ marginTop: 6 }}>They aren’t on this venue’s register.</div>}
      {matched.pending > 0 && <div style={{ marginTop: 6 }}>{matched.pending === 1 ? 'The other child has' : `The other ${matched.pending} children have`} been sent to HQ to check before they’re added.</div>}
      <button onClick={() => onDone(matched.pending ? `Sent to HQ to check: ${matched.pending} ${matched.pending === 1 ? 'child' : 'children'}.` : 'Nothing new to add.')} style={{ ...buttonSecondary, marginTop: 10 }}>OK</button>
    </div>
  )
  return (
    <form onSubmit={e => { e.preventDefault(); save() }} style={{ background: '#fff', border: '1px solid #E7E2DC', borderRadius: 12, padding: 12, display: 'grid', gap: 9, color: TP_DARK }}>
      <div style={{ fontSize: 13, fontWeight: 900 }}>A family not on the list</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 9 }}>
        <div><label htmlFor="wi-g" style={formLabel}>Parent or carer’s name</label><input id="wi-g" value={guardian} onChange={e => setGuardian(e.target.value)} style={formField} autoComplete="off" /></div>
        <div><label htmlFor="wi-e" style={formLabel}>Parent’s email</label><input id="wi-e" type="email" value={email} onChange={e => setEmail(e.target.value)} style={formField} autoComplete="off" /></div>
      </div>
      <div>
        <div style={formLabel}>Children here today</div>
        <div style={{ display: 'grid', gap: 6 }}>
          {kids.map((k, i) => <input key={i} aria-label={`Child ${i + 1}’s name`} value={k} onChange={e => setKids(ks => ks.map((x, j) => j === i ? e.target.value : x))} placeholder="First and last name" style={formField} autoComplete="off" />)}
        </div>
        {kids.length < 8 && <button type="button" onClick={() => setKids(ks => [...ks, ''])} style={{ ...buttonSecondary, marginTop: 6, padding: '6px 10px' }}>+ Another child</button>}
      </div>
      <div style={{ fontSize: 11.5, color: '#5B554F' }}>Saving records that the parent gave consent in person today. They’re not signed up to newsletters.</div>
      {err && <div role="alert" style={{ fontSize: 12.5, color: '#9B1C1C' }}>{err}</div>}
      <div><button type="submit" disabled={busy} style={buttonPrimary}>{busy ? 'Saving…' : 'Save and mark present'}</button></div>
    </form>
  )
}

// ── The weekend sessions list (Coach view and the coach's app; HQ sees every venue) ──

interface VenueRow { id: string; name: string; session_day: string | null; session_time: string | null; session_minutes: number | null; status: string; address: string | null; town?: string | null; postcode: string | null }

/** A coach's weekend venues (or, for HQ, all of them): today's register, the last 7 days', and what's next. */
export function LiveWeekendSessions({ compact }: { compact?: boolean }) {
  const ctx = useImpact()
  const coach = ctx.coach
  const [venues, setVenues] = useState<VenueRow[] | null>(null)
  const [off, setOff] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<{ venueId: string; date: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let stop = false
    ;(async () => {
      const db = sb()
      if (coach) {
        // A coach can't read venue rows (they hold HQ's notes): their venues come from impact_weekend_venues (246).
        const { data, error } = await db.rpc('impact_weekend_venues', { p_hq: coach.hqId })
        if (stop) return
        if (error) { setErr('Your venues couldn’t be loaded.'); return }
        const mine = ((data ?? []) as (VenueRow & { as: string; no_session: string[] })[]).filter(v => v.as === 'coach')
        setVenues(mine.map(r => ({ ...r, ...cleanVenue(r) })))
        setOff(new Set(mine.flatMap(v => v.no_session.map(d => `${v.id}|${d}`))))
        return
      }
      const hq = await currentHq(db)
      const [{ data: v, error }, { data: x }] = await Promise.all([
        db.from('tp_venues').select('id, name, session_day, session_time, session_minutes, status, address, town, postcode').eq('hq_id', hq).order('name'),
        db.from('tp_venue_exceptions').select('venue_id, on_date').eq('hq_id', hq),
      ])
      if (stop) return
      if (error) { setErr('Your venues couldn’t be loaded.'); return }
      setVenues(((v ?? []) as VenueRow[]).map(r => ({ ...r, ...cleanVenue(r) })))
      setOff(new Set((x ?? []).map(e => `${e.venue_id}|${e.on_date}`)))
    })()
    return () => { stop = true }
  }, [coach])

  if (open) return <WeekendRegister venueId={open.venueId} date={open.date} onClose={() => setOpen(null)} />
  if (err) return <div role="alert" style={{ fontSize: 12.5, color: '#9B1C1C' }}>{err}</div>
  if (!venues) return <div style={{ fontSize: 12, color: '#8A847E' }}>Loading weekend sessions…</div>
  if (!venues.length) return (
    <div style={{ background: '#fff', border: '1px solid #E7E2DC', borderRadius: 12, padding: 16, fontSize: 13, color: '#5B554F' }}>
      {coach ? 'You haven’t been given a weekend venue yet. HQ adds you to a venue from your profile or the venue’s page.' : 'No weekend venues yet. Add one in Venues.'}
    </div>
  )
  const today = ukTodayIso()
  const rows = venues.map(v => {
    const skip = new Set([...off].filter(k => k.startsWith(`${v.id}|`)).map(k => k.split('|')[1]))
    const running = v.status === 'running'
    return { v, running, recent: running ? recentDates(v.session_day, today, 7, skip) : [], next: running ? nextDates(v.session_day, addDay(today), compact ? 1 : 3, skip) : [] }
  })
  const shown = compact ? rows.filter(r => r.recent.includes(today)) : rows
  if (compact && !shown.length) return null
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {shown.map(({ v, running, recent, next }) => (
        <div key={v.id} style={{ background: '#fff', border: '1px solid #E7E2DC', borderRadius: 12, padding: '12px 14px', color: TP_DARK }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 900 }}>{v.name}</div>
              <div style={{ fontSize: 12, color: '#6B6560', marginTop: 2 }}>{running ? formatDayTime(v.session_day, v.session_time) || 'No day or time set' : v.status === 'paused' ? 'Paused' : 'Coming soon'}{venuePlace(v) ? ` · ${venuePlace(v)}` : ''}</div>
            </div>
          </div>
          {running && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
              {recent.map(d => (
                <button key={d} onClick={() => setOpen({ venueId: v.id, date: d })} style={d === today ? { ...buttonPrimary } : { ...buttonSecondary, padding: '7px 11px', fontSize: 12 }}>
                  {d === today ? 'Take today’s register' : `Register: ${shortDay(d)}`}
                </button>
              ))}
              {!recent.length && <span style={{ fontSize: 12, color: '#8A847E' }}>No session in the last 7 days.</span>}
            </div>
          )}
          {running && !compact && next.length > 0 && <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 8 }}>Coming up: {next.map(shortDay).join(' · ')}</div>}
        </div>
      ))}
    </div>
  )
}

const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const addDay = (d: string) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10) }
