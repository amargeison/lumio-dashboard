// The full weekly newsletter: this weekend's dates from the day alone (all year; only a
// dated exception stops a session), venues grouped by area and shown once, every line with
// a link, the inclusive note from the partner's own words, the family's own box, the email
// (real text, alt text on every image, escaped), and the AI's part checked.
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'   // registers the @/ import hooks

const W = await import('../../src/lib/impact/weekly.ts')

const ID = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const FP = ID(901), BI = ID(902), BFPT = ID(903)
const partners = [
  { id: FP, name: 'The Fred Perry Tennis Trust', url: 'https://fredperrytennistrust.com/', description: 'Supports Brighton & Leeds.', logo: null },
  { id: BI, name: 'Bright Ideas for Tennis', url: 'https://brightideasfortennis.org/', description: 'Designed for families as well as adults and children with learning, sensory and physical disabilities.', logo: null },
  { id: BFPT, name: 'Barclays Free Park Tennis', url: null, description: '', logo: null },
]
const v = (n, o) => ({ id: ID(n), name: `Venue ${n}`, town: null, postcode: null, day: null, time: null, status: 'running', partnerId: null, bookingUrl: null, inclusive: false, ...o })
const venues = [
  v(1, { name: 'Armley Park Tennis Courts', town: 'Leeds', postcode: 'LS12 3LW', day: 'Sunday', time: '1pm-2pm', partnerId: FP }),
  v(2, { name: 'Coombe Wood LTC', town: 'Kingston', postcode: 'KT2 7BS', day: 'Saturday', time: '1.10pm-1.50pm', partnerId: BI, inclusive: true }),
  v(3, { name: 'Kingston Road Rec Ground', town: 'Kingston', postcode: 'KT3 3RY', day: 'Saturday', time: '1.30pm-2.30pm' }),
  v(4, { name: 'Goodmayes Park', town: 'Ilford', postcode: 'IG3 9SP', day: 'Saturday', time: '10am-11am', partnerId: BFPT, bookingUrl: 'https://clubspark.lta.org.uk/LearnAtGoodmayesPark/Coaching' }),
  v(5, { name: 'Valentines Park', town: 'Ilford', postcode: 'IG1 4UA', day: 'Saturday', time: '10am-11am', partnerId: BFPT, bookingUrl: null }),
  v(6, { name: 'Tonbridge Tennis Club', town: 'Tonbridge', postcode: 'TN10 4PU', status: 'coming_soon' }),
  v(7, { name: 'North Oxford Lawn Tennis Club', town: 'Oxford', day: 'Friday', time: '4.30pm-5.30pm', status: 'coming_soon', partnerId: BI, inclusive: true }),
  v(8, { name: 'Old Venue', town: 'Leeds', day: 'Sunday', status: 'paused' }),
  v(9, { name: 'Clayhall Park', town: 'Ilford', day: 'Sunday', time: '10am-11am', partnerId: BFPT, bookingUrl: 'https://clubspark.lta.org.uk/LearnAtClayhallPark/Coaching' }),
]
const REG = 'https://www.tenproject.org.uk/book'
const TODAY = '2026-11-26'   // a Thursday
const data = (o = {}) => ({
  org: 'Ten Project', colour: '#D7262C', logo: null, registerUrl: REG,
  whyCome: ['All abilities welcome', 'Aimed at children aged 4 - 10 but everyone is welcome'],
  optInReason: 'You’re getting this because you signed up to hear from Ten Project.',
  address: '7 Cranmer Close, Morden, London SM4 4SU', social: { facebook: 'https://www.facebook.com/tenprojectuk/', x: 'https://twitter.com/tenprojectuk', instagram: 'http://insecure.example/' },
  today: TODAY, venues, noSession: new Set([`${ID(3)}|2026-11-28`]), partners,
  reviews: [{ id: ID(801), quote: 'My kids <b>love</b> it & so do I!', firstName: 'Sarah', venue: 'Armley Park Tennis Courts', date: '2026-11-22' }],
  images: {
    [ID(701)]: { url: 'https://cdn.example/hero.webp', alt: 'Families playing tennis', width: 1600, height: 900 },
    [ID(702)]: { url: 'https://cdn.example/a.webp', alt: 'A rally', width: 800, height: 600 },
    [ID(703)]: { url: 'https://cdn.example/b.webp', alt: 'High fives', width: 800, height: 600 },
  },
  ...o,
})

