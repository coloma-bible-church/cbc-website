// What the Resources page shows, as its sections take it. getResourcesContent (./data) makes it
// from the Resources page global, Hymns and Bulletins; the sections in ./components only ever see
// this, never Payload.
import type { BulletinPreview } from '@/bulletins/queries'
import type { Photo } from '@/utilities/mediaPhoto'

export type ResourcesHymn = {
  title: string
  /** Present only when the hymn has a valid YouTube link */
  video?: { id: string; url: string; thumbnailUrl: string }
}

export type ResourcesBulletin = {
  /** "Sunday, December 13, 2026" */
  title: string
  /** The Sunday it's for, YYYY-MM-DD (for <time dateTime>) */
  sunday: string
  /** The PDF: the site's own address for it */
  href: string
  /** Its first page, once the site has made the picture; the PDF icon until then */
  preview: BulletinPreview | null
}

export type ResourcesContent = {
  hero: { heading: string; photo: Photo }
  hymns: { heading: string; hymns: ResourcesHymn[] }
  bulletins: { heading: string; bulletins: ResourcesBulletin[] }
}
