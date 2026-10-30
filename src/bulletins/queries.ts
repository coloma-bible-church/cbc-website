import type { Payload, TypedUser } from 'payload'

import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import { BULLETINS_TAG } from '@/collections/Bulletins/hooks/revalidateBulletin'
import { SERMONS_TAG } from '@/collections/Sermons/hooks/revalidateSermon'
import type { Bulletin, Sermon } from '@/payload-types'
import { localDays } from '@/sermons/duplicates'
import type { Service } from '@/sermons/services'
import { draftOptions } from '@/utilities/drafts'
import { isBulletinSlug } from './dates'

export type BulletinListItem = Pick<Bulletin, 'id' | 'date' | 'slug' | 'updatedAt'>

/** A published sermon a bulletin can link to */
export type BulletinSermon = Pick<Sermon, 'title' | 'slug'>

/** The published sermons of a bulletin's day, by the service they're filed under */
export type BulletinSermons = Partial<Record<Service, BulletinSermon>>

/**
 * A published bulletin by its slug or, for a signed-in user previewing, its latest draft as they
 * may see it. A slug that isn't a date can't be one, so it isn't looked up.
 */
export async function findBulletinBySlug(
  payload: Payload,
  slug: string,
  { user = null }: { user?: TypedUser | null } = {},
): Promise<Bulletin | null> {
  if (!isBulletinSlug(slug)) return null
  const found = await payload.find({
    collection: 'bulletins',
    depth: 0,
    ...draftOptions(user),
    limit: 1,
    pagination: false,
    where: { slug: { equals: slug } },
  })
  return found.docs[0] ?? null
}

/**
 * The published bulletin with the latest date. Editors who prepare one ahead of the next can
 * schedule it to publish later, so it doesn't take the place of this week's too soon.
 */
export async function findLatestBulletin(payload: Payload): Promise<Bulletin | null> {
  const found = await payload.find({
    collection: 'bulletins',
    depth: 0,
    draft: false,
    overrideAccess: false,
    limit: 1,
    pagination: false,
    sort: '-date',
  })
  return found.docs[0] ?? null
}

/** Every published bulletin, the latest first. A few hundred small rows after years of them. */
export async function findBulletinList(payload: Payload): Promise<BulletinListItem[]> {
  const found = await payload.find({
    collection: 'bulletins',
    depth: 0,
    draft: false,
    overrideAccess: false,
    pagination: false,
    select: { date: true, slug: true, updatedAt: true },
    sort: '-date',
  })
  return found.docs
}

/**
 * The published sermons preached on a day (YYYY-MM-DD, on the church's calendar), by service. A
 * morning or evening service has one a day; for others, the earliest one.
 */
export async function findBulletinSermons(payload: Payload, day: string): Promise<BulletinSermons> {
  const found = await payload.find({
    collection: 'sermons',
    depth: 0,
    draft: false,
    overrideAccess: false,
    pagination: false,
    select: { title: true, slug: true, service: true },
    sort: 'date',
    where: { date: localDays(day, day) },
  })
  const sermons: BulletinSermons = {}
  for (const { service, slug, title } of found.docs) {
    if (service && !sermons[service]) sermons[service] = { slug, title }
  }
  return sermons
}

// Imported when first needed, so this module can load (in tests, say) before the database is chosen
const payloadClient = async () => getPayload({ config: (await import('@payload-config')).default })

// Cached until a bulletin changes (see revalidateBulletin). The hourly refresh catches changes
// made outside the site (a script's, say), which can't clear the cache.
const cacheOptions = { tags: [BULLETINS_TAG], revalidate: 3600 }

// A cached function never calls another: Next.js skips the cache for the inner one, so it would
// run every time the outer one does.

export const getLatestBulletin = unstable_cache(
  async () => findLatestBulletin(await payloadClient()),
  ['latest-bulletin'],
  cacheOptions,
)

export const getBulletinList = unstable_cache(
  async () => findBulletinList(await payloadClient()),
  ['bulletin-list'],
  cacheOptions,
)

const getCachedBulletin = unstable_cache(
  async (slug: string) => findBulletinBySlug(await payloadClient(), slug),
  ['bulletin'],
  cacheOptions,
)

/**
 * A published bulletin, through the cache when the published list has it. Any other date is
 * looked up afresh: it may be one published a moment ago that the cached list doesn't have yet.
 * Each cache key is a published bulletin's, so the data cache doesn't grow with made-up addresses.
 */
export async function getBulletin(slug: string): Promise<Bulletin | null> {
  if (!isBulletinSlug(slug)) return null
  const published = await getBulletinList()
  return published.some((bulletin) => bulletin.slug === slug)
    ? getCachedBulletin(slug)
    : findBulletinBySlug(await payloadClient(), slug)
}

/** Uncached, for a signed-in user's preview of unpublished changes */
export const getBulletinDraft = async (slug: string, user: TypedUser) =>
  findBulletinBySlug(await payloadClient(), slug, { user })

/**
 * A bulletin day's sermons. Cached with the sermons, so publishing one adds its link to the
 * bulletin. Only bulletins' days are asked for, so the keys stay as few as the bulletins.
 */
export const getBulletinSermons = unstable_cache(
  async (day: string) => findBulletinSermons(await payloadClient(), day),
  ['bulletin-sermons'],
  { tags: [SERMONS_TAG], revalidate: 3600 },
)
