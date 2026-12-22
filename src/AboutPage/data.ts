// What the About page shows: the About page global, with its services' titles, days and times from
// the church's Google Calendar (./serviceRows), made into the sections' view model (./types). Its
// words have curly quotes, as everywhere on the site (curlyQuotes); paragraphs get theirs where
// they're drawn or from paragraphsOf.
import type { Payload, TypedUser } from 'payload'

import { toLink } from '@/components/ButtonLink/toLink'
import type { ServiceTime } from '@/components/ServiceTimes'
import type { WeeklyService } from '@/events/arrange'
import { parseServiceKey, sameTitle, serviceDayTime, type ServiceKey } from '@/events/weekly'
import { getWeeklyServices } from '@/google/weeklyServices'
import type { AboutPage, Media } from '@/payload-types'
import { mediaPhoto, type Photo } from '@/utilities/mediaPhoto'
import { cachedPageGlobal, findPageGlobal } from '@/utilities/pageGlobal'
import { payloadClient } from '@/utilities/payloadClient'
import { curlyQuotes, paragraphsOf } from '@/utilities/typography'
import { ABOUT_DEFAULTS } from './defaults'
import { resolveServiceRows, type ServiceRow, shownService } from './serviceRows'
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

/**
 * A weekly service as the pages write it: its title, with curly quotes, and its day and time, "Sun
 * 11:00 am" (serviceDayTime), and its next date if that one is canceled. The About page's rows, the home page's Service Times and the Contact
 * page's "Join us" all write a service with this, so the three read alike, word for word.
 */
export const toServiceTime = (
  service: Pick<WeeklyService, 'title' | 'weekday' | 'time' | 'notMeeting'>,
): ServiceTime => ({
  title: curlyQuotes(service.title.trim()),
  when: serviceDayTime(service),
  ...(service.notMeeting ? { notMeeting: service.notMeeting } : {}),
})

// The service each built-in photo was made for, in the photos' order: the default rows' services
const PHOTO_SERVICES = ABOUT_DEFAULTS.services.map(({ calendarService }) =>
  parseServiceKey(calendarService),
)

/**
 * Which built-in photo was made for a service: the one for the default service of the same title
 * (whatever its case, spaces or quotes), else for the one on the same day at the same time (the
 * service was renamed in Google Calendar); -1 for none
 */
function photoMadeFor(service: ServiceKey | null): number {
  if (!service) return -1
  const byTitle = PHOTO_SERVICES.findIndex((made) => made && sameTitle(made.title, service.title))
  if (byTitle >= 0 || service.weekday === null) return byTitle
  return PHOTO_SERVICES.findIndex(
    (made) => made && made.weekday === service.weekday && made.time === service.time,
  )
}

/**
 * Each row's built-in photo: the one made for the service it shows (as the calendar has it now, or
 * as the row stored it when the calendar has it no longer, or was never read), so moving or
 * deleting rows, or renaming or moving a service in Google Calendar, keeps each photo with its
 * service. Any other service takes the next built-in photo none of those uses, in order. Photos
 * repeat (by row place) only once all four are taken.
 */
function builtInServicePhotos(photos: AboutBuiltInPhotos, rows: ServiceRow[]) {
  const made = rows.map((row) => photoMadeFor(shownService(row) ?? row.key))
  const free = photos.services.map((_, place) => place).filter((place) => !made.includes(place))
  return made.map((place, index) => {
    if (place >= 0) return photos.services[place % photos.services.length]
    const next = free.shift()
    return photos.services[(next ?? index) % photos.services.length]
  })
}

// The same service, as two rows stored it
const sameKey = (a: ServiceKey, b: ServiceKey) =>
  sameTitle(a.title, b.title) && a.weekday === b.weekday && a.time === b.time

/**
 * What a row shows of its service: its title, day and time as the calendar has them now. When the
 * website has never read the calendar, the title the row stored, without a day and time (once, if
 * two rows stored the same). Null leaves the row out: its service is no longer on the calendar, or
 * an earlier row shows it, or none was picked.
 */
function shownTime(rows: ServiceRow[], index: number): ServiceTime | null {
  const row = rows[index]
  const service = shownService(row)
  if (service) return toServiceTime(service)
  if (row.status !== 'unread' || !row.key) return null
  const { key } = row
  if (rows.slice(0, index).some((earlier) => earlier.key && sameKey(earlier.key, key))) return null
  return { title: curlyQuotes(key.title.trim()), when: '' }
}

/**
 * Everything the About page shows, from what was read. Each service's title, day and time are the
 * calendar's (`weekly`: the weekly services meeting now, from getWeeklyServices, or null when the
 * website has never read the calendar), looked up from the service its row picked
 * (resolveServiceRows): a row whose service is no longer on the calendar, or that an earlier row
 * already shows, is left out until an editor picks another. Never read, each row shows the title
 * it stored, without a time.
 */
export function toAboutContent({
  about,
  weekly,
  photos,
}: {
  about: AboutPageFields
  weekly: readonly WeeklyService[] | null
  photos: AboutBuiltInPhotos
}): AboutContent {
  const { hero, beliefs, cta } = about
  const fullStatement = pdfHref(beliefs?.fullStatement)
  const services = about.services ?? []
  const rows = resolveServiceRows(services, weekly)
  // From every row, so leaving one out doesn't move the others' photos
  const builtIn = builtInServicePhotos(photos, rows)
  return {
    hero: {
      heading: curlyQuotes(hero?.heading ?? ''),
      photo: mediaPhoto(hero?.photo) ?? photos.hero,
    },
    constitution: toConstitution(about.constitution),
    why: about.why?.text ?? '',
    who: about.who?.text ?? '',
    services: services.flatMap((service, index) => {
      const shown = shownTime(rows, index)
      if (!shown) return []
      return [
        {
          name: shown.title,
          when: shown.when,
          ...(shown.notMeeting ? { notMeeting: shown.notMeeting } : {}),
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
 * getPreviewUser) their latest draft, uncached, with the church's weekly services as the home and
 * Contact pages read them (getWeeklyServices). `photos` are the built-in ones, used where an editor
 * hasn't chosen one. Each part is read through its own cache, all at once.
 */
export async function getAboutContent({
  previewUser = null,
  photos,
}: {
  previewUser?: TypedUser | null
  photos: AboutBuiltInPhotos
}): Promise<AboutContent> {
  const [about, weekly] = await Promise.all([
    previewUser
      ? payloadClient().then((payload) => findAboutPage(payload, previewUser))
      : getAboutPage(),
    getWeeklyServices(),
  ])
  return toAboutContent({
    about: withAboutDefaults(about),
    weekly: weekly.source === 'none' ? null : weekly.services,
    photos,
  })
}
