// What the About page shows, as its sections take it. getAboutContent (./data) makes it from the
// About page global; the sections in ./components only ever see this, never Payload.
import type { HomeLink } from '@/HomePage/types'
import type { Photo } from '@/utilities/mediaPhoto'

export type { HomeLink }

export type AboutContent = {
  hero: { heading: string; photo: Photo }
  /** Where "Read Our Constitution" goes; null draws no button */
  constitution: { label: string; href: string; isFile: boolean } | null
  why: string
  who: string
  services: { name: string; time: string; lines: string[]; photo: Photo }[]
  beliefs: {
    summary: string
    articles: { title: string; paragraphs: string[] }[]
    fullStatement: { href: string } | null
  }
  cta: { heading: string; button: HomeLink | null }
}
