/**
 * What the About page says until an editor publishes the About page global: its fields' default
 * values in the admin, and what visitors see before the first publish. No Payload here, so the
 * frontend and the tests can use it. Photos aren't here: until an editor chooses one, the page
 * uses the built-in photos (./images).
 */
import type { SiteLinkValue } from '@/components/ButtonLink/toLink'
import { serviceKey } from '@/events/weekly'

import { BELIEFS_ARTICLES } from './beliefs'

export const ABOUT_DEFAULTS = {
  hero: { heading: 'About Our Church' },
  // The first sentence is the church's own, from colomabible.org/about
  why: {
    text:
      'We exist to glorify God by worshipping his Son, Jesus Christ. To that end, we are a ' +
      'congregation of men and women who have believed in Jesus Christ and proclaim him to the world.',
  },
  who: {
    text:
      'We are a multigenerational community of believers from all walks of life who love to live ' +
      'in community.',
  },
  // Each picks its weekly service on the church's Google Calendar: the event's title there, its day
  // (0 for Sunday) and its time, as ./serviceRows looks it up. Each also picks Site settings'
  // default service of the same name by its id (DEFAULT_SERVICE_TIMES in
  // src/SiteSettings/format.ts), which the site read before the calendar; names as on
  // colomabible.org/service-times.
  services: [
    {
      calendarService: serviceKey({ title: 'Sunday School', weekday: 0, time: '09:45' }),
      name: 'Sunday School',
      service: 'sunday-school',
      lines: [{ text: 'Join us for thought-provoking conversation on the week’s Scripture.' }],
    },
    {
      calendarService: serviceKey({ title: 'Morning Worship', weekday: 0, time: '11:00' }),
      name: 'Sunday Morning Worship',
      service: 'sunday-morning-worship',
      lines: [
        { text: 'We sing together in praise of our Lord.' },
        { text: 'We pray together, depending on him.' },
        { text: 'We read God’s Word and hear it preached and taught.' },
      ],
    },
    {
      calendarService: serviceKey({ title: 'Evening Worship', weekday: 0, time: '18:00' }),
      name: 'Sunday Evening Worship',
      service: 'sunday-evening-worship',
      lines: [{ text: 'Join us for songs, fellowship and prayer.' }],
    },
    {
      calendarService: serviceKey({
        title: 'Bible Study and Prayer Meeting',
        weekday: 3,
        time: '18:30',
      }),
      name: 'Wednesday Evening Bible Study and Prayer Meeting',
      service: 'wednesday-evening',
      lines: [{ text: 'Join us for Bible study and prayer.' }],
    },
  ],
  beliefs: {
    summary:
      'We believe the Bible is God’s inspired and trustworthy Word. We believe in one God, who is ' +
      'Father, Son and Holy Spirit, and that Jesus Christ, fully God and fully man, died for our ' +
      'sins, rose again, and will return. We believe the church is God’s people, who gather in ' +
      'local congregations to worship, learn and serve.',
    articles: BELIEFS_ARTICLES,
  },
  constitution: {
    label: 'Read Our Constitution',
    // The only place the constitution lives today (colomabible.org/constitution): a Google Doc
    url: 'https://docs.google.com/document/d/1jOdjLPckWhMZzAWKne4Kbw1KmsdU2PlCva28Kt-x8ag/preview',
  },
  cta: {
    heading: 'Looking for a church community?',
    button: { label: 'Get In Touch', url: '/contact' } as SiteLinkValue,
  },
}

/** What search results show for the About page when an editor hasn't written a description */
export const ABOUT_DESCRIPTION =
  'About Coloma Bible Church: why we exist, who we are, when we meet, and what we believe.'
