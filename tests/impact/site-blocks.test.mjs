// Website editor blocks: only known blocks and fields; links only https/http/mailto/tel,
// never javascript: or data:, never a blocked address; portal buttons only where allowed;
// page links only to this site's pages; alt text required; page details checked.
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'

const B = await import('../../src/lib/impact/site-blocks.ts')
const P1 = '11111111-1111-4111-8111-111111111111', P2 = '22222222-2222-4222-8222-222222222222', IMG = '33333333-3333-4333-8333-333333333333'
const ctx = { blockedHosts: ['tenproject.org.uk', 'lumiosports.com'], portalLinks: false, pageIds: [P1, P2] }
const msgs = r => r.problems.map(p => p.message)

test('links: only https, http, mailto and tel; never javascript: or data:', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x', '//evil.example', 'ftp://x.example', 'https://user:pw@x.example', 'mailto:not-an-email', 'tel:call-me'])
    assert.ok('error' in B.checkUrl(bad, []), bad)
  assert.deepEqual(B.checkUrl('https://example.org/a?b=1', []), { url: 'https://example.org/a?b=1' })
  assert.deepEqual(B.checkUrl('mailto:hello@example.org', []), { url: 'mailto:hello@example.org' })
  assert.deepEqual(B.checkUrl('tel:01234 567890', []), { url: 'tel:01234567890' })
})

test('links: the site’s blocked addresses, subdomains included, in buttons and in text', () => {
  assert.match(B.checkUrl('https://www.tenproject.org.uk/book', ctx.blockedHosts).error, /can’t link to tenproject\.org\.uk/)
  assert.match(B.checkUrl('https://lumiosports.com/impact/x', ctx.blockedHosts).error, /lumiosports\.com/)
  assert.ok('url' in B.checkUrl('https://nottenproject.org.uk/', ctx.blockedHosts), 'only the host or its subdomains')
  const r = B.cleanBlocks([{ id: 'a', type: 'text', text: 'See [our friends](https://www.tenproject.org.uk/) and [x](javascript:alert(1))' }], ctx)
  assert.ok(r.problems.some(p => /tenproject\.org\.uk/.test(p.message)))
  const r2 = B.cleanBlocks([{ id: 'a', type: 'text', text: 'Click [here](javascript:alert(1))' }], ctx)
  assert.match(msgs(r2)[0], /Links must start/)
  const r3 = B.cleanBlocks([{ id: 'a', type: 'text', text: 'Visit https://tenproject.org.uk today' }], ctx)
  assert.match(msgs(r3)[0], /can’t link to tenproject\.org\.uk/, 'a bare address to a blocked site is refused too')
})

test('buttons: page links only to this site’s pages; Join and Parent app only where allowed', () => {
  assert.deepEqual(B.cleanBlocks([{ id: 'a', type: 'button', label: 'Go', link: { kind: 'page', page: P2 } }], ctx).problems, [])
  assert.match(msgs(B.cleanBlocks([{ id: 'a', type: 'button', label: 'Go', link: { kind: 'page', page: IMG } }], ctx))[0], /page on this site/)
  assert.match(msgs(B.cleanBlocks([{ id: 'a', type: 'button', label: 'Join', link: { kind: 'join' } }], ctx))[0], /can’t have Join/)
  assert.deepEqual(B.cleanBlocks([{ id: 'a', type: 'button', label: 'Join', link: { kind: 'join' } }], { ...ctx, portalLinks: true }).problems, [])
  const u = B.cleanBlocks([{ id: 'a', type: 'button', label: 'Go', link: { kind: 'url', url: 'https://example.org' } }], ctx).blocks[0]
  assert.equal(u.url, 'https://example.org/', 'a url link keeps its address under "url" for the database check too')
  assert.match(msgs(B.cleanBlocks([{ id: 'a', type: 'button', label: 'Go', link: { kind: 'url', url: 'data:text/html,hi' } }], ctx))[0], /Links must start/)
})

