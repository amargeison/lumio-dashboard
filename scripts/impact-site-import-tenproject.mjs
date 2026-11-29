// Ten Project into the Website editor (phase 3, test version): a site in the ten-project
// org, its design taken from the new-site preview at lumiosports.com/tenproject, and that
// page's sections as blocks, as they are now (restructured to the plan's 6 pages later).
// Dry run by default; --apply to write. Safe to run twice.
//
//   node scripts/impact-site-import-tenproject.mjs --uploader=<Lumio admin's sign-in email> [--apply] [--module]
//
//   - With --module, switches ten-project's Website module on (logged in the settings change
//     log). Done at golive: before then the live portal can't show these blocks.
//   - Publishes nowhere: publishing is done from the editor, to /site-preview/ten-project/.
//   - Figures and quotes the preview marks as demo are imported flagged "to be confirmed"
//     (Check with Harry), so the page shows them as such and a public site won't publish
//     them. The challenge figures keep their cited sources and aren't flagged.
//   - The preview's demo venues are replaced by the Sessions block (Ten Project's real
//     venues); its demo fundraising thermometer is left out (its words stay).
//   - No contact form yet; buttons keep their current links.
//   - Images: the banner photo (children, identifiable) is recorded as imported with photo
//     consent pending ("Harry to confirm photo consent"); logos and the icon have nobody in
//     them. All metadata is stripped as usual (WebP, at most 2,000 px).

import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

try {
  const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  for (const line of env.split('\n')) { const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '') }
} catch { /* ignore */ }
await import('../tests/impact/brackenmoor.mjs')
const M = await import('../src/lib/impact/media-server.ts')
const B = await import('../src/lib/impact/site-blocks.ts')

const arg = k => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null
const APPLY = process.argv.includes('--apply')
const UPLOADER = arg('uploader')
if (!UPLOADER) { console.error('Usage: --uploader=<email> [--apply]'); process.exit(2) }
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const say = (...a) => console.log(APPLY ? '  ✔' : '  ·', ...a)
const PUB = new URL('../public/', import.meta.url).pathname
const LIVE = 'https://www.lumiosports.com/'
const CONSENT_NOTE = 'Harry to confirm photo consent'
const CHECK = 'Check with Harry'
const APP = 'https://www.lumiosports.com'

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
const uploader = await userByEmail(UPLOADER)
if (!uploader) { console.error('The uploader login wasn’t found.'); process.exit(1) }
const { data: org } = await db.from('impact_orgs').select('hq_id, settings').eq('slug', 'ten-project').single()
const hq = org.hq_id
// The module only with --module: switched on at golive, once the live portal can show these blocks.
const MODULE = process.argv.includes('--module')
say(`ten-project Website module: ${org.settings?.modules?.website === true ? 'already on' : MODULE ? 'switch on' : 'left off (add --module at golive)'}`)
if (APPLY && MODULE && org.settings?.modules?.website !== true) { const r = await db.from('impact_orgs').update({ settings: { ...org.settings, modules: { ...(org.settings?.modules ?? {}), website: true } } }).eq('slug', 'ten-project'); if (r.error) throw r.error }

const { data: site0 } = await db.from('impact_sites').select('id').eq('slug', 'ten-project').maybeSingle()
const siteRow = {
  hq_id: hq, slug: 'ten-project', name: 'Ten Project', colour: '#D7262C', note: null,
  public_url: 'https://www.lumiosports.com/site-preview/ten-project/', noindex: true,
  contact_to: null, contact_from: null, contact_fallback: null,
  blocked_hosts: ['tenprojectfoundation.org.uk'], portal_links: true,
}
say(`site ten-project: ${site0 ? 'update' : 'create'} → ${siteRow.public_url} (noindex); no contact form yet; Join / Parent app buttons allowed`)
let siteId = site0?.id
if (APPLY) {
  const r = site0 ? await db.from('impact_sites').update(siteRow).eq('id', site0.id).select('id').single() : await db.from('impact_sites').insert({ ...siteRow, design: {} }).select('id').single()
  if (r.error) throw r.error
  siteId = r.data.id
}

