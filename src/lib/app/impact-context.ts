// The door every Lumio Impact app route comes through (server only). Like
// coach-context.ts for Tennis Coach:
//   · who is signed in: the app's Bearer token, turned into the website's own session
//     cookie by the bridge in src/middleware.ts;
//   · which org: the app sends the org's hq id in x-impact-hq, the header the website's
//     /api/impact routes already read (org-scope.ts);
//   · whether they may: the web portal's own decision (resolvePortal), narrowed to the
//     side the route serves (appGate). Never wider than the website.
// The database client reads AS the signed-in person, so RLS applies exactly as on the web.

import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies, headers } from 'next/headers'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolvePortal } from '@/lib/impact/portal-access'
import { appGate, isUuid, ORG_HEADER, type AppGate, type AppSide } from '@/lib/impact/app-access'

export type ImpactAppCtx = Extract<AppGate, { ok: true }> & { db: SupabaseClient; slug: string }

export const noStore = { headers: { 'Cache-Control': 'no-store' } }

/** A client that reads as the signed-in person (the cookie the bridge or a browser sent). */
export async function userDb(): Promise<SupabaseClient> {
  const jar = await cookies()
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => jar.getAll(), setAll: () => {} },
  }) as unknown as SupabaseClient
}

export async function impactContext(side: AppSide): Promise<{ ok: true; ctx: ImpactAppCtx } | { ok: false; res: NextResponse }> {
  const fail = (status: number, error: string) => ({ ok: false as const, res: NextResponse.json({ error }, { status, ...noStore }) })
  const hqId = (await headers()).get(ORG_HEADER)
  if (!isUuid(hqId)) return fail(400, 'Choose your organisation first.')
  const db = await userDb()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return fail(401, 'Sign in again.')
  // The slug is what the web portal decides on. RLS shows a login only its own orgs, so
  // an org that isn't theirs reads as none.
  const { data: org, error } = await db.from('impact_orgs').select('slug').eq('hq_id', hqId).maybeSingle()
  if (error) return fail(503, 'Your access couldn’t be checked. Please try again.')
  if (!org?.slug) return fail(403, 'This account doesn’t have access to that organisation.')
  let access: Awaited<ReturnType<typeof resolvePortal>>
  try { access = await resolvePortal(db, org.slug as string, side) }
  catch { return fail(503, 'Your access couldn’t be checked. Please try again.') }
  const gate = appGate(access, side)
  if (!gate.ok) return fail(gate.status, gate.error)
  // resolvePortal decided on the slug; make sure it is the org the app asked for.
  if (gate.hqId !== hqId) return fail(403, 'This account doesn’t have access to that organisation.')
  return { ok: true, ctx: { ...gate, db, slug: org.slug as string } }
}

/** A JSON body, or {} when there is none or it isn't an object. */
export async function bodyOf(req: Request): Promise<Record<string, unknown>> {
  const b = await req.json().catch(() => null)
  return b && typeof b === 'object' && !Array.isArray(b) ? b as Record<string, unknown> : {}
}

/** An error message for the app: what went wrong in words, never a stack. */
export const failed = (e: unknown, fallback: string, status = 500) =>
  NextResponse.json({ error: e instanceof Error && e.message ? e.message.replace(/^.*?: /, '') : fallback }, { status, ...noStore })
