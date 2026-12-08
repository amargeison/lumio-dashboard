// Getting started for an Impact HQ: a checklist, not a tour. Ported from Lumio Coach's
// GettingStarted as a copy (no shared code: Coach and Impact stay independent).
//
// Each step is TRUE or NOT YET, read from the org's own records, so it ticks itself off
// as they work and can't claim something that hasn't happened. It can be hidden
// (settings.onboarding.dismissed) and reopened from Settings → Help, and it disappears
// once every step is done. Each step is one click from doing it.

import type { ImpactOrgSettings } from './org'
import { privacyUrlOf, moduleOn } from './org'

export interface StartFacts {
  settings: ImpactOrgSettings
  venues: number
  schools: number
  families: number
  /** Coaches, office users or website editors with a login or an invite. */
  team: number
  /** The org's sending address is verified (Settings → Integrations). */
  senderVerified: boolean
  /** A newsletter has gone out or been scheduled, or HQ sent themselves a test of any newsletter
   *  (recorded by the server in impact_settings_log: messaging, { newsletterTest })). */
  newsletter: boolean
  /** The org's website is published at its public address (only asked when the Website
   *  module is on). A /site-preview/ publish doesn't count: see sitePublishedPublicly. */
  websitePublished: boolean
}

export interface StartStep { id: string; label: string; why: string; done: boolean; nav: string; cta: string }

export function gettingStartedSteps(f: StartFacts): StartStep[] {
  const s = f.settings
  const voice = s.messaging?.voice
  const steps: StartStep[] = [
    { id: 'organisation', label: 'Add your organisation’s details and logo', nav: 'settings', cta: 'Open Settings',
      why: 'Your name, contact details and logo go on every email, the family app and your sign-up page.',
      done: !!(s.org ?? '').trim() && !!(s.email ?? '').trim() && !!((s.logo ?? '').trim() || (s.logoPath ?? '').trim()) },
    { id: 'privacy', label: 'Link your privacy policy', nav: 'settings', cta: 'Open Settings',
      why: 'Families sign up on your page only once it links to your privacy policy.',
      done: !!privacyUrlOf(s) },
    { id: 'team', label: 'Invite your team', nav: 'settings', cta: 'People and access',
      why: 'Coaches take registers in their own app; office users and website editors get their own logins.',
      done: f.team > 0 },
    { id: 'venues', label: 'Add your venues and term dates', nav: 'venues', cta: 'Open Venues',
      why: 'Weekend sessions, reminders and the newsletter all work from each venue’s day and time and your terms.',
      done: f.venues > 0 && Array.isArray(s.termDates) && s.termDates.length > 0 },
    { id: 'people', label: 'Import or add your schools and families', nav: 'families', cta: 'Open Families',
      why: 'Everything else (registers, messages, Insights) counts from these. Settings → Data → Import takes a spreadsheet.',
      done: f.schools > 0 && f.families > 0 },
    { id: 'sender', label: 'Check your sending address and brand voice', nav: 'settings', cta: 'Open Settings',
      why: 'Emails go from your own verified address, and AI drafts sound like you.',
      done: f.senderVerified && !!((voice?.tone ?? '').trim() || (voice?.signOff ?? '').trim()) },
    { id: 'newsletter', label: 'Send yourself a test newsletter', nav: 'comms:newsletters', cta: 'Open Newsletters',
      why: 'See exactly what families will get before anything goes to them.',
      done: f.newsletter },
  ]
  if (moduleOn(s, 'website')) steps.push({ id: 'website', label: 'Publish your website', nav: 'website', cta: 'Open the editor',
    why: 'Publish it at its own address (a preview doesn’t count). Its sessions list updates itself from your venues.', done: f.websitePublished })
  return steps
}

/** A site counts as published only when it's live at its public address: it has a
 *  publish, isn't a preview kept out of search engines, and isn't at /site-preview/. */
export const sitePublishedPublicly = (s: { live_publish_id?: string | null; noindex?: boolean | null; public_url?: string | null }) =>
  !!s.live_publish_id && s.noindex === false && !!s.public_url && !/\/site-preview\//.test(s.public_url)

/** Shown unless hidden, or everything's done. */
export const showGettingStarted = (s: ImpactOrgSettings, steps: StartStep[]) =>
  !(s as { onboarding?: { dismissed?: boolean } }).onboarding?.dismissed && steps.some(x => !x.done)
