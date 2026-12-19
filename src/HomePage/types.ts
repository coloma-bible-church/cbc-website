// What the home page shows, as its sections take it. getHomeContent (./data) makes it from the
// Home page global, the About page's services with their times from the church's calendar,
// Bulletins, Sermons and Hymns; the sections in ./components only ever see this, never Payload,
// except the newest sermon, which is passed as the sermon lists have it (SermonListItem) so
// SermonCard draws it the same way as the Sermons page's Latest Sermon.
import type { BulletinPreview } from '@/bulletins/queries'
import type { ButtonLinkData } from '@/components/ButtonLink/toLink'
import type { ServiceTime } from '@/components/ServiceTimes'
import type { SermonListItem } from '@/sermons/queries'
import type { Photo } from '@/utilities/mediaPhoto'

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

/**
 * The newest published sermon with a recording, as the sermon lists have it (getLatestSermon), or
 * null if there are none yet. SermonCard draws it, as on the Sermons page.
 */
export type HomeSermon = SermonListItem | null

export type HomeHymn = { title: string; youtubeUrl?: string }

export type HomeContent = {
  hero: { heading: string; photo: Photo; buttons: ButtonLinkData[] }
  /**
   * The church's services, as the About page lists them (getChurchServices), with their titles,
   * days and times from the church's Google Calendar: "Morning Worship", "Sun 11:00 am". None when
   * the website has never read the calendar.
   */
  serviceTimes: ServiceTime[]
  mission: string
  whatToExpect: {
    heading: string
    intro: string
    items: string[]
    button?: ButtonLinkData
    photo: Photo
  }
  community: { heading: string; text: string; photos: Photo[] }
  panels: {
    bulletin: { heading: string; bulletin: HomeBulletin }
    sermon: { heading: string; sermon: HomeSermon }
    hymns: { heading: string; hymns: HomeHymn[] }
  }
}
