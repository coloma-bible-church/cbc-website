// Photos and paragraphs as the fixed pages' sections take them. No Payload here.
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

/** "50% 30%": where a photo's focal point is, for object-position */
export const focalPoint = (media: Media) =>
  media.focalX != null && media.focalY != null ? `${media.focalX}% ${media.focalY}%` : undefined

/** A photo chosen from Media, if it's still there and is an image */
export function mediaPhoto(value: number | Media | null | undefined): Photo | undefined {
  if (!value || typeof value !== 'object' || !value.url) return undefined
  if (value.mimeType && !value.mimeType.startsWith('image/')) return undefined
  return { media: value, alt: value.alt?.trim() ?? '', position: focalPoint(value) }
}

/** A blank line starts a new paragraph */
export const paragraphsOf = (text: string | null | undefined): string[] =>
  (text ?? '')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
