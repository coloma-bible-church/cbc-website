// The church's services read alike, word for word and in the same order, wherever the site lists
// them: the home page's Service Times, the About page's Services and the Contact page's "Join us".
// All three are the About page's rows, with their titles, days and times from the church's Google
// Calendar, so a change in either shows on all three at once.
import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { getChurchServices } from '@/AboutPage/churchServices'
import { toAboutContent, withAboutDefaults } from '@/AboutPage/data'
import { ABOUT_DEFAULTS } from '@/AboutPage/defaults'
import { PhotoRows } from '@/components/PhotoRows'
import { ContactDetails } from '@/ContactPage/components/ContactDetails'
import { toContactFacts } from '@/ContactPage/data'
import type { WeeklyService } from '@/events/arrange'
import { serviceKey, serviceLine } from '@/events/weekly'
import type { WeeklyServices } from '@/google/weeklyServices'
import { ServiceTimes } from '@/HomePage/components/ServiceTimes'
import { toHomeContent } from '@/HomePage/data'
import { HOME_DEFAULTS } from '@/HomePage/defaults'
import type { AboutPage } from '@/payload-types'
import { seenText } from '../helpers/seenText'

// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// What the published About page and the calendar give the pages, as each test sets them
const read = vi.hoisted(() => ({
  about: {} as Partial<AboutPage>,
  weekly: { services: [], source: 'none' } as WeeklyServices,
}))
vi.mock('@/AboutPage/data', async (original) => ({
  ...(await original<typeof import('@/AboutPage/data')>()),
  getAboutPage: async () => read.about,
}))
vi.mock('@/google/weeklyServices', () => ({ getWeeklyServices: async () => read.weekly }))

afterEach(() => {
  cleanup()
  read.about = {}
  read.weekly = { services: [], source: 'none' }
})

const service = (title: string, weekday: number, time: string | null) =>
  ({ title, weekday, time }) as WeeklyService

const picture = { src: '/test.jpg', width: 1200, height: 600 }
const photo = { image: picture, alt: '' }

// Between a service's title and its day and time, as the lists draw it (screen readers skip it)
const DOT = '\u00a0·\u00a0'

/** Each page's lines for the services, as visitors read them */
async function linesOnEachPage() {
  // What getHomeContent, getAboutContent and getContactContent read, made into each page's content
  const services = await getChurchServices()
  const home = toHomeContent({
    home: HOME_DEFAULTS,
    services,
    bulletin: null,
    sermon: null,
    hymns: null,
    photos: { hero: photo, whatToExpect: photo, community: [] },
  })
  const about = toAboutContent({
    about: withAboutDefaults(read.about),
    weekly: read.weekly.source === 'none' ? null : read.weekly.services,
    photos: { hero: photo, services: [photo] },
  })
  const facts = toContactFacts(null, services)

  const homePage = render(createElement(ServiceTimes, { times: home.serviceTimes })).container
  const aboutPage = render(
    createElement(PhotoRows, { heading: 'Services', id: 'services', rows: about.services }),
  ).container
  const contactPage = render(
    createElement(ContactDetails, { intro: [], note: [], facts }),
  ).container
  const items = (part: HTMLElement) => [...part.querySelectorAll('li')].map(seenText)
  // Each row's title as its heading, then its day and time on the line under it
  const headings = [...aboutPage.querySelectorAll('h3')]
  expect(headings.map((heading) => heading.textContent)).toEqual(
    about.services.map(({ name }) => name),
  )
  return {
    home: items(homePage),
    about: about.services.map(({ name, when }, index) => {
      if (!when) return name
      expect(headings[index].nextElementSibling?.textContent).toBe(when)
      return `${name}${DOT}${when}`
    }),
    contact: items(contactPage.querySelector('dl')!),
  }
}

describe('the church’s services on the home, About and Contact pages', () => {
  it('read the same, in the About page’s order, as the calendar has them', async () => {
    read.weekly = {
      services: [
        service('Bible Study and Prayer Meeting', 3, '18:30'),
        service('Sunday School', 0, '09:45'),
        // Renamed in Google Calendar, at the same day and time
        service('Lord’s Day Worship', 0, '11:00'),
        service('Evening Worship', 0, '18:00'),
        // On the calendar, but no row on the About page
        service('Youth Group', 5, '19:00'),
      ],
      source: 'calendar',
    }
    const lines = await linesOnEachPage()
    expect(lines.home).toEqual([
      serviceLine(service('Sunday School', 0, '09:45')),
      serviceLine(service('Lord’s Day Worship', 0, '11:00')),
      serviceLine(service('Evening Worship', 0, '18:00')),
      serviceLine(service('Bible Study and Prayer Meeting', 3, '18:30')),
    ])
    expect(lines.home.map((line) => line?.replace(/\u00a0/g, ' '))).toEqual([
      'Sunday School · Sun 9:45 am',
      'Lord’s Day Worship · Sun 11:00 am',
      'Evening Worship · Sun 6:00 pm',
      'Bible Study and Prayer Meeting · Wed 6:30 pm',
    ])
    expect(lines.about).toEqual(lines.home)
    expect(lines.contact).toEqual(lines.home)
  })

  it('are the same published rows on all three, each once, with curly quotes', async () => {
    const prayer = service("Women's Prayer", 2, '10:00')
    read.about = {
      updatedAt: '2026-12-19T12:00:00.000Z',
      services: [
        { calendarService: serviceKey(prayer), lines: [{ text: 'Pray.' }] },
        ABOUT_DEFAULTS.services[1],
        // No longer on the calendar, and a second row for Morning Worship: left out everywhere
        { calendarService: serviceKey(service('Choir', 4, '19:00')), lines: [{ text: 'Sing.' }] },
        ABOUT_DEFAULTS.services[1],
      ],
    }
    read.weekly = {
      services: [service('Morning Worship', 0, '11:00'), prayer],
      source: 'saved',
      savedAt: '2026-12-18T20:05:00.000Z',
    }
    const lines = await linesOnEachPage()
    expect(lines.home.map((line) => line?.replace(/\u00a0/g, ' '))).toEqual([
      'Women’s Prayer · Tue 10:00 am',
      'Morning Worship · Sun 11:00 am',
    ])
    expect(lines.about).toEqual(lines.home)
    expect(lines.contact).toEqual(lines.home)
  })

  it('show no times anywhere while the website has never read the calendar', async () => {
    const lines = await linesOnEachPage()
    expect(lines.home).toEqual([])
    expect(lines.contact).toEqual([])
    // The About page still has its rows, with the titles they stored
    expect(lines.about).toEqual([
      'Sunday School',
      'Morning Worship',
      'Evening Worship',
      'Bible Study and Prayer Meeting',
    ])
  })
})
