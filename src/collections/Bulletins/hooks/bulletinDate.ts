import {
  ValidationError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
} from 'payload'

import { bulletinDay, formatBulletinDate, noonOn } from '@/bulletins/dates'
import type { Bulletin } from '@/payload-types'

/**
 * Keeps a bulletin's date at noon UTC on its day, as the admin's day picker saves it, and its slug
 * as that day ("2026-11-01"), so the address follows the date. Runs before validation, because the
 * slug is required.
 */
export const dateAndSlug: CollectionBeforeValidateHook<Bulletin> = ({ data, originalDoc }) => {
  if (!data) return data
  const day = bulletinDay(data.date ?? originalDoc?.date)
  if (!day) return data
  return { ...data, ...(data.date !== undefined && { date: noonOn(day) }), slug: day }
}

const dateError = (req: PayloadRequest, message: string) =>
  new ValidationError(
    { collection: 'bulletins', errors: [{ path: 'date', label: 'Date', message }], req },
    req.t,
  )

/**
 * Every bulletin has a day of its own, drafts included. Payload doesn't check a draft's required
 * fields, but a draft without a date would have no slug, and two of them would clash in the
 * slug's unique index. That index would also turn away a second bulletin for a day, but with a
 * message on the slug, which editors can't change; these point at the date.
 */
export const oneBulletinADay: CollectionBeforeChangeHook<Bulletin> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const slug = data.slug
  if (!slug) throw dateError(req, 'Choose the date it’s for. It gives the bulletin its address.')
  const id = operation === 'update' ? originalDoc?.id : undefined
  const { docs } = await req.payload.find({
    collection: 'bulletins',
    where: {
      and: [{ slug: { equals: slug } }, ...(id !== undefined ? [{ id: { not_equals: id } }] : [])],
    },
    select: { slug: true },
    depth: 0,
    limit: 1,
    pagination: false,
    overrideAccess: true,
    req,
  })
  if (docs.length) {
    throw dateError(
      req,
      `There’s already a bulletin for ${formatBulletinDate(slug)}. Open that one to change it, ` +
        'or choose another date.',
    )
  }
  return data
}
