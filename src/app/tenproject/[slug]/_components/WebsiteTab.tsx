'use client'

// The Website section (design: "Website editor: Ten Project and Ten Project Foundation").
// Pick the site at the top: the colour strip and its name stay on every screen, so it's
// never confused with another site. Pages on the left; the chosen page's blocks and
// details in the middle; a live preview in the site's own design on the right.
// Nothing changes on the live site until Publish, which names the site.
//
// Everything here goes through /api/impact/website/*: the server checks each block in
// full again (site-blocks.ts), and the database checks shape and links a third time.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, ExternalLink, History, Plus, Trash2, Upload, Download, Globe, Save, Send, RotateCcw, ImagePlus, ShieldAlert } from 'lucide-react'
import { Card, Modal, Pill, formField, formLabel, buttonPrimary, buttonSecondary } from './ui'
import { TP_RED, TP_DARK } from '@/data/tenproject/demo-data'
import { impactFetch, ORG_HEADER } from '@/lib/impact/org-scope'
import { BANDS, BLOCK_LABELS, BLOCK_TYPES, BUTTON_STYLES, CALLOUT_STYLES, CARD_ICONS, CARD_STYLES, LIMITS, STATS_STYLES, TEXT_STYLES, cleanBlocks, emptyBlock, slugify, unconfirmedItems, type Block, type BlockProblem, type BlockType, type ButtonSpec, type Link } from '@/lib/impact/site-blocks'
import { renderPage, type RenderSite, type SessionLine } from '@/lib/impact/site-render'
import DriveButton from './DriveButton'

interface SiteLite { id: string; slug: string; name: string; colour: string; note: string | null; publicUrl: string; noindex: boolean; orgSlug: string | null; hqId: string }
interface PageRow { id: string; path: string; title: string; menu_order: number; in_menu: boolean; hidden: boolean; draft: Block[]; seo_title: string; seo_description: string; published_version_id: string | null; updated_at: string; updatedBy: string | null; changed: boolean }
interface PublishRow { id: string; kind: string; ok: boolean; release: string | null; pages: { page: string; version: string; path: string; title: string }[]; note: string | null; error: string | null; at: string; by: string; rollback_of: string | null }
interface SiteData {
  role: 'hq' | 'admin' | 'website'
  site: SiteLite & { portalLinks: boolean; blockedHosts: string[]; liveId: string | null }
  render: RenderSite; social: Record<string, string>; sessions: SessionLine[]; pages: PageRow[]; publishes: PublishRow[]
}
interface Img { id: string; alt: string; width: number; height: number; preview: string | null; withdrawn_at: string | null; source?: string; imported_from?: string | null; consent_pending?: boolean; consent_note?: string | null }

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const json = async (r: Response) => r.json().catch(() => ({}))
const small: React.CSSProperties = { ...buttonSecondary, padding: '5px 9px', fontSize: 11.5 }
const hint: React.CSSProperties = { fontSize: 11, color: '#8A847E', marginTop: 4, lineHeight: 1.45 }

/**
 * initialSite / initialPage: where to start (the editor's own address,
 * /impact/<org>/editor/<site>/<page>). onLocation is told when the site or page changes,
 * so the address can follow.
 */
export default function WebsiteTab({ initialSite = null, initialPage = null, onLocation }: { initialSite?: string | null; initialPage?: string | null; onLocation?: (site: string, page: string) => void } = {}) {
  const [sites, setSites] = useState<SiteLite[] | null>(null)
  const [publishing, setPublishing] = useState(true)
  const [siteId, setSiteId] = useState<string | null>(null)
  const [data, setData] = useState<SiteData | null>(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick(t => t + 1), [])

  useEffect(() => {
    impactFetch('/api/impact/website').then(async r => {
      const j = await json(r)
      if (!r.ok) { setErr(j.error ?? 'Your websites couldn’t be loaded.'); return }
      setSites(j.sites); setPublishing(j.publishing)
      setSiteId(id => id ?? (j.sites as SiteLite[]).find(x => x.slug === initialSite)?.id ?? j.sites[0]?.id ?? null)
    }).catch(() => setErr('Your websites couldn’t be loaded.'))
  }, [])
  useEffect(() => {
    if (!siteId) return
    impactFetch(`/api/impact/website?site=${siteId}`).then(async r => {
      const j = await json(r)
      if (!r.ok) { setErr(j.error ?? 'This website couldn’t be loaded.'); return }
      setErr(''); setData(j as SiteData); setPublishing(j.publishing)
    }).catch(() => setErr('This website couldn’t be loaded.'))
  }, [siteId, tick])

  if (err && !data) return <Card><div role="alert" style={{ color: TP_RED, fontWeight: 700, fontSize: 13 }}>{err}</div></Card>
  if (!sites) return <Card><div style={{ fontSize: 12.5, color: '#8A847E' }}>Loading your websites…</div></Card>
  if (!sites.length) return <Card><div style={{ fontSize: 13, color: TP_DARK, fontWeight: 800 }}>No website is set up for you yet.</div><div style={hint}>Lumio sets up each website (its design, address and contact inbox). Once it’s ready, it appears here.</div></Card>
  const site = data?.site.id === siteId ? data : null
  const lite = sites.find(s => s.id === siteId)!

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {/* The site strip: on every screen, in the site's own colour. */}
      <div style={{ background: lite.colour, color: '#fff', borderRadius: 12, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Globe size={16} />
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 900, fontSize: 13.5 }}>
          Editing:
          <select aria-label="Choose a website" value={siteId ?? ''} onChange={e => { setData(null); setSiteId(e.target.value); const n = sites.find(x => x.id === e.target.value); if (n) onLocation?.(n.slug, '') }} style={{ background: '#ffffff22', color: '#fff', border: '1px solid #ffffff66', borderRadius: 8, padding: '5px 8px', fontWeight: 900, fontSize: 13, fontFamily: 'inherit' }}>
            {sites.map(s => <option key={s.id} value={s.id} style={{ color: '#111' }}>{s.name}</option>)}
          </select>
        </label>
        {lite.note && <span style={{ fontSize: 12.5, fontWeight: 800 }}>{lite.name}: {lite.note}</span>}
        <span style={{ flex: 1 }} />
        {lite.noindex && <span style={{ fontSize: 11, fontWeight: 800, background: '#00000033', borderRadius: 999, padding: '3px 9px' }}>PRIVATE PREVIEW ADDRESS · NOT IN SEARCH</span>}
        <a href={lite.publicUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#fff', fontSize: 12, fontWeight: 800 }}>{lite.publicUrl.replace(/^https:\/\//, '')} <ExternalLink size={11} style={{ verticalAlign: '-1px' }} /></a>
      </div>
      {!publishing && <div role="note" style={{ fontSize: 12, fontWeight: 700, color: TP_DARK, background: '#FCF3E3', borderRadius: 10, padding: '8px 12px' }}>Publishing isn’t switched on for this server yet: you can edit and preview, but Publish will say why it can’t.</div>}
      {err && <div role="alert" style={{ color: TP_RED, fontWeight: 700, fontSize: 12.5 }}>{err}</div>}
      {!site ? <Card><div style={{ fontSize: 12.5, color: '#8A847E' }}>Loading {lite.name}…</div></Card> : <SiteEditor key={site.site.id} data={site} reload={reload} initialPage={site.site.slug === initialSite ? initialPage : null} onPage={path => onLocation?.(site.site.slug, path)} />}
    </div>
  )
}

function pageState(p: PageRow): { text: string; tone: 'green' | 'amber' | 'grey' | 'dark' } {
  if (p.hidden) return { text: 'HIDDEN', tone: 'grey' }
  if (!p.published_version_id) return { text: 'NOT PUBLISHED', tone: 'amber' }
  if (p.changed) return { text: 'DRAFT CHANGES', tone: 'amber' }
  return { text: 'PUBLISHED', tone: 'green' }
}

