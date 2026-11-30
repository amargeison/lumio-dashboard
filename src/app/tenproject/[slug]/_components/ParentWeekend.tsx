'use client'

// Parent app (live) → "Your weekend session": the family's weekend venue, its next
// date, the family QR to show at check-in (when QR check-in is on), and "We're coming" / "Not this week" for
// that date (impact_parent_weekend / impact_parent_set_intent, migration 237). The
// answer feeds the volunteer view's expected numbers. Shows nothing for a family with
// no weekend venue.

import React, { useCallback, useEffect, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { MapPin } from 'lucide-react'
import { TP_DARK, TP_RED } from '@/data/tenproject/demo-data'
import QrCode from './QrCode'
import { moduleOn } from '@/lib/impact/org'
import { useImpact } from './ImpactDataContext'
import { cleanVenueRow, formatDayTime, hereOpen, nextSessionDates, onDay, sessionWindow, ukMinutes } from '@/lib/impact/session-time'

const sb = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' })
const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

type Weekend = { family_id: string; checkin_code: string; waitlisted: boolean; venue: { id: string; name: string; address: string | null; postcode: string | null; session_day: string | null; session_time: string | null } | null; intents: { session_date: string; coming: boolean }[] }

export interface FamilyWeekend {
  w: Weekend
  /** The venue's status (running / coming_soon / paused) and session length. */
  status: string; minutes: number | null
  /** Upcoming session dates (today included while it hasn't ended), "no session" dates skipped. None unless running. */
  upcoming: string[]
  /** Today is a session day and "We're here" is open (30 minutes before until the end). */
  hereOpen: boolean
  /** Already said "We're here" today: when, and for which children. */
  tapped: { at: string; child_ids: string[] } | null
  reload: () => Promise<void>
}

/** The family's weekend venue, its next dates and "We're here" (245: parents read their own venue and its dates). */
export function useFamilyWeekend(enabled = true): FamilyWeekend | null {
  const [st, setSt] = useState<Omit<FamilyWeekend, 'reload'> | null>(null)
  const load = useCallback(async () => {
    const db = sb()
    const { data } = await db.rpc('impact_parent_weekend')
    const w = ((data as Weekend[] | null) ?? []).find(x => x.venue || x.waitlisted) ?? null
    if (!w) { setSt(null); return }
    if (!w.venue || w.waitlisted) { setSt({ w, status: 'running', minutes: null, upcoming: [], hereOpen: false, tapped: null }); return }
    const today = todayIso()
    // The venue's status, length and "no session" dates (246: no HQ notes), and today's tap.
    const [{ data: vs }, { data: t }] = await Promise.all([
      db.rpc('impact_weekend_venues'),
      db.from('tp_weekend_arrivals').select('at, child_ids').eq('venue_id', w.venue.id).eq('session_date', today).maybeSingle(),
    ])
    const v = ((vs ?? []) as { id: string; as: string; status: string; session_minutes: number | null; no_session: string[] }[]).find(x => x.id === w.venue!.id && x.as === 'parent')
    const status = v?.status ?? 'running', minutes = v?.session_minutes ?? null
    const venue = cleanVenueRow(w.venue)
    const skip = new Set(v?.no_session ?? [])
    const running = status === 'running'
    const todayOn = running && onDay(venue.session_day, today) && !skip.has(today)
    const win = sessionWindow(venue.session_time, minutes)
    const endedToday = todayOn && !!win && ukMinutes() > win.end
    const upcoming = running ? nextSessionDates(venue.session_day, today, 6, skip).filter(d => !(d === today && endedToday)) : []
    setSt({ w, status, minutes, upcoming, hereOpen: todayOn && hereOpen(venue.session_time, minutes), tapped: t ? { at: t.at as string, child_ids: (t.child_ids as string[]) ?? [] } : null })
  }, [])
  useEffect(() => { if (enabled) load() }, [load, enabled])
  return st && { ...st, reload: load }
}

export default function ParentWeekend() {
  // Settings → Modules → QR check-in. Off: no family QR card.
  const { org, parent } = useImpact()
  const qrOn = moduleOn(org?.settings, 'qr_checkin')
  const fw = useFamilyWeekend()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!fw) return null
  const { w } = fw
  const load = fw.reload

  if (w.waitlisted || !w.venue) return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
      <div style={{ fontSize: 11, fontWeight: 800, color: TP_RED, letterSpacing: 0.6 }}>YOUR WEEKEND SESSION</div>
      <div style={{ fontSize: 13, color: TP_DARK, marginTop: 6 }}>You’re on the waiting list{w.venue ? ` for ${w.venue.name}` : ''}. We’ll message you as soon as there’s a place.</div>
    </div>
  )
  const v = cleanVenueRow(w.venue)
  const next = fw.upcoming[0] ?? null
  const answer = next ? w.intents.find(i => i.session_date === next) : undefined
  async function say(coming: boolean) {
    if (!next) return
    setBusy(true); setError(null)
    const { error: e } = await sb().rpc('impact_parent_set_intent', { p_family: w!.family_id, p_date: next, p_coming: coming })
    if (e) setError(e.message); else await load()
    setBusy(false)
  }
  const btn = (on: boolean, primary: boolean): React.CSSProperties => ({ flex: 1, background: on ? (primary ? '#187A3C' : TP_DARK) : '#fff', color: on ? '#fff' : TP_DARK, border: '1px solid #E7E2DC', borderRadius: 10, padding: '11px 10px', fontSize: 13, fontWeight: 800, cursor: busy ? 'default' : 'pointer' })
  const where = [v.address, v.postcode].filter(Boolean).join(', ')
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
      <div style={{ fontSize: 11, fontWeight: 800, color: TP_RED, letterSpacing: 0.6 }}>YOUR WEEKEND SESSION</div>
      <div style={{ fontSize: 16, fontWeight: 900, color: TP_DARK, marginTop: 4 }}>{v.name}</div>
      <div style={{ fontSize: 12.5, color: '#6B6560', marginTop: 2 }}>{fw.status === 'running' ? `${formatDayTime(v.session_day, v.session_time)}${next ? ` · next: ${longDate(next)}` : ''}` : fw.status === 'paused' ? 'Paused for now: we’ll let you know when sessions start again.' : 'Coming soon: we’ll let you know the first date.'}</div>
      {fw.hereOpen && parent && <WereHere venueId={v.id} kids={parent.home.children.map(c => ({ id: c.id, name: c.name }))} tapped={fw.tapped} onDone={load} />}
      {where && <div style={{ fontSize: 11.5, color: '#5B554F', marginTop: 6 }}><MapPin size={12} style={{ display: 'inline-block', verticalAlign: '-2px', marginRight: 4, color: TP_RED }} />{where}</div>}
      {next && !fw.hereOpen && (
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button disabled={busy} onClick={() => say(true)} style={btn(answer?.coming === true, true)}>{answer?.coming === true ? '✓ We’re coming' : 'We’re coming'}</button>
          <button disabled={busy} onClick={() => say(false)} style={btn(answer?.coming === false, false)}>{answer?.coming === false ? '✓ Not this week' : 'Not this week'}</button>
        </div>
      )}
      {error && <div role="alert" style={{ fontSize: 12, color: TP_RED, fontWeight: 700, marginTop: 6 }}>{error}</div>}
      {qrOn && <div style={{ textAlign: 'center', marginTop: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: TP_DARK, letterSpacing: 0.6, marginBottom: 6 }}>YOUR FAMILY QR — SHOW IT WHEN YOU ARRIVE</div>
        <div style={{ display: 'inline-block' }}><QrCode value={w.checkin_code} size={150} label="Your family check-in code" /></div>
        <div style={{ fontSize: 11, color: '#8A847E', letterSpacing: 1, marginTop: 4 }}>{w.checkin_code.replace(/(.{4})(?=.)/g, '$1 ')}</div>
      </div>}
    </div>
  )
}

