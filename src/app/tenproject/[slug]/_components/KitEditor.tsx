'use client'

// Equipment & Kit on live portals (migration 245): kit lists (one per session type) and
// inventory items, added, edited and removed by HQ. Every change is logged (Equipment).

import React, { useCallback, useEffect, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Modal, formField, formLabel, buttonPrimary, buttonSecondary } from './ui'
import { TP_DARK, TP_RED } from '@/data/tenproject/demo-data'
import { currentHq } from '@/lib/impact/org-scope'
import { logChange } from '@/lib/impact/record-edit'
import { KIT_STATUS, kitState, type KitStatus } from '@/lib/impact/kit'

const sb = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
export type { KitStatus }
export { KIT_STATUS, kitState }
export interface KitList { id: string; name: string; items: string[]; notes: string | null }
export interface KitItem { id: string; name: string; category: string; quantity: number; min_quantity: number | null; location: string | null; venue_id: string | null; status: KitStatus; notes: string | null }

export function useKit(enabled: boolean) {
  const [lists, setLists] = useState<KitList[]>([])
  const [items, setItems] = useState<KitItem[]>([])
  const [venues, setVenues] = useState<{ id: string; name: string }[]>([])
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const db = sb(); const hq = await currentHq(db)
    const [l, i, v] = await Promise.all([
      db.from('tp_kit_lists').select('id, name, items, notes').eq('hq_id', hq).order('name'),
      db.from('tp_kit_items').select('id, name, category, quantity, min_quantity, location, venue_id, status, notes').eq('hq_id', hq).order('category').order('name'),
      db.from('tp_venues').select('id, name').eq('hq_id', hq).order('name'),
    ])
    if (l.error || i.error) { setError('Your kit couldn’t be loaded.'); return }
    setError(null); setLists((l.data ?? []) as KitList[]); setItems((i.data ?? []) as KitItem[]); setVenues((v.data ?? []) as { id: string; name: string }[])
  }, [])
  useEffect(() => { if (enabled) load() }, [enabled, load])
  return { lists, items, venues, error, reload: load }
}

const intOr = (v: string, d: number | null) => (v.trim() === '' ? d : Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : NaN)

export function KitListForm({ list, onClose, onSaved }: { list: KitList | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(list?.name ?? '')
  const [items, setItems] = useState((list?.items ?? []).join('\n'))
  const [notes, setNotes] = useState(list?.notes ?? '')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    const lines = items.split('\n').map(x => x.trim()).filter(Boolean)
    if (!name.trim()) { setErr('Give the list a name.'); return }
    if (lines.length > 80) { setErr('A list can have up to 80 items.'); return }
    setBusy(true); setErr(null)
    const db = sb(); const hq = await currentHq(db)
    const row = { name: name.trim().slice(0, 120), items: lines.map(x => x.slice(0, 200)), notes: notes.trim().slice(0, 2000) || null, updated_at: new Date().toISOString() }
    const r = list ? await db.from('tp_kit_lists').update(row).eq('id', list.id).eq('hq_id', hq).select('id').single() : await db.from('tp_kit_lists').insert({ ...row, hq_id: hq }).select('id').single()
    setBusy(false)
    if (r.error || !r.data) { setErr('It couldn’t be saved. Please try again.'); return }
    await logChange(db, hq, 'equipment', { action: list ? 'edit' : 'add', record: 'kit list', id: r.data.id, items: lines.length })
    onSaved(); onClose()
  }
  async function remove() {
    if (!list) return
    const db = sb(); const hq = await currentHq(db)
    const r = await db.from('tp_kit_lists').delete().eq('id', list.id).eq('hq_id', hq)
    if (r.error) { setErr('It couldn’t be removed.'); return }
    await logChange(db, hq, 'equipment', { action: 'remove', record: 'kit list', id: list.id })
    onSaved(); onClose()
  }
  return (
    <Modal title={list ? 'Edit kit list' : 'Add a kit list'} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); save() }} style={{ display: 'grid', gap: 10, color: TP_DARK }}>
        <div><label htmlFor="kl-n" style={formLabel}>Session type</label><input id="kl-n" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Weekend family session" style={formField} /></div>
        <div><label htmlFor="kl-i" style={formLabel}>What to bring, one per line</label><textarea id="kl-i" value={items} onChange={e => setItems(e.target.value)} rows={8} placeholder={'24 rackets\n40 red balls\nFirst aid kit'} style={{ ...formField, resize: 'vertical' }} /></div>
        <div><label htmlFor="kl-x" style={formLabel}>Notes</label><input id="kl-x" value={notes} onChange={e => setNotes(e.target.value)} style={formField} /></div>
        {err && <div role="alert" style={{ fontSize: 12, color: '#9B1C1C' }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
          {list ? <button type="button" onClick={remove} style={{ ...buttonSecondary, color: TP_RED }}><Trash2 size={13} /> Remove</button> : <span />}
          <span style={{ display: 'flex', gap: 8 }}><button type="button" onClick={onClose} style={buttonSecondary}>Cancel</button><button type="submit" disabled={busy} style={buttonPrimary}>{busy ? 'Saving…' : 'Save'}</button></span>
        </div>
      </form>
    </Modal>
  )
}

