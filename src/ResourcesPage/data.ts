// What the Resources page shows: the Resources page global, the newest hymns and the newest
// bulletins, made into the sections' view model (./types).
import type { Payload, TypedUser } from 'payload'

import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import { getBulletins, type BulletinSummary } from '@/bulletins/queries'
import { MEDIA_TAG } from '@/collections/Media'
import { getNewestHymns, type NewHymn } from '@/hymns/queries'
import { youtubeId } from '@/hymns/youtube'
import type { Media, ResourcesPage } from '@/payload-types'
import { RESOURCES_DEFAULTS } from './defaults'
import { RESOURCES_PAGE_TAG } from './hooks/revalidateResourcesPage'
import type { ResourcesBulletin, ResourcesContent, ResourcesHymn, ResourcesPhoto } from './types'
import { youtubeThumbnailUrl } from './youtube'

/** The Resources page global's own fields, as saved or as on a new site */
export type ResourcesPageFields = Pick<ResourcesPage, 'hero' | 'hymns' | 'bulletins' | 'meta'>

const DEFAULTS: ResourcesPageFields = RESOURCES_DEFAULTS

/** The photo built into the site, for when an editor hasn't chosen one (src/ResourcesPage/images) */
export type ResourcesBuiltInPhotos = { hero: ResourcesPhoto }

// Imported when first needed, so this module can load (in tests, say) before the database is chosen
const payloadClient = async () => getPayload({ config: (await import('@payload-config')).default })

/**
 * The Resources page global: what's published or, for a signed-in user previewing, their latest
 * draft. Never published, it's `{}` for visitors.
 */
export function findResourcesPage(
  payload: Payload,
  user: TypedUser | null = null,
): Promise<Partial<ResourcesPage>> {
  return payload.findGlobal({
    slug: 'resources-page',
    depth: 1,
    draft: user != null,
    overrideAccess: false,
    user,
  })
}

/** The published global, cached until it's published again or a photo in Media changes, or an hour */
export const getResourcesPage = unstable_cache(
  async () => findResourcesPage(await payloadClient()),
  ['resources-page'],
  { tags: [RESOURCES_PAGE_TAG, MEDIA_TAG], revalidate: 3600 },
)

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

/** "50% 30%": where a photo's focal point is, for object-position */
const focalPoint = (media: Media) =>
  media.focalX != null && media.focalY != null ? `${media.focalX}% ${media.focalY}%` : undefined

/** A photo chosen from Media, if it's still there and is an image */
export function mediaPhoto(value: number | Media | null | undefined): ResourcesPhoto | undefined {
  if (!value || typeof value !== 'object' || !value.url) return undefined
  if (value.mimeType && !value.mimeType.startsWith('image/')) return undefined
  return { media: value, alt: value.alt?.trim() ?? '', position: focalPoint(value) }
}

/** The newest hymns; a video only where the link is a YouTube video's */
export const toResourcesHymns = (hymns: NewHymn[] | null | undefined): ResourcesHymn[] =>
  (hymns ?? []).map(({ title, youtubeUrl }) => {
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
    bulletin.url ? [{ title: bulletin.title, href: bulletin.url }] : [],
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
      heading: page.hero?.heading ?? '',
      photo: mediaPhoto(page.hero?.photo) ?? photos.hero,
    },
    hymns: { heading: page.hymns?.heading ?? '', hymns: toResourcesHymns(hymns) },
    bulletins: {
      heading: page.bulletins?.heading ?? '',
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
