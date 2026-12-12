// What the Contact page shows: the Contact page global and Site settings, made into the sections'
// view model (./types).
import type { Payload, TypedUser } from 'payload'

import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import { paragraphsOf } from '@/AboutPage/data'
import { MEDIA_TAG } from '@/collections/Media'
import { mediaPhoto } from '@/HomePage/data'
import type { ContactPage, SiteSetting } from '@/payload-types'
import {
  addressLines,
  dayName,
  formatTime,
  mapsUrl,
  telHref,
  type Address,
} from '@/SiteSettings/format'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { CONTACT_DEFAULTS } from './defaults'
import { CONTACT_PAGE_TAG } from './hooks/revalidateContactPage'
import type { ContactContent, HomePhoto } from './types'

/** The Contact page global's own fields, as saved or as on a new site */
export type ContactPageFields = Pick<ContactPage, 'hero' | 'body' | 'meta'>

const DEFAULTS: ContactPageFields = CONTACT_DEFAULTS

/** The photo built into the site, for when an editor hasn't chosen one (src/ContactPage/images) */
export type ContactBuiltInPhotos = { hero: HomePhoto }

// Imported when first needed, so this module can load (in tests, say) before the database is chosen
const payloadClient = async () => getPayload({ config: (await import('@payload-config')).default })

/** The global: what's published or, for a signed-in user previewing, their latest draft */
export function findContactPage(
  payload: Payload,
  user: TypedUser | null = null,
): Promise<Partial<ContactPage>> {
  return payload.findGlobal({
    slug: 'contact-page',
    depth: 1,
    draft: user != null,
    overrideAccess: false,
    user,
  })
}

/** The published global, cached until it's published again or a photo in Media changes, or an hour */
export const getContactPage = unstable_cache(
  async () => findContactPage(await payloadClient()),
  ['contact-page'],
  { tags: [CONTACT_PAGE_TAG, MEDIA_TAG], revalidate: 3600 },
)

/** The global as saved or, if it was never published, the defaults. Never merged field by field. */
export function withContactDefaults(
  doc: Partial<ContactPage> | null | undefined,
): ContactPageFields {
  if (!doc?.updatedAt) return DEFAULTS
  return {
    hero: doc.hero ?? DEFAULTS.hero,
    body: doc.body ?? DEFAULTS.body,
    meta: doc.meta,
  }
}

/** Site settings' facts as the page shows them */
export function toContactFacts(
  settings: Partial<SiteSetting> | null | undefined,
): ContactContent['facts'] {
  const phone = settings?.phone?.trim() ?? ''
  const address = settings?.address as Address | undefined
  return {
    addressLines: addressLines(address),
    directionsUrl: mapsUrl(address),
    phone,
    telHref: telHref(phone),
    email: settings?.email?.trim() ?? '',
    services: (settings?.serviceTimes ?? []).flatMap(({ name, day, time }) =>
      name?.trim() ? [{ name: name.trim(), day: dayName(day) ?? '', time: formatTime(time) }] : [],
    ),
  }
}

/** Everything the Contact page shows, from what was read */
export function toContactContent({
  page,
  settings,
  photos,
}: {
  page: ContactPageFields
  settings: Partial<SiteSetting> | null | undefined
  photos: ContactBuiltInPhotos
}): ContactContent {
  return {
    hero: {
      heading: page.hero?.heading ?? '',
      photo: mediaPhoto(page.hero?.photo) ?? photos.hero,
    },
    intro: paragraphsOf(page.body?.intro),
    note: paragraphsOf(page.body?.note),
    facts: toContactFacts(settings),
  }
}

/**
 * What the Contact page shows: published, or for `previewUser` their latest draft of the global,
 * uncached. Each part is read through its own cache, all at once.
 */
export async function getContactContent({
  previewUser = null,
  photos,
}: {
  previewUser?: TypedUser | null
  photos: ContactBuiltInPhotos
}): Promise<ContactContent> {
  const [page, settings] = await Promise.all([
    previewUser
      ? payloadClient().then((payload) => findContactPage(payload, previewUser))
      : getContactPage(),
    getCachedGlobal('site-settings', 0)(),
  ])
  return toContactContent({ page: withContactDefaults(page), settings, photos })
}
