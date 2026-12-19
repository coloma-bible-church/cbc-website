// What the About page shows, as its sections take it. getAboutContent (./data) makes it from the
// About page global and the church's calendar; the sections in ./components only ever see this,
// never Payload.
import type { ButtonLinkData } from '@/components/ButtonLink/toLink'
import type { PhotoRow } from '@/components/PhotoRows'
import type { Photo } from '@/utilities/mediaPhoto'

export type AboutContent = {
  hero: { heading: string; photo: Photo }
  /** Where "Read Our Constitution" goes; null draws no button */
  constitution: { label: string; href: string; isFile: boolean } | null
  why: string
  who: string
  /**
   * Each row's service, as the church's Google Calendar has it: `name` is its title there, and
   * `when` its day and time, "Sun 11:00 am" (toServiceTime in ./data), as the home and Contact
   * pages write them. `when` is empty when the website has never read the calendar.
   */
  services: PhotoRow[]
  beliefs: {
    summary: string
    articles: { title: string; paragraphs: string[] }[]
    fullStatement: { href: string } | null
  }
  cta: { heading: string; button: ButtonLinkData | null }
}
