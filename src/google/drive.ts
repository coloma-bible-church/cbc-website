import { GoogleError, GoogleNotConfiguredError, googleGet } from './auth'
import { bulletinDocId } from './config'

export const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files'
export const GOOGLE_DOC_TYPE = 'application/vnd.google-apps.document'

export type DocInfo = {
  /** The Doc's name in Google Drive */
  name: string
  /** When anyone last changed it, as an ISO time */
  modifiedTime: string
  /** What kind of file it is: a Google Doc is GOOGLE_DOC_TYPE */
  mimeType: string
}

function docId(): string {
  const id = bulletinDocId()
  if (!id) throw new GoogleNotConfiguredError(['GOOGLE_BULLETIN_DOC'])
  return id
}

/** The bulletin Doc's name, kind and when it was last edited (its GOOGLE_BULLETIN_DOC setting) */
export async function bulletinDocInfo(): Promise<DocInfo> {
  const params = new URLSearchParams({
    fields: 'name,modifiedTime,mimeType',
    // Works whether the Doc is in someone's My Drive or a shared drive
    supportsAllDrives: 'true',
  })
  const res = await googleGet(
    'drive',
    `${DRIVE_FILES_URL}/${encodeURIComponent(docId())}?${params}`,
  )
  const { name, modifiedTime, mimeType } = (await res.json()) as Partial<DocInfo>
  return { name: name ?? '', modifiedTime: modifiedTime ?? '', mimeType: mimeType ?? '' }
}

/**
 * The bulletin Doc as it is now, as a PDF (Google Drive's export, which is what File > Download >
 * PDF gives). Google exports Docs up to 10 MB this way.
 */
export async function exportBulletinPdf(): Promise<Buffer> {
  const params = new URLSearchParams({ mimeType: 'application/pdf' })
  const res = await googleGet(
    'drive-export',
    `${DRIVE_FILES_URL}/${encodeURIComponent(docId())}/export?${params}`,
  )
  const pdf = Buffer.from(await res.arrayBuffer())
  // Every PDF starts with %PDF-; anything else isn't one, whatever it says it is
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new GoogleError(
      'drive-export',
      res.status,
      `the answer wasn’t a PDF (${res.headers.get('content-type') ?? 'no type'}, ${pdf.length} bytes)`,
    )
  }
  return pdf
}
