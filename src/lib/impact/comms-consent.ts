// The consent rules that need nothing from the server, so the browser can use them too
// (audiences, the newsletter wizard). Re-exported by comms-rules.ts, which adds the
// signing helpers that need node:crypto.
//
// Unknown is never yes: consent columns are null until recorded, and only an
// explicit true passes.

export type CommsChannel = 'email' | 'sms' | 'app'

/**
 * A reserved test address (RFC 2606/6761: example.com/.org/.net, .test, .invalid,
 * .example, .localhost). Never emailed: test fixtures can't use up the sending allowance
 * or bounce against the org's domain reputation.
 */
export const isTestAddress = (email: string | null | undefined) =>
  /@(?:[^@\s]+\.)?(?:example\.(?:com|org|net)|[^@\s]+\.(?:test|invalid|example|localhost))$/i.test((email ?? '').trim())
/**
 * Service: what a family needs to know about the sessions they signed up for (the welcome,
 * reminders, the school programme, a cancellation). Goes on data consent; for a school
 * family, data consent the parent gave themselves (246). Marketing: newsletters and
 * promotional messages; also needs the channel's opt-in. "Stop these emails"
 * (unsubscribed_at) stops both; the newsletter's unsubscribe turns off marketing only.
 * Sign-in codes, invites and replies never come through here: they always go.
 */
export type Purpose = 'service' | 'marketing'

export interface ConsentFamily {
  id: string
  consent_data: boolean | null
  consent_photo: boolean | null
  opt_in_email: boolean
  opt_in_sms: boolean
  opt_in_app: boolean
  unsubscribed_at: string | null
  /** 246: the newsletter unsubscribe (marketing only), and data consent the parent gave themselves. */
  marketing_unsubscribed_at?: string | null
  data_consent_self_at?: string | null
  source?: string | null
  community_venue_id?: string | null
}

/** A school family (not one who signed up for weekends themselves): service email needs the parent's own data consent. */
export const isSchoolFamily = (f: Pick<ConsentFamily, 'source' | 'community_venue_id'>) =>
  f.source === 'school' || f.source === 'both' || (f.source !== 'community' && !f.community_venue_id)

export const OWN_CONSENT_BLOCK = 'No data consent from the parent themselves'

export interface ConsentChild {
  id: string
  family_id: string | null
  name: string
  photo_consent: boolean | null
}

/**
 * Why this family may not be contacted on this channel for this purpose, or null if they may.
 * `ownConsent`: this send needs the parent's own data consent whatever the family (the
 * school programme emails).
 */
export function contactBlock(f: ConsentFamily, channel: CommsChannel, purpose: Purpose = 'marketing', ownConsent = false): string | null {
  if (f.unsubscribed_at) return 'Unsubscribed'
  if (f.consent_data !== true) return 'No contact consent on record'
  if (channel === 'app') return f.opt_in_app === true ? null : 'Opted out of the app'
  if (purpose === 'service') {
    if ((ownConsent || isSchoolFamily(f)) && !f.data_consent_self_at) return OWN_CONSENT_BLOCK
    return null
  }
  const optedIn = channel === 'email' ? f.opt_in_email : f.opt_in_sms
  return optedIn === true ? null : `Opted out of ${channel}`
}

/**
 * A number Twilio will accept (E.164), or null. UK mobiles in any usual form
 * become +447…; a number already in international form is kept. Anything else,
 * landlines included, can't take a text, so it is reported, not sent.
 */
export function toE164(raw: string): string | null {
  const s = raw.trim().replace(/\(0\)/g, '').replace(/[\s().-]/g, '')
  const uk = /^(?:\+44|0044|44|0)(7\d{9})$/.exec(s)
  if (uk) return `+44${uk[1]}`
  if (/^\+44/.test(s)) return null
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null
}

