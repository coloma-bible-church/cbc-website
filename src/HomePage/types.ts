// What the home page shows, as its sections take it. getHomeContent (./data) makes it from the
// Home page global, Site settings, Bulletins, Sermons and Hymns; the sections in ./components only
// ever see this, never Payload.
import type { BulletinPreview } from '@/bulletins/queries'
import type { Photo } from '@/utilities/mediaPhoto'

export type HomeLink = { label: string; href: string }

/** "Sun. Morning", "11:00 am" */
export type HomeServiceTime = { name: string; time: string }

/** The newest bulletin, or null before the first one is saved */
export type HomeBulletin = {
  /** "Sunday, December 13, 2026" */
  title: string
  /** The Sunday it's for, YYYY-MM-DD (for <time dateTime>) */
  sunday: string
  /** The PDF: the site's own address for it */
  href: string
  /** The PDF's size in bytes, if known */
  filesize: number | null
  /** Its first page, once the site has made the picture; the PDF icon until then */
  preview: BulletinPreview | null
} | null

/** The newest published sermon with a recording, or null if there are none yet */
export type HomeSermon = {
  title: string
  /** /sermons/<slug> */
  href: string
  speaker?: string
  /** "Sunday, December 6, 2026" */
  day: string
  /** When it was preached, as an ISO date (for <time dateTime>) */
  date: string
  /** The recording's address on the site, for SermonPlayButton's src */
  audioSrc?: string
  /** The recording's length in seconds, if known */
  duration?: number
} | null

export type HomeHymn = { title: string; youtubeUrl?: string }

export type HomeContent = {
  hero: { heading: string; photo: Photo; buttons: HomeLink[] }
  serviceTimes: HomeServiceTime[]
  mission: string
  whatToExpect: {
    heading: string
    intro: string
    items: string[]
    button?: HomeLink
    photo: Photo
  }
  community: { heading: string; text: string; photos: Photo[] }
  panels: {
    bulletin: { heading: string; bulletin: HomeBulletin }
    sermon: { heading: string; sermon: HomeSermon }
    hymns: { heading: string; hymns: HomeHymn[] }
  }
}
