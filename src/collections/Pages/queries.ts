// What the site reads of Pages: a page at an address, and the published pages' addresses
import type { Payload, TypedUser } from 'payload'

import { unstable_cache } from 'next/cache'

import { MEDIA_TAG } from '@/collections/Media'
import type { Page } from '@/payload-types'
import { isBuiltInPageSlug } from '@/utilities/builtInPages'
import { draftOptions } from '@/utilities/drafts'
import { payloadClient } from '@/utilities/payloadClient'
import { PAGES_TAG } from './hooks/revalidatePage'

// Cached until a page is published or unpublished, or a photo in Media changes, or for an hour
const cacheOptions = { tags: [PAGES_TAG, MEDIA_TAG], revalidate: 3600 }

/**
 * The page at an address (its slug), with its photos filled in: what's published or, for a
 * signed-in user previewing, their latest draft. Never one at one of the site's own addresses,
 * which the site's own page wins.
 */
export async function findPage(
  payload: Payload,
  slug: string,
  user: TypedUser | null = null,
): Promise<Page | null> {
  if (isBuiltInPageSlug(slug)) return null
  const { docs } = await payload.find({
    collection: 'pages',
    ...draftOptions(user),
    depth: 1,
    limit: 1,
    pagination: false,
    where: { slug: { equals: slug } },
  })
  return docs[0] ?? null
}

/** The published pages' addresses, and when each last changed, for the sitemap */
export const getPublishedPages = unstable_cache(
  async (): Promise<{ slug: string; updatedAt: string }[]> => {
    const { docs } = await (
      await payloadClient()
    ).find({
      collection: 'pages',
      draft: false,
      overrideAccess: false,
      depth: 0,
      limit: 1000,
      pagination: false,
      where: { _status: { equals: 'published' } },
      select: { slug: true, updatedAt: true },
    })
    return docs.flatMap(({ slug, updatedAt }) =>
      slug && !isBuiltInPageSlug(slug) ? [{ slug, updatedAt }] : [],
    )
  },
  ['published-pages'],
  cacheOptions,
)

const getCachedPage = unstable_cache(
  async (slug: string) => findPage(await payloadClient(), slug),
  ['page'],
  cacheOptions,
)

/**
 * The published page at an address. Only a published page's address is cached: any other is
 * usually made up, but may be a page published a moment ago, so it's looked up afresh.
 */
export async function getPage(slug: string): Promise<Page | null> {
  const published = await getPublishedPages()
  return published.some((page) => page.slug === slug)
    ? getCachedPage(slug)
    : findPage(await payloadClient(), slug)
}
