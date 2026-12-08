'use client'

import React, { useEffect } from 'react'
import { X } from 'lucide-react'
import { TP_RED, TP_DARK } from '@/data/tenproject/demo-data'

export function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #E7E2DC', borderRadius: 14, padding: 18, ...style }}>
      {children}
    </div>
  )
}

export function SectionTitle({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 15, fontWeight: 800, color: TP_DARK, letterSpacing: 0.2 }}>{children}</div>
      {sub && <div style={{ fontSize: 12, color: '#6B6560', marginTop: 2 }}>{sub}</div>}
    </div>
  )
}

export function Stat({ label, value, accent, sub }: { label: string; value: string | number; accent?: boolean; sub?: string }) {
  return (
    <Card style={{ padding: '14px 16px', flex: 1, minWidth: 130 }}>
      <div style={{ fontSize: 24, fontWeight: 900, color: accent ? TP_RED : TP_DARK }}>{value}</div>
      <div style={{ fontSize: 11.5, color: '#6B6560', marginTop: 2, fontWeight: 600 }}>{label}</div>
      {sub && <div style={{ fontSize: 10.5, color: '#8A847E', marginTop: 2, fontWeight: 600 }}>{sub}</div>}
    </Card>
  )
}

export const formField: React.CSSProperties = { width: '100%', minWidth: 0, boxSizing: 'border-box', background: '#fff', color: TP_DARK, border: '1px solid #E7E2DC', borderRadius: 8, padding: '8px 9px', fontSize: 12.5, fontFamily: 'inherit', outline: 'none' }
export const formLabel: React.CSSProperties = { display: 'block', fontSize: 10, fontWeight: 800, letterSpacing: 0.4, textTransform: 'uppercase', color: '#8A847E', marginBottom: 4 }
export const buttonPrimary: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: TP_RED, color: '#fff', borderRadius: 9, padding: '9px 14px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }
export const buttonSecondary: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid #E7E2DC', background: '#fff', color: TP_DARK, borderRadius: 9, padding: '9px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none' }

/**
 * A dialog that always fits the window (laptop ~768px high, or a phone): the title stays at the top,
 * the body scrolls, and a ModalFooter inside it (Cancel / Save) stays pinned to the bottom, so a
 * long form's Save is never off-screen.
 */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'max(12px, 3vh) 12px' }}>
      <div role="dialog" aria-label={title} style={{ width: '100%', maxWidth: wide ? 720 : 560, maxHeight: '100%', display: 'flex', flexDirection: 'column', background: '#fff', border: '1px solid #E7E2DC', borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 18px 12px', flexShrink: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 900, color: TP_DARK, flex: 1, minWidth: 0 }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'transparent', border: '1px solid #E7E2DC', borderRadius: 8, color: '#6B6560', width: 32, height: 32, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><X size={15} /></button>
        </div>
        <div data-modal-body style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: '0 18px' }}>
          <div style={{ paddingBottom: 18 }}>{children}</div>
        </div>
      </div>
    </div>
  )
}

/** A dialog's Cancel / Save bar: pinned to the bottom of the dialog while the body above it scrolls. Put it last, inside the form. */
export function ModalFooter({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div data-modal-footer style={{ position: 'sticky', bottom: 0, zIndex: 1, display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', background: '#fff', borderTop: '1px solid #EEE9E3', margin: '14px -18px 0', padding: '12px 18px', ...style }}>
      {children}
    </div>
  )
}

export function Pill({ children, tone = 'grey' }: { children: React.ReactNode; tone?: 'red' | 'green' | 'amber' | 'grey' | 'dark' }) {
  const tones: Record<string, { bg: string; fg: string }> = {
    red: { bg: '#FDE8E8', fg: TP_RED },
    green: { bg: '#E5F5EA', fg: '#187A3C' },
    amber: { bg: '#FCF1DC', fg: '#9A6A0B' },
    grey: { bg: '#EFEBE6', fg: '#5B554F' },
    dark: { bg: TP_DARK, fg: '#fff' },
  }
  const t = tones[tone]
  return (
    <span style={{ background: t.bg, color: t.fg, borderRadius: 999, padding: '3px 10px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

export function Thermometer({ raised, target, height = 22 }: { raised: number; target: number; height?: number }) {
  const pct = target > 0 ? Math.min(100, Math.round((raised / target) * 100)) : 0
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, color: TP_DARK, marginBottom: 6 }}>
        <span>£{raised.toLocaleString()} raised</span>
        <span style={{ color: '#6B6560' }}>target £{target.toLocaleString()}</span>
      </div>
      <div style={{ background: '#EFEBE6', borderRadius: 999, height, overflow: 'hidden', position: 'relative' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: `linear-gradient(90deg, ${TP_RED}, #F0524F)`, borderRadius: 999, transition: 'width .6s ease' }} />
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800, color: pct > 55 ? '#fff' : TP_DARK }}>
          {pct}%
        </div>
      </div>
    </div>
  )
}

export function DemoBadge() {
  return (
    <span style={{ background: '#FDE8E8', color: TP_RED, border: `1px solid ${TP_RED}33`, borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 800, letterSpacing: 0.6 }}>
      DEMO DATA
    </span>
  )
}

// Empty state for live portals with nothing connected yet — the paper-theme
// counterpart of the tennis portal's EmptyState (src/app/tennis/[slug]/page.tsx).
// Rendered in place of a card's content, so the layout matches the demo.
export function EmptyState({ title, sub, icon: Icon, compact }: {
  title: string
  sub?: string
  icon?: React.ComponentType<{ size?: number | string; style?: React.CSSProperties }>
  compact?: boolean
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: compact ? '16px 14px' : '28px 18px', border: '1.5px dashed #D9D3CC', borderRadius: 12, background: '#FAFAF8' }}>
      {Icon && <Icon size={compact ? 18 : 24} style={{ color: '#B0A9A2', marginBottom: 8 }} />}
      <div style={{ fontSize: compact ? 12.5 : 13.5, fontWeight: 800, color: '#6B6560' }}>{title}</div>
      {sub && <div style={{ fontSize: 11.5, color: '#8A847E', marginTop: 4, maxWidth: 440, lineHeight: 1.5 }}>{sub}</div>}
    </div>
  )
}
