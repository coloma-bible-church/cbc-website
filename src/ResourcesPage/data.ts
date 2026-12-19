// What the Resources page shows: the Resources page global, the newest hymns and the newest
// bulletins, made into the sections' view model (./types). Its words have curly quotes, as everywhere
// on the site (curlyQuotes); a bulletin's title is its date, so it has none to curl.
import type { Payload, TypedUser } from 'payload'

import { getBulletins, type BulletinSummary } from '@/bulletins/queries'
import { getNewestHymns, type NewHymn } from '@/hymns/queries'
import { youtubeId, youtubeThumbnailUrl } from '@/hymns/youtube'
import type { ResourcesPage } from '@/payload-types'
import { mediaPhoto, type Photo } from '@/utilities/mediaPhoto'
import { cachedPageGlobal, findPageGlobal } from '@/utilities/pageGlobal'
import { payloadClient } from '@/utilities/payloadClient'
import { curlyQuotes } from '@/utilities/typography'
import { RESOURCES_DEFAULTS } from './defaults'
import type { ResourcesBulletin, ResourcesContent, ResourcesHymn } from './types'

/** The Resources page global's own fields, as saved or as on a new site */
export type ResourcesPageFields = Pick<ResourcesPage, 'hero' | 'hymns' | 'bulletins' | 'meta'>

const DEFAULTS: ResourcesPageFields = RESOURCES_DEFAULTS

/** The photo built into the site, for when an editor hasn't chosen one (src/ResourcesPage/images) */
export type ResourcesBuiltInPhotos = { hero: Photo }

/**
 * The Resources page global: what's published or, for a signed-in user previewing, their latest
 * draft. Never published, it's `{}` for visitors.
 */
export const findResourcesPage = (payload: Payload, user: TypedUser | null = null) =>
  findPageGlobal(payload, 'resources-page', user)

/** The published global, cached until it's published again or a photo in Media changes, or an hour */
export const getResourcesPage = cachedPageGlobal('resources-page')

/** The global as saved or, if it was never published, the defaults. Never merged field by field. */
export function withResourcesDefaults(
  doc: Partial<ResourcesPage> | null | undefined,
): ResourcesPageFields {
  if (!doc?.updatedAt) return DEFAULTS
  return {
    hero: doc.hero ?? DEFAULTS.hero,
    hymns: doc.hymns ?? DEFAULTS.hymns,
    bulletins: doc.bulletins ?? DEFAULTS.bulletins,
    meta: doc.meta,
  }
}

/** The newest hymns; a video only where the link is a YouTube video's */
export const toResourcesHymns = (hymns: NewHymn[] | null | undefined): ResourcesHymn[] =>
  (hymns ?? []).map(({ title: typed, youtubeUrl }) => {
    const title = curlyQuotes(typed)
    const id = youtubeId(youtubeUrl)
    const thumbnailUrl = id ? youtubeThumbnailUrl(id) : null
    return id && thumbnailUrl && youtubeUrl
      ? { title, video: { id, url: youtubeUrl.trim(), thumbnailUrl } }
      : { title }
  })

/** The newest bulletins, each linked to its PDF; one without a PDF is left out */
export const toResourcesBulletins = (
  bulletins: BulletinSummary[] | null | undefined,
): ResourcesBulletin[] =>
  (bulletins ?? []).flatMap((bulletin) =>
    bulletin.url
      ? [
          {
            title: bulletin.title,
            sunday: bulletin.sunday,
            href: bulletin.url,
            preview: bulletin.preview ?? null,
          },
        ]
      : [],
  )

/** Everything the Resources page shows, from what was read */
export function toResourcesContent({
  page,
  hymns,
  bulletins,
  photos,
}: {
  page: ResourcesPageFields
  hymns: NewHymn[] | null | undefined
  bulletins: BulletinSummary[] | null | undefined
  photos: ResourcesBuiltInPhotos
}): ResourcesContent {
  return {
    hero: {
      heading: curlyQuotes(page.hero?.heading ?? ''),
      photo: mediaPhoto(page.hero?.photo) ?? photos.hero,
    },
    hymns: { heading: curlyQuotes(page.hymns?.heading ?? ''), hymns: toResourcesHymns(hymns) },
    bulletins: {
      heading: curlyQuotes(page.bulletins?.heading ?? ''),
      bulletins: toResourcesBulletins(bulletins),
    },
  }
}

/** How many of the newest bulletins and hymns the page shows */
export const NEWEST_COUNT = 3

/**
 * What the Resources page shows: published, or for `previewUser` their latest draft of the global,
 * uncached. Each part is read through its own cache, all at once.
 */
export async function getResourcesContent({
  previewUser = null,
  photos,
}: {
  previewUser?: TypedUser | null
  photos: ResourcesBuiltInPhotos
}): Promise<ResourcesContent> {
  const [page, hymns, bulletins] = await Promise.all([
    previewUser
      ? payloadClient().then((payload) => findResourcesPage(payload, previewUser))
      : getResourcesPage(),
    getNewestHymns(),
    getBulletins(1),
  ])
  return toResourcesContent({
    page: withResourcesDefaults(page),
    hymns: hymns.slice(0, NEWEST_COUNT),
    bulletins: bulletins.docs.slice(0, NEWEST_COUNT),
    photos,
  })
}