test('blocks: unknown types and fields dropped; text capped; ids kept or made unique; alt text required', () => {
  const r = B.cleanBlocks([
    { id: 'a', type: 'heading', text: '  Hello  ', level: 9, onclick: 'x', html: '<b>x</b>' },
    { id: 'a', type: 'text', text: 'x'.repeat(10000) },
    { id: 'c', type: 'html', html: '<script>' },
    { id: 'd', type: 'image', media: IMG, alt: '' },
    { id: 'e', type: 'image', media: '../../etc/passwd', alt: 'x' },
  ], ctx)
  assert.deepEqual(r.blocks[0], { id: 'a', type: 'heading', text: 'Hello', level: 2 })
  assert.notEqual(r.blocks[1].id, 'a', 'a repeated id gets a new one')
  assert.equal(r.blocks[1].text.length, B.LIMITS.text)
  assert.ok(!r.blocks.some(b => b.type === 'html'))
  assert.ok(msgs(r).includes('Unknown block.'))
  assert.ok(r.problems.some(p => p.blockId === 'd' && p.field === 'alt'))
  assert.equal(r.blocks.find(b => b.id === 'e').media, null, 'an image is a library id, never a path')
  assert.ok(r.problems.some(p => p.blockId === 'e' && p.field === 'media'))
  assert.equal(B.cleanBlocks(Array.from({ length: 120 }, (_, i) => ({ id: `x${i}`, type: 'social' })), ctx).blocks.length, B.LIMITS.blocks)
})

test('every block type round-trips; stats, faq, cards, notice, form, sessions', () => {
  for (const t of B.BLOCK_TYPES) assert.equal(B.emptyBlock(t).type, t)
  const r = B.cleanBlocks([
    { id: 's', type: 'stats', items: [{ value: '86%', label: 'of children', url: 'https://www.youthsporttrust.org/x' }, { value: '', label: '' }] },
    { id: 'n', type: 'notice', text: 'Closed at Christmas', until: '2026-12-31' },
    { id: 'n2', type: 'notice', text: 'x', until: 'tomorrow' },
    { id: 'f', type: 'form', form: 'anything', intro: 'Say hello' },
    { id: 'q', type: 'faq', items: [{ q: 'When?', a: 'Saturdays.' }] },
    { id: 'k', type: 'cards', items: [{ title: 'A', text: 'B', media: IMG, alt: 'A court', link: { kind: 'page', page: P1 } }] },
  ], ctx)
  assert.ok(r.problems.some(p => p.blockId === 's' && /number and a label/.test(p.message)))
  assert.ok(r.problems.some(p => p.blockId === 'n2' && p.field === 'until'))
  assert.equal(r.blocks.find(b => b.id === 'f').form, 'contact', 'only the contact form exists')
  assert.equal(r.problems.filter(p => ['q', 'k', 'n', 'f'].includes(p.blockId)).length, 0)
  assert.deepEqual(B.blockMedia(r.blocks), [IMG])
})

test('page details: addresses are slugs, never paths; reserved names refused; counters enforced', () => {
  assert.equal(B.slugify('About & Contact!'), 'about-and-contact')
  assert.equal(B.slugify('../../etc/passwd'), 'etc-passwd')
  const ok = B.cleanPageDetails({ path: 'about-us', title: 'About', seoTitle: 'About us', seoDescription: 'Who we are' })
  assert.deepEqual(ok.problems, [])
  assert.match(B.cleanPageDetails({ path: '../x', title: 'X' }).problems[0].message, /lower-case letters/)
  assert.match(B.cleanPageDetails({ path: 'media', title: 'X' }).problems[0].message, /kept for the site/)
  assert.match(B.cleanPageDetails({ path: 'x', title: 'X', seoTitle: 'y'.repeat(61) }).problems[0].message, /at most 60/)
  assert.match(B.cleanPageDetails({ path: 'x', title: 'X', seoDescription: 'y'.repeat(161) }).problems[0].message, /at most 160/)
  assert.match(B.cleanPageDetails({ path: 'x', title: '' }).problems[0].message, /name for the menu/)
})

