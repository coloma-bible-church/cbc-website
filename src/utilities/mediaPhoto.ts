// Photos as the pages' sections take them: from Media, or built into the site. No Payload here.
import type { StaticImageData } from 'next/image'

import type { Media } from '@/payload-types'

/** A photo from Media, or a built-in one (src/HomePage/images and the like) */
export type Photo = {
  media?: Media | null
  image?: StaticImageData
  alt: string
  /** "50% 30%": Media's focal point, or the built-in photo's */
  position?: string
}

/** A photo built into the site (each page's images/index.ts), used until an editor chooses one */
export type BuiltInPhoto = {
  image: StaticImageData
  /** What it shows; empty means decorative */
  alt: string
  /** Where to crop it to fit, as CSS object-position: "50% 30%" */
  position: string
}

/** Where a built-in photo came from (each page's images/credits.ts, keyed by file name) */
export type PhotoCredit = {
  photographer: string
  pageUrl: string
  license: string
  downloaded: string
}

/** "50% 30%": where a photo's focal point is, for object-position */
export const focalPoint = (media: Media) =>
  media.focalX != null && media.focalY != null ? `${media.focalX}% ${media.focalY}%` : undefined

/** A photo chosen from Media, if it's still there and is an image */
export function mediaPhoto(value: number | Media | null | undefined): Photo | undefined {
  if (!value || typeof value !== 'object' || !value.url) return undefined
  if (value.mimeType && !value.mimeType.startsWith('image/')) return undefined
  return { media: value, alt: value.alt?.trim() ?? '', position: focalPoint(value) }
}
