// Ten Project Foundation into the Website editor (phase 2): its own organisation (Website
// module only), its site, design, pages and images, from the live static site. Dry run by
// default; --apply to write. Safe to run twice (it updates what it made).
//
//   node scripts/impact-site-import-foundation.mjs --src=<folder with the live site files> \
//        --admin=<Lumio admin's sign-in email> --inbox=<form inbox> --from=<sending address> [--apply]
//
// No email address is written into this file: they're given on the command line.
//   Owner: a Lumio-held login with no password (nobody signs in as it), a stopgap until the
//          trustees decide. The admin given is added as the org's admin.
//   Publishes nowhere: publishing is done from the editor, to /site-preview/ten-project-foundation/.
//   Images: the home page's photo (children, identifiable) is recorded as imported with
//          photo consent pending ("Harry to confirm photo consent"); the logos and icon have
//          nobody in them. All metadata is stripped as usual (WebP, at most 2,000 px).

import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'

try {
  const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  for (const line of env.split('\n')) { const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '') }
} catch { /* ignore */ }
await import('../tests/impact/brackenmoor.mjs')
const M = await import('../src/lib/impact/media-server.ts')
const B = await import('../src/lib/impact/site-blocks.ts')
const sharp = createRequire(import.meta.url)('sharp')

const arg = k => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null
const APPLY = process.argv.includes('--apply')
const SRC = arg('src'), ADMIN = arg('admin'), INBOX = arg('inbox'), FROM = arg('from')
if (!SRC || !ADMIN || !INBOX || !FROM) { console.error('Usage: --src=<dir> --admin=<email> --inbox=<email> --from=<email> [--apply]'); process.exit(2) }
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const ORG = 'ten-project-foundation'
const OWNER_EMAIL = 'tpf-owner@lumiosports.com'
const LIVE = 'https://www.lumiosports.com/tenprojectfoundation/'
const CONSENT_NOTE = 'Harry to confirm photo consent'
const MODULES_OFF = ['insights', 'schools', 'community', 'qr_checkin', 'venues', 'families', 'coaches', 'tenors', 'comms', 'social', 'leads', 'public_fundraising', 'packs', 'equipment', 'network']
const say = (...a) => console.log(APPLY ? '  ✔' : '  ·', ...a)

async function userByEmail(email) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const u = data.users.find(x => (x.email ?? '').toLowerCase() === email.toLowerCase())
    if (u) return u
    if (data.users.length < 1000) return null
  }
  return null
}

console.log(APPLY ? 'APPLYING' : 'DRY RUN (nothing changed; add --apply)')
// 1. Owner, org, admin
let owner = await userByEmail(OWNER_EMAIL)
const admin = await userByEmail(ADMIN)
if (!admin) { console.error('The admin login wasn’t found.'); process.exit(1) }
say(`owner login (Lumio-held, no password): ${owner ? 'exists' : 'create'}`)
if (APPLY && !owner) { const { data, error } = await db.auth.admin.createUser({ email: OWNER_EMAIL, email_confirm: true }); if (error) throw error; owner = data.user }
const { data: org0 } = await db.from('impact_orgs').select('slug, hq_id, settings').eq('slug', ORG).maybeSingle()
const settings = { ...(org0?.settings ?? {}), org: 'Ten Project Foundation', legal: 'Ten Project Foundation', modules: { ...Object.fromEntries(MODULES_OFF.map(m => [m, false])), website: true } }
say(`org ${ORG}: ${org0 ? 'update settings' : 'create'}; only the Website module on`)
if (APPLY) {
  await db.from('sports_profiles').upsert({ id: owner.id, sport: 'impact', display_name: 'Ten Project Foundation', portal_slug: ORG })
  const r = org0 ? await db.from('impact_orgs').update({ settings }).eq('slug', ORG) : await db.from('impact_orgs').insert({ slug: ORG, hq_id: owner.id, settings })
  if (r.error) throw r.error
}
const hq = org0?.hq_id ?? owner?.id ?? '(new owner)'
const { data: mem } = APPLY || org0 ? await db.from('impact_members').select('id').eq('hq_id', hq).eq('user_id', admin.id).eq('role', 'admin').maybeSingle() : { data: null }
say(`admin membership for the given login: ${mem ? 'exists' : 'add'}`)
if (APPLY && !mem) { const r = await db.from('impact_members').insert({ user_id: admin.id, hq_id: hq, role: 'admin', invited_email: null, accepted_at: new Date().toISOString() }); if (r.error) throw r.error }

