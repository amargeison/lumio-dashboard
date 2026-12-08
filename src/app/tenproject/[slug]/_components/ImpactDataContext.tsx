'use client'

// What feeds the shared Impact / Ten Project views. Every view reads its
// dataset, brand identity and demo copy from here instead of importing
// src/data/tenproject/demo-data.ts directly, so one set of views serves:
//   /tenproject/*        — no provider → the Ten Project defaults below
//   /impact/demo         — fictional Northvale / Rally Ten set (src/data/impact)
//   /impact/<live slug>  — Ten Project brand + Supabase data / empty states
// The palette (TP_RED etc.) stays a direct import — it's chrome, not content.

import React, { createContext, useContext } from 'react'
import * as TP from '@/data/tenproject/demo-data'
import { TEN_PROJECT_BRAND, TEN_PROJECT_COPY } from '@/data/tenproject/portal-copy'
import type { ImpactOrgSettings } from '@/lib/impact/org'
import type { LiveInsights } from '@/lib/impact/insights'
import type { PackData } from '@/lib/impact/packs'
import type { Certificate } from '@/lib/impact/compliance'
import type { FamilySession } from '@/lib/impact/family-week'
import type { CoachChild, CoachFamily, BookletNote, FamilyScorecard, ParentDetails, ParentHome } from '@/lib/impact/member-actions'
import type { RegisterSession } from '@/lib/impact/register-session'

export { fill } from '@/lib/impact/fill'

type Palette = 'TP_RED' | 'TP_BLACK' | 'TP_DARK' | 'TP_PAPER'
type TpModule = Omit<typeof TP, Palette>

// Top-level string consts (and the `as const` STICKER_AREAS) are literal-typed
// in the Ten Project file; widen them so other datasets carry their own values.
export type ImpactDataset = {
  [K in keyof TpModule]: K extends 'STICKER_AREAS'
    ? readonly { id: string; label: string; desc: string }[]
    : TpModule[K] extends string ? string : TpModule[K]
}

export type ImpactBrand = typeof TEN_PROJECT_BRAND
export type ImpactCopy = typeof TEN_PROJECT_COPY

/** Saved per-org settings (impact_orgs) — present on /impact portals only. */
export interface ImpactOrgHandle {
  slug: string
  settings: ImpactOrgSettings
  /** Signed-in HQ of this org, and the settings row exists. */
  canEdit: boolean
  /** Why settings are read-only, when they are. */
  readOnlyReason?: string
  save: (next: ImpactOrgSettings) => Promise<{ ok: boolean; error?: string }>
}

export interface ImpactPortalContext {
  /** 'demo' renders curated content; 'live' renders data-driven/empty states. */
  mode: 'demo' | 'live'
  brand: ImpactBrand
  copy: ImpactCopy
  data: ImpactDataset
  /** Absent on the legacy /tenproject route (no org settings there). */
  org?: ImpactOrgHandle
  /** Live portals: households and their children (Families module, parent preview). */
  people?: ImpactPeople
  /** Live portals: staff CPD records, by school. */
  cpd?: ImpactCpd[]
  /** Live portals: the Insights page and funder documents, computed from the rows. */
  insights?: LiveInsights
  /** The welcome pack, its stock, issues and payments. */
  packs?: PackData
  /** Demo only: who the demo pack went to, as the demo has no people rows. */
  packChildren?: { id: string; name: string; schoolId: string }[]
  /** Live portals: every cohort with its children, for the Coach view. */
  cohorts?: LiveCohort[]
  /** Live portals: load the org's data again after a change. */
  reload?: () => void
  /** A signed-in coach: who they are and what they need at the session. */
  coach?: CoachContext
  /** A signed-in parent: their own family, sessions and details. */
  parent?: ParentContext
  /** Live portals: each child's sessions, for the Parent app. */
  sessionsByChild?: Record<string, FamilySession[]>
  /** Live portals: part of the load failed; what did load is still shown. */
  loadError?: string
  /** Signed in as a Lumio admin, with this org's HQ rights. */
  actingAsAdmin?: boolean
}

