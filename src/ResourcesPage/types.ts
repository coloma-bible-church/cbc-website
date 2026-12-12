// What the Resources page shows, as its sections take it. getResourcesContent (./data) makes it
// from the Resources page global, Hymns and Bulletins; the sections in ./components only ever see
// this, never Payload.
import type { StaticImageData } from 'next/image'

import type { Media } from '@/payload-types'

/** A photo from Media, or a built-in one (src/ResourcesPage/images) */
export type ResourcesPhoto = {
  media?: Media | null
  image?: StaticImageData
  alt: string
  /** "50% 30%": Media's focal point, or the built-in photo's */
  position?: string
}

export type ResourcesHymn = {
  title: string
  /** Present only when the hymn has a valid YouTube link */
  video?: { id: string; url: string; thumbnailUrl: string }
}

export type ResourcesBulletin = {
  /** "Sunday, December 13, 2026" */
  title: string
  /** The PDF: the site's own address for it */
  href: string
}

export type ResourcesContent = {
  hero: { heading: string; photo: ResourcesPhoto }
  hymns: { heading: string; hymns: ResourcesHymn[] }
  bulletins: { heading: string; bulletins: ResourcesBulletin[] }
}
