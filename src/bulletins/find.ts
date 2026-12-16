import type { Payload, PayloadRequest, TypedCollectionSelect } from 'payload'

import { dayRange } from './sunday'

type BulletinSelect = TypedCollectionSelect['bulletins']

/**
 * The bulletin for a Sunday given as YYYY-MM-DD, if there is one. The hooks and the snapshot task
 * read it whatever the access rules say; the site's PDF address passes `overrideAccess: false`, so
 * a visitor gets only what they may read.
 */
export async function findBulletinFor<S extends BulletinSelect = BulletinSelect>(
  payload: Payload,
  day: string,
  {
    req,
    overrideAccess = true,
    select,
  }: { req?: Partial<PayloadRequest>; overrideAccess?: boolean; select?: S } = {},
) {
  const { from, to } = dayRange(day)
  const { docs } = await payload.find({
    collection: 'bulletins',
    where: { sunday: { greater_than_equal: from, less_than: to } },
    depth: 0,
    limit: 1,
    overrideAccess,
    pagination: false,
    req,
    select,
  })
  // The bulletin, with just what `select` asks for, or undefined
  return docs.at(0)
}
