import type { Config } from 'src/payload-types'

import configPromise from '@payload-config'
import { type DataFromGlobalSlug, getPayload } from 'payload'

import { globalTag } from './cacheTags'
import { cached } from '@/utilities/cache'

type Global = keyof Config['globals']

async function getGlobal<T extends Global>(slug: T, depth = 0): Promise<DataFromGlobalSlug<T>> {
  const payload = await getPayload({ config: configPromise })

  const global = await payload.findGlobal({
    slug,
    depth,
    // Cached for every visitor, so links only fill in published pages and posts
    draft: false,
    overrideAccess: false,
  })

  return global
}

/**
 * Returns a cached (src/utilities/cache.ts) function mapped with the cache tag for the slug, which the global's
 * afterChange hook expires
 */
export const getCachedGlobal = <T extends Global>(slug: T, depth = 0) =>
  cached(async () => getGlobal<T>(slug, depth), [slug], {
    tags: [globalTag(slug)],
  })