test('dates: the next date on that weekday, today included, all year round', () => {
  assert.equal(W.nextDate('Saturday', TODAY), '2026-11-28')
  assert.equal(W.nextDate('Sunday', TODAY), '2026-11-29')
  assert.equal(W.nextDate('Thursday', TODAY), TODAY)
  assert.equal(W.nextDate('Wednesday', TODAY), '2026-12-02')
  assert.equal(W.nextDate('sunday 10:30', TODAY), '2026-11-29', 'a day written with a time still counts')
  assert.equal(W.nextDate('', TODAY), null)
  assert.equal(W.nextDate('Someday', TODAY), null)
  assert.equal(W.nextDate('Saturday', '2026-12-26'), '2026-12-26', 'Boxing Day weekend: still on (school holidays don’t stop community sessions)')
  assert.equal(W.longDate('2026-11-28'), 'Saturday 28th November')
  assert.equal(W.longDate('2026-12-01'), 'Tuesday 1st December')
  assert.equal(W.longDate('2026-12-22'), 'Tuesday 22nd December')
  assert.equal(W.longDate('2026-12-13'), 'Sunday 13th December')
})

test('sessions: grouped by area; paused and coming soon left out; exceptions shown', () => {
  const g = W.weekendSessions(data())
  assert.deepEqual(g.map(x => x.area), ['Ilford', 'Kingston', 'Leeds'])
  const all = g.flatMap(x => x.lines)
  assert.equal(all.length, 6, 'paused and coming-soon venues not in the sessions list')
  assert.ok(!all.some(l => l.venue === 'Old Venue'))
  const by = n => all.find(l => l.venue === n)
  assert.equal(by('Armley Park Tennis Courts').dateLabel, 'Sunday 29th November')
  assert.equal(by('Armley Park Tennis Courts').time, '1pm-2pm')
  assert.equal(by('Kingston Road Rec Ground').state, 'off', 'dated exception')
  assert.equal(by('Kingston Road Rec Ground').dateLabel, null)
  assert.equal(by('Tonbridge Tennis Club'), undefined)
  assert.equal(by('North Oxford Lawn Tennis Club'), undefined, 'coming soon wins over its Friday time')
  assert.deepEqual(W.comingSoon(data()).map(x => x.venue), ['North Oxford Lawn Tennis Club', 'Tonbridge Tennis Club'])
  // Kingston: the running one first, then the one off this week.
  assert.deepEqual(g.find(x => x.area === 'Kingston').lines.map(l => l.state), ['on', 'off'])
})

test('sessions: every line has a link — Book directly for its own booking page, else REGISTER NOW', () => {
  const all = W.weekendSessions(data()).flatMap(x => x.lines)
  const by = n => all.find(l => l.venue === n)
  assert.deepEqual(by('Goodmayes Park').link, { label: 'Book directly', url: 'https://clubspark.lta.org.uk/LearnAtGoodmayesPark/Coaching', direct: true })
  assert.deepEqual(by('Valentines Park').link, { label: 'REGISTER NOW', url: REG, direct: false }, 'no booking link → REGISTER NOW, never nothing')
  for (const l of all) assert.ok(l.link?.url, `${l.venue} has a link`)
  assert.equal(by('Kingston Road Rec Ground').link.label, 'REGISTER NOW')
})

test('inclusive note: the partner’s own description, once', () => {
  const g = W.weekendSessions(data())
  assert.deepEqual(W.inclusiveNote(g, partners), [{ text: partners[1].description, url: 'https://brightideasfortennis.org/', partnerId: BI }])
  assert.deepEqual(W.inclusiveNote(W.weekendSessions(data({ venues: venues.filter(x => !x.inclusive) })), partners), [])
})

