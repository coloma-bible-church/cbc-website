// What the About page shows: the About page global, made into the sections' view model (./types).
import type { Payload, TypedUser } from 'payload'

import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import { MEDIA_TAG } from '@/collections/Media'
import { mediaPhoto } from '@/HomePage/data'
import type { AboutPage, Media } from '@/payload-types'
import { formatTime } from '@/SiteSettings/format'
import { ABOUT_DEFAULTS } from './defaults'
import { ABOUT_PAGE_TAG } from './hooks/revalidateAboutPage'
import type { AboutContent, HomeLink, HomePhoto } from './types'

/** The About page global's own fields, as saved or as on a new site */
export type AboutPageFields = Pick<
  AboutPage,
  'hero' | 'why' | 'who' | 'services' | 'beliefs' | 'constitution' | 'cta' | 'meta'
>

// The defaults have the global's shape; checked here, as defaults.ts has no Payload types
const DEFAULTS: AboutPageFields = ABOUT_DEFAULTS

/** The photos built into the site, for each photo an editor hasn't chosen (src/AboutPage/images) */
export type AboutBuiltInPhotos = {
  hero: HomePhoto
  services: HomePhoto[]
}

// Imported when first needed, so this module can load (in tests, say) before the database is chosen
const payloadClient = async () => getPayload({ config: (await import('@payload-config')).default })

/**
 * The About page global with its photos filled in: what's published or, for a signed-in user
 * previewing, their latest draft. Never published, it's `{}` for visitors: its read access only
 * lets them see a published one.
 */
export function findAboutPage(
  payload: Payload,
  user: TypedUser | null = null,
): Promise<Partial<AboutPage>> {
  return payload.findGlobal({
    slug: 'about-page',
    depth: 1,
    draft: user != null,
    overrideAccess: false,
    user,
  })
}

/** The published About page global, cached until it's published again or Media changes */
export const getAboutPage = unstable_cache(
  async () => findAboutPage(await payloadClient()),
  ['about-page'],
  { tags: [ABOUT_PAGE_TAG, MEDIA_TAG], revalidate: 3600 },
)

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

/** A blank line starts a new paragraph */
export const paragraphsOf = (text: string | null | undefined): string[] =>
  (text ?? '')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)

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
  const label = constitution?.label?.trim() || ABOUT_DEFAULTS.constitution.label
  const file = pdfHref(constitution?.file)
  if (file) return { label, href: file, isFile: true }
  const url = constitution?.url?.trim()
  if (url && /^https:\/\//i.test(url)) return { label, href: url, isFile: false }
  return null
}

/** The invitation's button, if both its words and address are filled in */
const toLink = (link: { label?: string | null; url?: string | null } | null | undefined) =>
  link?.label?.trim() && link.url?.trim()
    ? ({ label: link.label.trim(), href: link.url.trim() } satisfies HomeLink)
    : null

/**
 * A service's built-in photo: the one made for the service of that name, so moving or deleting
 * rows keeps each photo with its service. Any other service takes the photo for its row's place,
 * starting over after the fourth.
 */
function builtInServicePhoto(photos: AboutBuiltInPhotos, name: string | null | undefined, index: number) {
  const made = ABOUT_DEFAULTS.services.findIndex((service) => service.name === name?.trim())
  return photos.services[(made >= 0 ? made : index) % photos.services.length]
}

/** Everything the About page shows, from what was read */
export function toAboutContent({
  about,
  photos,
}: {
  about: AboutPageFields
  photos: AboutBuiltInPhotos
}): AboutContent {
  const { hero, beliefs, cta } = about
  const fullStatement = pdfHref(beliefs?.fullStatement)
  return {
    hero: {
      heading: hero?.heading ?? '',
      photo: mediaPhoto(hero?.photo) ?? photos.hero,
    },
    constitution: toConstitution(about.constitution),
    why: about.why?.text ?? '',
    who: about.who?.text ?? '',
    services: (about.services ?? []).map((service, index) => ({
      name: service.name ?? '',
      time: formatTime(service.time),
      lines: (service.lines ?? []).flatMap(({ text }) => (text?.trim() ? [text.trim()] : [])),
      photo:
        mediaPhoto(service.photo) ?? builtInServicePhoto(photos, service.name, index),
    })),
    beliefs: {
      summary: beliefs?.summary ?? '',
      articles: (beliefs?.articles ?? []).flatMap(({ title, text }) =>
        title?.trim() ? [{ title: title.trim(), paragraphs: paragraphsOf(text) }] : [],
      ),
      fullStatement: fullStatement ? { href: fullStatement } : null,
    },
    cta: { heading: cta?.heading ?? '', button: toLink(cta?.button) },
  }
}

/**
 * What the About page shows: published, or for `previewUser` (a signed-in user in draft mode, from
 * getPreviewUser) their latest draft, uncached. `photos` are the built-in ones, used where an
 * editor hasn't chosen one.
 */
export async function getAboutContent({
  previewUser = null,
  photos,
}: {
  previewUser?: TypedUser | null
  photos: AboutBuiltInPhotos
}): Promise<AboutContent> {
  const about = previewUser
    ? await payloadClient().then((payload) => findAboutPage(payload, previewUser))
    : await getAboutPage()
  return toAboutContent({ about: withAboutDefaults(about), photos })
}
