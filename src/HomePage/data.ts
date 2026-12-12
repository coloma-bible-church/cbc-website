// What the home page shows: the Home page global, with the service times from Site settings, the
// newest bulletin, sermon and hymns, made into the sections' view model (./types).
import type { Payload, TypedUser } from 'payload'

import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import { getLatestBulletin, type BulletinSummary } from '@/bulletins/queries'
import { bulletinTitle } from '@/bulletins/sunday'
import { MEDIA_TAG } from '@/collections/Media'
import { formatSermonDay } from '@/components/Sermons/format'
import { getNewestHymns, type NewHymn } from '@/hymns/queries'
import { isYouTubeUrl } from '@/hymns/youtube'
import type { HomePage, Media, SiteSetting } from '@/payload-types'
import { getLatestSermon, type SermonListItem } from '@/sermons/queries'
import { sermonAudioPath, sermonPath } from '@/sermons/urls'
import { formatTime, serviceShortName } from '@/SiteSettings/format'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { HOME_DEFAULTS } from './defaults'
import { HOME_PAGE_TAG } from './hooks/revalidateHomePage'
import type {
  HomeBulletin,
  HomeContent,
  HomeHymn,
  HomeLink,
  HomePhoto,
  HomeServiceTime,
  HomeSermon,
} from './types'

/** The Home page global's own fields, as saved or as on a new site */
export type HomePageFields = Pick<
  HomePage,
  'hero' | 'mission' | 'whatToExpect' | 'community' | 'panels' | 'meta'
>

// The defaults have the global's shape; checked here, as defaults.ts has no Payload types
const DEFAULTS: HomePageFields = HOME_DEFAULTS

/** The photos built into the site, for each photo an editor hasn't chosen (src/HomePage/images) */
export type HomeBuiltInPhotos = {
  hero: HomePhoto
  whatToExpect: HomePhoto
  community: HomePhoto[]
}

// Imported when first needed, so this module can load (in tests, say) before the database is chosen
const payloadClient = async () => getPayload({ config: (await import('@payload-config')).default })

/**
 * The Home page global with its photos filled in: what's published or, for a signed-in user
 * previewing, their latest draft. Never published, it's `{}` for visitors: its read access only
 * lets them see a published one.
 */
export function findHomePage(
  payload: Payload,
  user: TypedUser | null = null,
): Promise<Partial<HomePage>> {
  return payload.findGlobal({
    slug: 'home-page',
    depth: 1,
    draft: user != null,
    overrideAccess: false,
    user,
  })
}

/**
 * The published Home page global, cached until it's published again (revalidateHomePage) or a
 * photo in Media changes, or for an hour
 */
export const getHomePage = unstable_cache(
  async () => findHomePage(await payloadClient()),
  ['home-page'],
  { tags: [HOME_PAGE_TAG, MEDIA_TAG], revalidate: 3600 },
)

/**
 * The global as saved or, if it was never published (never saved, for a preview), the defaults.
 * A saved one is used as it is: its required fields are filled in, and what an editor emptied on
 * purpose (both hero buttons, say) stays empty.
 */
export function withHomeDefaults(doc: Partial<HomePage> | null | undefined): HomePageFields {
  if (!doc?.updatedAt) return DEFAULTS
  return {
    hero: doc.hero ?? DEFAULTS.hero,
    mission: doc.mission ?? '',
    whatToExpect: doc.whatToExpect ?? DEFAULTS.whatToExpect,
    community: doc.community ?? DEFAULTS.community,
    panels: doc.panels ?? DEFAULTS.panels,
    meta: doc.meta,
  }
}

/** "50% 30%": where a photo's focal point is, for object-position */
const focalPoint = (media: Media) =>
  media.focalX != null && media.focalY != null ? `${media.focalX}% ${media.focalY}%` : undefined

/** A photo chosen from Media, if it's still there and is an image */
export function mediaPhoto(value: number | Media | null | undefined): HomePhoto | undefined {
  if (!value || typeof value !== 'object' || !value.url) return undefined
  if (value.mimeType && !value.mimeType.startsWith('image/')) return undefined
  return { media: value, alt: value.alt?.trim() ?? '', position: focalPoint(value) }
}

/** The links an editor filled in; a half-written one in a draft is left out */
const links = (rows: { label?: string | null; url?: string | null }[] | null | undefined) =>
  (rows ?? []).flatMap(({ label, url }): HomeLink[] =>
    label?.trim() && url?.trim() ? [{ label: label.trim(), href: url.trim() }] : [],
  )

