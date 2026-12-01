'use client'

// HQ Equipment & Kit — mapped from the tennis coach Equipment module:
// stat tiles, restock list with tick-to-order, grab-and-go kit checklists,
// and the full inventory by category. Ten Project twist: welcome-pack stock
// (T-shirts, balls, booklets, stickers, certificates) tracked like court kit.

import React, { useState } from 'react'
import { Package, Printer } from 'lucide-react'
import { Card, SectionTitle, Pill, EmptyState } from './ui'
import { TP_RED, TP_DARK } from '@/data/tenproject/demo-data'
import { shell, brandHeader, esc, openDocWindow, foot } from '../_lib/funder-docs'
import { useKit, KitListForm, KitItemForm, kitState, smallEdit, Pencil, Plus, type KitList, type KitItem } from './KitEditor'
import { useImpact, type ImpactPortalContext } from './ImpactDataContext'
import PackStockPanel from './PackStockPanel'
import BookletPdfCard from './BookletPdfCard'

const STATUS_PILL: Record<string, { tone: 'green' | 'amber' | 'red' | 'grey'; label: string }> = {
  'in-stock': { tone: 'green', label: 'IN STOCK' },
  'running-low': { tone: 'amber', label: 'RUNNING LOW' },
  'to-order': { tone: 'red', label: 'TO ORDER' },
  'repair': { tone: 'red', label: 'REPAIR' },
}

function printKitList(ctx: ImpactPortalContext) {
  const { TP_KITS } = ctx.data
  const b = ctx.brand
  const body = `
    ${brandHeader(ctx, 'KIT LIST')}
    <h1>${esc(b.org)} — kit checklists</h1>
    <div class="sub">Grab-and-go lists per session type · print one per kit bag</div>
    ${TP_KITS.map(k => `<h2>${esc(k.name.toUpperCase())}</h2><ul>${k.items.map(i => `<li style="margin-bottom:5px">☐&nbsp; ${esc(i)}</li>`).join('')}</ul>`).join('')}
    <div class="foot">${esc(b.legal)} · ${foot(ctx, '')}</div>
  `
  openDocWindow(shell(ctx, `${b.org} — Kit List`, body))
}

