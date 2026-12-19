// Bulletins for the site's pages, cached. The collection, the snapshot and the PDF address use
// ./find instead.

import type { Bulletin, Media } from '@/payload-types'
import { BULLETINS_TAG, MEDIA_TAG } from '@/utilities/cacheTags'
import { payloadClient } from '@/utilities/payloadClient'

import { bulletinPdfPath } from './paths'
import { bulletinTitle, sundayDay, sundayValue } from './sunday'
import { cached } from '@/utilities/cache'

/**
 * A picture of a bulletin's first page, as pages show it in place of the PDF icon: its item in
 * Media, as far as its addresses need (src/media/publicUrl.ts, which pages make them with as they're
 * made, so they follow MEDIA_PUBLIC_URL at once)
 */
export type BulletinPreview = {
  /** Payload's address for the picture (/api/media/file/…) */
  url: string
  /** When it was last saved, which its addresses carry so a new one isn't cached as the old */
  updatedAt: string
  /** In pixels, for its shape */
  width: number
  height: number
  /** The smaller copies Media made of it: 300 and 600 pixels wide for an 800-pixel picture */
  sizes?: Media['sizes']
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
    url: media.url,
    updatedAt: media.updatedAt,
    width: media.width,
    height: media.height,
    sizes: media.sizes,
  }
}

/**
 * A bulletin as pages show it. Its title is made from its Sunday when it's saved; should one have
 * none, it's named the same way here, so no page needs a fallback of its own.
 */
export const toBulletinSummary = (doc: Bulletin): BulletinSummary => {
  const sunday = sundayDay(doc.sunday)
  return {
    id: doc.id,
    sunday,
    title: doc.title || bulletinTitle(sunday),
    url: doc.filename ? bulletinPdfPath(sunday) : '',
    filesize: doc.filesize ?? null,
    preview: previewOf(doc),
  }
}

// A multiple of every column count the bulletin grids use (2, 3 and 4), so only a last page has a gap
export const BULLETINS_PER_PAGE = 12
const PAGE_SIZE = BULLETINS_PER_PAGE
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
    docs: result.docs.map(toBulletinSummary),
    page: result.page ?? page,
    totalDocs: result.totalDocs,
    totalPages: result.totalPages,
  }
}

const cachedBulletins = cached(loadBulletins, ['bulletin-list'], cacheOptions)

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

async function loadEarlierBulletins(before: string, page: number): Promise<BulletinPage> {
  const payload = await payloadClient()
  const result = await payload.find({
    collection: 'bulletins',
    sort: '-sunday',
    where: { sunday: { less_than: sundayValue(before) } },
    depth: 1,
    limit: PAGE_SIZE,
    page,
  })
  return {
    docs: result.docs.map(toBulletinSummary),
    page: result.page ?? page,
    totalDocs: result.totalDocs,
    totalPages: result.totalPages,
  }
}

const cachedEarlierBulletins = cached(loadEarlierBulletins, ['bulletin-list-earlier'], cacheOptions)

/**
 * The bulletins before the newest one, 12 to a page, for the Bulletins page: it shows the newest on
 * its own above them, so page 1's grid is still full. Pages past the last are empty.
 */
export async function getEarlierBulletins(
  page = 1,
): Promise<{ latest: BulletinSummary | null } & BulletinPage> {
  const wanted = Number.isInteger(page) && page > 0 ? page : 1
  const latest = await getLatestBulletin()
  if (!latest) return { latest, docs: [], page: wanted, totalDocs: 0, totalPages: 0 }
  const first = await cachedEarlierBulletins(latest.sunday, 1)
  if (wanted === 1) return { latest, ...first }
  if (wanted > first.totalPages) return { latest, ...first, docs: [], page: wanted }
  return { latest, ...(await cachedEarlierBulletins(latest.sunday, wanted)) }
}
