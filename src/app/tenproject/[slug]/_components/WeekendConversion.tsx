'use client'

// School → weekend, the two measures side by side (readiness.weekendMeasures): signed up for weekends
// first (the headline), attended a weekend session next to it, both out of the school's children, and
// the gap between them so HQ can chase those families. Used on Insights and the Overview.

import { WEEKEND_DEFINITIONS, WEEKEND_LABELS, type WeekendMeasure } from '@/lib/impact/readiness'
import { TP_DARK, TP_RED } from '@/data/tenproject/demo-data'

const Bar = ({ label, m, n, pct, tip, strong }: { label: string; m: number; n: number; pct: number | null; tip: string; strong?: boolean }) => (
  <div title={tip} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'help' }}>
    <div style={{ width: 150, fontSize: 11, fontWeight: strong ? 800 : 600, color: TP_DARK, flexShrink: 0 }}>{label} ({m}/{n})</div>
    <div style={{ flex: 1, background: '#EFEBE6', borderRadius: 999, height: 9 }}>
      <div style={{ width: `${pct ?? 0}%`, height: '100%', background: strong ? TP_RED : '#E8A49B', borderRadius: 999 }} />
    </div>
    <div style={{ width: 34, fontSize: 11, fontWeight: 800, color: '#6B6560', textAlign: 'right' }}>{pct ?? 0}%</div>
  </div>
)

export function WeekendMeasureRows({ m }: { m: WeekendMeasure }) {
  return (
    <div style={{ display: 'grid', gap: 5 }}>
      <Bar label="Signed up" m={m.signedUp} n={m.children} pct={m.signedUpPct} tip={WEEKEND_DEFINITIONS.signedUp} strong />
      <Bar label="Attended" m={m.attended} n={m.children} pct={m.attendedPct} tip={WEEKEND_DEFINITIONS.attended} />
      {(m.gap > 0 || m.noVenue > 0) && (
        <div style={{ fontSize: 10.5, color: '#8A847E' }}>
          {[m.gap > 0 && <span key="g" title={WEEKEND_DEFINITIONS.gap}>{m.gap} signed up, not yet attended</span>, m.noVenue > 0 && <span key="v">{m.noVenue} with no venue yet</span>]
            .filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]))}
        </div>
      )}
    </div>
  )
}

/** The definitions, one line each, under either measure. */
export function WeekendFootnote() {
  return (
    <div style={{ fontSize: 10.5, color: '#8A847E', marginTop: 10, lineHeight: 1.5 }}>
      <div><b>{WEEKEND_LABELS.signedUp}:</b> {WEEKEND_DEFINITIONS.signedUp}</div>
      <div><b>{WEEKEND_LABELS.attended}:</b> {WEEKEND_DEFINITIONS.attended}</div>
    </div>
  )
}