test('your session this weekend: on, off, coming soon, unknown', () => {
  const g = W.weekendSessions(data())
  assert.deepEqual(W.yourSession(g, ID(1)), { title: 'Your session this weekend', body: 'Armley Park Tennis Courts, Sunday 29th November, 1pm-2pm', link: { label: 'REGISTER NOW', url: REG, direct: false } })
  assert.match(W.yourSession(g, ID(3)).body, /no session at Kingston Road Rec Ground this week/)
  assert.match(W.yourSession(g, ID(6), 'this weekend', W.comingSoon(data())).body, /coming soon/)
  assert.equal(W.yourSession(g, ID(8)), null, 'paused venue: no box')
  assert.equal(W.yourSession(g, null), null)
})

const content = W.cleanWeekly({
  hero: { media: ID(701) }, heroHeadline: 'Your community. Your court.', intro: 'Come and join us <script>!\n\nIt’s FREE.',
  highlights: [{ media: ID(702) }, { media: ID(703) }, { media: null, photoRemoved: true }, { media: ID(799) }],
  reviewId: ID(801), partnerId: FP, spotlightHeadline: 'Teaming up with the Fred Perry Tennis Trust', closing: 'Are you ready?', subjects: ['A', 'B'],
  extra: 'dropped',
})

test('content: cleaned and capped; unknown fields dropped', () => {
  assert.equal(content.extra, undefined)
  assert.equal(content.highlights.length, 4)
  assert.deepEqual(W.weeklyMediaIds(content), [ID(701), ID(702), ID(703), ID(799)])
  assert.equal(W.cleanWeekly({ reviewId: 'not-an-id', hero: { media: '../../x' } }).reviewId, null)
  assert.equal(W.cleanWeekly({ hero: { media: '../../x' } }).hero, null)
  assert.equal(W.weeklyProblem('', content, { registerUrl: REG }), 'Add a subject line.')
  assert.equal(W.weeklyProblem('HI', { ...content, intro: '' }, { registerUrl: REG }), 'Write the intro.')
  assert.match(W.weeklyProblem('HI', content, { registerUrl: null }), /REGISTER NOW link/)
  assert.equal(W.weeklyProblem('HI', content, { registerUrl: REG }), null)
})

