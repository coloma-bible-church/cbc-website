// What the Contact page shows: the Contact page global and Site settings, made into the sections'
// view model (./types). Its words have curly quotes, as everywhere on the site (curlyQuotes).
import type { Payload, TypedUser } from 'payload'

import type { ContactPage, SiteSetting } from '@/payload-types'
import { addressLines, mapsUrl, serviceWhen, telHref, type Address } from '@/SiteSettings/format'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { mediaPhoto, type Photo } from '@/utilities/mediaPhoto'
import { cachedPageGlobal, findPageGlobal } from '@/utilities/pageGlobal'
import { payloadClient } from '@/utilities/payloadClient'
import { curlyQuotes, paragraphsOf } from '@/utilities/typography'
import { CONTACT_DEFAULTS } from './defaults'
import type { ContactContent } from './types'

/** The Contact page global's own fields, as saved or as on a new site */
export type ContactPageFields = Pick<ContactPage, 'hero' | 'body' | 'meta'>

const DEFAULTS: ContactPageFields = CONTACT_DEFAULTS

/** The photo built into the site, for when an editor hasn't chosen one (src/ContactPage/images) */
export type ContactBuiltInPhotos = { hero: Photo }

/** The global: what's published or, for a signed-in user previewing, their latest draft */
export const findContactPage = (payload: Payload, user: TypedUser | null = null) =>
  findPageGlobal(payload, 'contact-page', user)

/** The published global, cached until it's published again or a photo in Media changes, or an hour */
export const getContactPage = cachedPageGlobal('contact-page')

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
    services: (settings?.serviceTimes ?? []).flatMap((service) =>
      service.name?.trim()
        ? [{ name: curlyQuotes(service.name.trim()), when: serviceWhen(service) }]
        : [],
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
      heading: curlyQuotes(page.hero?.heading ?? ''),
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
