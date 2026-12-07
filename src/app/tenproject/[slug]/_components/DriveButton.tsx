'use client'

// "From Google Drive", next to an upload. The person signs in to Google for this one pick
// (drive.file: the portal sees only the file they choose, never the rest of their Drive),
// picks a file, and the browser downloads it (Google files exported, see drive-pick.ts)
// and hands it to the upload's own handler, exactly as if it came from the computer. The
// Google token never leaves the browser and is never stored: it's dropped after the pick
// and runs out within the hour (not revoked, since revoking also removes the consent and
// Google would ask again on every pick). The pick is logged (who, which upload, the file
// name). Hidden when Impact's Google project isn't set up.

import React, { useEffect, useRef, useState } from 'react'
import { impactFetch } from '@/lib/impact/org-scope'
import { DRIVE_SCOPE, drivePlan, driveFetchError, driveSizeProblem, pickerMimeTypes, signInProblem, PICKER_ON_TOP_CSS, type DriveTarget, type PickedDoc } from '@/lib/impact/drive-pick'
import { buttonSecondary } from './ui'
import { TP_RED } from '@/data/tenproject/demo-data'

interface DriveConfig { on: boolean; clientId?: string; apiKey?: string; appId?: string }
interface TokenResponse { access_token?: string; error?: string; error_description?: string; scope?: string }
interface TokenClient { requestAccessToken: (o?: { prompt?: string }) => void }
interface PickerDocRaw { id: string; name: string; mimeType: string; sizeBytes?: number | string }
type GoogleNs = {
  accounts: { oauth2: {
    initTokenClient: (c: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: { type?: string; message?: string }) => void }) => TokenClient
    hasGrantedAllScopes?: (r: TokenResponse, ...scopes: string[]) => boolean
  } }
  picker: {
    PickerBuilder: new () => PickerBuilder; DocsView: new (id?: unknown) => DocsView; View: new (id: unknown) => PickerView
    ViewId: { DOCS: unknown; RECENTLY_PICKED?: unknown }
    Action: { PICKED: string; CANCEL: string }; DocsViewMode: { LIST: unknown }
  }
}
type PickerView = object
interface DocsView extends PickerView {
  setMimeTypes(m: string): DocsView; setIncludeFolders(b: boolean): DocsView; setSelectFolderEnabled(b: boolean): DocsView
  setEnableDrives(b: boolean): DocsView; setOwnedByMe(b: boolean): DocsView; setMode(m: unknown): DocsView; setLabel?(l: string): DocsView
}
interface PickerBuilder {
  addView(v: PickerView): PickerBuilder; setOAuthToken(t: string): PickerBuilder; setDeveloperKey(k: string): PickerBuilder; setAppId(a: string): PickerBuilder
  setCallback(f: (d: { action: string; docs?: PickerDocRaw[] }) => void): PickerBuilder; setTitle(t: string): PickerBuilder
  setOrigin(o: string): PickerBuilder; build(): { setVisible(b: boolean): void }
}

// Google's file chooser draws its own dialog on the page: kept above the portal's modals and side panels.
function pickerOnTop() {
  if (document.getElementById('lumio-picker-on-top')) return
  const st = document.createElement('style')
  st.id = 'lumio-picker-on-top'; st.textContent = PICKER_ON_TOP_CSS
  document.head.appendChild(st)
}
declare global { interface Window { google?: GoogleNs; gapi?: { load: (lib: string, cb: () => void) => void } } }

let configP: Promise<DriveConfig> | null = null
const loadConfig = () => (configP ??= impactFetch('/api/impact/drive/config').then(r => r.json() as Promise<DriveConfig>).catch(() => ({ on: false })))

