'use client'

import React, { useEffect, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import FamilyQr from './QrCode'
import { BookMarked, BookOpen, Award, Calendar, MessageCircle, Users, PlayCircle, CheckCircle, QrCode, Heart, MapPin, Navigation, Camera } from 'lucide-react'
import { Pill, EmptyState } from './ui'
import { TP_RED, TP_DARK, TP_PAPER } from '@/data/tenproject/demo-data'
import { useImpact } from './ImpactDataContext'
import ParentWeekend, { PickVenueNudge, useFamilyWeekend } from './ParentWeekend'
import ParentBooklet, { WeekFacts } from './ParentBooklet'
import { isoToday, longDate } from '@/lib/impact/compliance'
import { venuePlace } from '@/lib/impact/venue-place'
import { familyWeek } from '@/lib/impact/family-week'
import { moduleOn, privacyUrlOf } from '@/lib/impact/org'
import { parentPackLines } from '@/lib/impact/packs'
import { bookletWritten, childLine, emailTicked, optsBackIn, stickerAreas, ukDay } from '@/lib/impact/parent-view'
import type { ParentContext } from './ImpactDataContext'
import type { ParentDetails } from '@/lib/impact/member-actions'

type Tab = 'week' | 'progress' | 'booklet' | 'sessions' | 'messages' | 'family'

const TABS: { id: Tab; label: string; icon: React.ComponentType<{ size?: number | string; style?: React.CSSProperties }> }[] = [
  { id: 'week', label: 'This Week', icon: BookOpen },
  { id: 'progress', label: 'Progress', icon: Award },
  { id: 'booklet', label: 'Booklet', icon: BookMarked },
  { id: 'sessions', label: 'Sessions', icon: Calendar },
  { id: 'messages', label: 'Messages', icon: MessageCircle },
  { id: 'family', label: 'Family', icon: Users },
]

// A signed-in parent's own details and consents. Saved by the database, which only
// lets a family change its own.
function ParentDetailsForm({ parent }: { parent: ParentContext }) {
  const h = parent.home
  const [d, setD] = useState<ParentDetails>({ email: h.email, phone: h.phone, emergency_contact: h.emergency_contact, consent_data: h.consent_data, consent_photo: h.consent_photo, opt_in_email: emailTicked(h), opt_in_sms: h.opt_in_sms, opt_in_app: h.opt_in_app })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const set = (patch: Partial<ParentDetails>) => { setD(x => ({ ...x, ...patch })); setNote('') }
  const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', border: '1px solid #E7E2DC', borderRadius: 8, padding: '8px 10px', fontSize: 16, fontFamily: 'inherit', color: TP_DARK, background: '#fff' }
  const label: React.CSSProperties = { display: 'block', fontSize: 11, fontWeight: 700, color: '#6B6560', marginBottom: 3 }
  const tick = (text: string, value: boolean | null, key: keyof ParentDetails, locked = false) => (
    <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: locked ? '#8A847E' : TP_DARK }}>
      <input type="checkbox" checked={value === true} disabled={locked} onChange={e => set({ [key]: e.target.checked })} /> {text}
    </label>
  )
  // An unsubscribe stops every channel. Text and app keep their saved flags underneath,
  // so they come back as they were once the family opts back in.
  const unsubscribed = !!h.unsubscribed_at
  // The data consent points at the organisation's privacy policy. Until it has one, a parent
  // can't newly give that consent here, though they can always withdraw it.
  const { org, brand } = useImpact()
  const privacy = privacyUrlOf(org?.settings)
  async function save() {
    setBusy(true); setNote('')
    try { await parent.save({ ...d, resubscribe: optsBackIn(h, d.opt_in_email) }); setNote('Saved.') }
    catch (e) { setNote(e instanceof Error ? e.message : 'Your details could not be saved.') }
    setBusy(false)
  }
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 14, display: 'grid', gap: 9 }}>
      <div style={{ fontSize: 12, fontWeight: 800, color: TP_DARK }}>Your details</div>
      <label><span style={label}>Email</span><input type="email" value={d.email ?? ''} onChange={e => set({ email: e.target.value })} style={field} /></label>
      <label><span style={label}>Phone</span><input type="tel" value={d.phone ?? ''} onChange={e => set({ phone: e.target.value })} style={field} /></label>
      <label><span style={label}>Emergency contact</span><input value={d.emergency_contact ?? ''} onChange={e => set({ emergency_contact: e.target.value })} style={field} /></label>
      <div style={{ fontSize: 12, fontWeight: 800, color: TP_DARK, marginTop: 4 }}>Consents</div>
      {tick('We agree to our data being held for the programme', d.consent_data, 'consent_data', !privacy && h.consent_data !== true)}
      <div style={{ fontSize: 11, color: '#8A847E', marginTop: -4, paddingLeft: 24 }}>
        {privacy ? <>As set out in <a href={privacy} target="_blank" rel="noopener noreferrer" style={{ color: TP_DARK }}>{brand.org}’s privacy policy</a>.</> : `${brand.org} hasn’t published its privacy policy here yet, so this consent can’t be given in the app yet.`}
      </div>
      {tick('Photos and filming are OK', d.consent_photo, 'consent_photo')}
      <div style={{ fontSize: 12, fontWeight: 800, color: TP_DARK, marginTop: 4 }}>How we hear from you</div>
      {h.unsubscribed_at && <div style={{ fontSize: 11.5, color: '#6B6560' }}>You stopped all emails except sign-in codes and replies on {ukDay(h.unsubscribed_at)}. Tick News by email and save to hear from us again.</div>}
      <div style={{ fontSize: 11, color: '#8A847E', marginTop: -4 }}>We’ll always email you about your sessions{h.unsubscribed_at ? ' (unless you’ve stopped emails)' : ''}. These are for news and updates.</div>
      {tick('News by email', d.opt_in_email, 'opt_in_email')}
      {tick('News by text', unsubscribed ? false : d.opt_in_sms, 'opt_in_sms', unsubscribed)}
      {tick('In this app', unsubscribed ? false : d.opt_in_app, 'opt_in_app', unsubscribed)}
      <button onClick={save} disabled={busy} style={{ background: TP_RED, color: '#fff', border: 'none', borderRadius: 9, padding: '10px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>{busy ? 'Saving…' : 'Save'}</button>
      {note && <div role="status" style={{ fontSize: 11.5, color: note === 'Saved.' ? '#187A3C' : TP_RED }}>{note}</div>}
    </div>
  )
}

