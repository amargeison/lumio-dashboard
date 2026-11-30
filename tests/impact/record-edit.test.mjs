// Add/Edit on live portals: the importer's reading and checks, the form's own fields,
// and only changed fields written and logged.
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'

const R = await import('../../src/lib/impact/record-edit.ts')
const blank = cat => R.formValues(cat, null)

test('a school: status, funding, contacts and safeguarding lead, read like the importer', () => {
  const v = { ...blank('schools'), name: 'st marys primary', status: 'confirmed', funding_source: 'PE and Sport Premium', head_name: 'J Bloggs', safeguarding_lead: 'A Lead', contact_email: 'Office@StMarys.sch.uk', contact_phone: '020 7946 0000', postcode: 'sw1a1aa' }
  const c = R.checkForm('schools', v)
  assert.deepEqual(c.errors, [])
  assert.equal(c.row.name, 'St Marys Primary')
  assert.equal(c.row.status, 'confirmed')
  assert.equal(c.row.safeguarding_lead, 'A Lead')
  assert.equal(c.row.contact_email, 'office@stmarys.sch.uk')
  assert.equal(c.row.postcode, 'SW1A 1AA')
})

test('a bad email or phone is refused, as the importer would flag it', () => {
  const c = R.checkForm('schools', { ...blank('schools'), name: 'X School', contact_email: 'not an email', contact_phone: 'call reception' })
  assert.equal(c.errors.length, 2, c.errors.join(' | '))
  assert.match(c.errors[0], /Can’t read/)
})

test('a venue: day, time, length, capacity, status, booking link, partner, inclusive', () => {
  const v = { ...blank('venues'), name: 'Netherby Green', session_day: 'Saturday', session_time: '10am-11am', session_minutes: '60', capacity: '30', status: 'coming_soon', external_url: 'https://book.example.org/x', partner_id: '00000000-0000-4000-8000-000000000001', inclusive: 'true', town: 'Netherby' }
  const c = R.checkForm('venues', v)
  assert.deepEqual(c.errors, [])
  assert.equal(c.row.session_day, 'Saturday'); assert.equal(c.row.session_time, '10am-11am')
  assert.equal(c.row.session_minutes, 60); assert.equal(c.row.capacity, 30)
  assert.equal(c.row.status, 'coming_soon'); assert.equal(c.row.inclusive, true)
  assert.equal(c.row.partner_id, '00000000-0000-4000-8000-000000000001')
})

test('an unticked box is No, never blank (inclusive can’t be null)', () => {
  assert.equal(R.checkForm('venues', { ...blank('venues'), name: 'V', inclusive: '' }).row.inclusive, false)
  assert.equal(R.checkForm('venues', { ...blank('venues'), name: 'V', inclusive: 'true' }).row.inclusive, true)
})

test('a venue time with the day in it is stored once; an unreadable time or link is refused', () => {
  assert.equal(R.checkForm('venues', { ...blank('venues'), name: 'V', session_day: '', session_time: 'Saturday 10:00' }).row.session_day, 'Saturday')
  assert.equal(R.checkForm('venues', { ...blank('venues'), name: 'V', session_day: '', session_time: 'Saturday 10:00' }).row.session_time, '10:00')
  assert.match(R.checkForm('venues', { ...blank('venues'), name: 'V', session_day: 'Saturday', session_time: 'mornings' }).errors.join(), /Time/)
  assert.match(R.checkForm('venues', { ...blank('venues'), name: 'V', external_url: 'http://insecure.example' }).errors.join(), /https/)
  assert.match(R.checkForm('venues', { ...blank('venues'), name: 'V', capacity: '-3' }).errors.join(), /Capacity/)
  assert.match(R.checkForm('venues', { ...blank('venues'), name: 'V', status: 'running' }).warnings.join(), /needs a day and a time/)
})

test('a coach: email, role, certificates with dates; specialisms are a placeholder, not a value', () => {
  const b = blank('coaches')
  assert.equal(b.specialisms, '')
  assert.equal(R.fieldsFor('coaches').find(f => f.key === 'specialisms').placeholder.length > 0, true)
  const c = R.checkForm('coaches', { ...b, name: 'sam porter', email: 'Sam@Example.org', role: 'lead', dbs_status: 'valid', dbs_expiry: '2027-03-01', first_aid_expiry: '2026-12-20', safeguarding_date: '2027-01-15', specialisms: 'Mini Red; inclusive' })
  assert.deepEqual(c.errors, [])
  assert.equal(c.row.name, 'Sam Porter'); assert.equal(c.row.email, 'sam@example.org'); assert.equal(c.row.role, 'lead')
  assert.equal(c.row.dbs_expiry, '2027-03-01'); assert.deepEqual(c.row.specialisms, ['Mini Red', 'inclusive'])
  assert.match(R.checkForm('coaches', { ...b, name: 'Sam' }).warnings.join(), /Only a first name/)
  assert.match(R.checkForm('coaches', { ...b, name: '' }).errors.join(), /needed/)
})

test('families and children: consent is Yes, No or Not recorded, never guessed', () => {
  const f = R.checkForm('families', { ...blank('families'), guardian_name: 'dawn harper', email: 'dawn@example.org', consent_data: 'yes', consent_photo: '' })
  assert.equal(f.row.consent_data, true); assert.equal(f.row.consent_photo, null); assert.equal(f.row.guardian_name, 'Dawn Harper')
  const k = R.checkForm('children', { ...blank('children'), name: 'alfie harper', date_of_birth: '2018-05-02', year_group: 'Y3', photo_consent: 'no', medical_notes: 'Asthma' })
  assert.deepEqual(k.errors, [])
  assert.equal(k.row.photo_consent, false); assert.equal(k.row.year_group, 'Y3'); assert.equal(k.row.medical_notes, 'Asthma')
  assert.match(R.checkForm('children', { ...blank('children'), name: 'Alfie Harper' }).warnings.join(), /date of birth or year group/)
})

test('only changed fields are written and logged; a blanked field is cleared', () => {
  const before = { name: 'A School', status: 'enquiry', notes: 'x', postcode: null }
  assert.deepEqual(R.changedFields(before, { name: 'A School', status: 'confirmed', notes: null, postcode: null }), ['status', 'notes'])
  assert.deepEqual(R.changedFields(null, { name: 'A', status: 'enquiry', notes: null }), ['name', 'status'])
})