// 2. Site row
const { data: site0 } = await db.from('impact_sites').select('id, design').eq('slug', ORG).maybeSingle()
const siteRow = {
  hq_id: hq, slug: ORG, name: 'Ten Project Foundation', colour: '#d00028', note: 'a separate charity',
  public_url: `https://www.lumiosports.com/site-preview/${ORG}/`, noindex: true,
  contact_to: INBOX, contact_from: FROM, contact_fallback: '07786 913182',
  blocked_hosts: ['tenproject.org.uk', 'lumiosports.com', 'lumiocms.com'], portal_links: false,
}
say(`site ${ORG}: ${site0 ? 'update' : 'create'} → ${siteRow.public_url} (noindex); form inbox @${INBOX.split('@')[1]}; blocked links: ${siteRow.blocked_hosts.join(', ')}`)
let siteId = site0?.id
if (APPLY) {
  const r = site0 ? await db.from('impact_sites').update(siteRow).eq('id', site0.id).select('id').single() : await db.from('impact_sites').insert({ ...siteRow, design: {} }).select('id').single()
  if (r.error) throw r.error
  siteId = r.data.id
}

// 3. Images
const index = readFileSync(join(SRC, 'index.html'), 'utf8')
const heroB64 = index.match(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/)?.[1]
const svgPng = async (file, height) => sharp(readFileSync(join(SRC, file)), { density: 300 }).resize({ height }).png().toBuffer()
const IMAGES = [
  { key: 'hero', alt: 'Children at a Ten Project session, pointing and holding tennis balls', from: LIVE, people: true, bytes: async () => Buffer.from(heroB64, 'base64') },
  { key: 'logo', alt: 'Ten Project Foundation', from: `${LIVE}assets/images/tpf-wordmark-header-v2.svg`, people: false, bytes: () => svgPng('assets/images/tpf-wordmark-header-v2.svg', 168) },
  { key: 'footerLogo', alt: 'Ten Project Foundation', from: `${LIVE}assets/images/tpf-wordmark-footer-v2.svg`, people: false, bytes: () => svgPng('assets/images/tpf-wordmark-footer-v2.svg', 208) },
  { key: 'favicon', alt: 'Ten Project Foundation icon', from: `${LIVE}assets/images/favicon/icon-512.png`, people: false, bytes: async () => readFileSync(join(SRC, 'assets/images/favicon/icon-512.png')) },
]
const media = {}
for (const im of IMAGES) {
  const { data: have } = siteId ? await db.from('impact_media').select('id').eq('site_id', siteId).eq('imported_from', im.from).eq('alt', im.alt).is('withdrawn_at', null).maybeSingle() : { data: null }
  say(`image “${im.key}”: ${have ? 'already imported' : 'import'}${im.people ? ` (consent pending: ${CONSENT_NOTE})` : ' (no people in it)'}`)
  if (have) { media[im.key] = have.id; continue }
  if (!APPLY) { media[im.key] = `(${im.key})`; continue }
  const processed = await M.processImage(new Uint8Array(await im.bytes()))
  const saved = await M.saveImage(db, { hqId: hq, siteId, by: admin.id, alt: im.alt, consent: false, image: processed, imported: { from: im.from, people: im.people, note: im.people ? CONSENT_NOTE : null } })
  media[im.key] = saved.id
}

// 4. Pages (as blocks). Page ids are needed for links, so they're made first.
const PAGES = [
  { path: '', title: 'Home', seo: 'Ten Project Foundation — Learn. Play. Together.' },
  { path: 'about', title: 'About', seo: 'About — Ten Project Foundation' },
  { path: 'how-we-help', title: 'How we help', seo: 'How we help — Ten Project Foundation' },
  { path: 'governance', title: 'Governance', seo: 'Governance — Ten Project Foundation' },
  { path: 'contact', title: 'Contact', seo: 'Contact — Ten Project Foundation' },
]
const DESC = 'Ten Project Foundation — making physical activity part of everyday life for children and families.'
const ids = {}
for (const [i, p] of PAGES.entries()) {
  const { data: have } = siteId ? await db.from('impact_site_pages').select('id').eq('site_id', siteId).eq('path', p.path).is('archived_at', null).maybeSingle() : { data: null }
  if (have) ids[p.path] = have.id
  else if (APPLY) {
    const r = await db.from('impact_site_pages').insert({ hq_id: hq, site_id: siteId, path: p.path, title: p.title, menu_order: (i + 1) * 10, in_menu: true, hidden: false, draft: [], seo_title: p.seo, seo_description: DESC }).select('id').single()
    if (r.error) throw r.error
    ids[p.path] = r.data.id
  } else ids[p.path] = crypto.randomUUID()
}
const page = path => ({ kind: 'page', page: ids[path] })
const REG = 'Ten Project Foundation has applied to be registered as a Charitable Incorporated Organisation (CIO) with the Charity Commission for England and Wales.'
const smallHero = (kicker, title, sub) => ({ id: 'hero', type: 'hero', kicker, pill: '', crumb: true, title, sub, buttons: [], note: '', media: null, alt: '', size: 'small', align: 'center' })

