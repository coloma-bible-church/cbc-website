import type { Config } from 'src/payload-types'

import type { DataFromGlobalSlug } from 'payload'

import { globalTag } from './cacheTags'
import { cached } from '@/utilities/cache'
import { payloadClient } from '@/utilities/payloadClient'

type Global = keyof Config['globals']

async function getGlobal<T extends Global>(slug: T, depth = 0): Promise<DataFromGlobalSlug<T>> {
  const payload = await payloadClient()

  const global = await payload.findGlobal({
    slug,
    depth,
    // Cached for every visitor, so never a draft
    draft: false,
    overrideAccess: false,
  })

  return global
}

// One cached function for each global (and depth), made the first time it's asked for: a page's
// render reads each one once (src/utilities/cache.ts) only if every part of it, such as the header,
// the footer and the page itself all asking for Site settings, calls the same function
const cachedGlobals = new Map<string, () => Promise<unknown>>()

/**
 * Returns a cached (src/utilities/cache.ts) function mapped with the cache tag for the slug, which the global's
 * afterChange hook expires
 */
export function getCachedGlobal<T extends Global>(
  slug: T,
  depth = 0,
): () => Promise<DataFromGlobalSlug<T>> {
  const key = `${slug}:${depth}`
  let read = cachedGlobals.get(key)
  if (!read) {
    // The depth is part of the data cache's key too: the cache keys an entry on its function's
    // source, the key's parts and the arguments, and this function's source and arguments are the
    // same for every depth, so without it each depth of a global would share one entry
    read = cached(async () => getGlobal<T>(slug, depth), [slug, `depth-${depth}`], {
      tags: [globalTag(slug)],
    })
    cachedGlobals.set(key, read)
  }
  return read as () => Promise<DataFromGlobalSlug<T>>
}