const PARTNERS = [['bift.png', 'Bright Ideas for Tennis'], ['zsig.png', 'Zsig'], ['park-tennis.png', 'Park Tennis Kingston'], ['rbk.png', 'Royal Borough of Kingston upon Thames'], ['leeds-council.png', 'Leeds City Council'], ['active-leeds.png', 'Active Leeds'], ['fred-perry.png', 'The Fred Perry Tennis Trust'], ['as-colour.png', 'AS Colour']]
const IMAGES = [
  { key: 'banner', file: 'tenproject_banner.jpg', alt: 'Children and families playing tennis at a Ten Project session', people: true },
  { key: 'logo', file: 'tenproject_logo.png', alt: 'Ten Project', people: false },
  { key: 'logoDark', file: 'tenproject_logo_dark.png', alt: 'Ten Project', people: false },
  { key: 'favicon', file: 'tenproject-favicon-64.png', alt: 'Ten Project icon', people: false },
  ...PARTNERS.map(([f, alt]) => ({ key: `p:${f}`, file: `partners/tp/${f}`, alt, people: false })),
]
const media = {}
for (const im of IMAGES) {
  const from = `${LIVE}${im.file}`
  const { data: have } = siteId ? await db.from('impact_media').select('id').eq('site_id', siteId).eq('imported_from', from).is('withdrawn_at', null).maybeSingle() : { data: null }
  say(`image ${im.file}: ${have ? 'already imported' : 'import'}${im.people ? ` (consent pending: ${CONSENT_NOTE})` : ''}`)
  if (have) { media[im.key] = have.id; continue }
  if (!APPLY) { media[im.key] = crypto.randomUUID(); continue }
  const processed = await M.processImage(new Uint8Array(readFileSync(`${PUB}${im.file}`)))
  const saved = await M.saveImage(db, { hqId: hq, siteId, by: uploader.id, alt: im.alt, consent: false, image: processed, imported: { from, people: im.people, note: im.people ? CONSENT_NOTE : null } })
  media[im.key] = saved.id
}

