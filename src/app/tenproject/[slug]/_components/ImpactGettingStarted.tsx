'use client'

// Getting started on the HQ Overview (src/lib/impact/getting-started.ts has the steps).
// A copy of Coach's checklist look, in Impact's own palette: it ticks itself off from the
// org's records, can be hidden, and reopens from Settings → Help.

import React, { useEffect, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { TP_DARK, TP_RED } from '@/data/tenproject/demo-data'
import { useImpact } from './ImpactDataContext'
import { currentHq, impactFetch } from '@/lib/impact/org-scope'
import { gettingStartedSteps, showGettingStarted, type StartFacts, sitePublishedPublicly } from '@/lib/impact/getting-started'
import { moduleOn } from '@/lib/impact/org'

const sb = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)

export default function ImpactGettingStarted({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const ctx = useImpact()
  const settings = ctx.org?.settings ?? {}
  const [extra, setExtra] = useState<Pick<StartFacts, 'team' | 'senderVerified' | 'newsletter' | 'websitePublished'> | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const live = ctx.mode === 'live' && !!ctx.org?.canEdit
  const websiteOn = moduleOn(settings, 'website')

  // Checked again when a test newsletter goes (NewslettersTab), without leaving the page.
  const [recheck, setRecheck] = useState(0)
  useEffect(() => {
    const bump = () => setRecheck(n => n + 1)
    window.addEventListener('impact:newsletter-test', bump); return () => window.removeEventListener('impact:newsletter-test', bump)
  }, [])
  useEffect(() => {
    if (!live) return
    let stop = false
    ;(async () => {
      const db = sb(); const hq = await currentHq(db)
      const [m, i, c, t, site, status] = await Promise.all([
        db.from('impact_members').select('id', { count: 'exact', head: true }).eq('hq_id', hq).in('role', ['coach', 'hq', 'website']).is('revoked_at', null),
        db.from('impact_invites').select('id', { count: 'exact', head: true }).eq('hq_id', hq).in('role', ['coach', 'hq', 'website']).is('revoked_at', null),
        db.from('impact_campaigns').select('id', { count: 'exact', head: true }).eq('hq_id', hq).eq('kind', 'newsletter').in('status', ['sent', 'sending', 'scheduled']),
        // A test of any newsletter, recorded by the campaign route (any HQ login, any tab).
        db.from('impact_settings_log').select('id', { count: 'exact', head: true }).eq('hq_id', hq).eq('section', 'messaging').not('diff->newsletterTest', 'is', null),
        websiteOn ? db.from('impact_sites').select('live_publish_id, noindex, public_url').eq('hq_id', hq) : Promise.resolve({ data: [] as { live_publish_id: string | null; noindex: boolean; public_url: string }[] }),
        impactFetch('/api/impact/settings/status').then(r => r.json()).catch(() => null),
      ])
      if (stop) return
      setExtra({
        team: (m.count ?? 0) + (i.count ?? 0),
        senderVerified: (status as { email?: { state?: string } } | null)?.email?.state === 'connected',
        newsletter: (c.count ?? 0) > 0 || (t.count ?? 0) > 0 || !!settings.onboarding?.newsletterTestAt,
        // Only a publish at the public address counts, not a /site-preview/ one.
        websitePublished: ((site.data ?? []) as { live_publish_id: string | null; noindex: boolean; public_url: string }[]).some(sitePublishedPublicly),
      })
    })()
    return () => { stop = true }
  }, [live, websiteOn, settings.onboarding?.newsletterTestAt, recheck])

  if (!live || !extra) return null
  const steps = gettingStartedSteps({
    settings, venues: ctx.data.VENUES.length, schools: ctx.data.SCHOOLS.length, families: ctx.people?.families.length ?? 0, ...extra,
  })
  if (!showGettingStarted(settings, steps)) return null
  const done = steps.filter(s => s.done).length
  const next = steps.find(s => !s.done)
  const hide = () => ctx.org?.save({ ...settings, onboarding: { ...(settings.onboarding ?? {}), dismissed: true } })

  return (
    <div style={{ background: '#fff', border: '1px solid #E7E2DC', borderLeft: `3px solid ${TP_RED}`, borderRadius: 14, padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 14, fontWeight: 900, color: TP_DARK }}>Getting started</span>
        <span style={{ fontSize: 11.5, color: '#8A847E' }}>{done} of {steps.length} done</span>
        <button onClick={hide} title="Hide this: it comes back from Settings → Help" style={{ marginLeft: 'auto', border: 0, background: 'transparent', color: '#8A847E', fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit' }}>Hide</button>
      </div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} style={{ height: 5, borderRadius: 3, background: '#F0EBE5', overflow: 'hidden', margin: '10px 0 12px' }}>
        <div style={{ width: `${Math.round((done / steps.length) * 100)}%`, height: '100%', background: TP_RED, transition: 'width .4s ease' }} />
      </div>
      {next && <div style={{ fontSize: 12, color: '#5B554F', lineHeight: 1.55, marginBottom: 12 }}><strong style={{ color: TP_DARK }}>Next:</strong> {next.why}</div>}
      <div style={{ display: 'grid', gap: 6 }}>
        {steps.map(s => (
          <div key={s.id} style={{ background: s.done ? 'transparent' : '#F7F5F2', border: `1px solid ${s.done ? 'transparent' : '#E7E2DC'}`, borderRadius: 9, padding: s.done ? '4px 6px' : '9px 11px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span aria-hidden style={{ width: 17, height: 17, borderRadius: 5, flexShrink: 0, display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 800, background: s.done ? '#187A3C' : 'transparent', border: `1px solid ${s.done ? '#187A3C' : '#D9D3CC'}`, color: '#fff' }}>{s.done ? '✓' : ''}</span>
              <button onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id} style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 0, background: 'transparent', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: s.done ? 500 : 800, color: s.done ? '#8A847E' : TP_DARK, textDecoration: s.done ? 'line-through' : 'none' }}>
                <span className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{s.done ? 'Done: ' : 'Not done yet: '}</span>{s.label}
              </button>
              {!s.done && <button onClick={() => onNavigate(s.nav)} style={{ border: 0, borderRadius: 8, padding: '5px 11px', background: TP_RED, color: '#fff', fontSize: 11.5, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>{s.cta}</button>}
            </div>
            {open === s.id && !s.done && <div style={{ fontSize: 11.5, color: '#6B6560', lineHeight: 1.55, margin: '7px 0 0 27px' }}>{s.why}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}
