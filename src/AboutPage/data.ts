// What the About page shows: the About page global, with its services' days and times from Site
// settings, made into the sections' view model (./types). Its words have curly quotes, as everywhere
// on the site (curlyQuotes); paragraphs get theirs where they're drawn or from paragraphsOf.
import type { Payload, TypedUser } from 'payload'

import { toLink } from '@/components/ButtonLink/toLink'
import type { AboutPage, Media, SiteSetting } from '@/payload-types'
import { DEFAULT_SERVICE_TIMES } from '@/SiteSettings/format'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { mediaPhoto, type Photo } from '@/utilities/mediaPhoto'
import { cachedPageGlobal, findPageGlobal } from '@/utilities/pageGlobal'
import { payloadClient } from '@/utilities/payloadClient'
import { curlyQuotes, paragraphsOf } from '@/utilities/typography'
import { ABOUT_DEFAULTS } from './defaults'
import { findSiteService, siteServicesOf, type SiteService } from './siteServices'
import type { AboutContent } from './types'

/** The About page global's own fields, as saved or as on a new site */
export type AboutPageFields = Pick<
  AboutPage,
  'hero' | 'why' | 'who' | 'services' | 'beliefs' | 'constitution' | 'cta' | 'meta'
>

// The defaults have the global's shape; checked here, as defaults.ts has no Payload types
const DEFAULTS: AboutPageFields = ABOUT_DEFAULTS

/** The photos built into the site, for each photo an editor hasn't chosen (src/AboutPage/images) */
export type AboutBuiltInPhotos = {
  hero: Photo
  services: Photo[]
}

/**
 * The About page global with its photos filled in: what's published or, for a signed-in user
 * previewing, their latest draft. Never published, it's `{}` for visitors: its read access only
 * lets them see a published one.
 */
export const findAboutPage = (payload: Payload, user: TypedUser | null = null) =>
  findPageGlobal(payload, 'about-page', user)

/** The published About page global, cached until it's published again or Media changes */
export const getAboutPage = cachedPageGlobal('about-page')

/**
 * The global as saved or, if it was never published (never saved, for a preview), the defaults.
 * A saved one is used as it is: its required fields are filled in, and what an editor emptied on
 * purpose stays empty.
 */
export function withAboutDefaults(doc: Partial<AboutPage> | null | undefined): AboutPageFields {
  if (!doc?.updatedAt) return DEFAULTS
  return {
    hero: doc.hero ?? DEFAULTS.hero,
    why: doc.why ?? DEFAULTS.why,
    who: doc.who ?? DEFAULTS.who,
    services: doc.services ?? DEFAULTS.services,
    beliefs: doc.beliefs ?? DEFAULTS.beliefs,
    constitution: doc.constitution ?? DEFAULTS.constitution,
    cta: doc.cta ?? DEFAULTS.cta,
    meta: doc.meta,
  }
}

/**
 * About page > Why and who > Why we exist, which the home page's mission band shows too: what was
 * saved, or the default for a page never published
 */
export const whyWeExist = (doc: Partial<AboutPage> | null | undefined): string =>
  withAboutDefaults(doc).why?.text ?? ''

/** A PDF chosen from Media, if it's still there and is a PDF */
function pdfHref(value: number | Media | null | undefined): string | undefined {
  if (!value || typeof value !== 'object' || !value.url) return undefined
  if (value.mimeType && value.mimeType !== 'application/pdf') return undefined
  return value.url
}

