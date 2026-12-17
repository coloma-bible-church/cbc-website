import type { Payload } from 'payload'

import type { Hymn } from '@/payload-types'
import { HYMNS_TAG } from '@/utilities/cacheTags'
import { payloadClient } from '@/utilities/payloadClient'
import { cached } from '@/utilities/cache'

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

/** The three newest hymns, cached until a hymn changes (see revalidateHymns) or for an hour */
export const getNewestHymns = cached(
  async () => findNewestHymns(await payloadClient()),
  ['newest-hymns'],
  { tags: [HYMNS_TAG], revalidate: 3600 },
)