const { data: page0 } = siteId ? await db.from('impact_site_pages').select('id').eq('site_id', siteId).eq('path', '').is('archived_at', null).maybeSingle() : { data: null }
let homeId = page0?.id ?? crypto.randomUUID()
if (APPLY && !page0) {
  const r = await db.from('impact_site_pages').insert({ hq_id: hq, site_id: siteId, path: '', title: 'Home', menu_order: 10, in_menu: true, hidden: false, draft: [] }).select('id').single()
  if (r.error) throw r.error
  homeId = r.data.id
}
const a = anchor => ({ kind: 'anchor', anchor })
const url = u => ({ kind: 'url', url: u })
const CURRICULUM = [['1 & 2', 'FOREHAND'], ['3 & 4', 'BACKHAND'], ['5 & 6', 'VOLLEY'], ['7 & 8', 'SERVE'], ['9', 'GAME PLAY'], ['10', 'TEN PROJECT FESTIVAL']]
const flag = { unconfirmed: true, note: CHECK }
const BLOCKS = [
  { id: 'hero', type: 'hero', anchor: 'top', kicker: 'FREE SCHOOL & COMMUNITY TENNIS · AGES 4–10', pill: '', crumb: false, title: 'LEARN. **PLAY.** TOGETHER.',
    sub: 'Ten weeks of free, fun, game-based tennis in your child’s school — plus free weekend family sessions on your local community courts. Every child gets a T-shirt, a ball and their own Activity Booklet.',
    buttons: [{ label: 'Find a session near me →', link: a('sessions'), style: 'primary' }, { label: 'Bring it to my school', link: a('schools'), style: 'secondary' }, { label: 'Volunteer as a TENOR', link: a('parents'), style: 'ghost' }],
    note: '', media: media.banner, alt: IMAGES[0].alt, size: 'large' },
  { id: 'counters', type: 'stats', band: 'ink', style: 'chips', sources: 'Counters go live from portal registers — self-updating, funder-ready.', items: [
    { value: '13,000+', label: 'families active since we began', url: '', ...flag }, { value: '6,800+', label: 'children through the 10 weeks', url: '', ...flag },
    { value: '7,000+', label: 'families at weekend sessions', url: '', ...flag }, { value: '100%', label: 'of families would recommend us', url: '', ...flag }] },
  { id: 'what-h', type: 'heading', band: 'white', anchor: 'what', text: 'What is Ten Project?', level: 2 },
  { id: 'what-t', type: 'text', band: 'white', style: 'lead', text: 'A 10-week programme that gets families active together. Using modified equipment and balls, your child learns to hit, move, rally and score — collecting a Success Sticker in their Activity Booklet for every skill they master.' },
  { id: 'what-c', type: 'cards', band: 'white', style: 'icon', items: [
    { icon: 'award', title: 'LEARN', text: 'Physical literacy in line with the PE National Curriculum — agility, balance, coordination, and all four shots.', media: null, alt: '', link: null },
    { icon: 'play', title: 'PLAY', text: 'Fun, game-based coaching from LTA-accredited, DBS-checked coaches. Games first, always.', media: null, alt: '', link: null },
    { icon: 'heart', title: 'TOGETHER', text: 'Free weekend family sessions — mums and dads on court, meeting other families, being active together.', media: null, alt: '', link: null }] },
  { id: 'weeks-h', type: 'heading', band: 'white', text: 'Your child’s 10 weeks', level: 3 },
  { id: 'weeks', type: 'cards', band: 'white', style: 'step', items: CURRICULUM.map(([w, s]) => ({ kicker: `WEEKS ${w}`, title: s, text: '', media: null, alt: '', link: null })) },
  { id: 'weeks-n', type: 'text', band: 'white', style: 'small', text: 'Week 10 is the Ten Project Festival — the celebration where every child receives their certificate.' },
  { id: 'ch-h', type: 'heading', band: 'ink', anchor: 'challenge', column: 'left', eyebrow: 'THE CHALLENGE', text: 'Too many children aren’t active — and families even less so', level: 2 },
  { id: 'ch-s', type: 'stats', band: 'ink', column: 'left', style: 'list', sources: 'Sources: Sport England Active People / Active Lives surveys; DCMS Taking Part child survey.', items: [
    { value: '1 in 5', label: 'children aged 5–17 meet the Chief Medical Officer’s guideline of 60 active minutes a day', url: '' },
    { value: '72%', label: 'of children are not active enough during the school day', url: '' },
    { value: '10% vs 17%', label: 'of girls aged 13–17 are active, compared to boys — and children from less affluent or minority-ethnic backgrounds are less likely still', url: '' }] },
  { id: 'out-h', type: 'heading', band: 'ink', column: 'right', eyebrow: 'OUR OUTCOMES', text: 'Build a sporting habit for life — as a family', level: 2 },
  { id: 'out-t', type: 'text', band: 'ink', column: 'right', text: 'Attitudes to activity are shaped in childhood. Engaging children and parents as early as possible — and involving the whole family — is how the habit sticks. Everything we do serves three outcomes: **LEARN** (physical literacy and the life skills that support achievement in school), **PLAY** (more opportunities to play, especially for the under-represented — building confidence, self-esteem and belonging), and **TOGETHER** (parents part of their child’s learning, and the school as the hub of its community).' },
  { id: 'out-w', type: 'text', band: 'ink', column: 'right', style: 'small', text: '_Have fun · laugh · build confidence · get active · make friends · be an active role model · jump, hop, skip, run, throw, catch, hit · play fair · focus · bond · belong · volunteer · create quality family moments_' },
  { id: 'ses-h', type: 'heading', band: 'white', anchor: 'sessions', text: 'Free Community Family Sessions', level: 2 },
  { id: 'ses-t', type: 'text', band: 'white', style: 'lead', text: 'Register once, then check in with a QR scan at the gate every week — it even works with no phone signal. All equipment provided; every family welcome.' },
  { id: 'ses', type: 'sessions', band: 'white', intro: '' },
  { id: 'ses-b', type: 'button', band: 'white', label: 'Register — it’s free', link: url('https://www.tenproject.org.uk/book') },
  { id: 'par-h', type: 'heading', band: 'ink', anchor: 'parents', column: 'left', text: 'Parents — this is for you too', level: 2 },
  { id: 'par-t', type: 'text', band: 'ink', column: 'left', text: 'Ten Project is perfect for parents. For at least an hour a week, get involved, get active and play tennis with your child — free. Lend us your voice and enthusiasm and become a Ten Project **TENOR**: help run your local weekend session, with videos, session cards and coach guidance all provided.' },
  { id: 'par-l', type: 'text', band: 'ink', column: 'left', style: 'ticks', text: '- Have fun and engage with your child\n- Further your child’s learning at home\n- Become physically active as a family\n- Meet other families in your community' },
  { id: 'par-b', type: 'button', band: 'ink', column: 'left', label: 'Sign up as a TENOR', link: url('https://www.tenproject.org.uk/book') },
  { id: 'app', type: 'callout', band: 'ink', column: 'right', style: 'dark', kicker: 'THE PARENT APP', title: 'Everything about your child’s 10 weeks, in one place', text: 'This week’s skill and videos · your child’s Success Stickers as they’re earned · your weekend venue with one-tap confirm and QR check-in · all messages from your coach. No app store needed — it installs from your browser.', buttons: [{ label: 'See the app demo →', link: url(`${APP}/tenproject/demo?role=parent`), style: 'primary' }], small: '' },
  { id: 'sch-h', type: 'heading', band: 'white', anchor: 'schools', column: 'left', text: 'Schools', level: 2 },
  { id: 'sch-t', type: 'text', band: 'white', column: 'left', style: 'lead', text: 'Ten free one-hour sessions in curriculum time, delivered by LTA-accredited coaches with your teachers trained alongside — physical literacy aligned to the PE National Curriculum, and a full participation report at the end of term.' },
  { id: 'sch-l', type: 'text', band: 'white', column: 'left', style: 'ticks', text: '- LTA Level 2/3 coaches · First Aid · DBS · safeguarding trained · insured\n- Welcome pack for every child: T-shirt, ball, Activity Booklet\n- Teachers upskilled to sustain delivery after week 10\n- Attendance and progress evidence for your governors and funders' },
  { id: 'sch-b', type: 'button', band: 'white', column: 'left', style: 'dark', label: 'Book Ten Project for your school', link: url('https://www.tenproject.org.uk/register') },
  { id: 'sch-q', type: 'quote', band: 'white', column: 'left', quotes: ['“The Ten Project seems to fit the aims of Sports Premium perfectly — promoting sport in school and encouraging families to get active in the community. I will certainly be planning to use the Ten Project again next academic year.”'], who: '— Mark Clutterbuck, Headteacher, Coombe Hill Junior School', ...flag },
  { id: 'fund', type: 'callout', band: 'white', column: 'right', style: 'dark', kicker: 'NO BUDGET? WE’LL HELP YOU RAISE IT', title: 'School fundraising, built in', text: 'Funding changed for 2026/27 — so we built a way through. Run a sponsored ball hit, a fair stall or a cake sale; your school gets its own fundraising page with a live thermometer, and when you hit the target, your 10 weeks are confirmed.', buttons: [{ label: 'See a live campaign page →', link: url(`${APP}/fundraise/st-clements-demo`), style: 'secondary' }], small: '' },
  { id: 'imp-h', type: 'heading', band: 'ink', anchor: 'impact', text: 'The difference families tell us it makes', level: 2 },
  { id: 'imp-q', type: 'cards', band: 'ink', style: 'quote', items: [
    { text: 'The sessions are incredible. Thank you for the unwavering support and passion you show our children.', title: '— Parent, school programme', media: null, alt: '', link: null, ...flag },
    { text: 'You can see how much the children’s confidence has improved week after week!', title: '— Family, weekend sessions', media: null, alt: '', link: null, ...flag },
    { text: 'It’s a lovely community and the boys love coming. It’s great watching them progress in such a lovely inclusive environment.', title: '— Parent, community sessions', media: null, alt: '', link: null, ...flag }] },
  { id: 'imp-a', type: 'text', band: 'ink', style: 'chips', text: ['Health', 'Family', 'Exercise', 'Confidence', 'Focus', 'Self-Esteem', 'Socialising', 'Academic Attainment', 'Well-Being', 'Concentration'].map(x => `- ${x}`).join('\n') },
  { id: 'imp-n', type: 'text', band: 'ink', style: 'small', text: 'The areas families say Ten Project has helped — captured and reported to our partners and funders through the portal.' },
  { id: 'res-h', type: 'heading', band: 'white', anchor: 'results', eyebrow: 'THE RESULTS SO FAR', text: 'From school hall to community court — the numbers', level: 2 },
  { id: 'res', type: 'stats', band: 'white', sources: 'Figures to 31 Dec 2025, from Ten Project registers and the Coombe Hill case study. Full case study and testimonials available on request — and live from the portal for partners.', items: [
    { value: '13,000+', label: 'families — over 26,000 children and parents — active weekly through our initiatives since we began', url: '', ...flag },
    { value: '6,800+', label: 'children have completed 10 weeks of Ten Project in school', url: '', ...flag },
    { value: '4,000+', label: 'families registered, with 3,100+ choosing to stay connected by newsletter', url: '', ...flag },
    { value: '2×', label: 'families attending regularly at least doubled their weekly physical activity together', url: '', ...flag },
    { value: '50+', label: 'children and adults joined their local tennis club from one borough alone — worth £3,500+ to that club', url: '', ...flag },
    { value: '50+', label: 'schools delivered — from Kingston and Brighton to Leeds, Oxford, Eastbourne and Ilford', url: '', ...flag }] },
  { id: 'vid-h', type: 'heading', band: 'ink', anchor: 'videos', column: 'left', text: 'Videos — every shot, every warm-up', level: 2 },
  { id: 'vid-t', type: 'text', band: 'ink', column: 'left', text: 'Instruction videos for every skill in the Activity Booklet — the forehand, backhand, volley, serve, ABC warm-ups and games. Take it to your court, try it at home, try it in the park — but most of all, try it as a family.' },
  { id: 'vid-b', type: 'button', band: 'ink', column: 'right', label: 'Watch on YouTube', link: url('https://www.youtube.com/channel/UC3-1ehFIPwAKgH98SXfLf1w') },
  { id: 'co-h', type: 'heading', band: 'white', anchor: 'coaches', text: 'Our coaches', level: 2 },
  { id: 'co-t', type: 'text', band: 'white', style: 'lead', text: 'Fully qualified, experienced, and chosen through a bespoke interview process. Every Ten Project coach holds, as a minimum:' },
  { id: 'co-l', type: 'text', band: 'white', style: 'chips', text: '- LTA accredited Level 2 / 3 (or equivalent)\n- First Aid certificate\n- Enhanced DBS check (via the LTA)\n- LTA Safeguarding & Protection training\n- Insured to £5 million' },
  { id: 'area', type: 'callout', band: 'white', style: 'light', kicker: 'CURRENT TEN PROJECTS — IN YOUR AREA', title: '', text: 'Kingston · Chessington · Sutton · Wallington · Brighton · Eastbourne · Leeds · Oxford · Bracknell · Tonbridge · Hemel Hempstead · Ilford — with 50+ partner schools and new venues coming soon.', buttons: [{ label: 'Find your session', link: a('sessions'), style: 'primary' }, { label: 'Bring Ten Project to your area', link: url('https://www.tenproject.org.uk/bring-to-your-area'), style: 'secondary' }], small: '' },
  { id: 'con-h', type: 'heading', band: 'ink', anchor: 'contact', column: 'left', text: 'Contact', level: 2 },
  { id: 'con-t', type: 'text', band: 'ink', column: 'left', text: '**Email:** [info@tenproject.org.uk](mailto:info@tenproject.org.uk)\n**Phone:** +44 (0)7786 913 182\n**Address:** Ten Project Ltd, 7 Cranmer Close, Morden, London, SM4 4SU' },
  { id: 'res-pack', type: 'callout', band: 'ink', column: 'right', style: 'dark', kicker: '', title: 'Free school & parent resources', text: 'Warm-ups, games and activity ideas to use at school, at home or in the park.', buttons: [{ label: 'Download the pack (PDF)', link: url('https://www.tenproject.org.uk/_files/ugd/afd262_2e51f30c2efb4fecb6823866bd010491.pdf'), style: 'primary' }], small: '' },
  { id: 'path-h', type: 'heading', band: 'cream', column: 'left', text: 'Loved it? Keep going.', level: 3 },
  { id: 'path-t', type: 'text', band: 'cream', column: 'left', text: 'Talent pathways into local clubs, community court schemes and junior competitions — we’ll point you the right way after week 10.' },
  { id: 'partners', type: 'logos', band: 'white', anchor: 'partners', title: 'PARTNERS', items: PARTNERS.map(([f, alt]) => ({ media: media[`p:${f}`], alt, link: null })) },
]
const { blocks, problems } = B.cleanBlocks(BLOCKS, { blockedHosts: siteRow.blocked_hosts, portalLinks: true, pageIds: [homeId] })
const flagged = B.unconfirmedItems(blocks)
say(`page “Home” (/): ${blocks.length} blocks; ${flagged.length} figures/quotes flagged “to be confirmed” (${CHECK})${problems.length ? ` — problems: ${problems.map(p => `${p.blockId}: ${p.message}`).join('; ')}` : ''}`)
if (problems.length && APPLY) process.exit(1)
if (APPLY) { const r = await db.from('impact_site_pages').update({ draft: blocks, title: 'Home', seo_title: 'Ten Project — Free School & Community Tennis', seo_description: 'Free, fun, game-based tennis for children aged 4–10 — 10 weeks in school plus free weekend family sessions on your local community courts.' }).eq('id', homeId); if (r.error) throw r.error }

