// Sets up a website for an Impact org (Lumio's job: the design, address, inbox and
// blocked links are service-key only). Dry run by default: prints what it would do.
//
//   node scripts/impact-site-setup.mjs lumio-test            # dry run
//   node scripts/impact-site-setup.mjs lumio-test --apply    # do it
//
// For now it knows one site: lumio-test's private test site at
// https://www.lumiosports.com/site-preview/lumio-test/ (noindex). The inbox is the org
// HQ's own sign-in address, read at run time (never written into this file). It also
// switches the org's website module on (logged in the settings change log).

import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

try {
  const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  for (const line of env.split('\n')) { const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '') }
} catch { /* ignore */ }
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const SITES = {
  'lumio-test': {
    slug: 'lumio-test', name: 'Lumio Test', colour: '#1F6FB2', note: 'test site, not public',
    public_url: 'https://www.lumiosports.com/site-preview/lumio-test/', noindex: true,
    design: { colours: { primary: '#1F6FB2', dark: '#0F172A', soft: '#F1F5F9' }, font: 'system', tagline: 'A test site for the Lumio website editor', footer: 'Test site: not a real organisation.' },
    contact_from: null, contact_fallback: null, form_origins: [], blocked_hosts: ['tenproject.org.uk', 'tenprojectfoundation.org.uk'], portal_links: true,
  },
}

const [orgSlug, flag] = process.argv.slice(2)
const apply = flag === '--apply'
const want = SITES[orgSlug]
if (!want) { console.error(`Usage: node scripts/impact-site-setup.mjs <${Object.keys(SITES).join('|')}> [--apply]`); process.exit(2) }

const { data: org } = await db.from('impact_orgs').select('hq_id, slug, settings').eq('slug', orgSlug).single()
if (!org?.hq_id) { console.error('That org has no HQ login.'); process.exit(1) }
const { data: u } = await db.auth.admin.getUserById(org.hq_id)
const inbox = u?.user?.email
if (!inbox) { console.error('The HQ login has no email address.'); process.exit(1) }
const { data: existing } = await db.from('impact_sites').select('id, slug').eq('slug', want.slug).maybeSingle()
const row = { ...want, hq_id: org.hq_id, contact_to: inbox }
console.log(apply ? 'APPLYING' : 'DRY RUN (nothing changed; add --apply)')
console.log(`  site: ${existing ? 'update' : 'create'} ${want.slug} → ${want.public_url} (noindex: ${want.noindex})`)
console.log(`  contact form: to the HQ’s own sign-in address (@${inbox.split('@')[1]}), from the org’s verified sender`)
console.log(`  blocked links: ${want.blocked_hosts.join(', ') || 'none'}; Join / Parent app buttons: ${want.portal_links ? 'yes' : 'no'}`)
console.log(`  module: website ${org.settings?.modules?.website === true ? 'already on' : 'switched on'}`)
if (!apply) process.exit(0)

const { error } = existing ? await db.from('impact_sites').update(row).eq('id', existing.id) : await db.from('impact_sites').insert(row)
if (error) { console.error('Site:', error.message); process.exit(1) }
if (org.settings?.modules?.website !== true) {
  const { error: e2 } = await db.from('impact_orgs').update({ settings: { ...org.settings, modules: { ...(org.settings?.modules ?? {}), website: true } } }).eq('slug', orgSlug)
  if (e2) { console.error('Module:', e2.message); process.exit(1) }
}
console.log('Done.')