function SiteEditor({ data, reload, initialPage, onPage }: { data: SiteData; reload: () => void; initialPage?: string | null; onPage?: (path: string) => void }) {
  const { site } = data
  const [view, setView] = useState<'pages' | 'history' | 'log' | 'photos'>('pages')
  const [pageId, setPageIdState] = useState<string | null>((initialPage != null ? data.pages.find(p => p.path === initialPage)?.id : null) ?? data.pages.find(p => p.path === '')?.id ?? data.pages[0]?.id ?? null)
  const setPageId = (id: string) => { setPageIdState(id); const p = data.pages.find(x => x.id === id); if (p) onPage?.(p.path) }
  const page = data.pages.find(p => p.id === pageId) ?? null
  const [images, setImages] = useState<Img[]>([])
  const [imgTick, setImgTick] = useState(0)
  const [publishOpen, setPublishOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const lastOk = data.publishes.find(p => p.ok)
  useEffect(() => {
    impactFetch(`/api/impact/website/media?site=${site.id}`).then(async r => { const j = await json(r); if (r.ok) setImages(j.images) }).catch(() => {})
  }, [site.id, imgTick])
  const changed = data.pages.filter(p => !p.hidden && pageState(p).text !== 'PUBLISHED').length

  async function move(id: string, dir: -1 | 1) {
    const order = data.pages.map(p => p.id)
    const i = order.indexOf(id), j = i + dir
    if (j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    await impactFetch('/api/impact/website', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: site.id, action: 'reorder', order }) })
    reload()
  }

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {([['pages', 'Pages'], ['history', 'History'], ['log', 'Publish log'], ['photos', 'Photos']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setView(k)} style={{ background: view === k ? TP_DARK : '#fff', color: view === k ? '#fff' : TP_DARK, border: '1px solid #E7E2DC', borderRadius: 999, padding: '7px 14px', fontSize: 12, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>{l}</button>
        ))}
        <span style={{ flex: 1 }} />
        {note && <span role="status" style={{ fontSize: 12, fontWeight: 800, color: note.ok ? '#187A3C' : TP_RED }}>{note.text}</span>}
        <button onClick={() => setPublishOpen(true)} style={buttonPrimary}><Send size={13} /> Publish {site.name}</button>
      </div>

      {view === 'pages' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 240px) minmax(0, 1fr)', gap: 12, alignItems: 'start' }}>
          <Card style={{ padding: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 900, color: '#8A847E', marginBottom: 8 }}>PAGES</div>
            <div style={{ display: 'grid', gap: 6 }}>
              {data.pages.map((p, i) => {
                const st = pageState(p)
                return (
                  <div key={p.id} style={{ border: `1px solid ${p.id === pageId ? TP_DARK : '#EFEBE6'}`, borderRadius: 10, padding: '8px 9px', background: p.id === pageId ? '#F7F5F2' : '#fff' }}>
                    <button onClick={() => setPageId(p.id)} style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }}>
                      <div style={{ fontSize: 12.5, fontWeight: 900, color: TP_DARK }}>{p.title}</div>
                      <div style={{ fontSize: 10.5, color: '#8A847E' }}>/{p.path}</div>
                    </button>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 5 }}>
                      <Pill tone={st.tone}>{st.text}</Pill>
                      <span style={{ flex: 1 }} />
                      <button aria-label={`Move ${p.title} up`} disabled={i === 0} onClick={() => move(p.id, -1)} style={{ ...small, padding: 3 }}><ArrowUp size={11} /></button>
                      <button aria-label={`Move ${p.title} down`} disabled={i === data.pages.length - 1} onClick={() => move(p.id, 1)} style={{ ...small, padding: 3 }}><ArrowDown size={11} /></button>
                    </div>
                    {p.updatedBy && <div style={{ fontSize: 10, color: '#8A847E', marginTop: 3 }}>Edited {when(p.updated_at)} by {p.updatedBy}</div>}
                  </div>
                )
              })}
            </div>
            <button onClick={() => setAddOpen(true)} style={{ ...small, marginTop: 8, width: '100%', justifyContent: 'center' }}><Plus size={12} /> Add a page</button>
            {lastOk && <div style={{ ...hint, marginTop: 8 }}>Last published {when(lastOk.at)} by {lastOk.by}.</div>}
          </Card>
          {page ? <PageEditor key={page.id} data={data} page={page} images={images} onSaved={() => { setNote({ ok: true, text: 'Saved. Not live until you publish.' }); reload() }} onImagesChanged={() => setImgTick(t => t + 1)} /> : <Card><div style={hint}>Add a page to start.</div></Card>}
        </div>
      )}
      {view === 'history' && page && <HistoryView data={data} page={page} onRestored={t => { setNote({ ok: true, text: t }); reload() }} />}
      {view === 'log' && <PublishLog data={data} onChanged={t => { setNote({ ok: true, text: t }); reload() }} />}
      {view === 'photos' && <Photos siteId={site.id} hqId={site.hqId} images={images} canWithdraw={data.role !== 'website'} onChanged={() => setImgTick(t => t + 1)} />}

      {publishOpen && <PublishDialog data={data} images={images} changed={changed} onClose={() => setPublishOpen(false)} onDone={t => { setPublishOpen(false); setNote({ ok: true, text: t }); reload() }} />}
      {addOpen && <AddPage siteId={site.id} onClose={() => setAddOpen(false)} onDone={id => { setAddOpen(false); reload(); setTimeout(() => setPageId(id), 300) }} />}
    </div>
  )
}