const link = (label, l, style) => ({ label, link: l, ...(style ? { style } : {}) })
const design = {
  colours: { primary: '#D7262C', dark: '#1B1B21', soft: '#F7F5F2', background: '#F7F5F2', text: '#1B1B21' },
  font: 'poppins', logoMedia: media.logo, footerLogoMedia: media.logoDark, faviconMedia: media.favicon, logoAlt: 'Ten Project',
  ribbon: 'NEW WEBSITE — PREVIEW · replaces the current Wix site · demo data where marked',
  nav: [link('What is Ten Project', a('what')), link('Find a session', a('sessions')), link('Parents', a('parents')), link('Schools', a('schools')), link('Results', a('results')), link('Contact', a('contact'))],
  navButtons: [link('Portal login', url(`${APP}/tenproject/demo`), 'secondary'), link('Find a free session', a('sessions'), 'primary')],
  tagline: 'Free school & community tennis for children aged 4–10. LEARN. PLAY. TOGETHER.',
  footerColumns: [
    { title: 'PROGRAMME', links: [link('What is Ten Project', a('what')), link('The Challenge & Outcomes', a('challenge')), link('Find a session', a('sessions')), link('Coaches & where we run', a('coaches')), link('Videos', a('videos'))] },
    { title: 'SCHOOLS & IMPACT', links: [link('Schools', a('schools')), link('School fundraising', a('schools')), link('Results & case study', a('results')), link('Testimonials', a('impact')), link('News', url('https://www.tenproject.org.uk/blog'))] },
    { title: 'POLICIES', links: [link('Safeguarding', url('https://www.tenproject.org.uk/safeguarding-policy')), link('Photography & Filming', url('https://www.tenproject.org.uk/photography-and-filming-policy')), link('Privacy', url('https://www.tenproject.org.uk/privacy-policy')), link('Terms', url('https://www.tenproject.org.uk/terms-and-conditions'))] },
    { title: 'PORTAL & SOCIAL', links: [link('Portal login', url(`${APP}/tenproject/demo`)), link('Facebook', url('https://www.facebook.com/tenprojectuk/')), link('X / Twitter', url('https://twitter.com/tenprojectuk')), link('Instagram', url('https://www.instagram.com/tenprojectuk/')), link('YouTube', url('https://www.youtube.com/channel/UC3-1ehFIPwAKgH98SXfLf1w'))] },
  ],
  copyright: '© {year} Ten Project Ltd · Morden, London',
  barLinks: [link('Our partners', a('partners'))],
  css: readFileSync(new URL('./site-designs/ten-project.css', import.meta.url), 'utf8'),
}
say(`design: the preview’s look (${(design.css.length / 1024).toFixed(1)} KB), Poppins, logo, footer logo, icon, menu, footer columns`)
if (APPLY) { const r = await db.from('impact_sites').update({ design }).eq('id', siteId); if (r.error) throw r.error }
console.log(APPLY ? 'Done.' : '')