/** "We're here": the parent ticks which children are at today's session. It marks nobody present: the coach confirms. */
function WereHere({ venueId, kids, tapped, onDone }: { venueId: string; kids: { id: string; name: string }[]; tapped: { at: string; child_ids: string[] } | null; onDone: () => Promise<void> }) {
  const [pick, setPick] = useState<Set<string>>(new Set(kids.length === 1 ? [kids[0].id] : []))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (tapped) {
    const names = kids.filter(k => tapped.child_ids.includes(k.id)).map(k => k.name.split(' ')[0]).join(', ')
    const at = new Date(tapped.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
    return <div role="status" style={{ marginTop: 10, background: '#E9F6EE', borderRadius: 10, padding: '10px 12px', fontSize: 12.5, color: '#14532D' }}>You told the coach you’re here at {at}{names ? ` (${names})` : ''}. They’ll tick you in.</div>
  }
  async function send() {
    setBusy(true); setErr(null)
    const { error } = await sb().rpc('impact_weekend_here', { p_venue: venueId, p_children: [...pick] })
    setBusy(false)
    if (error) { setErr(error.message.replace(/^.*?: /, '')); return }
    await onDone()
  }
  return (
    <div style={{ marginTop: 10, background: '#FFF7E6', border: '1px solid #F2D9A6', borderRadius: 10, padding: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 900, color: TP_DARK }}>At the session now?</div>
      <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
        {kids.map(k => (
          <label key={k.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: TP_DARK, cursor: 'pointer' }}>
            <input type="checkbox" checked={pick.has(k.id)} onChange={e => setPick(p => { const n = new Set(p); if (e.target.checked) n.add(k.id); else n.delete(k.id); return n })} />
            {k.name.split(' ')[0]} is here
          </label>
        ))}
      </div>
      {err && <div role="alert" style={{ fontSize: 12, color: TP_RED, fontWeight: 700, marginTop: 6 }}>{err}</div>}
      <button disabled={busy || !pick.size} onClick={send} style={{ marginTop: 10, width: '100%', background: '#187A3C', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 10px', fontSize: 14, fontWeight: 900, cursor: busy || !pick.size ? 'default' : 'pointer', opacity: busy || !pick.size ? 0.6 : 1 }}>{busy ? 'Sending…' : 'We’re here'}</button>
      <div style={{ fontSize: 11, color: '#7A5200', marginTop: 6 }}>The coach will see this and tick you in.</div>
    </div>
  )
}