/** Site settings' services, in their order: short names and times as the home page shows them */
export function homeServiceTimes(settings: Partial<SiteSetting> | null | undefined) {
  return (settings?.serviceTimes ?? []).flatMap((service): HomeServiceTime[] => {
    const name = serviceShortName(service)
    return name && service.time ? [{ name, time: formatTime(service.time) }] : []
  })
}

/** The newest bulletin, linked to its PDF; none without a PDF to link to */
export function toHomeBulletin(bulletin: BulletinSummary | null | undefined): HomeBulletin {
  if (!bulletin?.url) return null
  return {
    title: bulletin.title || bulletinTitle(bulletin.sunday),
    sunday: bulletin.sunday,
    href: bulletin.url,
    filesize: bulletin.filesize,
  }
}

/** The newest sermon with a recording, with the recording's address for the play button */
export function toHomeSermon(sermon: SermonListItem | null | undefined): HomeSermon {
  if (!sermon) return null
  const speaker = typeof sermon.speaker === 'object' ? sermon.speaker?.name : undefined
  const audio = typeof sermon.audio === 'object' && sermon.audio ? sermon.audio : undefined
  const audioSrc = audio ? sermonAudioPath(audio) : undefined
  return {
    title: sermon.title,
    href: sermonPath(sermon),
    ...(speaker ? { speaker } : {}),
    day: formatSermonDay(sermon.date),
    date: sermon.date,
    ...(audioSrc ? { audioSrc } : {}),
  }
}

/** The newest hymns; a link only where it's a YouTube video's */
export const toHomeHymns = (hymns: NewHymn[] | null | undefined): HomeHymn[] =>
  (hymns ?? []).map(({ title, youtubeUrl }) =>
    youtubeUrl && isYouTubeUrl(youtubeUrl) ? { title, youtubeUrl } : { title },
  )

/** Everything the home page shows, from what was read */
export function toHomeContent({
  home,
  settings,
  bulletin,
  sermon,
  hymns,
  photos,
}: {
  home: HomePageFields
  settings: Partial<SiteSetting> | null | undefined
  bulletin: BulletinSummary | null | undefined
  sermon: SermonListItem | null | undefined
  hymns: NewHymn[] | null | undefined
  photos: HomeBuiltInPhotos
}): HomeContent {
  const { hero, whatToExpect, community, panels } = home
  const [button] = links(whatToExpect?.button ? [whatToExpect.button] : [])
  const chosen = (community?.photos ?? []).flatMap((value) => mediaPhoto(value) ?? [])
  return {
    hero: {
      heading: hero?.heading ?? '',
      photo: mediaPhoto(hero?.photo) ?? photos.hero,
      buttons: links(hero?.buttons),
    },
    serviceTimes: homeServiceTimes(settings),
    mission: home.mission ?? '',
    whatToExpect: {
      heading: whatToExpect?.heading ?? '',
      intro: whatToExpect?.intro ?? '',
      items: (whatToExpect?.items ?? []).flatMap(({ text }) => (text?.trim() ? [text.trim()] : [])),
      ...(button ? { button } : {}),
      photo: mediaPhoto(whatToExpect?.photo) ?? photos.whatToExpect,
    },
    community: {
      heading: community?.heading ?? '',
      text: community?.text ?? '',
      photos: chosen.length ? chosen : photos.community,
    },
    panels: {
      bulletin: { heading: panels?.bulletinHeading ?? '', bulletin: toHomeBulletin(bulletin) },
      sermon: { heading: panels?.sermonHeading ?? '', sermon: toHomeSermon(sermon) },
      hymns: { heading: panels?.hymnsHeading ?? '', hymns: toHomeHymns(hymns) },
    },
  }
}

/**
 * What the home page shows: published, or for `previewUser` (a signed-in user in draft mode, from
 * getPreviewUser) their latest draft of the Home page global, uncached. `photos` are the built-in
 * ones, used where an editor hasn't chosen one. Each part is read through its own cache, all at
 * once; none is called inside another's, which Next.js wouldn't cache.
 */
export async function getHomeContent({
  previewUser = null,
  photos,
}: {
  previewUser?: TypedUser | null
  photos: HomeBuiltInPhotos
}): Promise<HomeContent> {
  const [home, settings, sermon, hymns, bulletin] = await Promise.all([
    previewUser
      ? payloadClient().then((payload) => findHomePage(payload, previewUser))
      : getHomePage(),
    getCachedGlobal('site-settings', 0)(),
    getLatestSermon(),
    getNewestHymns(),
    getLatestBulletin(),
  ])
  return toHomeContent({ home: withHomeDefaults(home), settings, bulletin, sermon, hymns, photos })
}