export default function EquipmentTab() {
  const ctx = useImpact()
  const live = ctx.mode === 'live'
  const canEdit = live && !!ctx.org?.canEdit
  // Live: the org's own kit lists and items (245); the demo keeps its own.
  const kit = useKit(live)
  const [form, setForm] = useState<{ list?: KitList | null; item?: KitItem | null } | null>(null)
  const TP_KITS = live ? kit.lists.map(l => ({ id: l.id, name: l.name, items: l.items })) : ctx.data.TP_KITS
  const cats = [...new Set(kit.items.map(i => i.category))]
  const TP_INVENTORY = live
    ? cats.map(c => ({ category: c, items: kit.items.filter(i => i.category === c).map(i => ({ id: i.id, name: i.name, where: [kit.venues.find(v => v.id === i.venue_id)?.name, i.location].filter(Boolean).join(' · ') || '—', qty: `×${i.quantity}`, status: kitState(i) })) }))
    : ctx.data.TP_INVENTORY
  const TP_EQUIP_STATS = live ? [
    { label: 'ITEMS TRACKED', value: String(kit.items.length) },
    { label: 'IN STOCK', value: String(kit.items.filter(i => kitState(i) === 'in-stock').length) },
    { label: 'NEED ATTENTION', value: String(kit.items.filter(i => ['running-low', 'repair'].includes(kitState(i))).length) },
    { label: 'TO ORDER', value: String(kit.items.filter(i => kitState(i) === 'to-order').length) },
  ] : ctx.data.TP_EQUIP_STATS

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {ctx.mode !== 'live' && <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -50, marginBottom: 4, position: 'relative', zIndex: 1 }}>
        <button onClick={() => printKitList(ctx)} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: TP_DARK, color: '#fff', border: 'none', borderRadius: 9, padding: '9px 14px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>
          <Printer size={14} /> Print kit list
        </button>
      </div>}

      <BookletPdfCard printKit />
      <PackStockPanel />

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        {TP_EQUIP_STATS.map(s => (
          <Card key={s.label} style={{ padding: '13px 16px' }}>
            <div style={{ fontSize: 10, fontWeight: 800, color: '#8A847E', letterSpacing: 0.8 }}>{s.label}</div>
            <div style={{ fontSize: 23, fontWeight: 900, color: s.label === 'NEED ATTENTION' ? TP_RED : TP_DARK, marginTop: 3 }}>{s.value}</div>
          </Card>
        ))}
      </div>

      {/* Kits */}
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <SectionTitle sub="Grab-and-go checklists — one per session type">Kit for each session type</SectionTitle>
          {canEdit && <button onClick={() => setForm({ list: null })} style={smallEdit}><Plus size={12} /> Add a kit list</button>}
        </div>
        {kit.error && <div role="alert" style={{ fontSize: 12, color: '#9B1C1C' }}>{kit.error}</div>}
        {TP_KITS.length === 0 && <EmptyState compact icon={Package} title="No kit lists yet" sub="Grab-and-go checklists per session type — in-school, weekend family, welcome pack, festival." />}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
          {TP_KITS.map(k => (
            <div key={k.name} style={{ background: '#F7F5F2', borderRadius: 12, padding: '13px 14px' }}>
              <div style={{ fontSize: 12.5, fontWeight: 900, color: TP_DARK, marginBottom: 8, display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <span><Package size={13} style={{ verticalAlign: '-2px', marginRight: 6, color: TP_RED }} />{k.name}</span>
                {canEdit && 'id' in k && <button onClick={() => setForm({ list: kit.lists.find(l => l.id === (k as { id: string }).id) })} aria-label={`Edit ${k.name}`} style={smallEdit}><Pencil size={10} /> Edit</button>}
              </div>
              <div style={{ display: 'grid', gap: 4 }}>
                {k.items.map(i => <div key={i} style={{ fontSize: 11.5, color: '#5B554F' }}>• {i}</div>)}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Inventory */}
      {canEdit && <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button onClick={() => setForm({ item: null })} style={{ ...smallEdit, padding: '7px 12px', fontSize: 12 }}><Plus size={13} /> Add an inventory item</button></div>}
      {TP_INVENTORY.length === 0 && <Card><SectionTitle>Inventory</SectionTitle><EmptyState compact icon={Package} title="No equipment tracked yet" sub="Rackets, balls, court kit, print stock and first-aid — by venue, with stock levels and repair status." /></Card>}
      {form && 'list' in form && <KitListForm list={form.list ?? null} onClose={() => setForm(null)} onSaved={kit.reload} />}
      {form && 'item' in form && <KitItemForm item={form.item ?? null} venues={kit.venues} categories={cats} onClose={() => setForm(null)} onSaved={kit.reload} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
        {TP_INVENTORY.map(cat => (
          <Card key={cat.category}>
            <SectionTitle>{cat.category}</SectionTitle>
            <div style={{ display: 'grid', gap: 8 }}>
              {cat.items.map(i => (
                <div key={i.name} onClick={canEdit && 'id' in i ? () => setForm({ item: kit.items.find(x => x.id === (i as { id: string }).id) }) : undefined} title={canEdit ? 'Edit' : undefined} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: '#F7F5F2', borderRadius: 9, padding: '9px 11px', cursor: canEdit ? 'pointer' : 'default' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: TP_DARK }}>{i.name}</div>
                    <div style={{ fontSize: 10, color: '#8A847E', marginTop: 2 }}>{i.where}</div>
                  </div>
                  <span style={{ fontSize: 11.5, fontWeight: 900, color: TP_DARK, flexShrink: 0 }}>{i.qty}</span>
                  <Pill tone={STATUS_PILL[i.status].tone}>{STATUS_PILL[i.status].label}</Pill>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