export interface CoachContext {
  staffId: string; hqId: string
  children: Record<string, CoachChild>
  families: Record<string, CoachFamily>
  certificates: Certificate[]
  /** Keyed child:week. A note exists; the coach never gets its text. */
  practised: Record<string, boolean>
  mark: (sessionId: string, childId: string, present: boolean) => Promise<void>
}
export interface ParentContext {
  home: ParentHome
  attendance: { session_id: string; child_id: string; present: boolean }[]
  save: (d: ParentDetails) => Promise<void>
  notes: BookletNote[]
  scorecard: FamilyScorecard | null
  saveNote: (childId: string, week: number, text: string) => Promise<void>
  saveScorecard: (s: FamilyScorecard) => Promise<void>
  /** A message to the org from the Messages tab (migration 238, impact_parent_reply). */
  reply: (body: string) => Promise<void>
}

export interface LiveCohort { id: string; label: string; sessionId: string | null; sessions: RegisterSession[]; presentBySession: Record<string, string[]>; leadStaffId: string | null; children: TP.DemoChild[] }

export interface ImpactChild {
  id: string; name: string; age: number | null; yearGroup: string | null; school: string | null; schoolId?: string | null
  medical: string | null; photoConsent: boolean | null; feeStatus: string; stickers: number
}
export interface ImpactFamily {
  id: string; guardian: string; email: string | null; phone: string | null
  consentData: boolean | null; consentPhoto: boolean | null; unsubscribed: boolean; resubscribedAt?: string | null; children: ImpactChild[]
  /** An accepted parent login. */
  hasLogin?: boolean
  /** Consent record (246): "Stop these emails" and the newsletter unsubscribe with their dates, email opt-in, the parent's own data consent. */
  consent?: { stoppedAt: string | null; newsOffAt: string | null; emailOptIn: boolean; emailOptInAt: string | null; emailOptInSource: string | null; ownConsentAt: string | null }
  /** Emails to this address bounced (migration 238): "needs a new email" until it is changed. */
  emailBounced?: { at: string; reason: string | null } | null
  /** Weekend Community (migration 237). */
  community?: ImpactFamilyCommunity
}
export { pickableFamilies } from '@/lib/impact/community'

export interface ImpactFamilyCommunity {
  source: 'school' | 'community' | 'both' | null; venueId: string | null; signedUpAt: string | null; lapsedAt: string | null
  waitlistedAt: string | null; checkinCode: string | null; createdAt: string | null; hasSchoolChild: boolean
  /** A school family who said they'll come to weekend sessions too (migration 239; "TENOR" on Ten Project's old forms). */
  weekendToo?: boolean
  /** Made by an import (so never dated or welcomed as a new sign-up). */
  importBatchId?: string | null
  /** Signed up through the /join page (a form or QR sign-up). */
  joinedViaForm?: boolean
  /** Erased on request (GDPR): never counted as signed up, never chased. */
  erased?: boolean
  /** School children signed up for weekends who haven't been to one yet (readiness.weekendChase). */
  notYetAttended?: string[]
}
export interface CommunityVenue { id: string; name: string; day: string | null; time: string | null; address: string | null; town?: string | null; postcode: string | null; capacity: number | null; status?: 'running' | 'coming_soon' | 'paused' | null }
export interface ImpactCpd { id: string; school_id: string; staff_name: string; course: string; cpd_date: string | null; provider: string | null; notes: string | null }
export interface ImpactPeople {
  families: ImpactFamily[]; unlinkedChildren: ImpactChild[]
  /** Weekend visits (a family at a session) and the org's venues, for Community. */
  community?: { visits: { familyId: string; date: string; venueId: string | null }[]; venues: CommunityVenue[] }
}

const { TP_RED: _r, TP_BLACK: _b, TP_DARK: _d, TP_PAPER: _p, ...TP_DATA } = TP

export const TEN_PROJECT_CONTEXT: ImpactPortalContext = {
  mode: 'demo',
  brand: TEN_PROJECT_BRAND,
  copy: TEN_PROJECT_COPY,
  data: TP_DATA,
}

const Ctx = createContext<ImpactPortalContext>(TEN_PROJECT_CONTEXT)

export function ImpactDataProvider({ value, children }: { value: ImpactPortalContext; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useImpact(): ImpactPortalContext {
  return useContext(Ctx)
}