test('email: Harry’s order, sessions once, real text, every image has alt text, all escaped', () => {
  const { html, text } = W.renderWeekly('IT’S THAT TIME OF THE WEEK! 🎾', 'FREE family tennis', content, data(), { venueId: ID(1), unsubscribeUrl: 'https://lumiosports.com/api/impact/unsubscribe?t=abc' })
  const at = s => html.indexOf(s)
  // Order.
  const order = ['Your session this weekend', 'hero.webp', 'YOUR COMMUNITY. YOUR COURT.'.toLowerCase(), 'Highlights', 'This weekend’s sessions', 'Review of the week', 'Teaming up with', 'Why come?', 'Are you ready?', 'Coming soon', 'Unsubscribe']
  const pos = order.map(s => html.toLowerCase().indexOf(s.toLowerCase()))
  assert.ok(pos.every(p => p > 0), JSON.stringify(pos))
  assert.deepEqual([...pos].sort((a, b) => a - b), pos, 'sections in order')
  // Sessions once.
  assert.equal(html.split('Goodmayes Park').length - 1, 1, 'the venue list appears once')
  assert.ok(at('Book directly') > 0 && html.includes('No session this week') && html.includes('Coming soon'))
  assert.ok(html.includes('Coombe Wood LTC*') && html.includes('*Designed for families'))
  // Venue names are the links; REGISTER NOW is only the big buttons (top, bottom, and this family's box).
  assert.equal((html.match(/>REGISTER NOW</g) ?? []).length, 3)
  assert.equal(W.renderWeekly('S', 'P', content, data(), { venueId: null, unsubscribeUrl: null }).html.match(/>REGISTER NOW</g).length, 2, 'no box: top and bottom only')
  assert.match(html, /<a href="https:\/\/www\.tenproject\.org\.uk\/book"[^>]*>Valentines Park<\/a>/, 'a venue without a booking page links its name to REGISTER NOW')
  assert.match(html, /<a href="https:\/\/clubspark\.lta\.org\.uk\/LearnAtGoodmayesPark\/Coaching"[^>]*>Goodmayes Park<\/a>/, 'ClubSpark venues link to their own booking page')
  // Coming soon: names only, no links.
  const soon = html.slice(html.indexOf('Coming soon</h2>'), html.indexOf('background:#f2f2f2'))
  assert.ok(soon.includes('Tonbridge Tennis Club') && soon.includes('North Oxford Lawn Tennis Club') && !soon.includes('<a '))
  // Images: every one has alt text; the missing/removed ones are simply left out.
  const imgs = html.match(/<img [^>]*>/g) ?? []
  assert.equal(imgs.length, 3)
  for (const i of imgs) assert.match(i, /alt="[^"]+"/)
  assert.ok(!html.includes(ID(799)))
  // Escaped, and the review exactly as given.
  assert.ok(!html.includes('<script>') && html.includes('&lt;script&gt;'))
  assert.ok(html.includes('“My kids &lt;b&gt;love&lt;/b&gt; it &amp; so do I!”'))
  assert.ok(html.includes('Sarah, Armley Park Tennis Courts'))
  // Footer: https social links only, opt-in reason, address once, unsubscribe.
  assert.ok(html.includes('>Facebook<') && html.includes('>X<') && !html.includes('insecure.example'))
  assert.ok(html.includes('signed up to hear from Ten Project'))
  assert.equal(html.split('Morden, London').length - 1, 1)
  assert.ok(html.includes('https://lumiosports.com/api/impact/unsubscribe?t=abc'))
  // Email-safe: tables, a 600px frame for Outlook, the preview line hidden at the top.
  assert.ok(html.includes('<!--[if mso]>') && html.includes('max-width:600px') && html.includes('FREE family tennis'))
  // Plain text part carries the same content.
  for (const s of ['YOUR SESSION THIS WEEKEND', 'THIS WEEKEND’S SESSIONS', 'Book directly: https://clubspark', 'REGISTER NOW: https://www.tenproject.org.uk/book', '“My kids <b>love</b> it & so do I!”', 'WHY COME?', 'COMING SOON\nNorth Oxford Lawn Tennis Club, Oxford', 'Unsubscribe from news: https://lumiosports.com'])
    assert.ok(text.includes(s), s)
  assert.equal(text.split(REG).length - 1, 1, 'plain text: one register link, not one per venue')
})

test('email: no home venue → no box; no review or partner chosen → those sections left out', () => {
  const { html } = W.renderWeekly('S', 'P', { ...content, reviewId: null, partnerId: null }, data(), { venueId: null, unsubscribeUrl: null })
  assert.ok(!html.includes('Your session this weekend') && !html.includes('Review of the week') && !html.includes('Partner spotlight') && !html.includes('Teaming up'))
  assert.ok(html.includes('each family gets its own link'))
})

test('AI: subjects in Harry’s style; ids only from the records; numbers only from the facts', () => {
  const facts = W.weeklyFacts(data())
  assert.ok(facts.includes('Leeds: Armley Park Tennis Courts (Sunday 29th November, 1pm-2pm)'))
  assert.ok(facts.includes(`${ID(801)}: Sarah`))
  const d = W.checkWeeklyDraft({
    subjects: ['serving your community this weekend?', 'Join the family fun! 🎾', 'OVER 5000 FAMILIES!'],
    preheader: 'FREE family tennis this weekend', heroHeadline: 'YOUR COMMUNITY. YOUR COURT.',
    intro: 'Come along on Sunday 29th November.\n\nIt is FREE.', spotlightHeadline: 'Over 300 children helped', closing: 'Register now!',
    reviewId: ID(999), partnerId: FP,
  }, facts, { reviews: [ID(801)], partners: [FP, BI] }, data())
  assert.deepEqual(d.subjects, ['SERVING YOUR COMMUNITY THIS WEEKEND? 🎾', 'JOIN THE FAMILY FUN! 🎾'], 'an invented figure drops that subject')
  assert.equal(d.intro, 'Come along on Sunday 29th November.\n\nIt is FREE.', 'dates from the facts are fine')
  assert.equal(d.spotlightHeadline, '', '300 isn’t in the facts')
  assert.equal(d.reviewId, null, 'a review id that isn’t in the records')
  assert.equal(d.partnerId, FP)
  const p = W.weeklyPrompt('Ten Project', facts, { tone: 'warm', readingAge: 9, use: [], avoid: [], signOff: '' })
  assert.match(p.system, /Never invent sessions/)
  assert.match(p.user, /Never copy, change or invent a quote/)
})

