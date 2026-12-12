import type { Payload } from 'payload'

import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import { HYMNS_TAG } from '@/collections/Hymns/hooks/revalidateHymns'
import type { Hymn } from '@/payload-types'

export type NewHymn = Pick<Hymn, 'id' | 'title' | 'youtubeUrl'>

/** The hymns introduced most recently, newest first; those added the same day, newest first */
export async function findNewestHymns(payload: Payload, limit = 3): Promise<NewHymn[]> {
  const { docs } = await payload.find({
    collection: 'hymns',
    depth: 0,
    limit,
    overrideAccess: false,
    pagination: false,
    select: { title: true, youtubeUrl: true },
    sort: ['-introduced', '-createdAt'],
  })
  return docs
}

// Imported when first needed, so this module can load (in tests, say) before the database is chosen
const payloadClient = async () => getPayload({ config: (await import('@payload-config')).default })

/** The three newest hymns, cached until a hymn changes (see revalidateHymns) or for an hour */
export const getNewestHymns = unstable_cache(
  async () => findNewestHymns(await payloadClient()),
  ['newest-hymns'],
  { tags: [HYMNS_TAG], revalidate: 3600 },
)
