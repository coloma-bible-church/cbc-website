// Bulletins for the site's pages, cached. The collection and the snapshot use ./find instead.
import { unstable_cache } from 'next/cache'

import { MEDIA_TAG } from '@/collections/Media'
import type { Bulletin } from '@/payload-types'
import { getMediaUrl } from '@/utilities/getMediaUrl'
import { payloadClient } from '@/utilities/payloadClient'

import { BULLETINS_TAG, findBulletinFor } from './find'
import { bulletinPdfPath } from './paths'
import { sundayDay } from './sunday'

/** A picture of a bulletin's first page, as pages show it in place of the PDF icon */
export type BulletinPreview = {
  /** The picture in Media, with its last change so a new one isn't cached as the old */
  url: string
  /** In pixels, for its shape */
  width: number
  height: number
}

/** A bulletin, as pages need it */
export type BulletinSummary = {
  id: number
  /** The Sunday it's for, YYYY-MM-DD */
  sunday: string
  /** "Sunday, December 13, 2026" */
  title: string
  /** Where the PDF is: the site's own address for it, /bulletins/2026-12-13.pdf */
  url: string
  /** The PDF's size in bytes */
  filesize: number | null
  /** Its first page, once the site has made the picture of this PDF (src/bulletins/preview) */
  preview?: BulletinPreview | null
}

export type BulletinPage = {
  docs: BulletinSummary[]
  page: number
  totalDocs: number
  totalPages: number
}

/**
 * The preview, if it's of the PDF the bulletin has now: one of a PDF since replaced is waiting to
 * be made again, and meanwhile pages show the icon
 */
export function previewOf(doc: Pick<Bulletin, 'preview' | 'previewDue'>): BulletinPreview | null {
  const media = doc.preview
  if (doc.previewDue !== false || !media || typeof media !== 'object') return null
  if (!media.url || !media.width || !media.height) return null
  return {
    url: getMediaUrl(media.url, media.updatedAt),
    width: media.width,
    height: media.height,
  }
}

const summarize = (doc: Bulletin): BulletinSummary => {
  const sunday = sundayDay(doc.sunday)
  return {
    id: doc.id,
    sunday,
    title: doc.title ?? '',
    url: doc.filename ? bulletinPdfPath(sunday) : '',
    filesize: doc.filesize ?? null,
    preview: previewOf(doc),
  }
}

const PAGE_SIZE = 12
// Cached until a bulletin changes (see revalidateBulletins) or something in Media does (a preview
// deleted there, say); the hourly refresh catches the rest
const cacheOptions = { tags: [BULLETINS_TAG, MEDIA_TAG], revalidate: 3600 }

async function loadBulletins(page: number): Promise<BulletinPage> {
  const payload = await payloadClient()
  const result = await payload.find({
    collection: 'bulletins',
    sort: '-sunday',
    // With each preview's picture filled in
    depth: 1,
    limit: PAGE_SIZE,
    page,
  })
  return {
    docs: result.docs.map(summarize),
    page: result.page ?? page,
    totalDocs: result.totalDocs,
    totalPages: result.totalPages,
  }
}

const cachedBulletins = unstable_cache(loadBulletins, ['bulletin-list'], cacheOptions)

/**
 * One page of bulletins, newest Sunday first, 12 to a page. Pages past the last are empty, and
 * aren't cached.
 */
export async function getBulletins(page = 1): Promise<BulletinPage> {
  const wanted = Number.isInteger(page) && page > 0 ? page : 1
  const first = await cachedBulletins(1)
  if (wanted === 1) return first
  if (wanted > first.totalPages) return { ...first, docs: [], page: wanted }
  return cachedBulletins(wanted)
}

/** The newest Sunday's bulletin, or null if there are none yet */
export async function getLatestBulletin(): Promise<BulletinSummary | null> {
  return (await getBulletins(1)).docs[0] ?? null
}

/** The bulletin for a Sunday given as YYYY-MM-DD, or null. Uncached: the day can be anything. */
export async function getBulletinForSunday(day: string): Promise<BulletinSummary | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return null
  const doc = await findBulletinFor(await payloadClient(), day)
  return doc ? summarize(doc) : null
}