/** Where the constitution is: its PDF, else the address, else nowhere (no buttons) */
export function toConstitution(
  constitution: AboutPageFields['constitution'],
): AboutContent['constitution'] {
  const label = curlyQuotes(constitution?.label?.trim() || ABOUT_DEFAULTS.constitution.label)
  const file = pdfHref(constitution?.file)
  if (file) return { label, href: file, isFile: true }
  const url = constitution?.url?.trim()
  if (url && /^https:\/\//i.test(url)) return { label, href: url, isFile: false }
  return null
}

const sameName = (name: string | null | undefined) => name?.trim().toLowerCase() ?? ''

// The service each built-in photo was made for, in the photos' order: one of the four Site settings
// starts with, by its fixed id and its name there
const PHOTO_SERVICES = ABOUT_DEFAULTS.services.map(({ service }) => ({
  id: service,
  name: sameName(DEFAULT_SERVICE_TIMES.find(({ id }) => id === service)?.name),
}))

/**
 * Which built-in photo was made for a row's service: by the service's fixed id or, in Site
 * settings saved before those ids existed (whose ids Payload made up), by its name there, else by
 * the row's own name, whatever their case or spaces at either end; -1 for none
 */
function photoMadeFor(
  row: { name?: string | null; service?: string | null },
  siteServices: SiteService[],
): number {
  const byId = row.service ? PHOTO_SERVICES.findIndex(({ id }) => id === row.service) : -1
  if (byId >= 0) return byId
  const names = [findSiteService(siteServices, row.service)?.name, row.name].map(sameName)
  for (const name of names.filter(Boolean)) {
    const named = PHOTO_SERVICES.findIndex((service) => service.name === name)
    if (named >= 0) return named
  }
  return -1
}

/**
 * Each service's built-in photo: the one made for the Site settings service the row picks, so
 * moving or deleting rows, or renaming them, keeps each photo with its service. Any other service
 * takes the next built-in photo none of those uses, in order. Photos repeat (by row place) only
 * once all four are taken.
 */
function builtInServicePhotos(
  photos: AboutBuiltInPhotos,
  rows: { name?: string | null; service?: string | null }[],
  siteServices: SiteService[],
) {
  const made = rows.map((row) => photoMadeFor(row, siteServices))
  const free = photos.services.map((_, place) => place).filter((place) => !made.includes(place))
  return made.map((place, index) => {
    if (place >= 0) return photos.services[place % photos.services.length]
    const next = free.shift()
    return photos.services[(next ?? index) % photos.services.length]
  })
}

/**
 * Everything the About page shows, from what was read. Each service's day and time are its Site
 * settings service's; one that Site settings no longer has gets none. Its name is its own, if the
 * row gives one, or else its Site settings service's; a row with neither is left out, as it would
 * be a nameless heading, until an editor picks another service.
 */
export function toAboutContent({
  about,
  settings,
  photos,
}: {
  about: AboutPageFields
  settings: Partial<SiteSetting> | null | undefined
  photos: AboutBuiltInPhotos
}): AboutContent {
  const { hero, beliefs, cta } = about
  const fullStatement = pdfHref(beliefs?.fullStatement)
  const services = about.services ?? []
  const siteServices = siteServicesOf(settings)
  // From every row, so leaving one out doesn't move the others' photos
  const builtIn = builtInServicePhotos(photos, services, siteServices)
  return {
    hero: {
      heading: curlyQuotes(hero?.heading ?? ''),
      photo: mediaPhoto(hero?.photo) ?? photos.hero,
    },
    constitution: toConstitution(about.constitution),
    why: about.why?.text ?? '',
    who: about.who?.text ?? '',
    services: services.flatMap((service, index) => {
      const siteService = findSiteService(siteServices, service.service)
      const name = service.name?.trim() || siteService?.name
      if (!name) return []
      return [
        {
          name: curlyQuotes(name),
          when: siteService?.when ?? '',
          lines: (service.lines ?? []).flatMap(({ text }) =>
            text?.trim() ? [curlyQuotes(text.trim())] : [],
          ),
          photo: mediaPhoto(service.photo) ?? builtIn[index],
        },
      ]
    }),
    beliefs: {
      summary: curlyQuotes(beliefs?.summary ?? ''),
      articles: (beliefs?.articles ?? []).flatMap(({ title, text }) =>
        title?.trim() ? [{ title: curlyQuotes(title.trim()), paragraphs: paragraphsOf(text) }] : [],
      ),
      fullStatement: fullStatement ? { href: fullStatement } : null,
    },
    cta: { heading: curlyQuotes(cta?.heading ?? ''), button: toLink(cta?.button) },
  }
}

/**
 * What the About page shows: published, or for `previewUser` (a signed-in user in draft mode, from
 * getPreviewUser) their latest draft, uncached. `photos` are the built-in ones, used where an
 * editor hasn't chosen one. Each part is read through its own cache, all at once.
 */
export async function getAboutContent({
  previewUser = null,
  photos,
}: {
  previewUser?: TypedUser | null
  photos: AboutBuiltInPhotos
}): Promise<AboutContent> {
  const [about, settings] = await Promise.all([
    previewUser
      ? payloadClient().then((payload) => findAboutPage(payload, previewUser))
      : getAboutPage(),
    getCachedGlobal('site-settings', 0)(),
  ])
  return toAboutContent({ about: withAboutDefaults(about), settings, photos })
}