export function KitItemForm({ item, venues, categories, onClose, onSaved }: { item: KitItem | null; venues: { id: string; name: string }[]; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({
    name: item?.name ?? '', category: item?.category ?? '', quantity: String(item?.quantity ?? 0), min_quantity: item?.min_quantity == null ? '' : String(item.min_quantity),
    location: item?.location ?? '', venue_id: item?.venue_id ?? '', status: item?.status ?? 'in-stock', notes: item?.notes ?? '',
  })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV(x => ({ ...x, [k]: e.target.value }))
  async function save() {
    const quantity = intOr(v.quantity, 0), min = intOr(v.min_quantity, null)
    if (!v.name.trim()) { setErr('Name the item.'); return }
    if (Number.isNaN(quantity) || Number.isNaN(min)) { setErr('Quantities are whole numbers, 0 or more.'); return }
    setBusy(true); setErr(null)
    const db = sb(); const hq = await currentHq(db)
    const row = { name: v.name.trim().slice(0, 160), category: v.category.trim().slice(0, 80) || 'Other', quantity, min_quantity: min, location: v.location.trim().slice(0, 160) || null,
      venue_id: v.venue_id || null, status: v.status as KitStatus, notes: v.notes.trim().slice(0, 2000) || null, updated_at: new Date().toISOString() }
    const r = item ? await db.from('tp_kit_items').update(row).eq('id', item.id).eq('hq_id', hq).select('id').single() : await db.from('tp_kit_items').insert({ ...row, hq_id: hq }).select('id').single()
    setBusy(false)
    if (r.error || !r.data) { setErr('It couldn’t be saved. Please try again.'); return }
    await logChange(db, hq, 'equipment', { action: item ? 'edit' : 'add', record: 'kit item', id: r.data.id })
    onSaved(); onClose()
  }
  async function remove() {
    if (!item) return
    const db = sb(); const hq = await currentHq(db)
    const r = await db.from('tp_kit_items').delete().eq('id', item.id).eq('hq_id', hq)
    if (r.error) { setErr('It couldn’t be removed.'); return }
    await logChange(db, hq, 'equipment', { action: 'remove', record: 'kit item', id: item.id })
    onSaved(); onClose()
  }
  return (
    <Modal title={item ? 'Edit item' : 'Add an item'} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); save() }} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, color: TP_DARK }}>
        <div style={{ gridColumn: '1 / -1' }}><label htmlFor="ki-n" style={formLabel}>Item</label><input id="ki-n" value={v.name} onChange={set('name')} placeholder="e.g. Rackets 23 inch" style={formField} /></div>
        <div><label htmlFor="ki-c" style={formLabel}>Category</label><input id="ki-c" list="ki-cats" value={v.category} onChange={set('category')} placeholder="e.g. Rackets and balls" style={formField} /><datalist id="ki-cats">{categories.map(c => <option key={c} value={c} />)}</datalist></div>
        <div><label htmlFor="ki-s" style={formLabel}>Status</label><select id="ki-s" value={v.status} onChange={set('status')} style={formField}>{KIT_STATUS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}</select></div>
        <div><label htmlFor="ki-q" style={formLabel}>How many</label><input id="ki-q" type="number" min={0} value={v.quantity} onChange={set('quantity')} style={formField} /></div>
        <div><label htmlFor="ki-m" style={formLabel}>Order more below</label><input id="ki-m" type="number" min={0} value={v.min_quantity} onChange={set('min_quantity')} placeholder="optional" style={formField} /></div>
        <div><label htmlFor="ki-v" style={formLabel}>Venue</label><select id="ki-v" value={v.venue_id} onChange={set('venue_id')} style={formField}><option value="">Not at a venue</option>{venues.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div><label htmlFor="ki-l" style={formLabel}>Where it’s kept</label><input id="ki-l" value={v.location} onChange={set('location')} placeholder="e.g. HQ store" style={formField} /></div>
        <div style={{ gridColumn: '1 / -1' }}><label htmlFor="ki-x" style={formLabel}>Notes</label><input id="ki-x" value={v.notes} onChange={set('notes')} style={formField} /></div>
        {err && <div role="alert" style={{ gridColumn: '1 / -1', fontSize: 12, color: '#9B1C1C' }}>{err}</div>}
        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, justifyContent: 'space-between' }}>
          {item ? <button type="button" onClick={remove} style={{ ...buttonSecondary, color: TP_RED }}><Trash2 size={13} /> Remove</button> : <span />}
          <span style={{ display: 'flex', gap: 8 }}><button type="button" onClick={onClose} style={buttonSecondary}>Cancel</button><button type="submit" disabled={busy} style={buttonPrimary}>{busy ? 'Saving…' : 'Save'}</button></span>
        </div>
      </form>
    </Modal>
  )
}

export const smallEdit: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 4, background: '#fff', border: '1px solid #E7E2DC', borderRadius: 7, padding: '3px 7px', fontSize: 11, fontWeight: 800, color: TP_DARK, cursor: 'pointer', fontFamily: 'inherit' }
export { Pencil, Plus }
