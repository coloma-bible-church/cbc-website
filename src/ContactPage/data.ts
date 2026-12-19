// What the Contact page shows: the Contact page global, Site settings, and the church's services as
// the About page lists them and the church's calendar times them, made into the sections' view
// model (./types). Its words have curly quotes, as everywhere on the site (curlyQuotes).
import type { Payload, TypedUser } from 'payload'

import { getChurchServices } from '@/AboutPage/churchServices'
import { toServiceTime } from '@/AboutPage/data'
import type { WeeklyService } from '@/events/arrange'
import type { ContactPage, SiteSetting } from '@/payload-types'
import { addressLines, mapsUrl, telHref, type Address } from '@/SiteSettings/format'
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

/**
 * The facts as the page shows them: Site settings' address, phone number and email address, and the
 * church's services (getChurchServices), as the home page's Service Times lists them
 */
export function toContactFacts(
  settings: Partial<SiteSetting> | null | undefined,
  services?: readonly WeeklyService[] | null,
): ContactContent['facts'] {
  const phone = settings?.phone?.trim() ?? ''
  const address = settings?.address as Address | undefined
  return {
    addressLines: addressLines(address),
    directionsUrl: mapsUrl(address),
    phone,
    telHref: telHref(phone),
    email: settings?.email?.trim() ?? '',
    services: (services ?? []).map(toServiceTime),
  }
}

/** Everything the Contact page shows, from what was read */
export function toContactContent({
  page,
  settings,
  services,
  photos,
}: {
  page: ContactPageFields
  settings: Partial<SiteSetting> | null | undefined
  /** The church's services, as the About page lists them and the calendar has them now */
  services: readonly WeeklyService[] | null | undefined
  photos: ContactBuiltInPhotos
}): ContactContent {
  return {
    hero: {
      heading: curlyQuotes(page.hero?.heading ?? ''),
      photo: mediaPhoto(page.hero?.photo) ?? photos.hero,
    },
    intro: paragraphsOf(page.body?.intro),
    note: paragraphsOf(page.body?.note),
    facts: toContactFacts(settings, services),
  }
}

/**
 * What the Contact page shows: published, or for `previewUser` their latest draft of the global,
 * uncached, with the services the published About page lists, as the home page shows them. Each
 * part is read through its own cache, all at once.
 */
export async function getContactContent({
  previewUser = null,
  photos,
}: {
  previewUser?: TypedUser | null
  photos: ContactBuiltInPhotos
}): Promise<ContactContent> {
  const [page, settings, services] = await Promise.all([
    previewUser
      ? payloadClient().then((payload) => findContactPage(payload, previewUser))
      : getContactPage(),
    getCachedGlobal('site-settings', 0)(),
    getChurchServices(),
  ])
  return toContactContent({ page: withContactDefaults(page), settings, services, photos })
}