test('new blocks (244): hero, quote, callout, logos; layout fields; anchors', () => {
  const r = B.cleanBlocks([
    { id: 'h', type: 'hero', title: 'LEARN. **PLAY.**', sub: 'Hi', media: IMG, alt: '', buttons: [{ label: 'Go', link: { kind: 'anchor', anchor: 'sessions' }, style: 'ghost' }, { label: 'Bad', link: { kind: 'url', url: 'javascript:x' } }], size: 'small', crumb: true, band: 'ink', column: 'middle', anchor: 'Top!' },
    { id: 'q', type: 'quote', quotes: ['One', '', 'Two'], who: 'Harry', unconfirmed: true, note: 'Check with Harry' },
    { id: 'c', type: 'callout', title: 'Partner', text: 'See [us](#contact)', buttons: [], style: 'neon' },
    { id: 'l', type: 'logos', items: [{ media: IMG, alt: 'Zsig' }, { media: null, alt: '' }] },
    { id: 'e', type: 'heading', eyebrow: 'Ways to support', text: '' },
  ], ctx)
  const [h, q, c, l] = r.blocks
  assert.equal(h.alt, '')
  assert.ok(r.problems.some(p => p.blockId === 'h' && p.field === 'alt'), 'a hero photo needs alt text')
  assert.ok(r.problems.some(p => p.blockId === 'h' && /Links must start/.test(p.message)), 'hero buttons are checked like any link')
  assert.deepEqual(h.buttons[0], { label: 'Go', link: { kind: 'anchor', anchor: 'sessions' }, style: 'ghost' })
  assert.equal(h.band, 'ink'); assert.equal(h.column, undefined, 'only left/right'); assert.equal(h.anchor, undefined, 'anchors are slugs')
  assert.deepEqual(q.quotes, ['One', 'Two']); assert.equal(q.note, 'Check with Harry')
  assert.equal(c.style, 'red', 'unknown style → the default'); assert.ok(!r.problems.some(p => p.blockId === 'c'), 'an in-page (#section) link in text is fine')
  assert.ok(r.problems.some(p => p.blockId === 'l' && /logo from the library/.test(p.message)))
  assert.ok(!r.problems.some(p => p.blockId === 'e'), 'a heading can be just its small line')
  assert.deepEqual(B.blockMedia(r.blocks).sort(), [IMG])
  assert.deepEqual(B.unconfirmedItems(r.blocks), [{ blockId: 'q', what: '“One”', note: 'Check with Harry' }])
  assert.match(B.cleanBlocks([{ id: 'x', type: 'button', label: 'Go', link: { kind: 'anchor', anchor: '../x' } }], ctx).problems[0].message, /section on this page/)
  assert.match(B.cleanBlocks([{ id: 'x', type: 'text', text: '[x](#../../etc)' }], ctx).problems[0].message, /Links must start/, 'only #slug anchors')
})

test('figures and cards can be flagged “to be confirmed”; notices may have no end date', () => {
  const r = B.cleanBlocks([
    { id: 's', type: 'stats', style: 'chips', sources: 'From registers', items: [{ value: '13,000+', label: 'families', url: '', unconfirmed: true, note: 'Check with Harry' }, { value: '72%', label: 'not active', url: '' }] },
    { id: 'k', type: 'cards', style: 'quote', items: [{ title: '— Parent', text: 'Great', media: null, alt: '', link: null, unconfirmed: true }] },
    { id: 'n', type: 'notice', title: 'Registration status', text: 'Applied.', until: '' },
  ], ctx)
  assert.deepEqual(r.problems, [])
  assert.equal(r.blocks[0].style, 'chips'); assert.equal(r.blocks[0].sources, 'From registers')
  assert.deepEqual(B.unconfirmedItems(r.blocks).map(u => u.what), ['13,000+ families', '— Parent'])
  assert.equal(r.blocks[2].title, 'Registration status')
})
