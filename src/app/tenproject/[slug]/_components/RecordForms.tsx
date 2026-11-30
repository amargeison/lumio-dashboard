'use client'

// Add / Edit on live portals: schools, venues, coaches, families and children
// (src/lib/impact/record-edit.ts reads and saves them the importer's way, and logs
// each change). One modal for all five; a coach's weekend venues and school
// programmes, and a venue's coaches, are ticked inside it.

import React, { useEffect, useMemo, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { AlertTriangle, Plus, Save } from 'lucide-react'
import { Modal, formField, formLabel, buttonPrimary, buttonSecondary } from './ui'
import { TP_DARK, TP_RED } from '@/data/tenproject/demo-data'
import { currentHq } from '@/lib/impact/org-scope'
import { checkForm, fieldsFor, formValues, saveRecord, setCoachProgrammes, setCoachVenues, setVenueCoaches, TABLE, type EditCategory, type FieldSpec, type FormValues } from '@/lib/impact/record-edit'
import { useImpact } from './ImpactDataContext'

const sb = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
type Opt = { value: string; label: string }
interface OrgOptions { venues: Opt[]; partners: Opt[]; schools: Opt[]; families: Opt[]; programmes: (Opt & { schoolId: string | null; lead: string | null })[]; staff: Opt[] }

const TITLE: Record<EditCategory, [string, string]> = {
  schools: ['Add school', 'Edit school'], venues: ['Add venue', 'Edit venue'], coaches: ['Add coach', 'Edit coach'],
  families: ['Add family', 'Edit family'], children: ['Add child', 'Edit child'],
}

/** The org's venues, partners, schools, programmes and coaches, for the forms' choices. */
function useOrgOptions(open: boolean): OrgOptions | null {
  const [o, setO] = useState<OrgOptions | null>(null)
  useEffect(() => {
    if (!open) return
    let stop = false
    ;(async () => {
      const db = sb(); const hq = await currentHq(db)
      const [v, p, s, g, st, fm] = await Promise.all([
        db.from('tp_venues').select('id, name').eq('hq_id', hq).order('name'),
        db.from('impact_partners').select('id, name').eq('hq_id', hq).is('archived_at', null).order('name'),
        db.from('tp_schools').select('id, name').eq('hq_id', hq).order('name'),
        db.from('tp_programmes').select('id, term_label, school_id, lead_staff_id').eq('hq_id', hq),
        db.from('tp_staff').select('id, name').eq('hq_id', hq).order('name'),
        db.from('tp_families').select('id, guardian_name, email').eq('hq_id', hq).is('erased_at', null).order('guardian_name').limit(5000),
      ])
      if (stop) return
      const schoolName = new Map((s.data ?? []).map(x => [x.id as string, x.name as string]))
      setO({
        venues: (v.data ?? []).map(x => ({ value: x.id as string, label: x.name as string })),
        partners: (p.data ?? []).map(x => ({ value: x.id as string, label: x.name as string })),
        schools: (s.data ?? []).map(x => ({ value: x.id as string, label: x.name as string })),
        programmes: (g.data ?? []).map(x => ({ value: x.id as string, label: `${schoolName.get(x.school_id as string) ?? 'No school'} · ${x.term_label as string}`, schoolId: (x.school_id as string | null) ?? null, lead: (x.lead_staff_id as string | null) ?? null })).sort((a, b) => a.label.localeCompare(b.label)),
        staff: (st.data ?? []).map(x => ({ value: x.id as string, label: x.name as string })),
        families: (fm.data ?? []).map(x => ({ value: x.id as string, label: x.guardian_name as string })),
      })
    })()
    return () => { stop = true }
  }, [open])
  return o
}

function Field({ f, value, onChange }: { f: FieldSpec; value: string; onChange: (v: string) => void }) {
  const id = `rf-${f.key}`
  const label = <label htmlFor={id} style={formLabel}>{f.label}{f.required ? ' *' : ''}</label>
  const help = f.help ? <div style={{ fontSize: 11, color: '#6B6560', marginTop: 3, lineHeight: 1.4 }}>{f.help}</div> : null
  if (f.kind === 'check') return (
    <label htmlFor={id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: TP_DARK, gridColumn: f.wide ? '1 / -1' : undefined, cursor: 'pointer', paddingTop: 4 }}>
      <input id={id} type="checkbox" checked={value === 'true'} onChange={e => onChange(e.target.checked ? 'true' : '')} style={{ marginTop: 2 }} />
      <span>{f.label}{help}</span>
    </label>
  )
  const input = f.kind === 'textarea' ? <textarea id={id} value={value} placeholder={f.placeholder} onChange={e => onChange(e.target.value)} rows={3} style={{ ...formField, resize: 'vertical' }} />
    : f.kind === 'select' ? <select id={id} value={value} onChange={e => onChange(e.target.value)} style={formField}>{(f.options ?? []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    : f.kind === 'yesno' ? <select id={id} value={value} onChange={e => onChange(e.target.value)} style={formField}><option value="">Not recorded</option><option value="yes">Yes</option><option value="no">No</option></select>
    : <input id={id} type={f.kind === 'date' ? 'date' : f.kind === 'number' ? 'number' : f.kind === 'email' ? 'email' : f.kind === 'phone' ? 'tel' : 'text'} value={value} placeholder={f.placeholder} onChange={e => onChange(e.target.value)} style={formField} />
  return <div style={{ gridColumn: f.wide ? '1 / -1' : undefined, minWidth: 0 }}>{label}{input}{help}</div>
}

function Ticks({ title, options, picked, onChange, note }: { title: string; options: Opt[]; picked: Set<string>; onChange: (s: Set<string>) => void; note?: string }) {
  return (
    <div style={{ gridColumn: '1 / -1', borderTop: '1px solid #EFEAE4', paddingTop: 10 }}>
      <div style={formLabel}>{title}</div>
      {!options.length && <div style={{ fontSize: 12, color: '#8A847E' }}>None yet.</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {options.map(o => {
          const on = picked.has(o.value)
          return <button key={o.value} type="button" aria-pressed={on} onClick={() => { const n = new Set(picked); if (on) n.delete(o.value); else n.add(o.value); onChange(n) }}
            style={{ border: `1px solid ${on ? TP_DARK : '#E7E2DC'}`, background: on ? TP_DARK : '#fff', color: on ? '#fff' : TP_DARK, borderRadius: 999, padding: '6px 11px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>{o.label}</button>
        })}
      </div>
      {note && <div style={{ fontSize: 11, color: '#6B6560', marginTop: 5 }}>{note}</div>}
    </div>
  )
}

export function RecordFormModal({ cat, id, onClose, onSaved, extra, preset }: {
  cat: EditCategory; id: string | null; onClose: () => void; onSaved?: (id: string) => void
  /** Links set by the caller (a child's family). */
  extra?: Record<string, unknown>
  /** Starting values for a new record. */
  preset?: Partial<FormValues>
}) {
  const { reload } = useImpact()
  const opts = useOrgOptions(true)
  const [values, setValues] = useState<FormValues | null>(id ? null : { ...formValues(cat, null), ...preset } as FormValues)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  // Assignments: a coach's venues and programmes, a venue's coaches.
  const [venuesPicked, setVenuesPicked] = useState<Set<string>>(new Set())
  const [progsPicked, setProgsPicked] = useState<Set<string>>(new Set())
  const [coachesPicked, setCoachesPicked] = useState<Set<string>>(new Set())

  useEffect(() => {
    let stop = false
    ;(async () => {
      const db = sb(); const hq = await currentHq(db)
      if (id) {
        const { data, error } = await db.from(TABLE[cat]).select('*').eq('id', id).eq('hq_id', hq).maybeSingle()
        if (stop) return
        if (error || !data) { setLoadErr('This record couldn’t be loaded.'); return }
        setValues(formValues(cat, data))
      }
      if (cat === 'coaches' && id) {
        const [sv, pr] = await Promise.all([
          db.from('tp_staff_venues').select('venue_id').eq('hq_id', hq).eq('staff_id', id),
          db.from('tp_programmes').select('id').eq('hq_id', hq).eq('lead_staff_id', id),
        ])
        if (!stop) { setVenuesPicked(new Set((sv.data ?? []).map(r => r.venue_id as string))); setProgsPicked(new Set((pr.data ?? []).map(r => r.id as string))) }
      }
      if (cat === 'venues' && id) {
        const { data } = await db.from('tp_staff_venues').select('staff_id').eq('hq_id', hq).eq('venue_id', id)
        if (!stop) setCoachesPicked(new Set((data ?? []).map(r => r.staff_id as string)))
      }
    })()
    return () => { stop = true }
  }, [cat, id])

  const fields = useMemo(() => fieldsFor(cat).map(f => {
    if (!opts) return f
    if (f.key === 'partner_id') return { ...f, options: [{ value: '', label: 'None' }, ...opts.partners] }
    if (f.key === 'community_venue_id') return { ...f, options: [{ value: '', label: 'None' }, ...opts.venues] }
    if (f.key === 'family_id') return { ...f, options: [{ value: '', label: 'Not linked yet' }, ...opts.families] }
    if (f.key === 'school_id') return { ...f, options: [{ value: '', label: 'None (weekend only)' }, ...opts.schools] }
    if (f.key === 'programme_id') return { ...f, options: [{ value: '', label: 'None' }, ...opts.programmes.filter(p => !values?.school_id || p.schoolId === values.school_id)] }
    return f
  }), [cat, opts, values?.school_id])

  const check = values ? checkForm(cat, values) : null

  async function save() {
    if (!values) return
    setBusy(true); setErrors([])
    try {
      const db = sb(); const hq = await currentHq(db)
      const r = await saveRecord(db, hq, cat, id, values, extra)
      if (!r.ok) { setErrors(r.errors); return }
      const more = cat === 'coaches' ? [await setCoachVenues(db, hq, r.id, [...venuesPicked]), await setCoachProgrammes(db, hq, r.id, [...progsPicked])]
        : cat === 'venues' ? [await setVenueCoaches(db, hq, r.id, [...coachesPicked])] : []
      const failed = more.find(m => !m.ok)
      if (failed) { setErrors([`Saved, but ${failed.error?.toLowerCase()}`]); reload?.(); return }
      reload?.()
      onSaved?.(r.id)
      onClose()
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'It couldn’t be saved. Please try again.'])
    } finally { setBusy(false) }
  }

  return (
    <Modal title={TITLE[cat][id ? 1 : 0]} onClose={onClose} wide>
      {loadErr && <div role="alert" style={{ color: TP_RED, fontSize: 13 }}>{loadErr}</div>}
      {!values && !loadErr && <div style={{ fontSize: 12, color: '#8A847E' }}>Loading…</div>}
      {values && (
        <form onSubmit={e => { e.preventDefault(); save() }} style={{ color: TP_DARK }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            {fields.map(f => <Field key={f.key} f={f} value={values[f.key] ?? ''} onChange={v => setValues(s => ({ ...s!, [f.key]: v }))} />)}
            {cat === 'coaches' && opts && <>
              <Ticks title="Weekend venues they run" options={opts.venues} picked={venuesPicked} onChange={setVenuesPicked} note="They’ll see these venues’ weekend sessions and registers in their app." />
              <Ticks title="School programmes they lead" options={opts.programmes} picked={progsPicked} onChange={setProgsPicked}
                note={[...progsPicked].some(p => { const g = opts.programmes.find(x => x.value === p); return g?.lead && g.lead !== id }) ? 'A programme you’ve ticked has another lead: they’ll be replaced.' : undefined} />
            </>}
            {cat === 'venues' && opts && <Ticks title="Coaches who run this venue" options={opts.staff} picked={coachesPicked} onChange={setCoachesPicked} />}
          </div>
          {!!check?.warnings.length && (
            <div style={{ marginTop: 12, background: '#FFF7E6', border: '1px solid #F2D9A6', borderRadius: 9, padding: '8px 10px', fontSize: 12, color: '#7A5200' }}>
              {check.warnings.map(w => <div key={w} style={{ display: 'flex', gap: 6 }}><AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />{w}</div>)}
            </div>
          )}
          {!!(errors.length || check?.errors.length) && (
            <div role="alert" style={{ marginTop: 10, background: '#FDECEC', border: '1px solid #F5C2C2', borderRadius: 9, padding: '8px 10px', fontSize: 12, color: '#9B1C1C' }}>
              {[...new Set([...(errors.length ? errors : []), ...(check?.errors ?? [])])].map(e => <div key={e}>{e}</div>)}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
            <button type="button" onClick={onClose} style={buttonSecondary}>Cancel</button>
            <button type="submit" disabled={busy || !!check?.errors.length} style={{ ...buttonPrimary, opacity: busy || check?.errors.length ? 0.6 : 1 }}><Save size={14} /> {busy ? 'Saving…' : id ? 'Save changes' : TITLE[cat][0]}</button>
          </div>
        </form>
      )}
    </Modal>
  )
}

/** The red "Add …" button at the top of a tab: live only. */
export function AddButton({ label, icon, onClick }: { label: string; icon?: React.ReactNode; onClick: () => void }) {
  return <button onClick={onClick} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: TP_RED, color: '#fff', border: 'none', borderRadius: 9, padding: '9px 14px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>{icon ?? <Plus size={14} />} {label}</button>
}
