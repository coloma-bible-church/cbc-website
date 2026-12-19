// What the Sermons page says: the Sermons page global, made into the sections' view model
// (./types), its words with curly quotes, as everywhere on the site (curlyQuotes). The sermons,
// search and filters are read by the page itself (src/sermons/queries.ts).
import type { Payload, TypedUser } from 'payload'

import type { SermonsPage } from '@/payload-types'
import { mediaPhoto, type Photo } from '@/utilities/mediaPhoto'
import { cachedPageGlobal, findPageGlobal } from '@/utilities/pageGlobal'
import { payloadClient } from '@/utilities/payloadClient'
import { curlyQuotes, paragraphsOf } from '@/utilities/typography'
import { SERMONS_DEFAULTS } from './defaults'
import type { SermonsContent } from './types'

/** The Sermons page global's own fields, as saved or as on a new site */
export type SermonsPageFields = Pick<SermonsPage, 'hero' | 'latest' | 'archive' | 'meta'>

const DEFAULTS: SermonsPageFields = SERMONS_DEFAULTS

/** The photo built into the site, for when an editor hasn't chosen one (src/SermonsPage/images) */
export type SermonsBuiltInPhotos = { hero: Photo }

/**
 * The Sermons page global: what's published or, for a signed-in user previewing, their latest
 * draft. Never published, it's `{}` for visitors.
 */
export const findSermonsPage = (payload: Payload, user: TypedUser | null = null) =>
  findPageGlobal(payload, 'sermons-page', user)

/** The published global, cached until it's published again or a photo in Media changes, or an hour */
export const getSermonsPage = cachedPageGlobal('sermons-page')

/** The global as saved or, if it was never published, the defaults. Never merged field by field. */
export function withSermonsDefaults(
  doc: Partial<SermonsPage> | null | undefined,
): SermonsPageFields {
  if (!doc?.updatedAt) return DEFAULTS
  return {
    hero: doc.hero ?? DEFAULTS.hero,
    latest: doc.latest ?? DEFAULTS.latest,
    archive: doc.archive ?? DEFAULTS.archive,
    meta: doc.meta,
  }
}

/** Everything the Sermons page says, from what was read */
export function toSermonsContent({
  page,
  photos,
}: {
  page: SermonsPageFields
  photos: SermonsBuiltInPhotos
}): SermonsContent {
  return {
    hero: {
      heading: curlyQuotes(page.hero?.heading ?? ''),
      photo: mediaPhoto(page.hero?.photo) ?? photos.hero,
    },
    latest: {
      heading: curlyQuotes(page.latest?.heading ?? ''),
      intro: paragraphsOf(page.latest?.intro),
    },
    archive: {
      heading: curlyQuotes(page.archive?.heading ?? ''),
      intro: paragraphsOf(page.archive?.intro),
    },
  }
}

/**
 * What the Sermons page says: published, or for `previewUser` their latest draft of the global,
 * uncached.
 */
export async function getSermonsContent({
  previewUser = null,
  photos,
}: {
  previewUser?: TypedUser | null
  photos: SermonsBuiltInPhotos
}): Promise<SermonsContent> {
  const page = previewUser
    ? await findSermonsPage(await payloadClient(), previewUser)
    : await getSermonsPage()
  return toSermonsContent({ page: withSermonsDefaults(page), photos })
}
