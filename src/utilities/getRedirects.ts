import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { cached } from '@/utilities/cache'

export async function getRedirects(depth = 1) {
  const payload = await getPayload({ config: configPromise })

  // As a visitor sees them, so a redirect to an unpublished page doesn't reveal its slug
  const { docs: redirects } = await payload.find({
    collection: 'redirects',
    depth,
    draft: false,
    limit: 0,
    overrideAccess: false,
    pagination: false,
  })

  return redirects
}

/**
 * Returns a cached (src/utilities/cache.ts) function mapped with the cache tag for 'redirects'.
 *
 * Cache all redirects together to avoid multiple fetches.
 */
export const getCachedRedirects = () =>
  cached(async () => getRedirects(), ['redirects'], {
    tags: ['redirects'],
  })