const BLOCKS = {
  '': [
    { id: 'hero', type: 'hero', kicker: '', pill: REG, crumb: false, title: 'Making physical activity part of everyday life for children and families.',
      sub: 'From primary school to the local community tennis court, your support helps us remove barriers, build confidence and a sense of community — and create lasting change in a family’s health and happiness.',
      buttons: [{ label: 'Support our work', link: page('contact'), style: 'primary' }, { label: 'About the Foundation', link: page('about'), style: 'secondary' }],
      note: 'As a new foundation, our first initiatives are getting underway — we’ll share our impact here as it grows.', media: media.hero, alt: IMAGES[0].alt, size: 'large' },
    { id: 'what', type: 'heading', band: 'cream', align: 'center', eyebrow: 'What we do', text: 'The official charity of Ten Project', level: 2, big: true },
    { id: 'what-lead', type: 'text', band: 'cream', align: 'center', style: 'lead', text: 'We exist to help schools, children and families live healthier, more active lives — supporting communities, and the families within them, who face barriers to getting active, especially those experiencing social or economic disadvantage.' },
    { id: 'values', type: 'cards', band: 'cream', style: 'icon', items: [
      { title: 'Schools & communities', text: 'Backing curriculum-time and community coaching that engages children and families who may not be active.', icon: 'home', media: null, alt: '', link: null },
      { title: 'Removing barriers', text: 'Helping families facing disadvantage, financial hardship or disability take part — whatever their circumstances.', icon: 'heart', media: null, alt: '', link: null },
      { title: 'Building community', text: 'Bringing schools and their wider communities together through free, accessible tennis for the whole family.', icon: 'users', media: null, alt: '', link: null },
    ] },
    { id: 'quote', type: 'quote', band: 'white', quotes: ['From school to local community tennis court, we see how access to free, high-quality tennis during curriculum time can transform not just a child’s life but their entire family.', 'The Ten Project Foundation is about giving everyone — regardless of background or circumstance — the chance to Learn. Play. Together. in their local community.'], who: 'Harry Lloyd · Chair, Ten Project Foundation' },
    { id: 'partner', type: 'callout', band: 'cream', style: 'red', kicker: '', title: 'Partner with us', text: 'Your support helps us reach more children and families who need the opportunity most. Whether you’d like to fund our programmes, become a supporter, or explore a partnership, we’d love to talk.',
      buttons: [{ label: 'Talk to us about funding', link: page('contact'), style: 'light' }, { label: 'See how we help', link: page('how-we-help'), style: 'ghost' }], small: 'Partner with us · Fund our programmes · Become a supporter · Support our work' },
  ],
  about: [
    smallHero('About us', 'Who we are', 'The official charity of Ten Project, working to make physical activity part of everyday life for children and their families.'),
    { id: 'intro', type: 'text', band: 'white', column: 'left', style: 'lead', text: 'Ten Project Foundation exists to make primary school and community physical activity a part of everyday life for children and their families. We focus on supporting schools, children, families and communities who face barriers to participation — particularly those experiencing socio-economic disadvantage, financial hardship and disability. Through organising, supporting and delivering accessible tennis programmes in schools and local communities, we aim to make physical activity a part of everyday life.' },
    { id: 'drives', type: 'callout', band: 'white', column: 'right', style: 'red', kicker: '', title: 'What drives us', text: '- Free tennis, in schools and in the community\n- Reaching families who face the biggest barriers\n- Building confidence, health and connection\n- Learn. Play. Together.', buttons: [], small: '' },
    { id: 'board', type: 'heading', band: 'cream', eyebrow: 'Our board', text: 'Board of Trustees', level: 2, big: true },
    { id: 'board-lead', type: 'text', band: 'cream', style: 'lead', text: 'Ten Project Foundation is guided by a dedicated voluntary Board of Trustees who oversee the charity’s strategy, governance and financial integrity — each bringing valuable experience, united by a shared commitment to breaking down barriers to activity.' },
    { id: 'trustees', type: 'cards', band: 'cream', style: 'person', items: [
      { title: 'Harry Lloyd', subtitle: 'Chair & Founder', number: 'HL', media: null, alt: '', link: null, text: 'Harry has had a lifelong love affair with sport. The opportunities he was afforded as a child — in particular access to playing multiple sports — played a major role in shaping his life and career. A professional tennis coach from the age of 16 in the UK, Turkey and South Africa, and former Event Director at the world’s largest corporate golf event, Harry is now CEO and Founder of Ten Project, a school and community tennis initiative. His love of cricket sees him sit on the junior committee of his local club and manage its U10 team. As a father of two, he has seen first-hand the power of sport, family and community, and wants to ensure physical activity can be accessed, enjoyed and loved by everyone, whatever their circumstance.' },
      { title: 'Born Barikor', subtitle: 'Trustee', number: 'BB', media: null, alt: '', link: null, text: 'Born is the Founder and CEO of Our Parks, a pioneering initiative providing free community exercise sessions in parks and online that has helped hundreds of thousands of people across the UK become more active, and the creator of the NHS Better Health-backed Couch to Fitness programme. He has held Non-Executive Director roles with the Lawn Tennis Association, Active Surrey, the British Olympic Foundation and Basketball England, and is currently Chair of Breaking GB. A passionate advocate for making sport accessible to everyone, Born brings deep experience of tackling barriers to participation and engaging underserved communities.' },
      { title: 'William Frewen', subtitle: 'Trustee', number: 'WF', media: null, alt: '', link: null, text: 'William has a long history of playing and administering sport. He has been Chairman for over twenty years of Teddington Cricket Club, one of the country’s leading amateur clubs, with a junior section of 400–500 children each year. Business-wise, William had a successful career in the City and more recently in investing in small and start-up companies; he has been a director of a number of public and private institutions and Chairman of a FTSE 250 fund. He holds a strong belief in the social and educational benefits of sport for young people.' },
      { title: 'Pål André Jordanger', subtitle: 'Trustee', number: 'PJ', media: null, alt: '', link: null, text: 'Pål André combines extensive business leadership with a passion for sport and family wellbeing. He co-leads his family’s investment company and serves on the boards of several companies, bringing experience in governance, strategy and long-term value creation. A lifelong sports enthusiast who still plays tennis regularly, and a father of two, he is proud to support the Foundation in making high-quality, family-focused tennis accessible to more children.' },
    ] },
  ],
  'how-we-help': [
    smallHero('How we help', 'Grants and support across the UK & Ireland', 'We provide grants to organisations that use physical activity to improve children’s and families’ health and strengthen local community connection.'),
    { id: 'who', type: 'heading', band: 'white', column: 'left', eyebrow: 'Who we support', text: 'Partners who share our mission', level: 2, big: true },
    { id: 'who-lead', type: 'text', band: 'white', column: 'left', style: 'lead', text: 'Each partner we support is committed to using physical activity to improve health outcomes for children and families, and to strengthen their local community.' },
    { id: 'who-list', type: 'text', band: 'white', column: 'right', style: 'ticks', text: '- Schools and grassroots organisations\n- SEN(D)-specific schools and provisions\n- Local tennis providers, operators, sports clubs & coaches\n- Community projects\n- Small charities\n- Youth groups' },
    { id: 'approach', type: 'heading', band: 'tint', align: 'center', eyebrow: 'Our approach', text: 'Working directly with those who know their community', level: 2, big: true },
    { id: 'approach-lead', type: 'text', band: 'tint', align: 'center', style: 'lead', text: 'We maximise impact by working alongside schools, organisations and people embedded within their communities.' },
    { id: 'approach-cards', type: 'cards', band: 'tint', items: [
      { title: 'Enable schools & communities', text: 'We help fund the delivery of curriculum-time and community-based coaching programmes, as well as targeted initiatives that engage children and families who may not otherwise be active.', media: null, alt: '', link: null },
      { title: 'Support organisations', text: 'We provide financial support and collaboration to charities and community groups that also use physical activity as a force for good.', media: null, alt: '', link: null },
    ] },
    { id: 'support', type: 'callout', band: 'white', style: 'red', kicker: '', title: 'Could we support your work?', text: 'If your school, club or community group uses physical activity to change children’s lives, we’d love to hear from you.', buttons: [{ label: 'Get in touch', link: page('contact'), style: 'light' }], small: '' },
  ],
  governance: [
    smallHero('Governance', 'How we are run', 'The Board strategically guides the Foundation and offers independent governance.'),
    { id: 'objective', type: 'heading', band: 'white', align: 'center', text: 'Our objective', level: 2, big: true },
    { id: 'objective-lead', type: 'text', band: 'white', align: 'center', style: 'lead', text: 'To promote good health, wellbeing and the advancement of education among children, young people, families and communities — particularly those who are inactive or experiencing socio-economic disadvantage, financial hardship, disability or other barriers to participation — by organising, supporting and delivering accessible tennis programmes in schools and local communities.' },
    { id: 'gov', type: 'cards', band: 'white', style: 'number', items: [
      { number: '01', title: 'Strategic leadership & planning', text: 'Providing clear direction for our physical-activity and funding aims.', media: null, alt: '', link: null },
      { number: '02', title: 'Advocacy', text: 'Promoting the benefits of physical activity, and helping secure additional resources.', media: null, alt: '', link: null },
      { number: '03', title: 'Partnership building', text: 'Opening doors for the Foundation and engaging new and existing partners.', media: null, alt: '', link: null },
      { number: '04', title: 'Accountability', text: 'Managing performance and ensuring continuous improvement against our objectives.', media: null, alt: '', link: null },
      { number: '05', title: 'Good governance', text: 'Ensuring appropriate standards of governance are met and managing risk appropriately.', media: null, alt: '', link: null },
      { number: '✓', title: 'Independent oversight', text: 'A voluntary board safeguarding the charity’s strategy, finances and integrity.', media: null, alt: '', link: null },
    ] },
    { id: 'docs', type: 'cards', band: 'white', style: 'doc', items: [
      { title: 'Governing documents', subtitle: 'Available on request — coming soon', icon: 'file', text: '', media: null, alt: '', link: page('contact') },
      { title: 'Board meetings & minutes', subtitle: 'Available on request — coming soon', icon: 'folder', text: '', media: null, alt: '', link: page('contact') },
    ] },
    { id: 'reg', type: 'notice', band: 'cream', title: 'Registration status', text: REG, until: '' },
  ],
  contact: [
    smallHero('Contact us', 'Let’s work together', 'Whether you are a school, community organisation, funder, potential partner, or simply want to find out more, we’d love to hear from you.'),
    { id: 'send', type: 'heading', band: 'white', column: 'left', anchor: 'message', text: 'Send us a message', level: 2 },
    { id: 'form', type: 'form', band: 'white', column: 'left', form: 'contact', intro: '' },
    { id: 'lines', type: 'text', band: 'white', column: 'right', style: 'lines', text: '✉️ [Use the form to send us a message](#message)\n📞 [07786 913182](tel:07786913182)' },
    { id: 'ways', type: 'heading', band: 'white', column: 'right', eyebrow: 'Ways to support', text: '', level: 3 },
    { id: 'ways-text', type: 'text', band: 'white', column: 'right', style: 'small', text: 'Partner with us · Fund our programmes · Become a supporter · Talk to us about funding' },
    { id: 'reg', type: 'notice', band: 'white', column: 'right', title: 'Registration status', text: `${REG} We welcome donations, partnerships and funding — please get in touch to support our work.`, until: '' },
  ],
}
const ctx = { blockedHosts: siteRow.blocked_hosts, portalLinks: false, pageIds: Object.values(ids) }
for (const p of PAGES) {
  const { blocks, problems } = B.cleanBlocks(BLOCKS[p.path], ctx)
  if (problems.length && APPLY) { console.error(`“${p.title}” has problems:`, problems); process.exit(1) }
  say(`page “${p.title}” (/${p.path}): ${blocks.length} blocks${problems.length ? ` — dry-run problems: ${problems.map(x => x.message).join('; ')}` : ''}`)
  if (APPLY) { const r = await db.from('impact_site_pages').update({ draft: blocks, title: p.title, seo_title: p.seo, seo_description: DESC }).eq('id', ids[p.path]); if (r.error) throw r.error }
}

// 5. Design (after the pages and images, which it names)
const design = {
  colours: { primary: '#d00028', dark: '#16141b', soft: '#faf7f5', background: '#faf7f5', text: '#16141b' },
  font: 'segoe', logoMedia: media.logo, footerLogoMedia: media.footerLogo, faviconMedia: media.favicon, logoAlt: 'Ten Project Foundation',
  navButtons: [{ label: 'Support our work', link: page('contact'), style: 'primary' }],
  footerPages: true,
  footerText: `**Registration.** ${REG}`,
  copyright: '© {year} Ten Project Foundation. All rights reserved.',
  css: readFileSync(new URL('./site-designs/ten-project-foundation.css', import.meta.url), 'utf8'),
}
say(`design: the live stylesheet (${(design.css.length / 1024).toFixed(1)} KB), logo, footer logo, favicon, “Support our work” button, footer text`)
if (APPLY) { const r = await db.from('impact_sites').update({ design }).eq('id', siteId); if (r.error) throw r.error }
console.log(APPLY ? 'Done.' : '')