const CURRENT_WEEK = 3 // index into CURRICULUM → Week 4 (backhand block, weeks 3&4)

export default function ParentApp({ fullScreen = false }: { fullScreen?: boolean }) {
  const [tab, setTab] = useState<Tab>('week')
  const [confirmed, setConfirmed] = useState(false)
  const [practiceLogged, setPracticeLogged] = useState(false)
  const { brand, copy, data, packs, packChildren, mode, org, parent, sessionsByChild } = useImpact()
  const { CURRICULUM, STICKER_AREAS, PARENT, PARENT_MESSAGES, CAMPAIGN, VENUE_DETAILS } = data
  // The booklet is the org's own. Live has no stickers to show until it's written.
  const booklet = moduleOn(org?.settings, 'packs') ? packs?.booklet ?? null : null
  const stickers = stickerAreas(booklet, mode === 'live', STICKER_AREAS)
  const stickerCount = stickers.length
  const packOn = !!packs && moduleOn(org?.settings, 'packs') && packs.items.some(i => i.active)
  const childId = (c: { id?: string; name: string }) => c.id ?? packChildren?.find(k => k.name.startsWith(`${c.name} `))?.id ?? ''
  const block = CURRICULUM[1] // weeks 3 & 4 — BACKHAND
  // The family's linked weekend venue
  const homeVenue = VENUE_DETAILS[PARENT.venue.id]
  const MAP_Q = encodeURIComponent(venuePlace(homeVenue))
  const childNames = PARENT.children.map(c => c.name)
  // Live portal with no families registered yet
  const noFamily = PARENT.children.length === 0
  // Live: the family's own sessions and the org's booklet. The demo keeps its script.
  const live = mode === 'live'
  const thisWeek = familyWeek(PARENT.children.map(c => sessionsByChild?.[c.id ?? ''] ?? []), booklet, isoToday())
  // Weekend families: their venue's upcoming sessions (status and "no session" dates respected).
  const fw = useFamilyWeekend(live && !!parent)
  const weekendVenue = fw?.w.venue && !fw.w.waitlisted ? fw.w.venue.name : null
  const weekendNext = fw?.upcoming[0] ?? null
  const schoolNext = thisWeek.next?.session_date ?? null
  const nextIsWeekend = !!weekendNext && (!schoolNext || weekendNext < schoolNext)
  const weekendDates = (fw?.upcoming ?? []).slice(0, 4)

  return (
    <div style={fullScreen ? {} : { display: 'flex', justifyContent: 'center' }}>
      {/* Phone frame on desktop; full-bleed on mobile */}
      <div style={fullScreen
        ? { width: '100%', background: TP_PAPER, display: 'flex', flexDirection: 'column', height: 'calc(100dvh - 52px)', overflow: 'hidden' }
        : { width: 375, background: TP_PAPER, borderRadius: 28, border: '1px solid #E7E2DC', overflow: 'hidden', boxShadow: '0 18px 44px #00000014', display: 'flex', flexDirection: 'column', height: 700 }}>
        {/* Header */}
        <div style={{ background: TP_DARK, padding: '14px 18px 12px' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brand.logoDark} alt={brand.logoAlt} style={{ height: 26, width: 'auto', display: 'block' }} />
          <div style={{ color: '#C9C4BE', fontSize: 11.5, marginTop: 6 }}>
            {noFamily ? <>Welcome · {brand.tagline}</> : live ? <>Hi {PARENT.name.split(' ')[0]}{thisWeek.sessionThisWeek && thisWeek.week ? ` — Week ${thisWeek.week}` : ''}{brand.tagline ? ` · ${brand.tagline}` : ''}</> : <>Hi {PARENT.name.split(' ')[0]} — Week 4 of 10 · {brand.tagline}</>}
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'grid', gap: 10, alignContent: 'start' }}>
          {noFamily && (
            <EmptyState icon={Users} title="No families registered yet" sub="When parents register their children, each family sees their child's ten weeks here — this week's skill, sticker progress, sessions and messages." />
          )}
          {!noFamily && tab === 'week' && (
            <>
              {live ? <>
                <div style={{ background: TP_RED, borderRadius: 14, padding: 16, color: '#fff' }}>
                  {!thisWeek.sessionThisWeek && !thisWeek.next && weekendNext ? <>
                    <div style={{ fontSize: 10.5, fontWeight: 800, opacity: 0.85, letterSpacing: 1 }}>{weekendNext === isoToday() ? 'TODAY' : 'NEXT UP'}</div>
                    <div style={{ fontSize: 22, fontWeight: 900, marginTop: 2 }}>Weekend session</div>
                    <div style={{ fontSize: 12, marginTop: 6, opacity: 0.95 }}>{weekendVenue} · {fw!.whenOf(weekendNext)}</div>
                  </> : <>
                  <div style={{ fontSize: 10.5, fontWeight: 800, opacity: 0.85, letterSpacing: 1 }}>{!thisWeek.sessionThisWeek ? 'NO SESSION THIS WEEK' : thisWeek.week ? `WEEK ${thisWeek.week}` : 'THIS WEEK'}</div>
                  <div style={{ fontSize: 22, fontWeight: 900, marginTop: 2 }}>{!thisWeek.sessionThisWeek && !thisWeek.next ? 'Nothing coming up yet' : `${thisWeek.sessionThisWeek ? '' : 'Next up: '}${thisWeek.booklet?.title || (thisWeek.week ? `Week ${thisWeek.week}` : 'Your programme')}`}</div>
                  <div style={{ fontSize: 12, marginTop: 6, opacity: 0.95 }}>{thisWeek.booklet?.focus || (thisWeek.sessionThisWeek ? 'This week’s activity appears here once it’s in the booklet.' : thisWeek.next ? 'That week’s activity appears here once it’s in the booklet.' : 'Your next session will appear here once it’s booked.')}</div>
                  </>}
                </div>
                {thisWeek.booklet && booklet && (thisWeek.booklet.top_tip || thisWeek.booklet.did_you_know || thisWeek.booklet.home_task) && (
                  <div style={{ background: '#fff', borderRadius: 12, padding: '6px 14px 14px' }}><WeekFacts week={thisWeek.booklet} booklet={booklet} /></div>
                )}
                <button onClick={() => setTab('sessions')} style={{ background: '#fff', border: 'none', borderRadius: 12, padding: 14, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', width: '100%' }}>
                  <div style={{ fontSize: 10.5, fontWeight: 800, color: TP_RED, letterSpacing: 0.6 }}>NEXT SESSION</div>
                  <div style={{ fontSize: 13.5, fontWeight: 900, color: TP_DARK, marginTop: 3 }}>{nextIsWeekend ? `${fw!.whenOf(weekendNext!)} · ${weekendVenue}` : thisWeek.next ? `${longDate(thisWeek.next.session_date)}${thisWeek.next.venue ? ` · ${thisWeek.next.venue}` : ''}` : 'No sessions coming up yet'}</div>
                </button>
                {fw?.hereOpen && <ParentWeekend />}
                {live && parent && <PickVenueNudge onOpen={() => setTab('sessions')} />}
              </> : <>
              <div style={{ background: TP_RED, borderRadius: 14, padding: 16, color: '#fff' }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, opacity: 0.85, letterSpacing: 1 }}>WEEKS {block.weeks}</div>
                <div style={{ fontSize: 24, fontWeight: 900, marginTop: 2 }}>{block.skill}</div>
                <div style={{ fontSize: 12, marginTop: 6, opacity: 0.95 }}>{block.didYouKnow}</div>
              </div>
              <div style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: TP_RED, letterSpacing: 0.6 }}>TOP TIPS</div>
                <div style={{ fontSize: 13, color: TP_DARK, marginTop: 4 }}>{block.tip}</div>
              </div>
              <a href={copy.parent.videoUrl} target="_blank" rel="noreferrer" style={{ background: '#fff', borderRadius: 12, padding: 14, display: 'flex', gap: 10, alignItems: 'center', textDecoration: 'none' }}>
                <PlayCircle size={30} style={{ color: TP_RED, flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: TP_DARK }}>Watch: the backhand</div>
                  <div style={{ fontSize: 11.5, color: '#6B6560' }}>Take it to your court, try it at home — but most of all try it as a family!</div>
                </div>
                <span style={{ color: TP_RED, fontWeight: 900, fontSize: 13 }}>▶</span>
              </a>
              <button
                onClick={() => setPracticeLogged(true)}
                style={{ background: practiceLogged ? '#187A3C' : TP_DARK, color: '#fff', border: 'none', borderRadius: 10, padding: '12px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
              >
                {practiceLogged ? `✓ Practice logged — great work ${childNames.join(' & ')}!` : 'We practised this week — log it'}
              </button>

              {/* Next session */}
              <button onClick={() => setTab('sessions')} style={{ background: '#fff', border: 'none', borderRadius: 12, padding: 14, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 800, color: TP_RED, letterSpacing: 0.6 }}>NEXT FAMILY SESSION</div>
                    <div style={{ fontSize: 13.5, fontWeight: 900, color: TP_DARK, marginTop: 3 }}>{PARENT.venue.day} {PARENT.venue.time.split('–')[0]} · {PARENT.venue.name}</div>
                    <div style={{ fontSize: 11, color: '#6B6560', marginTop: 2 }}>{confirmed ? '✓ You’re confirmed' : 'Tap to confirm you’re coming'}</div>
                  </div>
                  <Calendar size={22} style={{ color: TP_RED, flexShrink: 0 }} />
                </div>
              </button>

              </>}

              {/* Progress snapshot */}
              {stickerCount > 0 && <button onClick={() => setTab('progress')} style={{ background: '#fff', border: 'none', borderRadius: 12, padding: 14, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', width: '100%' }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, color: TP_RED, letterSpacing: 0.6, marginBottom: 8 }}>STICKER PROGRESS</div>
                {PARENT.children.map(c => (
                  <div key={c.name} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 7 }}>
                    <div style={{ width: 44, fontSize: 12, fontWeight: 900, color: TP_DARK }}>{c.name}</div>
                    <div style={{ flex: 1, background: '#EFEBE6', borderRadius: 999, height: 9 }}>
                      <div style={{ width: `${(Math.min(c.stickers, stickerCount) / stickerCount) * 100}%`, height: '100%', background: TP_RED, borderRadius: 999 }} />
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 800, color: '#6B6560' }}>{Math.min(c.stickers, stickerCount)}/{stickerCount}</div>
                  </div>
                ))}
                <div style={{ fontSize: 10.5, color: '#8A847E' }}>{copy.parent.stickerNote}</div>
              </button>}

              {/* Latest message */}
              {PARENT_MESSAGES[0] && (
              <button onClick={() => setTab('messages')} style={{ background: '#fff', border: 'none', borderRadius: 12, padding: 14, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 10.5, fontWeight: 800, color: TP_RED, letterSpacing: 0.6 }}>LATEST MESSAGE</span>
                  <span style={{ fontSize: 10, color: '#8A847E' }}>{PARENT_MESSAGES[0].when}</span>
                </div>
                <div style={{ fontSize: 12, color: TP_DARK, lineHeight: 1.5 }}>
                  <strong style={{ color: TP_RED }}>{PARENT_MESSAGES[0].from}:</strong> {PARENT_MESSAGES[0].text}
                </div>
              </button>
              )}

              {/* Family photo competition */}
              {!live && <div style={{ background: TP_DARK, borderRadius: 12, padding: 14, color: '#fff', display: 'flex', gap: 10, alignItems: 'center' }}>
                <Camera size={22} style={{ color: TP_RED, flexShrink: 0 }} />
                <div style={{ fontSize: 11.5, lineHeight: 1.5 }}>
                  <strong>{copy.parent.competitionTitle}</strong>{copy.parent.competitionBody}
                </div>
              </div>}
            </>
          )}

          {!noFamily && tab === 'progress' && (
            <>
              {packOn && packs && PARENT.children.map(child => (
                <div key={`pack-${child.name}`} style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 800, color: TP_RED, letterSpacing: 0.6, marginBottom: 8 }}>{PARENT.children.length > 1 ? `${child.name.toUpperCase()}’S WELCOME PACK` : 'YOUR WELCOME PACK'}</div>
                  <div style={{ display: 'grid', gap: 7 }}>
                    {parentPackLines(packs, childId(child), iso => longDate(iso.slice(0, 10))).map(l => (
                      <div key={l.item.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12 }}>
                        <span style={{ fontWeight: 800, color: TP_DARK }}>{l.done ? '✓ ' : ''}{l.item.name}</span>
                        <span style={{ color: '#6B6560', textAlign: 'right' }}>{l.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {!bookletWritten(booklet) && stickerCount === 0 && (
                <EmptyState compact icon={BookOpen} title="Your organisation hasn't set up the Activity Booklet yet" />
              )}
              {stickerCount > 0 && PARENT.children.map(child => (
                <div key={child.name} style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <div style={{ fontSize: 14, fontWeight: 900, color: TP_DARK }}>{child.name}{child.age ? `, ${child.age}` : ''}</div>
                    <Pill tone="red">{Math.min(child.stickers, stickerCount)} of {stickerCount} stickers</Pill>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    {stickers.map((area, i) => {
                      const earned = i < child.stickers
                      return (
                        <div key={area.id} style={{ background: earned ? '#FDE8E8' : '#F7F5F2', border: earned ? `1.5px solid ${TP_RED}55` : '1.5px dashed #D9D3CC', borderRadius: 10, padding: '9px 10px' }}>
                          <div style={{ fontSize: 11, fontWeight: 800, color: earned ? TP_RED : '#8A847E' }}>
                            {earned ? '★ ' : ''}{area.label}
                          </div>
                          <div style={{ fontSize: 9.5, color: '#8A847E', marginTop: 2 }}>{area.desc}</div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
              {stickerCount > 0 && <div style={{ fontSize: 11, color: '#8A847E', textAlign: 'center' }}>
                Stickers mirror the printed Activity Booklet — the real stickers stay in the book!
              </div>}
            </>
          )}

          {!noFamily && tab === 'booklet' && booklet && bookletWritten(booklet) && (
            <ParentBooklet booklet={booklet} stickers={stickers} kids={PARENT.children} parent={parent} canWrite={!!parent || !live} />
          )}
          {!noFamily && tab === 'booklet' && !(booklet && bookletWritten(booklet)) && (
            <EmptyState compact icon={BookOpen} title="Your organisation hasn't set up the Activity Booklet yet" />
          )}

          {!noFamily && tab === 'sessions' && live && (
            <>
              <ParentWeekend />
              {PARENT.children.map(c => (
                <div key={c.id ?? c.name} style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 900, color: TP_DARK, marginBottom: 6 }}>{c.name}</div>
                  {!sessionsByChild?.[c.id ?? '']?.length && !weekendDates.length && <div style={{ fontSize: 12, color: '#6B6560' }}>No sessions yet.</div>}
                  {weekendDates.map(d => (
                    <div key={`w-${d}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, color: TP_DARK, borderTop: '1px solid #F0EBE5', padding: '6px 0' }}>
                      <span>{fw!.whenOf(d)} · {weekendVenue}</span><Pill tone="grey">{d === isoToday() ? 'TODAY' : 'COMING UP'}</Pill>
                    </div>
                  ))}
                  {(sessionsByChild?.[c.id ?? ''] ?? []).map(s => {
                    const mark = parent?.attendance.find(a => a.session_id === s.id && a.child_id === c.id)
                    return (
                      <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, color: TP_DARK, borderTop: '1px solid #F0EBE5', padding: '6px 0' }}>
                        <span>{longDate(s.session_date)}{s.venue ? ` · ${s.venue}` : ''}</span>
                        {mark && <Pill tone={mark.present ? 'green' : 'grey'}>{mark.present ? 'PRESENT' : 'ABSENT'}</Pill>}
                      </div>
                    )
                  })}
                </div>
              ))}
            </>
          )}

          {!noFamily && tab === 'sessions' && !live && (
            <>
              <div style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: TP_RED, letterSpacing: 0.6 }}>YOUR NEXT FAMILY SESSION</div>
                <div style={{ fontSize: 16, fontWeight: 900, color: TP_DARK, marginTop: 4 }}>{PARENT.venue.name}</div>
                <div style={{ fontSize: 12.5, color: '#6B6560', marginTop: 2 }}>{PARENT.venue.day} {PARENT.venue.time} · free · all the family welcome</div>
                <div style={{ fontSize: 11.5, color: '#5B554F', marginTop: 8, background: TP_PAPER, borderRadius: 9, padding: '8px 10px' }}>
                  <MapPin size={12} style={{ verticalAlign: '-2px', marginRight: 5, color: TP_RED }} />{venuePlace(homeVenue)}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <a href={`https://maps.google.com/?q=${MAP_Q}`} target="_blank" rel="noreferrer" style={{ flex: 1, textAlign: 'center', background: TP_PAPER, color: TP_DARK, border: '1px solid #E7E2DC', borderRadius: 9, padding: '9px 0', fontSize: 11.5, fontWeight: 800, textDecoration: 'none' }}>
                    <MapPin size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />View map
                  </a>
                  <a href={`https://www.google.com/maps/dir/?api=1&destination=${MAP_Q}`} target="_blank" rel="noreferrer" style={{ flex: 1, textAlign: 'center', background: TP_PAPER, color: TP_DARK, border: '1px solid #E7E2DC', borderRadius: 9, padding: '9px 0', fontSize: 11.5, fontWeight: 800, textDecoration: 'none' }}>
                    <Navigation size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />Directions
                  </a>
                </div>
                <button
                  onClick={() => setConfirmed(true)}
                  style={{ marginTop: 10, width: '100%', background: confirmed ? '#187A3C' : TP_RED, color: '#fff', border: 'none', borderRadius: 10, padding: '11px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
                >
                  {confirmed ? '✓ You’re confirmed — see you Saturday!' : 'We’re coming — one-tap confirm'}
                </button>
              </div>
              <div style={{ background: '#fff', borderRadius: 12, padding: 14, textAlign: 'center' }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: TP_DARK, letterSpacing: 0.6, marginBottom: 8 }}>YOUR CHECK-IN CODE</div>
                <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 120, height: 120, background: TP_PAPER, borderRadius: 12, border: '1px solid #E7E2DC' }}>
                  <QrCode size={84} style={{ color: TP_DARK }} />
                </div>
                <div style={{ fontSize: 11, color: '#6B6560', marginTop: 8 }}>
                  Scan at the gate — “Tap to check in: {childNames.join(' + ')}?” Works offline; syncs when you have signal.
                </div>
              </div>
            </>
          )}

          {!noFamily && tab === 'messages' && (
            <>
              {mode === 'live' && parent && <ParentReply onSend={parent.reply} />}
              {PARENT_MESSAGES.length === 0 && mode === 'live' && <EmptyState compact icon={MessageCircle} title="No messages yet" sub="Messages from your programme appear here." />}
              {PARENT_MESSAGES.map(m => (
                <div key={m.id} style={{ background: (m as { mine?: boolean }).mine ? '#F0EBE5' : '#fff', borderRadius: 12, padding: 13, marginLeft: (m as { mine?: boolean }).mine ? 28 : 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: (m as { mine?: boolean }).mine ? TP_DARK : TP_RED }}>{m.from}</span>
                    <span style={{ fontSize: 10.5, color: '#8A847E' }}>{m.when}</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: TP_DARK }}>{m.text}</div>
                </div>
              ))}
              <div style={{ fontSize: 11, color: '#8A847E', textAlign: 'center' }}>
                One inbox replaces the weekly emails — only your venue, only your week.
              </div>
            </>
          )}

          {!noFamily && tab === 'family' && (
            <>
              <div style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: TP_DARK, marginBottom: 8 }}>Your children</div>
                {PARENT.children.map(c => (
                  <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: TP_DARK, borderBottom: '1px solid #F0EBE5', padding: '6px 0' }}>
                    <span>{childLine(c)}</span>
                    <CheckCircle size={14} style={{ color: '#187A3C' }} />
                  </div>
                ))}
              </div>
              {parent && <ParentDetailsForm parent={parent} />}
              {parent && <ConsentRecord />}
              {parent && fw?.w.checkin_code && moduleOn(org?.settings, 'qr_checkin') && (
                <div style={{ background: '#fff', borderRadius: 12, padding: 14, textAlign: 'center' }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: TP_DARK, letterSpacing: 0.6, marginBottom: 6 }}>YOUR FAMILY QR: SHOW IT WHEN YOU ARRIVE</div>
                  <div style={{ display: 'inline-block' }}><FamilyQr value={fw.w.checkin_code} size={150} label="Your family check-in code" /></div>
                </div>
              )}
              {!parent && <div style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: TP_DARK, marginBottom: 8 }}>Consents</div>
                <div style={{ display: 'grid', gap: 6, fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#6B6560' }}>Data consent</span>{!live || PARENT.consents.data ? <Pill tone="green">GIVEN</Pill> : <Pill tone="grey">NOT GIVEN</Pill>}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#6B6560' }}>Photo & filming</span>{!live || PARENT.consents.photo ? <Pill tone="green">GIVEN</Pill> : <Pill tone="grey">NOT GIVEN</Pill>}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#6B6560' }}>Emergency contact</span><span style={{ fontWeight: 700, color: TP_DARK }}>{PARENT.consents.emergency}</span></div>
                </div>
              </div>}
              {!live && <div style={{ background: '#fff', borderRadius: 12, padding: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
                <Heart size={22} style={{ color: TP_RED, flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: TP_DARK }}>Become a {brand.volunteer}</div>
                  <div style={{ fontSize: 11.5, color: '#6B6560' }}>Lend us your voice and enthusiasm — help run Saturday’s session.</div>
                </div>
              </div>}
              {!live && <div style={{ background: TP_DARK, borderRadius: 12, padding: 14, color: '#fff' }}>
                <div style={{ fontSize: 12.5, fontWeight: 800 }}>Support a school</div>
                <div style={{ fontSize: 11.5, opacity: 0.8, marginTop: 3 }}>{CAMPAIGN.school} is fundraising for its 2026/27 programme — £{(CAMPAIGN.target - CAMPAIGN.raised).toLocaleString()} to go.</div>
                <button style={{ marginTop: 9, background: TP_RED, color: '#fff', border: 'none', borderRadius: 8, padding: '8px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Donate</button>
              </div>}
            </>
          )}
        </div>

        {/* Bottom tab bar */}
        <div style={{ display: 'flex', background: '#fff', borderTop: '1px solid #E7E2DC' }}>
          {TABS.filter(t => t.id !== 'booklet' || live || booklet).map(t => {
            const Icon = t.icon
            const active = tab === t.id
            return (
              <button key={t.id} onClick={() => setTab(t.id)} style={{ flex: 1, background: 'none', border: 'none', padding: '10px 0 12px', cursor: 'pointer', color: active ? TP_RED : '#8A847E' }}>
                <Icon size={19} style={{ display: 'block', margin: '0 auto' }} />
                <div style={{ fontSize: 9.5, fontWeight: active ? 800 : 600, marginTop: 3 }}>{t.label}</div>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// Messages → write to the programme. Goes to the HQ's Inbox (impact_parent_reply: your
// own family only, 20 an hour).
function ParentReply({ onSend }: { onSend: (body: string) => Promise<void> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  async function send() {
    if (!text.trim() || busy) return
    setBusy(true); setNote(null)
    try { await onSend(text.trim()); setText(''); setNote({ ok: true, text: 'Sent — the team will reply here or by email.' }) }
    catch (e) { setNote({ ok: false, text: e instanceof Error ? e.message : 'That didn’t send. Please try again.' }) }
    finally { setBusy(false) }
  }
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 12 }}>
      <label htmlFor="parent-reply" style={{ display: 'block', fontSize: 12, fontWeight: 800, color: TP_DARK, marginBottom: 6 }}>Message the team</label>
      <textarea id="parent-reply" value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={4000} placeholder="Ask a question or let us know something…" style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #E7E2DC', borderRadius: 10, padding: '9px 10px', fontSize: 13, fontFamily: 'inherit', color: TP_DARK, resize: 'vertical' }} />
      <button onClick={send} disabled={busy || !text.trim()} style={{ marginTop: 8, width: '100%', background: busy || !text.trim() ? '#D9D3CC' : TP_RED, color: '#fff', border: 'none', borderRadius: 10, padding: '10px 14px', fontSize: 13, fontWeight: 700, cursor: busy ? 'default' : 'pointer' }}>{busy ? 'Sending…' : 'Send'}</button>
      {note && <div role="status" style={{ fontSize: 11.5, marginTop: 6, color: note.ok ? '#187A3C' : TP_RED, fontWeight: 700 }}>{note.text}</div>}
    </div>
  )
}

interface ConsentRow { unsubscribed_at: string | null; marketing_unsubscribed_at: string | null; opt_in_email: boolean; email_opt_in_at: string | null; email_opt_in_source: string | null; data_consent_self_at: string | null; health_consent_at: string | null }

/** The family's own consent record (247): what they agreed to and when, and how they've opted out. */
function ConsentRecord() {
  const [c, setC] = useState<ConsentRow | null>(null)
  useEffect(() => {
    let stop = false
    createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!).rpc('impact_parent_consents')
      .then(({ data }) => { if (!stop) setC(((data ?? []) as ConsentRow[])[0] ?? null) })
    return () => { stop = true }
  }, [])
  if (!c) return null
  const row = (label: string, value: string) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12, borderTop: '1px solid #F0EBE5', padding: '6px 0' }}><span style={{ color: '#6B6560' }}>{label}</span><span style={{ fontWeight: 700, color: TP_DARK, textAlign: 'right' }}>{value}</span></div>
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 800, color: TP_DARK, marginBottom: 4 }}>Your consent record</div>
      {row('Data consent (from you)', c.data_consent_self_at ? `Given ${ukDay(c.data_consent_self_at)}` : 'Not given by you yet')}
      {row('Health information for the coach', c.health_consent_at ? `Given ${ukDay(c.health_consent_at)}` : 'Not given')}
      {row('News by email', c.opt_in_email ? `Yes${c.email_opt_in_at ? `, since ${ukDay(c.email_opt_in_at)}` : ''}` : c.marketing_unsubscribed_at ? `Unsubscribed ${ukDay(c.marketing_unsubscribed_at)}` : 'No')}
      {row('Session emails', c.unsubscribed_at ? `Stopped ${ukDay(c.unsubscribed_at)}` : 'Yes')}
      <div style={{ fontSize: 11, color: '#8A847E', marginTop: 6 }}>Sign-in codes and replies to your messages always come through.</div>
    </div>
  )
}