// ── Editing a page ──────────────────────────────────────────────────────────
function PageEditor({ data, page, images, onSaved, onImagesChanged }: { data: SiteData; page: PageRow; images: Img[]; onSaved: () => void; onImagesChanged: () => void }) {
  const { site } = data
  const [blocks, setBlocks] = useState<Block[]>(page.draft ?? [])
  const [details, setDetails] = useState({ path: page.path, title: page.title, seoTitle: page.seo_title, seoDescription: page.seo_description, inMenu: page.in_menu, hidden: page.hidden })
  const [busy, setBusy] = useState(false)
  const [serverProblems, setServerProblems] = useState<BlockProblem[]>([])
  const [msg, setMsg] = useState('')
  const [device, setDevice] = useState<'mobile' | 'desktop'>('desktop')
  const [dirty, setDirty] = useState(false)
  const pageIds = data.pages.map(p => p.id)
  const local = useMemo(() => cleanBlocks(blocks, { blockedHosts: site.blockedHosts, portalLinks: site.portalLinks, pageIds }), [blocks, site.blockedHosts, site.portalLinks, pageIds.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const problems = [...local.problems, ...serverProblems]
  const imgMap = useMemo(() => Object.fromEntries(images.filter(i => i.preview).map(i => [i.id, { src: i.preview!, width: i.width, height: i.height }])), [images])
  const html = useMemo(() => renderPage(data.render, { id: page.id, path: details.path, title: details.title || page.title, seoTitle: details.seoTitle, seoDescription: details.seoDescription, blocks: local.blocks }, {
    pages: data.pages.filter(p => !p.hidden).map(p => ({ id: p.id, path: p.path, title: p.id === page.id ? details.title : p.title, inMenu: p.id === page.id ? details.inMenu : p.in_menu })),
    images: imgMap, sessions: data.sessions, social: data.social, today: new Date().toISOString().slice(0, 10), mode: 'preview',
  }), [data, page.id, page.title, details, local.blocks, imgMap])

  const set = (i: number, b: Block) => { setBlocks(bs => bs.map((x, j) => (j === i ? b : x))); setDirty(true); setServerProblems([]) }
  const moveBlock = (i: number, d: -1 | 1) => setBlocks(bs => { const n = [...bs]; const j = i + d; if (j < 0 || j >= n.length) return bs; [n[i], n[j]] = [n[j], n[i]]; setDirty(true); return n })
  const add = (t: BlockType) => { setBlocks(bs => [...bs, emptyBlock(t)]); setDirty(true) }
  const remove = (i: number) => { setBlocks(bs => bs.filter((_, j) => j !== i)); setDirty(true) }
  const setD = (k: keyof typeof details, v: string | boolean) => { setDetails(d => ({ ...d, [k]: v })); setDirty(true) }

  async function save() {
    setBusy(true); setMsg('')
    const r = await impactFetch('/api/impact/website', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: site.id, action: 'save', page: page.id, blocks, details }) })
    const j = await json(r)
    setBusy(false)
    if (!r.ok) { setServerProblems(j.problems ?? []); setMsg(j.error ?? 'That couldn’t be saved.'); return }
    setDirty(false); onSaved()
  }
  const problemFor = (id: string) => problems.filter(p => p.blockId === id)
  const isHome = page.path === ''

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12, alignItems: 'start' }}>
      <div style={{ display: 'grid', gap: 10 }}>
        <Card style={{ padding: 12 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 900, color: TP_DARK, flex: 1 }}>{details.title || page.title}</span>
            <a href={`/api/impact/website/preview?site=${site.id}&page=${page.id}`} target="_blank" rel="noopener noreferrer" style={small} onClick={e => { if (dirty) { e.preventDefault(); setMsg('Save first, then Preview shows your changes.') } }}><Eye size={12} /> Preview</a>
            <button onClick={save} disabled={busy || !dirty} style={{ ...buttonPrimary, padding: '6px 12px', fontSize: 12, opacity: busy || !dirty ? 0.55 : 1 }}><Save size={12} /> {busy ? 'Saving…' : dirty ? 'Save draft' : 'Saved'}</button>
          </div>
          {msg && <div role="alert" style={{ fontSize: 12, color: TP_RED, fontWeight: 700, marginTop: 6 }}>{msg}</div>}
          {problems.length > 0 && <div style={{ fontSize: 11.5, color: TP_RED, fontWeight: 700, marginTop: 6 }}>{problems.length} {problems.length === 1 ? 'thing needs' : 'things need'} fixing before this can be saved.</div>}
        </Card>

        {blocks.map((b, i) => (
          <Card key={b.id} style={{ padding: 12, opacity: b.hidden ? 0.6 : 1, borderLeft: problemFor(b.id).length ? `4px solid ${TP_RED}` : undefined }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 8 }}>
              <span style={{ fontSize: 10.5, fontWeight: 900, color: '#8A847E', letterSpacing: 0.4, flex: 1 }}>{BLOCK_LABELS[b.type].toUpperCase()}{b.hidden ? ' · HIDDEN' : ''}</span>
              <button aria-label="Move up" onClick={() => moveBlock(i, -1)} disabled={i === 0} style={{ ...small, padding: 4 }}><ArrowUp size={11} /></button>
              <button aria-label="Move down" onClick={() => moveBlock(i, 1)} disabled={i === blocks.length - 1} style={{ ...small, padding: 4 }}><ArrowDown size={11} /></button>
              <button aria-label={b.hidden ? 'Show' : 'Hide'} onClick={() => set(i, { ...b, hidden: !b.hidden } as Block)} style={{ ...small, padding: 4 }}>{b.hidden ? <Eye size={11} /> : <EyeOff size={11} />}</button>
              <button aria-label="Remove" onClick={() => remove(i)} style={{ ...small, padding: 4, color: TP_RED }}><Trash2 size={11} /></button>
            </div>
            <BlockForm block={b} onChange={nb => set(i, nb)} data={data} images={images} onImagesChanged={onImagesChanged} />
            <LayoutRow block={b} onChange={nb => set(i, nb)} />
            {problemFor(b.id).map((p, k) => <div key={k} role="alert" style={{ fontSize: 11.5, color: TP_RED, fontWeight: 700, marginTop: 6 }}>{p.message}</div>)}
          </Card>
        ))}
        <Card style={{ padding: 12 }}>
          <div style={{ fontSize: 10.5, fontWeight: 900, color: '#8A847E', marginBottom: 6 }}>ADD A BLOCK</div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {BLOCK_TYPES.map(t => <button key={t} onClick={() => add(t)} style={small}><Plus size={11} /> {BLOCK_LABELS[t]}</button>)}
          </div>
        </Card>

        <Card style={{ padding: 12 }}>
          <div style={{ fontSize: 10.5, fontWeight: 900, color: '#8A847E', marginBottom: 8 }}>PAGE DETAILS</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label><span style={formLabel}>Name in the menu</span><input value={details.title} maxLength={LIMITS.pageTitle} onChange={e => setD('title', e.target.value)} style={formField} /></label>
            <label><span style={formLabel}>Address</span><input value={isHome ? '(home page)' : details.path} disabled={isHome} onChange={e => setD('path', slugify(e.target.value))} style={formField} /></label>
          </div>
          <div style={{ display: 'flex', gap: 14, marginTop: 8, fontSize: 12 }}>
            <label><input type="checkbox" checked={details.inMenu} onChange={e => setD('inMenu', e.target.checked)} /> In the menu</label>
            {!isHome && <label><input type="checkbox" checked={details.hidden} onChange={e => setD('hidden', e.target.checked)} /> Hidden (not published)</label>}
          </div>
          <label style={{ display: 'block', marginTop: 10 }}><span style={formLabel}>Search title · {details.seoTitle.length}/{LIMITS.seoTitle}</span>
            <input value={details.seoTitle} maxLength={LIMITS.seoTitle} onChange={e => setD('seoTitle', e.target.value)} placeholder={`${details.title} · ${site.name}`} style={formField} /></label>
          <label style={{ display: 'block', marginTop: 8 }}><span style={formLabel}>Search description · {details.seoDescription.length}/{LIMITS.seoDescription}</span>
            <textarea value={details.seoDescription} maxLength={LIMITS.seoDescription} rows={2} onChange={e => setD('seoDescription', e.target.value)} style={{ ...formField, resize: 'vertical' }} /></label>
          <div aria-label="How it may look in Google" style={{ marginTop: 8, border: '1px solid #EFEBE6', borderRadius: 8, padding: '8px 10px', fontFamily: 'Arial, sans-serif' }}>
            <div style={{ fontSize: 11, color: '#202124' }}>{site.publicUrl.replace(/^https:\/\//, '')}{details.path}</div>
            <div style={{ fontSize: 16, color: '#1a0dab' }}>{details.seoTitle || `${details.title} · ${site.name}`}</div>
            <div style={{ fontSize: 12, color: '#4d5156' }}>{details.seoDescription || 'Add a description: one or two sentences about this page.'}</div>
          </div>
          {site.noindex && <div style={hint}>This site is on a private preview address and is kept out of search engines.</div>}
        </Card>
      </div>

      <Card style={{ padding: 12, position: 'sticky', top: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
          <span style={{ fontSize: 12.5, fontWeight: 900, color: TP_DARK, flex: 1 }}>Live preview{dirty ? ' (unsaved)' : ''}</span>
          {(['mobile', 'desktop'] as const).map(d => <button key={d} onClick={() => setDevice(d)} style={{ ...small, background: device === d ? '#F0EBE5' : '#fff' }}>{d === 'mobile' ? 'Phone' : 'Desktop'}</button>)}
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', background: '#F4F2EF', borderRadius: 10, padding: 8 }}>
          <iframe title="Page preview" sandbox="" srcDoc={html} style={{ width: device === 'mobile' ? 375 : '100%', maxWidth: '100%', height: 680, border: '1px solid #E7E2DC', borderRadius: device === 'mobile' ? 18 : 6, background: '#fff' }} />
        </div>
      </Card>
    </div>
  )
}

function LinkPicker({ value, onChange, data }: { value: Link | null; onChange: (l: Link | null) => void; data: SiteData }) {
  const kind = value?.kind ?? ''
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <select value={kind} onChange={e => {
        const k = e.target.value
        onChange(k === 'page' ? { kind: 'page', page: data.pages[0]?.id ?? '' } : k === 'url' ? { kind: 'url', url: '' } : k === 'anchor' ? { kind: 'anchor', anchor: '' } : k === 'join' || k === 'app' ? { kind: k } : null)
      }} style={formField}>
        <option value="">No link</option>
        <option value="page">A page on this site</option>
        <option value="anchor">A section of this page</option>
        <option value="url">A web address, email or phone</option>
        {data.site.portalLinks && <option value="join">Join (sign-up page)</option>}
        {data.site.portalLinks && <option value="app">Parent app</option>}
      </select>
      {value?.kind === 'page' && <select value={value.page} onChange={e => onChange({ kind: 'page', page: e.target.value })} style={formField}>{data.pages.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select>}
      {value?.kind === 'anchor' && <input value={value.anchor} placeholder="the section’s anchor name, e.g. sessions" maxLength={40} onChange={e => onChange({ kind: 'anchor', anchor: slugify(e.target.value) })} style={formField} />}
      {value?.kind === 'url' && <input value={value.url} placeholder="https://… or mailto:… or tel:…" maxLength={LIMITS.url} onChange={e => onChange({ kind: 'url', url: e.target.value })} style={formField} />}
    </div>
  )
}

function ImagePick({ media, alt, onChange, images, siteId, onImagesChanged }: { media: string | null; alt: string; onChange: (m: string | null, alt: string) => void; images: Img[]; siteId: string; onImagesChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const img = images.find(i => i.id === media)
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <button onClick={() => setOpen(true)} style={{ all: 'unset', cursor: 'pointer', width: 96, height: 64, borderRadius: 8, border: '1px dashed #D9D3CC', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', background: '#F7F5F2', flexShrink: 0 }}>
        {img?.preview ? <img src={img.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <ImagePlus size={18} color="#8A847E" />}
      </button>
      <label style={{ flex: 1 }}><span style={formLabel}>Alt text (required)</span><input value={alt} maxLength={LIMITS.alt} onChange={e => onChange(media, e.target.value)} placeholder="What the photo shows" style={formField} /></label>
      {open && <Modal title="Choose a photo" onClose={() => setOpen(false)} wide>
        <Photos siteId={siteId} images={images} canWithdraw={false} onChanged={onImagesChanged} onPick={i => { onChange(i.id, alt || i.alt); setOpen(false) }} />
      </Modal>}
    </div>
  )
}

/** Where a block sits: its background band, a column of a two-column row, centred, and an anchor name for in-page links. */
function LayoutRow({ block: b, onChange }: { block: Block; onChange: (b: Block) => void }) {
  const sel: React.CSSProperties = { ...formField, width: 'auto', fontSize: 11.5, padding: '4px 6px' }
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, paddingTop: 8, borderTop: '1px dashed #EEE9E3', fontSize: 11, color: '#8A847E' }}>
      <span style={{ fontWeight: 800 }}>LAYOUT</span>
      <select aria-label="Background" value={b.band ?? ''} onChange={e => onChange({ ...b, band: (e.target.value || undefined) as Block['band'] })} style={sel}><option value="">Background: page</option>{BANDS.map(x => <option key={x} value={x}>Background: {x}</option>)}</select>
      <select aria-label="Column" value={b.column ?? ''} onChange={e => onChange({ ...b, column: (e.target.value || undefined) as Block['column'] })} style={sel}><option value="">Full width</option><option value="left">Left column</option><option value="right">Right column</option></select>
      <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={b.align === 'center'} onChange={e => onChange({ ...b, align: e.target.checked ? 'center' : undefined })} /> Centred</label>
      <input aria-label="Anchor name" value={b.anchor ?? ''} placeholder="anchor (for #links)" maxLength={40} onChange={e => onChange({ ...b, anchor: slugify(e.target.value) || undefined })} style={{ ...sel, width: 150 }} />
    </div>
  )
}

function ButtonsEditor({ value, onChange, data }: { value: ButtonSpec[]; onChange: (v: ButtonSpec[]) => void; data: SiteData }) {
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {value.map((btn, i) => <div key={i} style={{ border: '1px solid #EFEBE6', borderRadius: 8, padding: 8, display: 'grid', gap: 5 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <input value={btn.label} maxLength={LIMITS.label} placeholder="Button words" onChange={e => onChange(value.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} style={formField} />
          <select value={btn.style} onChange={e => onChange(value.map((x, j) => j === i ? { ...x, style: e.target.value as ButtonSpec['style'] } : x))} style={{ ...formField, width: 'auto' }}>{BUTTON_STYLES.map(x => <option key={x} value={x}>{x}</option>)}</select>
          <button aria-label="Remove button" onClick={() => onChange(value.filter((_, j) => j !== i))} style={{ ...small, padding: 5, color: TP_RED }}><Trash2 size={11} /></button>
        </div>
        <LinkPicker value={btn.link} onChange={l => onChange(value.map((x, j) => j === i ? { ...x, link: l } : x))} data={data} />
      </div>)}
      {value.length < LIMITS.buttons && <button onClick={() => onChange([...value, { label: '', link: null, style: 'primary' }])} style={small}><Plus size={11} /> Add a button</button>}
    </div>
  )
}

/** "To be confirmed" (e.g. a figure to check with Harry): shown on the page as such, and never published to a public site. */
function ConfirmFlag({ on, note, onChange }: { on?: boolean; note?: string; onChange: (on: boolean, note: string) => void }) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: 11.5 }}>
      <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontWeight: 700, color: on ? '#7A5200' : '#8A847E' }}><input type="checkbox" checked={!!on} onChange={e => onChange(e.target.checked, note ?? '')} /> To be confirmed</label>
      {on && <input value={note ?? ''} maxLength={LIMITS.note} placeholder="Who to check with" onChange={e => onChange(true, e.target.value)} style={{ ...formField, width: 200, fontSize: 11.5, padding: '4px 6px', background: '#FFF8E5' }} />}
    </div>
  )
}

