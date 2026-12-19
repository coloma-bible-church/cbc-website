// What the About page shows, as its sections take it. getAboutContent (./data) makes it from the
// About page global; the sections in ./components only ever see this, never Payload.
import type { ButtonLinkData } from '@/components/ButtonLink/toLink'
import type { PhotoRow } from '@/components/PhotoRows'
import type { Photo } from '@/utilities/mediaPhoto'

export type AboutContent = {
  hero: { heading: string; photo: Photo }
  /** Where "Read Our Constitution" goes; null draws no button */
  constitution: { label: string; href: string; isFile: boolean } | null
  why: string
  who: string
  /** `when` is its Site settings service's day and time, "Sunday, 9:45 am"; empty without one */
  services: PhotoRow[]
  beliefs: {
    summary: string
    articles: { title: string; paragraphs: string[] }[]
    fullStatement: { href: string } | null
  }
  cta: { heading: string; button: ButtonLinkData | null }
}
