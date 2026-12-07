import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export const dynamic = 'force-dynamic'

// "From Google Drive": Impact's own Google Cloud project (not Coach's). The client ID,
// the browser API key (restricted to lumiosports.com) and the project number are public
// by design (Google shows them in the sign-in and Picker requests), but they're read here
// at run time so the server's env sets them. Not set → { on: false } and no Drive buttons.
export async function GET() {
  const cookieStore = await cookies()
  const db = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } })
  const { data: { user } } = await db.auth.getUser()
  if (!user) return NextResponse.json({ on: false }, { status: 401 })
  const clientId = (process.env.IMPACT_GOOGLE_CLIENT_ID ?? '').trim()
  const apiKey = (process.env.IMPACT_GOOGLE_API_KEY ?? '').trim()
  const appId = (process.env.IMPACT_GOOGLE_PROJECT_NUMBER ?? '').trim()
  const on = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId) && /^[A-Za-z0-9_-]{30,60}$/.test(apiKey) && /^[0-9]{6,20}$/.test(appId)
  return NextResponse.json(on ? { on, clientId, apiKey, appId } : { on: false })
}
