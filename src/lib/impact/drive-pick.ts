// "From Google Drive" next to the portal's uploads: which Drive files each upload takes,
// and how a picked file becomes an ordinary File for that upload's own handler (the same
// preview, checks and limits as a file from the computer).
//
// Google files are exported: Sheets as .xlsx, Docs as .docx (or PDF where only a PDF will
// do), Slides as PDF. Other files download as they are. Everything happens in the browser
// with a drive.file token (only the file the person picks), never stored. No
// database here, so the rules run the same in the browser and the tests.

export type DriveTarget = 'import' | 'leads' | 'booklet-pdf' | 'booklet-json' | 'logo' | 'photo' | 'newsletter-photo'

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'

const G = 'application/vnd.google-apps.'
export const GOOGLE_SHEET = `${G}spreadsheet`, GOOGLE_DOC = `${G}document`, GOOGLE_SLIDES = `${G}presentation`
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PDF = 'application/pdf'
const IMAGES = ['image/png', 'image/jpeg', 'image/webp']
const SPREADSHEETS = [XLSX, 'application/vnd.ms-excel', 'application/vnd.ms-excel.sheet.macroenabled.12', 'application/vnd.ms-excel.sheet.binary.macroenabled.12', 'application/vnd.oasis.opendocument.spreadsheet', 'text/csv', 'text/tab-separated-values']

interface TargetRule {
  /** Files as they are (by MIME type), and the extension each must end in (the handler checks names). */
  files: string[]
  /** Google files: what each is exported as. */
  exports: Partial<Record<string, { mime: string; ext: string }>>
  maxBytes: number
  /** What the person is told the upload takes. */
  takes: string
}

const MB = 1024 * 1024
export const DRIVE_TARGETS: Record<DriveTarget, TargetRule> = {
  import: {
    files: [...SPREADSHEETS, 'text/plain', DOCX, PDF, ...IMAGES],
    exports: { [GOOGLE_SHEET]: { mime: XLSX, ext: 'xlsx' }, [GOOGLE_DOC]: { mime: DOCX, ext: 'docx' }, [GOOGLE_SLIDES]: { mime: PDF, ext: 'pdf' } },
    maxBytes: 10 * MB, takes: 'a Google Sheet, Doc or Slides, or an Excel, CSV, Word, PDF or photo file',
  },
  leads: {
    files: [XLSX, 'application/vnd.ms-excel', 'text/csv'],
    exports: { [GOOGLE_SHEET]: { mime: XLSX, ext: 'xlsx' } },
    maxBytes: 10 * MB, takes: 'a Google Sheet, or an Excel or CSV file',
  },
  'booklet-pdf': {
    files: [PDF],
    exports: { [GOOGLE_DOC]: { mime: PDF, ext: 'pdf' }, [GOOGLE_SLIDES]: { mime: PDF, ext: 'pdf' } },
    maxBytes: 10 * MB, takes: 'a PDF, or a Google Doc or Slides (saved as PDF)',
  },
  'booklet-json': { files: ['application/json'], exports: {}, maxBytes: 2 * MB, takes: 'a booklet .json file' },
  logo: { files: IMAGES, exports: {}, maxBytes: 2 * MB, takes: 'a PNG, JPEG or WebP image' },
  photo: { files: IMAGES, exports: {}, maxBytes: 10 * MB, takes: 'a JPEG, PNG or WebP photo' },
  'newsletter-photo': { files: IMAGES, exports: {}, maxBytes: 10 * MB, takes: 'a JPEG, PNG or WebP photo' },
}

/** The MIME types the Picker shows for an upload: only files it can take. */
export const pickerMimeTypes = (t: DriveTarget) => [...Object.keys(DRIVE_TARGETS[t].exports), ...DRIVE_TARGETS[t].files].join(',')

const EXT: Record<string, string> = {
  [XLSX]: 'xlsx', 'application/vnd.ms-excel': 'xls', 'application/vnd.ms-excel.sheet.macroenabled.12': 'xlsm', 'application/vnd.ms-excel.sheet.binary.macroenabled.12': 'xlsb',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods', 'text/csv': 'csv', 'text/tab-separated-values': 'tsv', 'text/plain': 'txt',
  [DOCX]: 'docx', [PDF]: 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/json': 'json',
}

/** A Drive name made safe as a file name, ending in the right extension. */
export function driveFileName(name: string, ext: string): string {
  const base = (name || 'Drive file').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Drive file'
  return new RegExp(`\\.${ext}$`, 'i').test(base) ? base : `${base.replace(new RegExp(`\\.(?:${Object.values(EXT).join('|')}|jpeg)$`, 'i'), '')}.${ext}`
}