function BlockForm({ block: b, onChange, data, images, onImagesChanged }: { block: Block; onChange: (b: Block) => void; data: SiteData; images: Img[]; onImagesChanged: () => void }) {
  const markup = <div style={hint}>**bold**, _italic_, [words](https://…) or [words](#section) for a link, and lines starting “- ” for a list. A blank line starts a new paragraph.</div>
  const area = (value: string, set: (v: string) => void, rows = 3, max = LIMITS.text, ph = '') => <textarea value={value} rows={rows} maxLength={max} placeholder={ph} onChange={e => set(e.target.value)} style={{ ...formField, resize: 'vertical' }} />
  const input = (value: string, set: (v: string) => void, ph: string, max = LIMITS.heading) => <input value={value} maxLength={max} placeholder={ph} onChange={e => set(e.target.value)} style={formField} />
  switch (b.type) {
    case 'hero': return <div style={{ display: 'grid', gap: 8 }}>
      {b.photoRemoved && <div style={{ fontSize: 11.5, color: TP_RED, fontWeight: 700 }}>Photo removed (consent withdrawn). Choose another or leave it without a photo.</div>}
      <ImagePick media={b.media} alt={b.alt} images={images} siteId={data.site.id} onImagesChanged={onImagesChanged} onChange={(m, alt) => onChange({ ...b, media: m, alt, photoRemoved: undefined })} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>{input(b.kicker, v => onChange({ ...b, kicker: v }), 'Small line above (optional)', LIMITS.kicker)}{input(b.pill, v => onChange({ ...b, pill: v }), 'Pill note (optional)', 200)}</div>
      {input(b.title, v => onChange({ ...b, title: v }), 'Main title (put **words** in stars for the accent colour)', LIMITS.heroTitle)}
      {area(b.sub, v => onChange({ ...b, sub: v }), 3, LIMITS.heroSub, 'A sentence or two under the title')}
      <ButtonsEditor value={b.buttons} onChange={v => onChange({ ...b, buttons: v })} data={data} />
      {input(b.note, v => onChange({ ...b, note: v }), 'A short note under the buttons (optional)', 300)}
      <div style={{ display: 'flex', gap: 12, fontSize: 12 }}>
        <label><input type="radio" checked={b.size === 'large'} onChange={() => onChange({ ...b, size: 'large' })} /> Large</label>
        <label><input type="radio" checked={b.size === 'small'} onChange={() => onChange({ ...b, size: 'small' })} /> Small</label>
        <label><input type="checkbox" checked={b.crumb} onChange={e => onChange({ ...b, crumb: e.target.checked })} /> “Home · page” line</label>
      </div></div>
    case 'heading': return <div style={{ display: 'grid', gap: 6 }}>
      {input(b.eyebrow ?? '', v => onChange({ ...b, eyebrow: v || undefined }), 'Small line above (optional)', LIMITS.kicker)}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 8, alignItems: 'center' }}>
        {input(b.text, v => onChange({ ...b, text: v }), 'Heading')}
        <select value={b.level} onChange={e => onChange({ ...b, level: e.target.value === '3' ? 3 : 2 })} style={{ ...formField, width: 'auto' }}><option value={2}>Section</option><option value={3}>Sub-section</option></select>
        <label style={{ fontSize: 12 }}><input type="checkbox" checked={!!b.big} onChange={e => onChange({ ...b, big: e.target.checked || undefined })} /> Big</label>
      </div></div>
    case 'text': return <div>{area(b.text, v => onChange({ ...b, text: v }), 5)}{markup}
      <select value={b.style ?? 'plain'} onChange={e => onChange({ ...b, style: e.target.value === 'plain' ? undefined : e.target.value as typeof b.style })} style={{ ...formField, width: 'auto', marginTop: 6 }}>{TEXT_STYLES.map(x => <option key={x} value={x}>{{ plain: 'Normal text', lead: 'Large intro text', small: 'Small print', ticks: 'Ticked list', chips: 'Tags', lines: 'Contact lines (✉️ / 📞 first)' }[x]}</option>)}</select></div>
    case 'image': return <div style={{ display: 'grid', gap: 8 }}>
      {b.photoRemoved && <div style={{ fontSize: 11.5, color: TP_RED, fontWeight: 700 }}>Photo removed (consent withdrawn). Choose another or remove this block.</div>}
      <ImagePick media={b.media} alt={b.alt} images={images} siteId={data.site.id} onImagesChanged={onImagesChanged} onChange={(m, alt) => onChange({ ...b, media: m, alt, photoRemoved: undefined })} />
      {input(b.caption, v => onChange({ ...b, caption: v }), 'Caption (optional)', LIMITS.caption)}</div>
    case 'button': return <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 6 }}>{input(b.label, v => onChange({ ...b, label: v }), 'Button words', LIMITS.label)}
        <select value={b.style ?? 'primary'} onChange={e => onChange({ ...b, style: e.target.value === 'primary' ? undefined : e.target.value as typeof b.style })} style={{ ...formField, width: 'auto' }}>{BUTTON_STYLES.map(x => <option key={x} value={x}>{x}</option>)}</select></div>
      <LinkPicker value={b.link} onChange={l => onChange({ ...b, link: l })} data={data} /></div>
    case 'cards': {
      const style = b.style ?? 'plain'
      const setItem = (i: number, patch: Partial<typeof b.items[number]>) => onChange({ ...b, items: b.items.map((x, j) => j === i ? { ...x, ...patch } : x) })
      return <div style={{ display: 'grid', gap: 10 }}>
        <select value={style} onChange={e => onChange({ ...b, style: e.target.value === 'plain' ? undefined : e.target.value as typeof b.style })} style={{ ...formField, width: 'auto' }}>{CARD_STYLES.map(x => <option key={x} value={x}>{{ plain: 'Cards', icon: 'Cards with icons', number: 'Numbered cards', person: 'People', quote: 'Quotes', step: 'Steps', doc: 'Document links' }[x]}</option>)}</select>
        {b.items.map((c, i) => <div key={i} style={{ border: `1px solid ${c.unconfirmed ? '#F3D48B' : '#EFEBE6'}`, background: c.unconfirmed ? '#FFFBEF' : undefined, borderRadius: 10, padding: 10, display: 'grid', gap: 6 }}>
          <div style={{ display: 'flex', gap: 6 }}>{input(c.title, v => setItem(i, { title: v }), style === 'quote' ? 'Who said it' : style === 'person' ? 'Name' : `Card ${i + 1} title`, LIMITS.cardTitle)}
            <button aria-label="Remove card" onClick={() => onChange({ ...b, items: b.items.filter((_, j) => j !== i) })} style={{ ...small, padding: 5, color: TP_RED }}><Trash2 size={11} /></button></div>
          {(style === 'person' || style === 'doc') && input(c.subtitle ?? '', v => setItem(i, { subtitle: v || undefined }), style === 'person' ? 'Role' : 'Small line', 120)}
          {style === 'step' && input(c.kicker ?? '', v => setItem(i, { kicker: v || undefined }), 'Small line above, e.g. WEEKS 1 & 2', LIMITS.kicker)}
          {(style === 'number' || style === 'person') && input(c.number ?? '', v => setItem(i, { number: v || undefined }), style === 'person' ? 'Initials' : 'Number, e.g. 01', 8)}
          {(style === 'icon' || style === 'doc') && <select value={c.icon ?? ''} onChange={e => setItem(i, { icon: e.target.value || undefined })} style={{ ...formField, width: 'auto' }}><option value="">No icon</option>{CARD_ICONS.map(x => <option key={x} value={x}>{x}</option>)}</select>}
          {area(c.text, v => setItem(i, { text: v }), 2, LIMITS.cardText, style === 'quote' ? 'The quote' : 'Text')}
          {style === 'plain' && <ImagePick media={c.media} alt={c.alt} images={images} siteId={data.site.id} onImagesChanged={onImagesChanged} onChange={(m, alt) => setItem(i, { media: m, alt, photoRemoved: undefined })} />}
          {(style === 'plain' || style === 'doc') && <LinkPicker value={c.link} onChange={l => setItem(i, { link: l })} data={data} />}
          <ConfirmFlag on={c.unconfirmed} note={c.note} onChange={(on, note) => setItem(i, { unconfirmed: on || undefined, note: on ? note : undefined })} />
        </div>)}
        {b.items.length < LIMITS.cards && <button onClick={() => onChange({ ...b, items: [...b.items, { title: '', text: '', media: null, alt: '', link: null }] })} style={small}><Plus size={11} /> Add a card</button>}</div>
    }
    case 'faq': return <div style={{ display: 'grid', gap: 8 }}>
      {b.items.map((q, i) => <div key={i} style={{ display: 'grid', gap: 4 }}>
        <div style={{ display: 'flex', gap: 6 }}>{input(q.q, v => onChange({ ...b, items: b.items.map((x, j) => j === i ? { ...x, q: v } : x) }), 'Question', LIMITS.q)}
          <button aria-label="Remove question" onClick={() => onChange({ ...b, items: b.items.filter((_, j) => j !== i) })} style={{ ...small, padding: 5, color: TP_RED }}><Trash2 size={11} /></button></div>
        {area(q.a, v => onChange({ ...b, items: b.items.map((x, j) => j === i ? { ...x, a: v } : x) }), 2, LIMITS.a, 'Answer')}</div>)}
      {b.items.length < LIMITS.faq && <button onClick={() => onChange({ ...b, items: [...b.items, { q: '', a: '' }] })} style={small}><Plus size={11} /> Add a question</button>}</div>
    case 'stats': return <div style={{ display: 'grid', gap: 6 }}>
      <select value={b.style ?? 'tiles'} onChange={e => onChange({ ...b, style: e.target.value === 'tiles' ? undefined : e.target.value as typeof b.style })} style={{ ...formField, width: 'auto' }}>{STATS_STYLES.map(x => <option key={x} value={x}>{{ tiles: 'Tiles', band: 'A row with dividers', list: 'A list', chips: 'Small boxes' }[x]}</option>)}</select>
      {b.items.map((st, i) => <div key={i} style={{ display: 'grid', gap: 4, border: `1px solid ${st.unconfirmed ? '#F3D48B' : '#EFEBE6'}`, background: st.unconfirmed ? '#FFFBEF' : undefined, borderRadius: 8, padding: 6 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr auto', gap: 6 }}>
          {input(st.value, v => onChange({ ...b, items: b.items.map((x, j) => j === i ? { ...x, value: v } : x) }), '86%', LIMITS.statValue)}
          {input(st.label, v => onChange({ ...b, items: b.items.map((x, j) => j === i ? { ...x, label: v } : x) }), 'What it measures', LIMITS.statLabel)}
          {input(st.url, v => onChange({ ...b, items: b.items.map((x, j) => j === i ? { ...x, url: v } : x) }), 'Source link (optional)', LIMITS.url)}
          <button aria-label="Remove figure" onClick={() => onChange({ ...b, items: b.items.filter((_, j) => j !== i) })} style={{ ...small, padding: 5, color: TP_RED }}><Trash2 size={11} /></button></div>
        <ConfirmFlag on={st.unconfirmed} note={st.note} onChange={(on, note) => onChange({ ...b, items: b.items.map((x, j) => j === i ? { ...x, unconfirmed: on || undefined, note: on ? note : undefined } : x) })} />
      </div>)}
      {b.items.length < LIMITS.stats && <button onClick={() => onChange({ ...b, items: [...b.items, { value: '', label: '', url: '' }] })} style={small}><Plus size={11} /> Add a figure</button>}
      {input(b.sources ?? '', v => onChange({ ...b, sources: v || undefined }), 'Where the figures come from (optional)', LIMITS.sources)}</div>
    case 'quote': return <div style={{ display: 'grid', gap: 6 }}>
      {b.quotes.map((q, i) => <div key={i} style={{ display: 'flex', gap: 6 }}>{area(q, v => onChange({ ...b, quotes: b.quotes.map((x, j) => j === i ? v : x) }), 2, LIMITS.quote, 'The quote')}
        {b.quotes.length > 1 && <button aria-label="Remove" onClick={() => onChange({ ...b, quotes: b.quotes.filter((_, j) => j !== i) })} style={{ ...small, padding: 5, color: TP_RED }}><Trash2 size={11} /></button>}</div>)}
      {b.quotes.length < LIMITS.quotes && <button onClick={() => onChange({ ...b, quotes: [...b.quotes, ''] })} style={small}><Plus size={11} /> Add a paragraph</button>}
      {input(b.who, v => onChange({ ...b, who: v }), 'Who said it', 160)}
      <ConfirmFlag on={b.unconfirmed} note={b.note} onChange={(on, note) => onChange({ ...b, unconfirmed: on || undefined, note: on ? note : undefined })} /></div>
    case 'callout': return <div style={{ display: 'grid', gap: 6 }}>
      <select value={b.style} onChange={e => onChange({ ...b, style: e.target.value as typeof b.style })} style={{ ...formField, width: 'auto' }}>{CALLOUT_STYLES.map(x => <option key={x} value={x}>{{ red: 'Brand colour', dark: 'Dark', light: 'Light', card: 'White card' }[x]}</option>)}</select>
      {input(b.kicker, v => onChange({ ...b, kicker: v }), 'Small line above (optional)', LIMITS.kicker)}
      {input(b.title, v => onChange({ ...b, title: v }), 'Title')}
      {area(b.text, v => onChange({ ...b, text: v }), 3)}{markup}
      <ButtonsEditor value={b.buttons} onChange={v => onChange({ ...b, buttons: v })} data={data} />
      {input(b.small, v => onChange({ ...b, small: v }), 'Small print under the buttons (optional)', 300)}</div>
    case 'logos': return <div style={{ display: 'grid', gap: 8 }}>
      {input(b.title, v => onChange({ ...b, title: v }), 'Title, e.g. PARTNERS (optional)')}
      {b.items.map((l, i) => <div key={i} style={{ border: '1px solid #EFEBE6', borderRadius: 8, padding: 8, display: 'grid', gap: 5 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}><div style={{ flex: 1 }}><ImagePick media={l.media} alt={l.alt} images={images} siteId={data.site.id} onImagesChanged={onImagesChanged} onChange={(m, alt) => onChange({ ...b, items: b.items.map((x, j) => j === i ? { ...x, media: m, alt, photoRemoved: undefined } : x) })} /></div>
          <button aria-label="Remove logo" onClick={() => onChange({ ...b, items: b.items.filter((_, j) => j !== i) })} style={{ ...small, padding: 5, color: TP_RED }}><Trash2 size={11} /></button></div>
        <LinkPicker value={l.link} onChange={lk => onChange({ ...b, items: b.items.map((x, j) => j === i ? { ...x, link: lk } : x) })} data={data} /></div>)}
      {b.items.length < LIMITS.logos && <button onClick={() => onChange({ ...b, items: [...b.items, { media: null, alt: '', link: null }] })} style={small}><Plus size={11} /> Add a logo</button>}</div>
    case 'form': return <div>{area(b.intro, v => onChange({ ...b, intro: v }), 2, LIMITS.intro, 'A line above the form (optional)')}
      <div style={hint}>Messages go to this website’s own inbox, set up by Lumio. Visitors see a phone number if a message can’t send{data.render.fallbackPhone ? ` (${data.render.fallbackPhone})` : ''}.</div></div>
    case 'sessions': return <div>{area(b.intro, v => onChange({ ...b, intro: v }), 2, LIMITS.intro, 'A line above the sessions (optional)')}
      <div style={hint}>Lists your community sessions from Venues ({data.sessions.filter(x => x.status === 'running').length} running) as they are when you publish.</div></div>
    case 'notice': return <div style={{ display: 'grid', gap: 6 }}>{input(b.title ?? '', v => onChange({ ...b, title: v || undefined }), 'Title (optional)')}
      {area(b.text, v => onChange({ ...b, text: v }), 2, LIMITS.notice, 'The notice')}
      <label><span style={formLabel}>Show until (optional: it hides itself after this day)</span><input type="date" value={b.until} onChange={e => onChange({ ...b, until: e.target.value })} style={{ ...formField, width: 'auto' }} /></label></div>
    case 'social': return <div style={hint}>Shows your social links from Settings → Organisation.</div>
  }
}

// ── Add a page ──────────────────────────────────────────────────────────────
function AddPage({ siteId, onClose, onDone }: { siteId: string; onClose: () => void; onDone: (id: string) => void }) {
  const [title, setTitle] = useState('')
  const [path, setPath] = useState('')
  const [touched, setTouched] = useState(false)
  const [err, setErr] = useState('')
  const addr = touched ? path : slugify(title)
  async function go() {
    const r = await impactFetch('/api/impact/website', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: siteId, action: 'create', title, path: addr }) })
    const j = await json(r)
    if (!r.ok) { setErr(j.error ?? 'That page couldn’t be added.'); return }
    onDone(j.page.id)
  }
  return (
    <Modal title="Add a page" onClose={onClose}>
      <div style={{ display: 'grid', gap: 10 }}>
        <label><span style={formLabel}>Name in the menu</span><input value={title} maxLength={LIMITS.pageTitle} onChange={e => setTitle(e.target.value)} style={formField} autoFocus /></label>
        <label><span style={formLabel}>Address</span><input value={addr} onChange={e => { setTouched(true); setPath(slugify(e.target.value)) }} style={formField} /></label>
        <div style={hint}>The page starts as a draft: it isn’t on the live site until you publish.</div>
        {err && <div role="alert" style={{ color: TP_RED, fontSize: 12, fontWeight: 700 }}>{err}</div>}
        <div><button onClick={go} disabled={!title.trim() || !addr} style={buttonPrimary}><Plus size={13} /> Add the page</button></div>
      </div>
    </Modal>
  )
}

