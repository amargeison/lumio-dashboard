'use client'

// The Website editor's own address: /impact/<org>/editor, and deep links to a page,
// /impact/<org>/editor/<site>/<page> (no page: the home page). Full width, starting on the
// org's own site; the switcher lists every site the signed-in person can edit.
//
// Only the org's HQ, its admins and its website editors (with the website module on).
// Signed out: the same generic sign-in card as the portal (no org name or icon, so nobody
// can tell which orgs exist), coming back here afterwards. Anyone else: the same card as
// the portal shows them, whether or not the org exists.

import React, { use, useCallback, useEffect, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { ArrowLeft } from 'lucide-react'
import WebsiteTab from '@/app/tenproject/[slug]/_components/WebsiteTab'
import { TP_DARK, TP_PAPER, TP_RED } from '@/data/tenproject/demo-data'

type State = { kind: 'loading' } | { kind: 'signin' } | { kind: 'none'; email: string | null } | { kind: 'ok'; site: string | null }

async function signOutToLogin() {
  await createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!).auth.signOut()
  window.location.href = '/sports-login'
}

export default function EditorPage({ params }: { params: Promise<{ slug: string; path?: string[] }> }) {
  const { slug, path = [] } = use(params)
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [siteSeg, pageSeg] = [path[0] ?? null, path.slice(1).join('/') || null]
  useEffect(() => {
    let stop = false
    fetch(`/api/impact/website/access?org=${encodeURIComponent(slug)}`).then(async r => {
      const j = await r.json().catch(() => ({}))
      if (stop) return
      if (r.status === 401) setState({ kind: 'signin' })
      else if (!r.ok) setState({ kind: 'none', email: j.email ?? null })
      else setState({ kind: 'ok', site: j.site ?? null })
    }).catch(() => { if (!stop) setState({ kind: 'none', email: null }) })
    return () => { stop = true }
  }, [slug])
  // The address follows the site and page being edited (no reload).
  const onLocation = useCallback((site: string, page: string) => {
    const url = `/impact/${slug}/editor/${site}${page ? `/${page}` : ''}`
    if (window.location.pathname !== url) window.history.replaceState(null, '', url)
  }, [slug])

  if (state.kind === 'loading') return <div style={{ minHeight: '100vh', background: TP_PAPER, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><div style={{ fontSize: 11, color: '#8A847E', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Loading…</div></div>
  if (state.kind !== 'ok') {
    const back = typeof window !== 'undefined' ? window.location.pathname : `/impact/${slug}/editor`
    return (
      <div style={{ minHeight: '100vh', background: TP_PAPER, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <div style={{ maxWidth: 440, background: '#fff', border: '1px solid #E7E2DC', borderRadius: 14, padding: 24, textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 900, color: TP_DARK }}>This portal is private — sign in</div>
          {state.kind === 'none' && state.email && <div style={{ fontSize: 12.5, color: '#6B6560', marginTop: 8, lineHeight: 1.55 }}>You’re signed in as {state.email}, which doesn’t have access here.</div>}
          <a href={`/sports-login?redirectTo=${encodeURIComponent(back)}`} style={{ display: 'inline-block', marginTop: 14, background: TP_RED, color: '#fff', borderRadius: 9, padding: '10px 16px', fontSize: 12.5, fontWeight: 800, textDecoration: 'none' }}>Sign in</a>
          {state.kind === 'none' && state.email && <div style={{ marginTop: 12 }}><button onClick={signOutToLogin} style={{ background: 'none', border: 'none', color: TP_RED, fontSize: 12.5, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Sign out</button></div>}
        </div>
      </div>
    )
  }
  return (
    <div style={{ minHeight: '100vh', background: TP_PAPER, color: TP_DARK }}>
      <div style={{ background: TP_DARK, height: 52, display: 'flex', alignItems: 'center', gap: 14, padding: '0 16px', boxSizing: 'border-box', position: 'sticky', top: 0, zIndex: 60 }}>
        <a href={`/impact/${slug}`} style={{ color: '#fff', fontSize: 13, fontWeight: 800, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}><ArrowLeft size={15} /> Back to portal</a>
        <span style={{ color: '#8A847E', fontSize: 12 }}>·</span>
        <span style={{ color: '#C9C4BE', fontSize: 13, fontWeight: 700 }}>Website editor</span>
        <span style={{ flex: 1 }} />
        <button onClick={signOutToLogin} style={{ background: 'none', border: 'none', color: '#C9C4BE', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Sign out</button>
      </div>
      <div style={{ padding: 16, maxWidth: 1680, margin: '0 auto' }}>
        <WebsiteTab initialSite={siteSeg ?? state.site} initialPage={pageSeg} onLocation={onLocation} />
      </div>
    </div>
  )
}