export interface PickedDoc { id: string; name: string; mimeType: string; sizeBytes?: number | string | null }
export type DrivePlan =
  | { ok: true; url: string; fileName: string; mime: string; exported: boolean }
  | { ok: false; error: string }

const mbText = (b: number) => `${(b / MB).toFixed(b < 10 * MB ? 1 : 0)} MB`

/** How to fetch a picked file for one upload, or why it can't be used (said before anything downloads). */
export function drivePlan(doc: PickedDoc, target: DriveTarget): DrivePlan {
  const rule = DRIVE_TARGETS[target]
  if (!doc?.id || !/^[A-Za-z0-9_-]{10,200}$/.test(doc.id)) return { ok: false, error: 'That file couldn’t be opened from Drive.' }
  const id = encodeURIComponent(doc.id)
  const exp = rule.exports[doc.mimeType]
  if (exp) {
    return { ok: true, url: `https://www.googleapis.com/drive/v3/files/${id}/export?mimeType=${encodeURIComponent(exp.mime)}`, fileName: driveFileName(doc.name, exp.ext), mime: exp.mime, exported: true }
  }
  if (!rule.files.includes(doc.mimeType)) return { ok: false, error: `${doc.name || 'That file'} can’t be used here. Choose ${rule.takes}.` }
  const size = Number(doc.sizeBytes ?? 0)
  if (size > rule.maxBytes) return { ok: false, error: `${doc.name} is ${mbText(size)}. This takes files up to ${mbText(rule.maxBytes)}.` }
  return { ok: true, url: `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`, fileName: driveFileName(doc.name, EXT[doc.mimeType] ?? 'bin'), mime: doc.mimeType, exported: false }
}

/** After the download: too big (an export's size isn't known until then), or empty. */
export function driveSizeProblem(bytes: number, fileName: string, target: DriveTarget): string | null {
  if (!bytes) return `${fileName} came back empty from Drive.`
  const max = DRIVE_TARGETS[target].maxBytes
  return bytes > max ? `${fileName} is ${mbText(bytes)}. This takes files up to ${mbText(max)}.` : null
}

/** Drive's answer to a failed download, in plain words. */
export function driveFetchError(status: number, exported: boolean): string {
  if (status === 401) return 'Google sign-in ran out. Try again.'
  if (status === 403) return exported ? 'Google couldn’t export that file: it may be over Google’s 10 MB export limit, or downloads are turned off for it.' : 'Google didn’t allow that file to be downloaded (its owner may have turned downloads off).'
  if (status === 404) return 'That file wasn’t found in Drive. It may have been moved or deleted.'
  return 'The file couldn’t be fetched from Drive. Please try again.'
}

/** What's logged for a Drive import: the upload it went to and the file name. Never the content. */
export function driveLogEntry(target: unknown, fileName: unknown): { target: DriveTarget; file: string } | null {
  if (typeof target !== 'string' || !(target in DRIVE_TARGETS)) return null
  const file = typeof fileName === 'string' ? fileName.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 160) : ''
  return file ? { target: target as DriveTarget, file } : null
}

// What the person sees when Google sign-in ends without a token. Every way it can end gets a line;
// nothing is left on "Signing in…".
export function signInProblem(code: string | undefined): string {
  switch (code) {
    case 'popup_failed_to_open': return 'Your browser blocked Google’s sign-in window. Allow pop-ups for this site, then try again.'
    case 'popup_closed': return 'The Google sign-in window was closed before it finished. Try again when you’re ready.'
    case 'access_denied': return 'Google access wasn’t allowed, so no file can be picked. Try again and choose Allow (Continue).'
    case 'no_scope': return 'Google didn’t give access to the file you’d pick. Try again and tick the Google Drive box on Google’s screen.'
    case 'no_answer': return 'Google sign-in didn’t finish. If its window is still open, finish there; otherwise try again.'
    case 'picker_failed': return 'Google’s file chooser couldn’t open. Please try again.'
    default: return `Google sign-in didn’t finish (${code || 'unknown error'}). Please try again.`
  }
}

// Google's file chooser draws its own dialog on the page (.picker-dialog, z-index ~1001 by default); this keeps
// it above the portal's modals and side panels. Fixed, not Google's absolute: the portal scrolls on <html> and
// Google places the dialog as if the page were at the top, so on a scrolled page (Settings → Data) it sat above
// the screen with its tabs out of reach. Google's own top isn't reliable either: opened a second time on a scrolled
// page it adds the scroll (605px on Settings → Data, half off the bottom), so the dialog is centred in the window.
export const PICKER_ON_TOP_CSS = '.picker-dialog-bg{position:fixed!important;inset:0!important;z-index:2147483000!important}.picker-dialog{position:fixed!important;top:50%!important;transform:translateY(-50%)!important;z-index:2147483001!important}'