// ─── When it goes out ───────────────────────────────────────────────────────
const at = (today, time, o = {}) => data({ today, time, noSession: new Set(), ...o })
const dates = d => W.weekendSessions(d).flatMap(g => g.lines).map(l => `${l.venue}|${l.date}`).sort()

test('start times: as venues write them', () => {
  assert.equal(W.startMinutes('10am-11am'), 600)
  assert.equal(W.startMinutes('1pm-2pm'), 780)
  assert.equal(W.startMinutes('1.10pm-1.50pm'), 790)
  assert.equal(W.startMinutes('1-2pm'), 780)
  assert.equal(W.startMinutes('12pm-1pm'), 720)
  assert.equal(W.startMinutes('10:30'), 630)
  assert.equal(W.startMinutes(''), null)
  assert.equal(W.startMinutes(null), null)
})

test('sent Saturday afternoon: Saturday morning sessions drop out, Sunday ones stay, wording follows', () => {
  const d = at('2026-11-28', '15:00')
  const got = dates(d)
  assert.ok(!got.some(x => x.startsWith('Goodmayes Park')), 'Saturday 10am, sent 3pm: gone')
  assert.ok(!got.some(x => x.startsWith('Coombe Wood')), 'Saturday 1.10pm: gone')
  assert.ok(got.includes('Armley Park Tennis Courts|2026-11-29') && got.includes('Clayhall Park|2026-11-29'))
  assert.equal(W.sessionsWhen(d), 'tomorrow')
  assert.equal(W.sessionsTitle('tomorrow'), 'Tomorrow’s sessions')
  // Saturday morning: everything still to come → "this weekend"; at 11:00 Goodmayes (10am) has gone.
  assert.equal(W.sessionsWhen(at('2026-11-28', '08:00')), 'this weekend')
  assert.ok(!dates(at('2026-11-28', '11:00')).some(x => x.startsWith('Goodmayes')))
  assert.ok(dates(at('2026-11-28', '11:00')).some(x => x.startsWith('Coombe Wood')))
})

test('sent Sunday: Saturday is over; morning → today; evening → rolls to next weekend', () => {
  const am = at('2026-11-29', '09:00')
  assert.deepEqual(dates(am), ['Armley Park Tennis Courts|2026-11-29', 'Clayhall Park|2026-11-29'])
  assert.equal(W.sessionsWhen(am), 'today')
  const pm = at('2026-11-29', '14:00')
  assert.deepEqual(dates(pm), [], 'Sunday 2pm: Clayhall (10am) and Armley (1pm) have both started')
  const eve = at('2026-11-29', '18:30')
  assert.equal(W.sessionsWhen(eve), 'next weekend')
  assert.ok(dates(eve).includes('Goodmayes Park|2026-12-05') && dates(eve).includes('Armley Park Tennis Courts|2026-12-06'))
  assert.equal(W.sessionsTitle('next weekend'), 'Next weekend’s sessions')
  assert.equal(W.yourSession(W.weekendSessions(eve), ID(1), 'next weekend').title, 'Your session next weekend')
  // Monday: the coming weekend, "this weekend".
  assert.equal(W.sessionsWhen(at('2026-11-30', '09:00')), 'this weekend')
  // A dated exception still applies to the rolled date.
  const off = at('2026-11-29', '18:30', { noSession: new Set([`${ID(4)}|2026-12-05`]) })
  assert.equal(W.weekendSessions(off).flatMap(g => g.lines).find(l => l.venue === 'Goodmayes Park').state, 'off')
})

