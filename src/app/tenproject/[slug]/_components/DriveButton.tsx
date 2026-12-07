'use client'

// "From Google Drive", next to an upload. The person signs in to Google for this one pick
// (drive.file: the portal sees only the file they choose, never the rest of their Drive),
// picks a file, and the browser downloads it (Google files exported, see drive-pick.ts)
// and hands it to the upload's own handler, exactly as if it came from the computer. The
// Google token never leaves the browser and is revoked straight after. The pick is logged
// (who, which upload, the file name). Hidden when Impact's Google project isn't set up.

import React, { useEffect, useRef, useState } from 'react'
import { impactFetch } from '@/lib/impact/org-scope'
import { DRIVE_SCOPE, drivePlan, driveFetchError, driveSizeProblem, pickerMimeTypes, type DriveTarget, type PickedDoc } from '@/lib/impact/drive-pick'
import { buttonSecondary } from './ui'
import { TP_RED } from '@/data/tenproject/demo-data'

interface DriveConfig { on: boolean; clientId?: string; apiKey?: string; appId?: string }
interface TokenResponse { access_token?: string; error?: string }
interface TokenClient { requestAccessToken: (o?: { prompt?: string }) => void }
interface PickerDocRaw { id: string; name: string; mimeType: string; sizeBytes?: number | string }
type GoogleNs = {
  accounts: { oauth2: { initTokenClient: (c: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: { type?: string }) => void }) => TokenClient; revoke: (t: string, done?: () => void) => void } }
  picker: {
    PickerBuilder: new () => PickerBuilder; DocsView: new (id?: unknown) => DocsView; ViewId: { DOCS: unknown }
    Action: { PICKED: string; CANCEL: string }; Feature: { SUPPORT_DRIVES: unknown }; DocsViewMode: { LIST: unknown }
  }
}
interface DocsView { setMimeTypes(m: string): DocsView; setIncludeFolders(b: boolean): DocsView; setSelectFolderEnabled(b: boolean): DocsView; setEnableDrives(b: boolean): DocsView; setMode(m: unknown): DocsView }
interface PickerBuilder {
  addView(v: DocsView): PickerBuilder; setOAuthToken(t: string): PickerBuilder; setDeveloperKey(k: string): PickerBuilder; setAppId(a: string): PickerBuilder
  setCallback(f: (d: { action: string; docs?: PickerDocRaw[] }) => void): PickerBuilder; enableFeature(f: unknown): PickerBuilder; setTitle(t: string): PickerBuilder
  setOrigin(o: string): PickerBuilder; build(): { setVisible(b: boolean): void }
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
  const pending = useRef<((t: string | null, why?: string) => void) | null>(null)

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
        callback: r => { pending.current?.(r.access_token && !r.error ? r.access_token : null, r.error); pending.current = null },
        error_callback: e => { pending.current?.(null, e?.type); pending.current = null },
      })
      setReady(true)
    }).catch(e => { if (on) setNote({ ok: false, text: e instanceof Error ? e.message : 'Google Drive isn’t available right now.' }) })
    return () => { on = false }
  }, [cfg])

  if (!cfg?.on) return null

  // Once per token: straight after the download, or on cancel or failure.
  const revoked = new Set<string>()
  const revoke = (token: string) => { if (revoked.has(token)) return; revoked.add(token); try { window.google?.accounts.oauth2.revoke(token) } catch { /* it runs out within the hour anyway */ } }

  function start() {
    if (!client.current || busy) return
    setNote(null); setBusy('Signing in to Google…')
    pending.current = (token, why) => {
      if (!token) { setBusy(''); if (why && why !== 'popup_closed') setNote({ ok: false, text: 'Google sign-in didn’t finish. Try again.' }); return }
      openPicker(token)
    }
    client.current.requestAccessToken({ prompt: '' })
  }

  function openPicker(token: string) {
    const g = window.google!
    setBusy('Choose a file in the Google window…')
    const view = new g.picker.DocsView(g.picker.ViewId.DOCS).setMimeTypes(pickerMimeTypes(target)).setIncludeFolders(true).setSelectFolderEnabled(false).setEnableDrives(true).setMode(g.picker.DocsViewMode.LIST)
    const picker = new g.picker.PickerBuilder()
      .addView(view).enableFeature(g.picker.Feature.SUPPORT_DRIVES)
      .setOAuthToken(token).setDeveloperKey(cfg!.apiKey!).setAppId(cfg!.appId!)
      .setOrigin(window.location.origin).setTitle('Choose a file')
      .setCallback(d => {
        if (d.action === g.picker.Action.CANCEL) { revoke(token); setBusy(''); return }
        if (d.action !== g.picker.Action.PICKED || !d.docs?.[0]) return
        void fetchPicked(token, d.docs[0])
      })
      .build()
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
      revoke(token)   // done with Google before the upload's own handler runs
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
      revoke(token); setBusy('')
    }
  }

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
