'use client'

// The weekly newsletter's parts in the builder (Communications → Newsletters → "Weekly
// newsletter (full)"):
//   WeeklyEditor   hero photo and headline, intro, highlights (1 large + 3 small), review of
//                  the week, partner spotlight, closing. The sessions are not typed: they
//                  come from the venues below.
//   ThisWeekend    each venue's status, and "No session this week" for this week's date
//   Partners       name, link, short description, logo
//   Reviews        real reviews only: quote, first name, venue, date, permission tick
//   PhotoPicker    the org's photo library: upload (alt text and the photo-consent tick
//                  both required; stored as WebP with all metadata removed), choose, edit
//                  alt text, and "Withdraw photo" (HQ)
// Rules for the email itself are in src/lib/impact/weekly.ts.

import React, { useCallback, useEffect, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { ImagePlus, Trash2, X, Plus, ShieldAlert, Check, CalendarX } from 'lucide-react'
import { Card, Modal, Pill, formField, formLabel, buttonPrimary, buttonSecondary } from './ui'
import { TP_RED, TP_DARK } from '@/data/tenproject/demo-data'
import { currentHq, impactFetch } from '@/lib/impact/org-scope'
import { WEEKLY_LIMITS, nextDate, longDate, namesPartner, noteShownPartners, type WeeklyContent, type WeeklyData, type WeeklyPhoto } from '@/lib/impact/weekly'
import { cleanVenueRow } from '@/lib/impact/session-time'
import DriveButton from './DriveButton'

const sb = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
const small: React.CSSProperties = { ...buttonSecondary, padding: '5px 9px', fontSize: 11 }
const hint: React.CSSProperties = { fontSize: 11, color: '#8A847E', marginTop: 4 }

// ─── Photo library ──────────────────────────────────────────────────────────
interface LibImage { id: string; alt: string; width: number; height: number; bytes: number; uploaded_at: string; withdrawn_at: string | null; archived_at: string | null; preview: string | null }

export function PhotoPicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const [images, setImages] = useState<LibImage[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [fileKey, setFileKey] = useState(0)   // clears the computer-file box when a Drive photo is picked
  const [alt, setAlt] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [withdrawing, setWithdrawing] = useState<LibImage | null>(null)
  const load = useCallback(async () => {
    const r = await impactFetch('/api/impact/media')
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setErr(j.error ?? 'The library couldn’t be loaded.'); setImages([]); return }
    setImages(j.images as LibImage[])
  }, [])
  useEffect(() => { load() }, [load])

  async function upload() {
    if (!file) return setErr('Choose a photo first.')
    if (!alt.trim()) return setErr('Describe the photo for people who can’t see it (alt text).')
    if (!consent) return setErr('Tick to confirm everyone identifiable in this photo has given photo consent.')
    setBusy(true); setErr(null)
    const body = new FormData(); body.append('file', file); body.append('alt', alt.trim()); body.append('consent', 'yes')
    const r = await impactFetch('/api/impact/media', { method: 'POST', body })
    const j = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return setErr(j.error ?? 'The photo couldn’t be uploaded.')
    setFile(null); setAlt(''); setConsent(false)
    await load()
    onPick(j.image.id)
  }
  async function saveAlt(m: LibImage, value: string) {
    const v = value.replace(/\s+/g, ' ').trim().slice(0, 250)
    if (!v || v === m.alt) return
    const db = sb(); const hq = await currentHq(db)
    const { error } = await db.from('impact_media').update({ alt: v }).eq('id', m.id).eq('hq_id', hq)
    if (error) setErr('The alt text couldn’t be saved.'); else setImages(xs => xs?.map(x => (x.id === m.id ? { ...x, alt: v } : x)) ?? null)
  }
  async function withdraw(m: LibImage) {
    setBusy(true); setErr(null)
    const r = await impactFetch(`/api/impact/media/${m.id}/withdraw`, { method: 'POST' })
    const j = await r.json().catch(() => ({}))
    setBusy(false); setWithdrawing(null)
    if (!r.ok) return setErr(j.error ?? 'The photo couldn’t be withdrawn.')
    await load()
  }

  const live = (images ?? []).filter(m => !m.withdrawn_at && !m.archived_at)
  return (
    <Modal title="Photos" onClose={onClose} wide>
      <div style={{ display: 'grid', gap: 12 }}>
        <Card style={{ padding: 12, background: '#F7F5F2' }}>
          <div style={{ fontSize: 12.5, fontWeight: 900, color: TP_DARK, marginBottom: 6 }}><ImagePlus size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />Add a photo</div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <input key={fileKey} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files?.[0] ?? null)} style={{ fontSize: 12.5, color: TP_DARK }} />
            <DriveButton target="newsletter-photo" onFile={f => { setFileKey(k => k + 1); setFile(f) }} />
          </div>
          <label style={{ display: 'block', marginTop: 8 }}><span style={formLabel}>Describe the photo (alt text, required)</span>
            <input value={alt} maxLength={250} onChange={e => setAlt(e.target.value)} placeholder="e.g. Parents and children playing a rally game on court" style={formField} /></label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 8, fontSize: 12, color: TP_DARK, cursor: 'pointer' }}>
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
            <span><b>Everyone identifiable in this photo has given photo consent.</b> This is recorded with your name.</span>
          </label>
          <div style={hint}>JPEG, PNG or WebP up to 10 MB. It’s stored at most 2,000 px wide as WebP, with all hidden data (location, camera, date) removed.</div>
          <button onClick={upload} disabled={busy} style={{ ...buttonPrimary, marginTop: 8, opacity: busy ? 0.6 : 1 }}>{busy ? 'Uploading…' : 'Upload and use'}</button>
        </Card>
        {err && <div role="alert" style={{ fontSize: 12, color: TP_RED, fontWeight: 700 }}>{err}</div>}
        {!images && <div style={{ fontSize: 12, color: '#6B6560' }}>Loading…</div>}
        {images && !live.length && <div style={{ fontSize: 12, color: '#6B6560' }}>No photos yet.</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
          {live.map(m => (
            <div key={m.id} style={{ background: '#fff', border: '1px solid #E7E2DC', borderRadius: 10, overflow: 'hidden' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {m.preview && <img src={m.preview} alt={m.alt} style={{ width: '100%', height: 100, objectFit: 'cover', display: 'block' }} />}
              <div style={{ padding: 7, display: 'grid', gap: 5 }}>
                <textarea defaultValue={m.alt} rows={2} maxLength={250} aria-label="Alt text" onBlur={e => saveAlt(m, e.target.value)} style={{ ...formField, fontSize: 11, padding: 5, resize: 'vertical' }} />
                <div style={{ display: 'flex', gap: 5 }}>
                  <button onClick={() => onPick(m.id)} style={{ ...small, flex: 1, justifyContent: 'center' }}><Check size={11} /> Use</button>
                  <button onClick={() => setWithdrawing(m)} title="Photo consent withdrawn" aria-label="Withdraw photo" style={{ ...small, color: TP_RED }}><ShieldAlert size={11} /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
        {withdrawing && <div style={{ background: '#FDF3F3', borderRadius: 10, padding: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: TP_DARK }}>Withdraw this photo?</div>
          <div style={{ fontSize: 12, color: '#5B554F', margin: '4px 0 8px' }}>For when someone in it withdraws photo consent. It’s deleted from the library and from every email copy, and every newsletter, page and partner using it shows “photo removed” instead. It’s logged, and it can’t be undone.</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={() => withdraw(withdrawing)} disabled={busy} style={buttonPrimary}>{busy ? 'Withdrawing…' : 'Yes, withdraw it'}</button>
            <button onClick={() => setWithdrawing(null)} style={buttonSecondary}>Cancel</button>
          </div>
        </div>}
      </div>
    </Modal>
  )
}

function PhotoSlot({ label, photo, data, onChange, height = 90 }: { label: string; photo: WeeklyPhoto | null; data: WeeklyData | null; onChange: (p: WeeklyPhoto | null) => void; height?: number }) {
  const [open, setOpen] = useState(false)
  const img = photo?.media ? data?.images[photo.media] : null
  return (
    <div>
      <span style={formLabel}>{label}</span>
      <div style={{ position: 'relative', height, borderRadius: 9, border: '1px dashed #D9D2CA', background: '#F7F5F2', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {img ? <img src={img.url} alt={img.alt} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : <button onClick={() => setOpen(true)} style={{ ...small, background: 'transparent', border: 'none' }}><ImagePlus size={13} /> {photo?.photoRemoved ? 'Photo removed: choose another' : 'Choose a photo'}</button>}
        {img && <div style={{ position: 'absolute', top: 5, right: 5, display: 'flex', gap: 4 }}>
          <button onClick={() => setOpen(true)} style={{ ...small, padding: '3px 7px' }}>Change</button>
          <button onClick={() => onChange(null)} aria-label="Remove" style={{ ...small, padding: '3px 6px' }}><X size={11} /></button>
        </div>}
      </div>
      {img && <div style={{ ...hint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Alt: {img.alt}</div>}
      {open && <PhotoPicker onClose={() => setOpen(false)} onPick={id => { onChange({ media: id }); setOpen(false) }} />}
    </div>
  )
}

// ─── The editor ─────────────────────────────────────────────────────────────
export function WeeklyEditor({ content, onChange, data }: { content: WeeklyContent; onChange: (c: WeeklyContent) => void; data: WeeklyData | null }) {
  const set = (patch: Partial<WeeklyContent>) => onChange({ ...content, ...patch })
  const hl: (WeeklyPhoto | null)[] = [0, 1, 2, 3].map(i => content.highlights[i] ?? null)
  const setHl = (i: number, p: WeeklyPhoto | null) => { const n = [...hl]; n[i] = p; set({ highlights: n.filter((x): x is WeeklyPhoto => !!x) }) }
  const sessions = data ? data.venues.filter(v => v.status !== 'paused').length : null
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Card style={{ padding: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 900, color: '#8A847E', marginBottom: 8 }}>1 · TOP</div>
        <PhotoSlot label="Hero photo" photo={content.hero} data={data} onChange={p => set({ hero: p })} height={130} />
        <label style={{ display: 'block', marginTop: 10 }}><span style={formLabel}>Headline (real text, shown under the photo)</span>
          <input value={content.heroHeadline} maxLength={WEEKLY_LIMITS.heroHeadline} onChange={e => set({ heroHeadline: e.target.value })} placeholder="Your community. Your court." style={{ ...formField, fontWeight: 800 }} /></label>
        <label style={{ display: 'block', marginTop: 10 }}><span style={formLabel}>Intro</span>
          <textarea value={content.intro} maxLength={WEEKLY_LIMITS.intro} rows={6} onChange={e => set({ intro: e.target.value })} placeholder="A blank line starts a new paragraph." style={{ ...formField, resize: 'vertical' }} /></label>
        <div style={hint}>Followed by the REGISTER NOW button (Settings → Messaging → Weekly newsletter).</div>
      </Card>

      <Card style={{ padding: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 900, color: '#8A847E', marginBottom: 8 }}>2 · HIGHLIGHTS</div>
        <PhotoSlot label="Large photo" photo={hl[0]} data={data} onChange={p => setHl(0, p)} height={120} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 8 }}>
          {[1, 2, 3].map(i => <PhotoSlot key={i} label={`Small ${i}`} photo={hl[i]} data={data} onChange={p => setHl(i, p)} height={70} />)}
        </div>
      </Card>

      <Card style={{ padding: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 900, color: '#8A847E', marginBottom: 4 }}>3 · THIS WEEKEND’S SESSIONS</div>
        <div style={{ fontSize: 12, color: '#5B554F' }}>Nothing to type: {sessions === null ? 'loading your venues…' : `${sessions} venues, worked out from your venues, with this week’s dates.`} Change a venue’s status or mark “No session this week” below.</div>
      </Card>

      <Card style={{ padding: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 900, color: '#8A847E', marginBottom: 8 }}>4 · REVIEW OF THE WEEK</div>
        <select value={content.reviewId ?? ''} onChange={e => set({ reviewId: e.target.value || null })} style={formField}>
          <option value="">No review this week</option>
          {(data?.reviews ?? []).map(r => <option key={r.id} value={r.id}>{r.firstName}{r.venue ? ` (${r.venue})` : ''}: “{r.quote.slice(0, 70)}{r.quote.length > 70 ? '…' : ''}”</option>)}
        </select>
        <div style={hint}>Shown word for word. Add reviews (with the person’s permission) in Reviews below.</div>
      </Card>

      <Card style={{ padding: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 900, color: '#8A847E', marginBottom: 8 }}>5 · PARTNER SPOTLIGHT</div>
        <select value={content.partnerId ?? ''} onChange={e => set({ partnerId: e.target.value || null })} style={formField}>
          <option value="">No spotlight this week</option>
          {(data?.partners ?? []).map(p => { const shown = !!data && noteShownPartners(data).has(p.id); return <option key={p.id} value={p.id} disabled={shown}>{p.name}{shown ? ' (already shown as the * note)' : ''}</option> })}
        </select>
        {content.partnerId && <label style={{ display: 'block', marginTop: 8 }}><span style={formLabel}>Spotlight headline</span>
          <input value={content.spotlightHeadline} maxLength={WEEKLY_LIMITS.spotlightHeadline} onChange={e => set({ spotlightHeadline: e.target.value })} style={formField} /></label>}
        {(() => { const p = data?.partners.find(x => x.id === content.partnerId); return p && content.spotlightHeadline && !namesPartner(content.spotlightHeadline, p.name) ? <div style={{ ...hint, color: TP_RED, fontWeight: 700 }}>The headline doesn’t name {p.name}, so the email will use “Partner spotlight: {p.name}”.</div> : null })()}
        <div style={hint}>The partner’s own description (Partners below) is used as written. The headline must name the partner.</div>
      </Card>

      <Card style={{ padding: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 900, color: '#8A847E', marginBottom: 8 }}>6 · WHY COME, THEN CLOSING</div>
        <div style={{ fontSize: 12, color: '#5B554F', marginBottom: 8 }}>“Why come” is your list in Settings → Messaging → Weekly newsletter{data ? ` (${data.whyCome.length} lines)` : ''}.</div>
        <label style={{ display: 'block' }}><span style={formLabel}>Closing</span>
          <textarea value={content.closing} maxLength={WEEKLY_LIMITS.closing} rows={3} onChange={e => set({ closing: e.target.value })} placeholder="Are you ready to join the family fun this weekend?" style={{ ...formField, resize: 'vertical' }} /></label>
        <div style={hint}>Followed by REGISTER NOW, then the footer: your social links, why they’re getting it, your address and their unsubscribe link.</div>
      </Card>
    </div>
  )
}

// ─── This weekend: venue status and dated exceptions ───────────────────────
interface VenueRow { id: string; name: string; town: string | null; session_day: string | null; session_time: string | null; status: 'running' | 'coming_soon' | 'paused'; external_url: string | null; partner_id: string | null; inclusive: boolean }

export function ThisWeekend({ today, partners, onChanged }: { today: string; partners: { id: string; name: string }[]; onChanged: () => void }) {
  const [rows, setRows] = useState<VenueRow[] | null>(null)
  const [details, setDetails] = useState<string | null>(null)
  const [off, setOff] = useState<Set<string>>(new Set())
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const db = sb(); const hq = await currentHq(db)
    const [v, x] = await Promise.all([
      db.from('tp_venues').select('id, name, town, session_day, session_time, status, external_url, partner_id, inclusive').eq('hq_id', hq).order('town').order('name'),
      db.from('tp_venue_exceptions').select('venue_id, on_date').eq('hq_id', hq).gte('on_date', today),
    ])
    if (v.error) { setErr('Your venues couldn’t be loaded.'); return }
    setRows(((v.data ?? []) as VenueRow[]).map(cleanVenueRow))
    setOff(new Set((x.data ?? []).map(e => `${e.venue_id}|${e.on_date}`)))
  }, [today])
  useEffect(() => { load() }, [load])

  async function status(v: VenueRow, s: VenueRow['status']) {
    const db = sb(); const hq = await currentHq(db)
    const { error } = await db.from('tp_venues').update({ status: s }).eq('id', v.id).eq('hq_id', hq)
    if (error) return setErr('That couldn’t be saved.')
    setRows(rs => rs?.map(r => (r.id === v.id ? { ...r, status: s } : r)) ?? null); onChanged()
  }
  async function saveDetails(v: VenueRow, patch: Partial<Pick<VenueRow, 'town' | 'external_url' | 'partner_id' | 'inclusive'>>) {
    if (patch.external_url !== undefined && patch.external_url && !/^https:\/\/[^\s<>"]+$/.test(patch.external_url)) return setErr('A booking link must start https://')
    const db = sb(); const hq = await currentHq(db)
    const { error } = await db.from('tp_venues').update(patch).eq('id', v.id).eq('hq_id', hq)
    if (error) return setErr('That couldn’t be saved.')
    setErr(null); setRows(rs => rs?.map(r => (r.id === v.id ? { ...r, ...patch } : r)) ?? null); onChanged()
  }
  async function toggle(v: VenueRow, date: string) {
    const db = sb(); const hq = await currentHq(db)
    const key = `${v.id}|${date}`
    const { error } = off.has(key)
      ? await db.from('tp_venue_exceptions').delete().eq('hq_id', hq).eq('venue_id', v.id).eq('on_date', date)
      : await db.from('tp_venue_exceptions').insert({ hq_id: hq, venue_id: v.id, on_date: date, kind: 'no_session' })
    if (error) return setErr('That couldn’t be saved.')
    setOff(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n }); onChanged()
  }
  return (
    <Card style={{ padding: 14 }}>
      <div style={{ fontSize: 12.5, fontWeight: 900, color: TP_DARK, marginBottom: 4 }}><CalendarX size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />This week’s sessions</div>
      <div style={{ fontSize: 11.5, color: '#6B6560', marginBottom: 8 }}>Weekend sessions run every week. Mark the odd week off here, and it comes back by itself the week after.</div>
      {err && <div role="alert" style={{ fontSize: 12, color: TP_RED, fontWeight: 700, marginBottom: 6 }}>{err}</div>}
      {!rows && <div style={{ fontSize: 12, color: '#6B6560' }}>Loading…</div>}
      <div style={{ display: 'grid', gap: 5 }}>
        {(rows ?? []).map(v => {
          const date = v.status === 'running' ? nextDate(v.session_day, today) : null
          const isOff = !!date && off.has(`${v.id}|${date}`)
          return (
            <div key={v.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', background: '#F7F5F2', borderRadius: 8, padding: '7px 10px' }}>
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: TP_DARK }}>{v.name}{v.town ? <span style={{ fontWeight: 600, color: '#8A847E' }}> · {v.town}</span> : null}</div>
                <div style={{ fontSize: 11, color: '#6B6560' }}>{date ? `${longDate(date)}${v.session_time ? `, ${v.session_time}` : ''}` : v.status === 'running' ? 'No day set' : ''}{!v.external_url && v.status === 'running' ? ' · links to REGISTER NOW' : ''}</div>
              </div>
              <select value={v.status} onChange={e => status(v, e.target.value as VenueRow['status'])} aria-label={`${v.name} status`} style={{ ...formField, width: 'auto', fontSize: 11.5, padding: '5px 7px' }}>
                <option value="running">Running</option><option value="coming_soon">Coming soon</option><option value="paused">Paused (not listed)</option>
              </select>
              {date && <button onClick={() => toggle(v, date)} style={{ ...small, background: isOff ? '#FDF3F3' : '#fff', color: isOff ? TP_RED : TP_DARK }}>{isOff ? 'No session this week ✕' : 'Mark no session this week'}</button>}
              <button onClick={() => setDetails(d => (d === v.id ? null : v.id))} style={small}>{details === v.id ? 'Done' : 'Details'}</button>
              {details === v.id && <div style={{ flexBasis: '100%', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 6, marginTop: 4 }}>
                <label><span style={formLabel}>Town (area)</span><input defaultValue={v.town ?? ''} maxLength={80} onBlur={e => e.target.value.trim() !== (v.town ?? '') && saveDetails(v, { town: e.target.value.trim() || null })} style={formField} /></label>
                <label><span style={formLabel}>Booking link (https)</span><input defaultValue={v.external_url ?? ''} placeholder="Empty: REGISTER NOW" onBlur={e => e.target.value.trim() !== (v.external_url ?? '') && saveDetails(v, { external_url: e.target.value.trim() || null })} style={formField} /></label>
                <label><span style={formLabel}>Partner</span><select value={v.partner_id ?? ''} onChange={e => saveDetails(v, { partner_id: e.target.value || null })} style={formField}><option value="">None</option>{partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, color: TP_DARK, marginTop: 14 }}><input type="checkbox" checked={v.inclusive} onChange={e => saveDetails(v, { inclusive: e.target.checked })} /> Inclusive session (*)</label>
              </div>}
            </div>
          )
        })}
      </div>
    </Card>
  )
}

// ─── Partners ───────────────────────────────────────────────────────────────
interface PartnerRow { id: string; name: string; url: string | null; description: string; logo_media_id: string | null }

export function Partners({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<PartnerRow[] | null>(null)
  const [edit, setEdit] = useState<PartnerRow | 'new' | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const db = sb(); const hq = await currentHq(db)
    const { data } = await db.from('impact_partners').select('id, name, url, description, logo_media_id').eq('hq_id', hq).is('archived_at', null).order('name')
    setRows((data ?? []) as PartnerRow[])
  }, [])
  useEffect(() => { load() }, [load])
  async function save(p: { name: string; url: string; description: string; logo_media_id: string | null }) {
    const url = p.url.trim()
    if (!p.name.trim()) return setErr('Give the partner a name.')
    if (url && !/^https:\/\/[^\s<>"]+$/.test(url)) return setErr('The link must start https://')
    const db = sb(); const hq = await currentHq(db)
    const row = { name: p.name.trim().slice(0, 120), url: url || null, description: p.description.trim().slice(0, 600), logo_media_id: p.logo_media_id }
    const { error } = edit === 'new' ? await db.from('impact_partners').insert({ ...row, hq_id: hq }) : await db.from('impact_partners').update(row).eq('id', (edit as PartnerRow).id).eq('hq_id', hq)
    if (error) return setErr(error.message.includes('uq_impact_partners_name') ? 'There’s already a partner with that name.' : 'The partner couldn’t be saved.')
    setErr(null); setEdit(null); await load(); onChanged()
  }
  async function archive(p: PartnerRow) {
    const db = sb(); const hq = await currentHq(db)
    await db.from('impact_partners').update({ archived_at: new Date().toISOString() }).eq('id', p.id).eq('hq_id', hq)
    await load(); onChanged()
  }
  return (
    <Card style={{ padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
        <div style={{ fontSize: 12.5, fontWeight: 900, color: TP_DARK, flex: 1 }}>Partners</div>
        <button onClick={() => setEdit('new')} style={small}><Plus size={11} /> Add</button>
      </div>
      <div style={{ fontSize: 11.5, color: '#6B6560', marginBottom: 8 }}>Used on venue lines and in the partner spotlight. Set a venue’s partner under its Details in This week’s sessions.</div>
      <div style={{ display: 'grid', gap: 5 }}>
        {(rows ?? []).map(p => (
          <div key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', background: '#F7F5F2', borderRadius: 8, padding: '7px 10px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: TP_DARK }}>{p.name}</div>
              <div style={{ fontSize: 11, color: '#6B6560', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.description || 'No description yet'}{p.url ? '' : ' · no link'}</div>
            </div>
            <button onClick={() => setEdit(p)} style={small}>Edit</button>
            <button onClick={() => archive(p)} aria-label={`Remove ${p.name}`} style={{ ...small, color: TP_RED }}><Trash2 size={11} /></button>
          </div>
        ))}
      </div>
      {edit && <PartnerForm initial={edit === 'new' ? null : edit} err={err} onSave={save} onCancel={() => { setEdit(null); setErr(null) }} />}
    </Card>
  )
}

function PartnerForm({ initial, err, onSave, onCancel }: { initial: PartnerRow | null; err: string | null; onSave: (p: { name: string; url: string; description: string; logo_media_id: string | null }) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [url, setUrl] = useState(initial?.url ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [logo, setLogo] = useState<string | null>(initial?.logo_media_id ?? null)
  const [pick, setPick] = useState(false)
  return (
    <div style={{ display: 'grid', gap: 8, marginTop: 10, background: '#fff', border: '1px solid #E7E2DC', borderRadius: 10, padding: 10 }}>
      <label><span style={formLabel}>Name</span><input value={name} maxLength={120} onChange={e => setName(e.target.value)} style={formField} /></label>
      <label><span style={formLabel}>Link (https)</span><input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" style={formField} /></label>
      <label><span style={formLabel}>Short description (used word for word)</span><textarea value={description} maxLength={600} rows={3} onChange={e => setDescription(e.target.value)} style={{ ...formField, resize: 'vertical' }} /></label>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <button onClick={() => setPick(true)} style={small}><ImagePlus size={11} /> {logo ? 'Change logo' : 'Add a logo'}</button>
        {logo && <><Pill tone="green">Logo chosen</Pill><button onClick={() => setLogo(null)} style={small}>Remove</button></>}
      </div>
      {err && <div role="alert" style={{ fontSize: 12, color: TP_RED, fontWeight: 700 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 6 }}>
        <button onClick={() => onSave({ name, url, description, logo_media_id: logo })} style={buttonPrimary}>Save partner</button>
        <button onClick={onCancel} style={buttonSecondary}>Cancel</button>
      </div>
      {pick && <PhotoPicker onClose={() => setPick(false)} onPick={id => { setLogo(id); setPick(false) }} />}
    </div>
  )
}

// ─── Reviews ────────────────────────────────────────────────────────────────
interface ReviewRow { id: string; quote: string; first_name: string; venue_id: string | null; review_date: string | null }

export function Reviews({ venues, onChanged }: { venues: { id: string; name: string }[]; onChanged: () => void }) {
  const [rows, setRows] = useState<ReviewRow[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [quote, setQuote] = useState(''), [name, setName] = useState(''), [venue, setVenue] = useState(''), [date, setDate] = useState(''), [perm, setPerm] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const db = sb(); const hq = await currentHq(db)
    const { data } = await db.from('impact_reviews').select('id, quote, first_name, venue_id, review_date').eq('hq_id', hq).is('archived_at', null).order('created_at', { ascending: false }).limit(100)
    setRows((data ?? []) as ReviewRow[])
  }, [])
  useEffect(() => { load() }, [load])
  async function add() {
    const first = name.trim()
    if (quote.trim().length < 2) return setErr('Paste the review exactly as they wrote it.')
    if (!/^\S{1,40}$/.test(first)) return setErr('First name only (one word).')
    if (!perm) return setErr('Tick to confirm they’re happy for you to share it.')
    const db = sb(); const hq = await currentHq(db)
    const { error } = await db.from('impact_reviews').insert({ hq_id: hq, quote: quote.trim().slice(0, 1000), first_name: first, venue_id: venue || null, review_date: date || null, permission: true })
    if (error) return setErr('The review couldn’t be saved.')
    setQuote(''); setName(''); setVenue(''); setDate(''); setPerm(false); setErr(null); setAdding(false)
    await load(); onChanged()
  }
  async function archive(r: ReviewRow) {
    const db = sb(); const hq = await currentHq(db)
    await db.from('impact_reviews').update({ archived_at: new Date().toISOString() }).eq('id', r.id).eq('hq_id', hq)
    await load(); onChanged()
  }
  const vName = new Map(venues.map(v => [v.id, v.name]))
  return (
    <Card style={{ padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
        <div style={{ fontSize: 12.5, fontWeight: 900, color: TP_DARK, flex: 1 }}>Reviews</div>
        <button onClick={() => setAdding(a => !a)} style={small}><Plus size={11} /> Add</button>
      </div>
      <div style={{ fontSize: 11.5, color: '#6B6560', marginBottom: 8 }}>Real reviews only, word for word, with permission. The AI can choose one; it never writes or changes one.</div>
      {adding && <div style={{ display: 'grid', gap: 8, background: '#fff', border: '1px solid #E7E2DC', borderRadius: 10, padding: 10, marginBottom: 8 }}>
        <label><span style={formLabel}>The review, exactly as written</span><textarea value={quote} maxLength={1000} rows={3} onChange={e => setQuote(e.target.value)} style={{ ...formField, resize: 'vertical' }} /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
          <label><span style={formLabel}>First name</span><input value={name} maxLength={40} onChange={e => setName(e.target.value)} style={formField} /></label>
          <label><span style={formLabel}>Venue</span><select value={venue} onChange={e => setVenue(e.target.value)} style={formField}><option value="">—</option>{venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
          <label><span style={formLabel}>Date</span><input type="date" value={date} onChange={e => setDate(e.target.value)} style={formField} /></label>
        </div>
        <label style={{ display: 'flex', gap: 8, fontSize: 12, color: TP_DARK, cursor: 'pointer' }}><input type="checkbox" checked={perm} onChange={e => setPerm(e.target.checked)} /> They’re happy for us to share this, with their first name.</label>
        {err && <div role="alert" style={{ fontSize: 12, color: TP_RED, fontWeight: 700 }}>{err}</div>}
        <div><button onClick={add} style={buttonPrimary}>Save review</button></div>
      </div>}
      <div style={{ display: 'grid', gap: 5 }}>
        {rows && !rows.length && <div style={{ fontSize: 12, color: '#6B6560' }}>No reviews yet.</div>}
        {(rows ?? []).map(r => (
          <div key={r.id} style={{ display: 'flex', gap: 8, alignItems: 'center', background: '#F7F5F2', borderRadius: 8, padding: '7px 10px' }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: TP_DARK }}>“{r.quote}” <span style={{ color: '#8A847E' }}>— {r.first_name}{r.venue_id && vName.get(r.venue_id) ? `, ${vName.get(r.venue_id)}` : ''}</span></div>
            <button onClick={() => archive(r)} aria-label="Remove review" style={{ ...small, color: TP_RED }}><Trash2 size={11} /></button>
          </div>
        ))}
      </div>
    </Card>
  )
}
