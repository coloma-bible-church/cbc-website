// Bulletins for the site's pages, cached. The collection and the snapshot use ./find instead.
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import type { Bulletin } from '@/payload-types'

import { BULLETINS_TAG, findBulletinFor } from './find'
import { sundayDay } from './sunday'

/** A bulletin, as pages need it */
export type BulletinSummary = {
  id: number
  /** The Sunday it's for, YYYY-MM-DD */
  sunday: string
  /** "Sunday, December 13, 2026" */
  title: string
  /** Where the PDF is: the site's own address for it, /api/bulletins/file/<name> */
  url: string
  /** The PDF's size in bytes */
  filesize: number | null
}

export type BulletinPage = {
  docs: BulletinSummary[]
  page: number
  totalDocs: number
  totalPages: number
}

const summarize = (doc: Bulletin): BulletinSummary => ({
  id: doc.id,
  sunday: sundayDay(doc.sunday),
  title: doc.title ?? '',
  url: doc.url ?? '',
  filesize: doc.filesize ?? null,
})

// Imported when first needed, so this module can load before the database is chosen
const payloadClient = async () => getPayload({ config: (await import('@payload-config')).default })

const PAGE_SIZE = 12
// Cached until a bulletin changes (see revalidateBulletins); the hourly refresh catches the rest
const cacheOptions = { tags: [BULLETINS_TAG], revalidate: 3600 }

async function loadBulletins(page: number): Promise<BulletinPage> {
  const payload = await payloadClient()
  const result = await payload.find({
    collection: 'bulletins',
    sort: '-sunday',
    depth: 0,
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
