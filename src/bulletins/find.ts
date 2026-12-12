import type { Payload, PayloadRequest } from 'payload'

import type { Bulletin } from '@/payload-types'

import { dayRange } from './sunday'

/** Lists of bulletins are cached under this tag (see ./queries); the collection refreshes it */
export const BULLETINS_TAG = 'bulletins'

/** The bulletin for a Sunday given as YYYY-MM-DD, if there is one; for hooks and the snapshot task */
export async function findBulletinFor(
  payload: Payload,
  day: string,
  req?: Partial<PayloadRequest>,
): Promise<Bulletin | undefined> {
  const { from, to } = dayRange(day)
  const { docs } = await payload.find({
    collection: 'bulletins',
    where: { sunday: { greater_than_equal: from, less_than: to } },
    depth: 0,
    limit: 1,
    pagination: false,
    req,
  })
  return docs[0]
}
