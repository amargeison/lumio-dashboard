import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { DRIVE_SCOPE, DRIVE_TARGETS, drivePlan, driveFileName, driveSizeProblem, driveFetchError, driveLogEntry, pickerMimeTypes, GOOGLE_SHEET, GOOGLE_DOC, GOOGLE_SLIDES } = await import('../../src/lib/impact/drive-pick.ts')
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'
const doc = (o = {}) => ({ id: ID, name: 'Families', mimeType: GOOGLE_SHEET, ...o })
const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

test('drive.file only: the portal sees just the files picked', () => {
  assert.equal(DRIVE_SCOPE, 'https://www.googleapis.com/auth/drive.file')
  const btn = read('src/app/tenproject/[slug]/_components/DriveButton.tsx')
  assert.ok(!/auth\/drive(?!\.file)|drive\.readonly|spreadsheets|documents/.test(btn.replace(/drive\.file/g, '')), 'no wider scope')
})
test('import: Sheet → .xlsx, Doc → .docx, Slides → PDF, by export', () => {
  const s = drivePlan(doc(), 'import'); assert.ok(s.ok && s.exported); assert.equal(s.fileName, 'Families.xlsx'); assert.equal(s.mime, XLSX)
  assert.match(s.url, new RegExp(`/files/${ID}/export\\?mimeType=${encodeURIComponent(XLSX).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`))
  const d = drivePlan(doc({ name: 'Register notes', mimeType: GOOGLE_DOC }), 'import'); assert.equal(d.fileName, 'Register notes.docx'); assert.equal(d.mime, DOCX)
  const p = drivePlan(doc({ name: 'Plan', mimeType: GOOGLE_SLIDES }), 'import'); assert.equal(p.fileName, 'Plan.pdf'); assert.equal(p.mime, 'application/pdf')
})
test('booklet PDF: a Doc or Slides comes as PDF; a Sheet is refused', () => {
  assert.equal(drivePlan(doc({ name: 'Booklet', mimeType: GOOGLE_DOC }), 'booklet-pdf').fileName, 'Booklet.pdf')
  const s = drivePlan(doc(), 'booklet-pdf'); assert.equal(s.ok, false); assert.match(s.error, /can’t be used here\. Choose a PDF/)
})
test('ordinary files download as they are, under their own name', () => {
  for (const [mime, name] of [[XLSX, 'list.xlsx'], ['text/csv', 'list.csv'], ['application/pdf', 'list.pdf'], ['image/jpeg', 'list.jpg']]) {
    const r = drivePlan(doc({ name, mimeType: mime, sizeBytes: '2048' }), 'import')
    assert.ok(r.ok && !r.exported, mime); assert.equal(r.fileName, name); assert.match(r.url, new RegExp(`/files/${ID}\\?alt=media&supportsAllDrives=true$`))
  }
})
test('each upload takes only its own kinds of file', () => {
  assert.equal(drivePlan(doc({ name: 'a.pdf', mimeType: 'application/pdf' }), 'logo').ok, false)
  assert.equal(drivePlan(doc({ name: 'a.png', mimeType: 'image/png' }), 'logo').ok, true)
  assert.equal(drivePlan(doc({ mimeType: GOOGLE_DOC }), 'leads').ok, false)
  assert.equal(drivePlan(doc(), 'leads').fileName, 'Families.xlsx')
  assert.equal(drivePlan(doc({ name: 'b.json', mimeType: 'application/json' }), 'booklet-json').ok, true)
  assert.equal(drivePlan(doc({ name: 'x.heic', mimeType: 'image/heic' }), 'photo').ok, false)
  assert.equal(pickerMimeTypes('logo'), 'image/png,image/jpeg,image/webp')
  assert.ok(pickerMimeTypes('import').startsWith(`${GOOGLE_SHEET},${GOOGLE_DOC},${GOOGLE_SLIDES},`))
})
test('the same limits as an upload: 10 MB (logo 2 MB), before and after the download', () => {
  assert.equal(DRIVE_TARGETS.import.maxBytes, 10 * 1024 * 1024)
  const big = drivePlan(doc({ name: 'big.xlsx', mimeType: XLSX, sizeBytes: 11 * 1024 * 1024 }), 'import')
  assert.equal(big.ok, false); assert.match(big.error, /11\.0 MB|11 MB/)
  assert.equal(drivePlan(doc({ name: 'l.png', mimeType: 'image/png', sizeBytes: 3 * 1024 * 1024 }), 'logo').ok, false)
  assert.match(driveSizeProblem(10 * 1024 * 1024 + 1, 'Families.xlsx', 'import'), /up to 10\.0 MB|up to 10 MB/)
  assert.equal(driveSizeProblem(5000, 'Families.xlsx', 'import'), null)
  assert.match(driveSizeProblem(0, 'Families.xlsx', 'import'), /empty/)
})
test('the importer still checks rows and type: a Drive file goes through its own onFile', () => {
  const card = read('src/app/tenproject/[slug]/_components/ImportCard.tsx')
  assert.match(card, /<DriveButton target="import"[^>]*onFile=\{f => onFile\(\[f\]\)\}/)
  assert.ok(DRIVE_TARGETS.import.files.length && /\.xlsx/.test(card) && /MAX_IMPORT_ROWS/.test(card))
})
test('file names: safe, with the right extension, never a path', () => {
  assert.equal(driveFileName('Term 1 / families: list', 'xlsx'), 'Term 1 families list.xlsx')
  assert.equal(driveFileName('Booklet.docx', 'pdf'), 'Booklet.pdf')
  assert.equal(driveFileName('', 'pdf'), 'Drive file.pdf')
  assert.equal(driveFileName('photo.JPG', 'jpg'), 'photo.JPG')
})
test('a bad file id is never put in a Drive address', () => {
  assert.equal(drivePlan(doc({ id: '../../etc' }), 'import').ok, false)
  assert.equal(drivePlan(doc({ id: 'abc?x=1&y' }), 'import').ok, false)
})
test('Drive errors in plain words', () => {
  assert.match(driveFetchError(403, true), /10 MB export limit/)
  assert.match(driveFetchError(404, false), /wasn’t found/)
  assert.match(driveFetchError(401, false), /ran out/)
})
test('the log: which upload and the file name, nothing else', () => {
  assert.deepEqual(driveLogEntry('import', ' Families.xlsx\n'), { target: 'import', file: 'Families.xlsx' })
  assert.equal(driveLogEntry('somewhere', 'a.xlsx'), null)
  assert.equal(driveLogEntry('import', ''), null)
  const route = read('src/app/api/impact/drive/log/route.ts')
  assert.match(route, /logSettingsEvent\(serviceDb\(\), hqId, userId, 'data', \{ action: 'google drive import', target: entry\.target, file: entry\.file \}\)/)
})
test('the token stays in the browser, is revoked after the download, and is never stored', () => {
  const btn = read('src/app/tenproject/[slug]/_components/DriveButton.tsx')
  const logCall = btn.slice(btn.indexOf("'/api/impact/drive/log'"), btn.indexOf("'/api/impact/drive/log'") + 200)
  assert.ok(!/token/i.test(logCall), 'the log request carries no token')
  assert.ok(!/localStorage|sessionStorage|document\.cookie/.test(btn))
  assert.ok(btn.indexOf('revoke(token)   // done with Google') > btn.indexOf('await res.blob()'))
  assert.ok(btn.indexOf('revoke(token)   // done with Google') < btn.indexOf('await onFile(file)'))
  assert.match(btn, /Action\.CANCEL\) \{ revoke\(token\)/)
})
test('Impact’s own Google project: its own settings, nothing from Coach', () => {
  const cfg = read('src/app/api/impact/drive/config/route.ts')
  for (const k of ['IMPACT_GOOGLE_CLIENT_ID', 'IMPACT_GOOGLE_API_KEY', 'IMPACT_GOOGLE_PROJECT_NUMBER']) assert.ok(cfg.includes(k), k)
  assert.ok(!/process\.env\.GOOGLE_|coach/i.test(cfg.replace(/not Coach's/g, '')))
  const coach = read('src/lib/coach/oauth.ts')
  assert.ok(!coach.includes('IMPACT_GOOGLE'))
})
test('every upload in the portal offers Drive', () => {
  const C = 'src/app/tenproject/[slug]/_components/'
  for (const [f, t] of [['ImportCard', 'import'], ['BookletPdfCard', 'booklet-pdf'], ['LiveSettings', 'logo'], ['WebsiteTab', 'photo'], ['WeeklyNewsletter', 'newsletter-photo'], ['LeadsTab', 'leads'], ['WelcomePackSettings', 'booklet-json']]) {
    assert.match(read(`${C}${f}.tsx`), new RegExp(`<DriveButton target="${t}"`), f)
  }
})