const scripts = new Map<string, Promise<void>>()
function loadScript(src: string): Promise<void> {
  let p = scripts.get(src)
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const s = document.createElement('script')
      s.src = src; s.async = true; s.onload = () => resolve(); s.onerror = () => { scripts.delete(src); reject(new Error('Google’s sign-in couldn’t be loaded. Check your connection and try again.')) }
      document.head.appendChild(s)
    })
    scripts.set(src, p)
  }
  return p
}
let pickerP: Promise<void> | null = null
const loadGoogle = () => Promise.all([
  loadScript('https://accounts.google.com/gsi/client'),
  (pickerP ??= loadScript('https://apis.google.com/js/api.js').then(() => new Promise<void>(r => window.gapi!.load('picker', r)))),
]).then(() => undefined)

export default function DriveButton({ target, onFile, site, disabled, label = 'From Google Drive', style }: {
  target: DriveTarget
  /** The upload's own handler: gets an ordinary File. */
  onFile: (f: File) => void | Promise<void>
  /** The website, for the photo library (website editors pick photos too). */
  site?: string
  disabled?: boolean
  label?: string
  style?: React.CSSProperties
}) {
  const [cfg, setCfg] = useState<DriveConfig | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const client = useRef<TokenClient | null>(null)
  const waiting = useRef(false) // a sign-in is under way and hasn't been answered
  const watch = useRef<(() => void) | null>(null) // removes the watchdog's listener and timer
  const answerRef = useRef<(t: string | null, why?: string) => void>(() => {})

  useEffect(() => { let on = true; void loadConfig().then(c => { if (on) setCfg(c) }); return () => { on = false } }, [])
  // Load Google's scripts ahead, so the click can open the sign-in window straight away
  // (a window opened later than the click is blocked as a pop-up).
  useEffect(() => {
    if (!cfg?.on || !cfg.clientId) return
    let on = true
    loadGoogle().then(() => {
      if (!on || !window.google) return
      client.current = window.google.accounts.oauth2.initTokenClient({
        client_id: cfg.clientId!, scope: DRIVE_SCOPE,
        // Every answer goes to this render's answer() (answerRef): a token opens the chooser, anything else says why.
        callback: r => {
          const g = window.google
          if (r.error || !r.access_token) return answerRef.current(null, r.error || 'no_token')
          if (g?.accounts.oauth2.hasGrantedAllScopes && !g.accounts.oauth2.hasGrantedAllScopes(r, DRIVE_SCOPE)) return answerRef.current(null, 'no_scope')
          answerRef.current(r.access_token)
        },
        error_callback: e => answerRef.current(null, e?.type || 'unknown'),
      })
      setReady(true)
    }).catch(e => { if (on) setNote({ ok: false, text: e instanceof Error ? e.message : 'Google Drive isn’t available right now.' }) })
    return () => { on = false }
  }, [cfg])

  // The watchdog: after the click, coming back to this page (the Google window closed) with no answer
  // from Google within a few seconds clears "Signing in…" and says so. A token that still arrives later
  // opens the chooser as normal.
  useEffect(() => () => { watch.current?.() }, [])
  function stopWatch() { watch.current?.(); watch.current = null }

  // The end of every sign-in: a token opens the chooser; anything else clears "Signing in…" and says why.
  function answer(token: string | null, why?: string) {
    stopWatch()
    if (!waiting.current) {
      // An answer after the watchdog gave up: a token still opens the chooser; a late error changes nothing.
      if (!token) return
    }
    waiting.current = false
    if (!token) { setBusy(''); setNote({ ok: false, text: signInProblem(why) }); return }
    setNote(null)
    try {
      openPicker(token)
    } catch {
      setBusy(''); setNote({ ok: false, text: signInProblem('picker_failed') })
    }
  }

  function start() {
    if (!client.current || busy) return
    setNote(null); setBusy('Signing in to Google…')
    waiting.current = true
    stopWatch()
    let timer: ReturnType<typeof setTimeout> | null = null
    const onFocus = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        if (!waiting.current) return
        waiting.current = false
        stopWatch()
        setBusy(''); setNote({ ok: false, text: signInProblem('no_answer') })
      }, 4000)
    }
    window.addEventListener('focus', onFocus)
    watch.current = () => { window.removeEventListener('focus', onFocus); if (timer) clearTimeout(timer) }
    try {
      client.current.requestAccessToken({ prompt: '' })
    } catch {
      answer(null, 'popup_failed_to_open')
    }
  }

  // Built only once the token is here. My Drive first, then Shared with me, Recent, and shared drives last;
  // each shows only the kinds of file this upload takes (and folders, to look inside).
  function openPicker(token: string) {
    const g = window.google!
    const P = g.picker
    const mimes = pickerMimeTypes(target)
    const docs = (label: string) => {
      const v = new P.DocsView(P.ViewId.DOCS).setMimeTypes(mimes).setIncludeFolders(true).setSelectFolderEnabled(false).setMode(P.DocsViewMode.LIST)
      return v.setLabel ? v.setLabel(label) : v
    }
    const builder = new P.PickerBuilder()
      .addView(docs('My Drive').setOwnedByMe(true))
      .addView(docs('Shared with me').setOwnedByMe(false))
    if (P.ViewId.RECENTLY_PICKED) builder.addView(new P.View(P.ViewId.RECENTLY_PICKED))
    builder.addView(docs('Shared drives').setEnableDrives(true))
    const picker = builder
      .setOAuthToken(token).setDeveloperKey(cfg!.apiKey!).setAppId(cfg!.appId!)
      .setOrigin(window.location.protocol + '//' + window.location.host).setTitle('Choose a file')
      .setCallback(d => {
        if (d.action === P.Action.CANCEL) { setBusy(''); return }
        if (d.action !== P.Action.PICKED || !d.docs?.[0]) return
        void fetchPicked(token, d.docs[0])
      })
      .build()
    pickerOnTop()
    setBusy('Choose a file in the Google window…')
    picker.setVisible(true)
  }

  async function fetchPicked(token: string, doc: PickedDoc) {
    try {
      const plan = drivePlan(doc, target)
      if (!plan.ok) { setNote({ ok: false, text: plan.error }); return }
      setBusy(`Getting ${plan.fileName} from Drive…`)
      const res = await fetch(plan.url, { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) { setNote({ ok: false, text: driveFetchError(res.status, plan.exported) }); return }
      const blob = await res.blob()
      const tooBig = driveSizeProblem(blob.size, plan.fileName, target)
      if (tooBig) { setNote({ ok: false, text: tooBig }); return }
      const file = new File([blob], plan.fileName, { type: plan.mime })
      // Logged before the upload's own checks run: a Drive file was taken into the portal.
      void impactFetch('/api/impact/drive/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target, file: plan.fileName, ...(site ? { site } : {}) }) }).catch(() => {})
      setNote({ ok: true, text: `${plan.fileName} from Google Drive${plan.exported ? ` (saved as .${plan.fileName.split('.').pop()})` : ''}` })
      setBusy('')
      await onFile(file)
    } catch {
      setNote({ ok: false, text: 'The file couldn’t be fetched from Drive. Please try again.' })
    } finally {
      setBusy('')
    }
  }

  // Google's callbacks (set up once) reach this render's answer(), so a pick uses the current onFile.
  useEffect(() => { answerRef.current = answer })

  if (!cfg?.on) return null

  return (
    <span style={{ display: 'inline-grid', gap: 3, justifyItems: 'start' }}>
      <button type="button" onClick={start} disabled={disabled || !ready || !!busy} style={{ ...buttonSecondary, ...style, opacity: disabled || !ready ? 0.6 : 1 }}>
        <DriveMark /> {busy ? 'Working…' : label}
      </button>
      {(busy || note) && <span role={note && !note.ok ? 'alert' : 'status'} style={{ fontSize: 11, color: busy ? '#6B6560' : note!.ok ? '#187A3C' : TP_RED, maxWidth: 320 }}>{busy || note!.text}</span>}
    </span>
  )
}

/** A plain drive outline (not Google's logo). */
function DriveMark() {
  return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true" style={{ verticalAlign: '-2px' }}><path d="M8 3h8l6 11-4 7H6l-4-7z" /><path d="M8 3l6 11H2M16 3 10 14M14 14l4 7" /></svg>
}
