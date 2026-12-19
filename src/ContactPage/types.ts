// What the Contact page shows, as its sections take it. getContactContent (./data) makes it from
// the Contact page global, Site settings and the church's services; the sections in ./components
// only ever see this, never Payload.
import type { ServiceTime } from '@/components/ServiceTimes'
import type { Photo } from '@/utilities/mediaPhoto'

export type ContactContent = {
  hero: { heading: string; photo: Photo }
  /** Short paragraphs, from blank lines in the intro; none when it was left empty */
  intro: string[]
  /** An optional extra remark, set apart from the intro; empty when there is none */
  note: string[]
  /**
   * Site settings' facts and the church's services, ready to show. Each part is left out when it
   * isn't filled in.
   */
  facts: {
    addressLines: string[]
    directionsUrl: string | null
    phone: string
    telHref: string | null
    email: string
    /**
     * The services the About page lists, with their titles, days and times from the church's
     * Google Calendar, as the home page's Service Times lists them; none when the website has
     * never read the calendar
     */
    services: ServiceTime[]
  }
}
