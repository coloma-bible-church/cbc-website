import type { Metadata } from 'next'

import { bulletinDay, formatBulletinDate, formatBulletinDay } from '@/bulletins/dates'
import { sermonMetadata } from '@/components/Sermons/format'
import type { Bulletin } from '@/payload-types'

/** A bulletin page's title, description and address, with the same tags as the sermon pages */
export function bulletinMetadata(
  bulletin: Pick<Bulletin, 'date' | 'slug'>,
  path: string,
): Metadata {
  const day = bulletinDay(bulletin.date) ?? bulletin.slug
  return sermonMetadata({
    title: `Bulletin for ${formatBulletinDate(day)}`,
    description: `The order of service and announcements at Coloma Bible Church for ${formatBulletinDay(day)}.`,
    path,
  })
}