test('words must fit the send time: checked on the AI draft and before any send', () => {
  const eve = at('2026-11-29', '18:30'), sat = at('2026-11-28', '15:00'), thu = at(TODAY, '10:00')
  assert.equal(W.timingProblem('Free tennis this weekend!', eve), 'this weekend')
  assert.equal(W.timingProblem('Free tennis next weekend!', eve), null)
  assert.equal(W.timingProblem('See you tomorrow', sat), null)
  assert.equal(W.timingProblem('See you today', sat), 'today', 'nothing left today')
  assert.equal(W.timingProblem('Join us this weekend', sat), null, 'Sunday is still this weekend')
  assert.equal(W.timingProblem('Join us this weekend', thu), null)
  assert.equal(W.timingProblem('Join us next weekend', thu), 'next weekend')
  assert.equal(W.timingProblem('No session this weekend at one venue', thu), null)
  const c = { ...content, intro: 'Come along this weekend.' }
  assert.equal(W.weeklyProblem('JOIN US 🎾', c, thu), null)
  assert.match(W.weeklyProblem('JOIN US 🎾', c, eve), /The intro says “this weekend”, but when it goes out this weekend is over/)
  assert.match(W.weeklyProblem('FREE TENNIS TODAY 🎾', content, sat), /The subject says “today”/)
  assert.match(W.weeklyProblem('HI', content, thu, 'Fun today'), /preview line says “today”/)
  // The AI is told the word and its other words are dropped if they don't fit.
  const facts = W.weeklyFacts(eve)
  assert.match(facts, /Speak of the sessions as "next weekend"/)
  assert.match(facts, /Never say .*"this weekend"/)
  const d = W.checkWeeklyDraft({ subjects: ['FUN THIS WEEKEND!', 'FUN NEXT WEEKEND!'], intro: 'See you this weekend.', closing: 'See you next weekend!' }, facts, { reviews: [], partners: [] }, eve)
  assert.deepEqual(d.subjects, ['FUN NEXT WEEKEND! 🎾'])
  assert.equal(d.intro, '')
  assert.equal(d.closing, 'See you next weekend!')
})

test('spotlight: never the partner already shown as the note; the headline names the partner', () => {
  const d0 = data()
  assert.deepEqual([...W.noteShownPartners(d0)], [BI])
  const facts = W.weeklyFacts(d0)
  assert.ok(!facts.includes(`- ${BI}:`), 'not offered to the AI')
  assert.match(facts, /Not for the spotlight .*Bright Ideas for Tennis/)
  const pick = o => W.checkWeeklyDraft({ intro: 'x', ...o }, facts, { reviews: [], partners: [FP, BI, BFPT] }, d0)
  assert.equal(pick({ partnerId: BI }).partnerId, null)
  assert.equal(pick({ partnerId: FP, spotlightHeadline: 'Meet our amazing partner' }).spotlightHeadline, '', 'doesn’t name it: dropped')
  assert.equal(pick({ partnerId: FP, spotlightHeadline: 'Meet The Fred Perry Tennis Trust' }).spotlightHeadline, 'Meet The Fred Perry Tennis Trust')
  // Rendering: a headline that doesn't name the partner becomes "Partner spotlight: <name>".
  const { html } = W.renderWeekly('S', 'P', { ...content, spotlightHeadline: 'Meet our amazing partner' }, d0, { venueId: null, unsubscribeUrl: null })
  assert.ok(html.includes('Partner spotlight: The Fred Perry Tennis Trust') && !html.includes('Meet our amazing partner'))
  assert.ok(W.namesPartner('Teaming up with the fred perry tennis trust!', 'The Fred Perry Tennis Trust'))
  // Chosen by hand: refused before sending, with the reason.
  assert.match(W.weeklyProblem('HI', { ...content, partnerId: BI }, d0), /Bright Ideas for Tennis’s description is already shown as the \* note/)
  // When no inclusive venue runs this week, Bright Ideas may be the spotlight again.
  assert.equal(W.noteShownPartners(data({ venues: venues.filter(x => !x.inclusive) })).size, 0)
})