// ── Publish ─────────────────────────────────────────────────────────────────
function PublishDialog({ data, images, changed, onClose, onDone }: { data: SiteData; images: Img[]; changed: number; onClose: () => void; onDone: (t: string) => void }) {
  const [note, setNote] = useState('')
  // What isn't confirmed yet: fine on a private preview address, refused on a public site.
  const visible = data.pages.filter(p => !p.hidden)
  const unconfirmed = visible.flatMap(p => unconfirmedItems(p.draft ?? []).map(u => ({ ...u, page: p.title })))
  const used = new Set(visible.flatMap(p => JSON.stringify(p.draft ?? []).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? []))
  const pendingPhotos = images.filter(i => i.consent_pending && !i.withdrawn_at && used.has(i.id))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const live = data.pages.filter(p => !p.hidden).length
  async function go() {
    setBusy(true); setErr('')
    const r = await impactFetch('/api/impact/website', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: data.site.id, action: 'publish', note }) })
    const j = await json(r)
    setBusy(false)
    if (!r.ok) { setErr(j.error ?? 'It couldn’t be published.'); return }
    onDone(`Published to ${data.site.name}.`)
  }
  return (
    <Modal title={`Publish ${changed || live} ${(changed || live) === 1 ? 'page' : 'pages'} to ${data.site.name}?`} onClose={onClose}>
      <div style={{ background: data.site.colour, color: '#fff', borderRadius: 8, padding: '7px 10px', fontSize: 12.5, fontWeight: 900, marginBottom: 10 }}>{data.site.name}{data.site.note ? `: ${data.site.note}` : ''}</div>
      <div style={{ fontSize: 12.5, color: TP_DARK, lineHeight: 1.5 }}>Every visible page goes live together at <b>{data.site.publicUrl}</b>. The previous version is kept, so you can switch back from the Publish log.</div>
      {(unconfirmed.length > 0 || pendingPhotos.length > 0) && <div style={{ marginTop: 10, background: '#FFF8E5', border: '1px solid #F3D48B', borderRadius: 8, padding: '8px 10px', fontSize: 12, color: '#5F4207', lineHeight: 1.5 }}>
        {pendingPhotos.length > 0 && <div><b>{pendingPhotos.length} {pendingPhotos.length === 1 ? 'photo still needs' : 'photos still need'} photo consent confirming</b> ({[...new Set(pendingPhotos.map(i => i.consent_note).filter(Boolean))].join('; ') || 'see Photos'}).</div>}
        {unconfirmed.length > 0 && <div><b>{unconfirmed.length} {unconfirmed.length === 1 ? 'figure or quote is' : 'figures or quotes are'} marked “to be confirmed”</b>{[...new Set(unconfirmed.map(u => u.note).filter(Boolean))].length ? ` (${[...new Set(unconfirmed.map(u => u.note).filter(Boolean))].join('; ')})` : ''}, and show on the page as such.</div>}
        <div style={{ marginTop: 4 }}>{data.site.noindex ? 'Fine on this private preview address. A public site won’t publish until they’re confirmed.' : 'This site is public, so it won’t publish until they’re confirmed.'}</div>
      </div>}
      <label style={{ display: 'block', marginTop: 10 }}><span style={formLabel}>Note (optional)</span><input value={note} maxLength={200} onChange={e => setNote(e.target.value)} placeholder="What changed" style={formField} /></label>
      {err && <div role="alert" style={{ color: TP_RED, fontSize: 12, fontWeight: 700, marginTop: 8 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button onClick={go} disabled={busy} style={buttonPrimary}><Send size={13} /> {busy ? 'Publishing…' : `Publish to ${data.site.name}`}</button>
        <button onClick={onClose} disabled={busy} style={buttonSecondary}>Not yet</button>
      </div>
    </Modal>
  )
}

// ── History ─────────────────────────────────────────────────────────────────
function HistoryView({ data, page, onRestored }: { data: SiteData; page: PageRow; onRestored: (t: string) => void }) {
  const [versions, setVersions] = useState<{ id: string; kind: string; title: string; created_at: string; by: string; restored_from: string | null }[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    impactFetch(`/api/impact/website/history?site=${data.site.id}&page=${page.id}`).then(async r => { const j = await json(r); if (r.ok) setVersions(j.versions); else setErr(j.error ?? 'The history couldn’t be loaded.') })
  }, [data.site.id, page.id])
  async function restore(id: string) {
    setBusy(id); setErr('')
    const r = await impactFetch('/api/impact/website', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: data.site.id, action: 'restore', version: id }) })
    const j = await json(r)
    setBusy(null)
    if (!r.ok) { setErr(j.error ?? 'It couldn’t be restored.'); return }
    onRestored(`Restored and published “${page.title}”.`)
  }
  return (
    <Card>
      <div style={{ fontSize: 13, fontWeight: 900, color: TP_DARK, marginBottom: 4 }}><History size={14} style={{ verticalAlign: '-2px' }} /> History: {page.title}</div>
      <div style={hint}>Every saved and published version of this page. “Restore this version” publishes it again straight away; the other pages stay as they are live. Nothing is ever deleted.</div>
      {err && <div role="alert" style={{ color: TP_RED, fontSize: 12, fontWeight: 700, marginTop: 6 }}>{err}</div>}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginTop: 8 }}>
        <tbody>
          {(versions ?? []).map(v => (
            <tr key={v.id} style={{ borderTop: '1px solid #F0EBE5' }}>
              <td style={{ padding: '7px 4px' }}><Pill tone={v.kind === 'publish' ? 'green' : v.kind === 'restore' ? 'dark' : 'grey'}>{v.kind === 'save' ? 'SAVED' : v.kind === 'publish' ? 'PUBLISHED' : 'RESTORED'}</Pill></td>
              <td style={{ padding: '7px 4px', color: TP_DARK, fontWeight: 700 }}>{when(v.created_at)}{v.id === page.published_version_id ? ' · live now' : ''}</td>
              <td style={{ padding: '7px 4px', color: '#6B6560' }}>{v.by}</td>
              <td style={{ padding: '7px 4px', textAlign: 'right' }}>{v.id !== page.published_version_id && <button onClick={() => restore(v.id)} disabled={!!busy} style={small}><RotateCcw size={11} /> {busy === v.id ? 'Restoring…' : 'Restore this version'}</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {versions && !versions.length && <div style={hint}>No versions yet: save the page to start its history.</div>}
    </Card>
  )
}

// ── Publish log ─────────────────────────────────────────────────────────────
function PublishLog({ data, onChanged }: { data: SiteData; onChanged: (t: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const liveRelease = data.publishes.find(p => p.id === data.site.liveId)?.release
  async function back(id: string) {
    setBusy(id); setErr('')
    const r = await impactFetch('/api/impact/website', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: data.site.id, action: 'rollback', publish: id }) })
    const j = await json(r)
    setBusy(null)
    if (!r.ok) { setErr(j.error ?? 'It couldn’t be switched back.'); return }
    onChanged('Switched back to that copy of the site.')
  }
  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 900, color: TP_DARK, flex: 1 }}>Publish log: {data.site.name}</span>
        <a href={`/api/impact/website/download?site=${data.site.id}`} style={small}><Download size={12} /> Download site (ZIP)</a>
      </div>
      <div style={hint}>Every publish, restore and switch-back, with who and when. The last 10 copies of the site are kept, so you can switch back to any of them in a moment.</div>
      {err && <div role="alert" style={{ color: TP_RED, fontSize: 12, fontWeight: 700, marginTop: 6 }}>{err}</div>}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginTop: 8 }}>
        <tbody>
          {data.publishes.map(p => (
            <tr key={p.id} style={{ borderTop: '1px solid #F0EBE5', verticalAlign: 'top' }}>
              <td style={{ padding: '7px 4px' }}><Pill tone={!p.ok ? 'red' : p.kind === 'publish' ? 'green' : 'dark'}>{!p.ok ? 'FAILED' : p.kind === 'publish' ? 'PUBLISHED' : p.kind === 'restore' ? 'RESTORED' : 'SWITCHED BACK'}</Pill></td>
              <td style={{ padding: '7px 4px', color: TP_DARK, fontWeight: 700, whiteSpace: 'nowrap' }}>{when(p.at)}{p.release && p.release === liveRelease && p.id === data.site.liveId ? ' · live now' : ''}</td>
              <td style={{ padding: '7px 4px', color: '#6B6560' }}>{p.by}</td>
              <td style={{ padding: '7px 4px', color: '#6B6560' }}>{p.ok ? `${p.pages.length} ${p.pages.length === 1 ? 'page' : 'pages'}: ${p.pages.map(x => x.title).join(', ')}` : p.error}{p.note ? <div style={{ fontStyle: 'italic' }}>{p.note}</div> : null}</td>
              <td style={{ padding: '7px 4px', textAlign: 'right' }}>{p.ok && p.release && p.id !== data.site.liveId && <button onClick={() => back(p.id)} disabled={!!busy} style={small}><RotateCcw size={11} /> {busy === p.id ? 'Switching…' : 'Switch back to this'}</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!data.publishes.length && <div style={hint}>Nothing published yet.</div>}
    </Card>
  )
}

// ── Photos ──────────────────────────────────────────────────────────────────
function Photos({ siteId, hqId, images, canWithdraw, onChanged, onPick }: { siteId: string; hqId?: string; images: Img[]; canWithdraw: boolean; onChanged: () => void; onPick?: (i: Img) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [fileKey, setFileKey] = useState(0)   // clears the computer-file box when a Drive photo is picked
  const [alt, setAlt] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirm, setConfirm] = useState<Img | null>(null)
  async function upload() {
    if (!file) return
    setBusy(true); setMsg(null)
    const f = new FormData()
    f.append('site', siteId); f.append('file', file); f.append('alt', alt); if (consent) f.append('consent', 'yes')
    const r = await impactFetch('/api/impact/website/media', { method: 'POST', body: f })
    const j = await json(r)
    setBusy(false)
    if (!r.ok) { setMsg({ ok: false, text: j.error ?? 'That photo couldn’t be uploaded.' }); return }
    setFile(null); setAlt(''); setConsent(false); setMsg({ ok: true, text: 'Added to the library.' }); onChanged()
  }
  async function confirmConsent(i: Img) {
    const r = await impactFetch('/api/impact/website/media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: siteId, id: i.id, action: 'confirm-consent' }) })
    const j = await json(r)
    setMsg(r.ok ? { ok: true, text: 'Photo consent confirmed, and recorded with your name.' } : { ok: false, text: j.error ?? 'That couldn’t be saved.' })
    onChanged()
  }
  async function withdraw(i: Img) {
    // To the site's own organisation (the editor can be open on another org's site).
    const r = await impactFetch(`/api/impact/media/${i.id}/withdraw`, { method: 'POST', headers: hqId ? { [ORG_HEADER]: hqId } : {} })
    const j = await json(r)
    setConfirm(null)
    setMsg(r.ok ? { ok: true, text: `Withdrawn: removed from pages, history and every kept copy of the site${j.counts?.sitesRepublished ? ', and the site was republished' : ''}.` } : { ok: false, text: j.error ?? 'It couldn’t be withdrawn.' })
    onChanged()
  }
  return (
    <Card>
      <div style={{ fontSize: 13, fontWeight: 900, color: TP_DARK, marginBottom: 6 }}>Photo library</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
        {images.filter(i => !i.withdrawn_at).map(i => (
          <div key={i.id} style={{ border: '1px solid #EFEBE6', borderRadius: 8, overflow: 'hidden' }}>
            <button onClick={() => onPick?.(i)} disabled={!onPick} style={{ all: 'unset', cursor: onPick ? 'pointer' : 'default', display: 'block', width: '100%' }}>
              {i.preview && <img src={i.preview} alt={i.alt} style={{ width: '100%', height: 84, objectFit: i.source === 'import' && !i.consent_pending ? 'contain' : 'cover', background: '#F7F5F2', display: 'block' }} />}
            </button>
            <div style={{ fontSize: 10.5, color: '#6B6560', padding: '4px 6px', lineHeight: 1.3 }}>{i.alt}</div>
            {i.source === 'import' && <div style={{ fontSize: 10, color: '#8A847E', padding: '0 6px 4px' }}>Imported from the live site</div>}
            {i.consent_pending && <div style={{ margin: '0 6px 6px', background: '#FFF3CD', color: '#7A5200', borderRadius: 6, padding: '3px 6px', fontSize: 10.5, fontWeight: 800 }}>{i.consent_note || 'Photo consent to be confirmed'}{canWithdraw && !onPick && <button onClick={() => confirmConsent(i)} style={{ ...small, display: 'block', marginTop: 4, fontSize: 10.5, padding: '3px 7px' }}>Consent confirmed</button>}</div>}
            {canWithdraw && !onPick && <button onClick={() => setConfirm(i)} style={{ ...small, margin: '0 6px 6px', color: TP_RED, fontSize: 10.5 }}><ShieldAlert size={10} /> Withdraw photo</button>}
          </div>
        ))}
      </div>
      {!images.filter(i => !i.withdrawn_at).length && <div style={hint}>No photos yet.</div>}
      <div style={{ borderTop: '1px solid #F0EBE5', marginTop: 12, paddingTop: 10, display: 'grid', gap: 8 }}>
        <div style={{ fontSize: 11, fontWeight: 900, color: '#8A847E' }}>ADD A PHOTO</div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <input key={fileKey} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files?.[0] ?? null)} style={{ fontSize: 13, color: TP_DARK }} />
          <DriveButton target="photo" site={siteId} disabled={busy} onFile={f => { setFileKey(k => k + 1); setFile(f) }} />
        </div>
        <label><span style={formLabel}>Alt text: what the photo shows (required)</span><input value={alt} maxLength={250} onChange={e => setAlt(e.target.value)} style={formField} /></label>
        <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'flex-start' }}><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Everyone identifiable in this photo has given photo consent</label>
        <div style={hint}>Photos are resized (at most 2,000 px wide), saved as WebP and stripped of all hidden data such as location. Up to 10 MB.</div>
        <div><button onClick={upload} disabled={busy || !file || !alt.trim() || !consent} style={{ ...buttonPrimary, opacity: busy || !file || !alt.trim() || !consent ? 0.55 : 1 }}><Upload size={13} /> {busy ? 'Uploading…' : 'Upload'}</button></div>
        {msg && <div role="status" style={{ fontSize: 12, fontWeight: 700, color: msg.ok ? '#187A3C' : TP_RED }}>{msg.text}</div>}
      </div>
      {confirm && <Modal title="Withdraw this photo?" onClose={() => setConfirm(null)}>
        <div style={{ fontSize: 12.5, color: TP_DARK, lineHeight: 1.5 }}>For when someone withdraws their photo consent. The photo is deleted from the library, from every page and its history (a “photo removed” placeholder is left), from every kept copy of the site, and the live site is republished without it. This can’t be undone.</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}><button onClick={() => withdraw(confirm)} style={buttonPrimary}><ShieldAlert size={13} /> Withdraw photo</button><button onClick={() => setConfirm(null)} style={buttonSecondary}>Cancel</button></div>
      </Modal>}
    </Card>
  )
}
