import type { Metadata } from 'next'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { isDemoSlug } from '@/lib/config/demo-slugs'
import { resolvePortal } from '@/lib/impact/portal-access'
import { brandFor } from '@/lib/impact/org'
import { iconVersion, orgIconUrls } from '@/lib/impact/icon'

// The tab title, icons and install manifest for /impact/<slug> (HQ portal, the parent
// app and the other member views). Each org's own, from its Settings (see icon.ts), once
// the visitor is signed in with access to it. Before that the page shows only the sign-in
// card, and so do these: Lumio's, the same for every address, so nobody can tell which
// orgs exist. /join (public) sets its own.

const LUMIO: Metadata = { title: 'Lumio Impact' }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  if (isDemoSlug(slug, 'impact')) return LUMIO
  try {
    const cookieStore = await cookies()
    const db = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } })
    const access = await resolvePortal(db, slug)
    if (access.kind === 'private') return LUMIO
    const brand = brandFor(slug, access.org.settings)
    const urls = orgIconUrls(slug, iconVersion(access.org.settings))
    return {
      title: brand.org,
      icons: { icon: urls.icon, apple: urls.apple },
      manifest: urls.manifest,
      appleWebApp: { capable: true, title: brand.org, statusBarStyle: 'default' },
    }
  } catch {
    return LUMIO
  }
}

export default function ImpactOrgLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
