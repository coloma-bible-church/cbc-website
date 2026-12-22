// @vitest-environment node
import { createElement, type ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import MonthPage, {
  generateMetadata as monthMetadata,
} from '@/app/(frontend)/events/[year]/[month]/page'
import YearPage, { generateMetadata as yearMetadata } from '@/app/(frontend)/events/[year]/page'
import EventsPage from '@/app/(frontend)/events/page'
import { BrowseByMonth, UpcomingEvents } from '@/components/Events/EventList'
import { type ArrangedEvents, arrangeEvents } from '@/events/arrange'
import type { GoogleEvent } from '@/google/events'
import { normalizeItems } from '@/google/events'
import { fromLocal } from '@/sermons/services'
import { breadcrumbTrail, innerPageColumn } from '../helpers/innerPage'

// The calendar as the pages get it, set per test: no Google, no cache
const calendar = vi.hoisted(() => ({
  getEventYears: vi.fn(),
  getMonthEvents: vi.fn(),
  getUpcomingEvents: vi.fn(),
}))
vi.mock('@/google/monthEvents', () => ({
  getEventYears: calendar.getEventYears,
  getMonthEvents: calendar.getMonthEvents,
}))
vi.mock('@/google/upcomingEvents', () => ({ getUpcomingEvents: calendar.getUpcomingEvents }))
vi.mock('@/utilities/getGlobals', () => ({
  getCachedGlobal: () => async () => ({
    address: { street: '211 Wilson St', city: 'Coloma', state: 'MI', zip: '49038' },
  }),
}))

/** A page's HTML, once its async components have finished, without React's text markers */
async function html(page: ReactNode | Promise<ReactNode>): Promise<string> {
  const { prelude } = await prerender(await page)
  return (await new Response(prelude).text()).replace(/<!-- -->/g, '')
}

// The links in some HTML, as [href, text]
const links = (markup: string) =>
  [...markup.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, text]) => [
    href,
    text.replace(/<[^>]+>/g, ''),
  ])

/** What a page threw: Next.js' code for "not found" */
async function thrown(page: Promise<unknown>) {
  const error = await page.then(
    () => {
      throw new Error('The page rendered')
    },
    (error: Error & { digest?: string }) => error,
  )
  return error.digest
}
const NOT_FOUND = 'NEXT_HTTP_ERROR_FALLBACK;404'

const weekly = (series: string, title: string, day: string, time: string): GoogleEvent => {
  const start = fromLocal(day, time)
  return {
    id: `${series}_${day}`,
    summary: title,
    recurringEventId: series,
    originalStartTime: { dateTime: start.toISOString() },
    start: { dateTime: start.toISOString() },
    end: { dateTime: new Date(start.getTime() + 3600_000).toISOString() },
  }
}

const WEDNESDAY = 'Wednesday Evening Bible Study and Prayer Meeting'
const DECEMBER = ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-30']

// December 2026: the Wednesday service, not meeting on the 23rd, and a carol sing
function december(): ArrangedEvents {
  const items: GoogleEvent[] = [
    ...DECEMBER.map((day) => weekly('wed', WEDNESDAY, day, '18:30')),
    {
      id: 'wed_2026-12-23',
      status: 'cancelled',
      recurringEventId: 'wed',
      originalStartTime: { dateTime: fromLocal('2026-12-23', '18:30').toISOString() },
    },
    {
      id: 'carols',
      summary: 'Carol sing',
      location: 'Sanctuary',
      start: { dateTime: fromLocal('2026-12-20', '18:00').toISOString() },
      end: { dateTime: fromLocal('2026-12-20', '19:30').toISOString() },
    },
  ]
  return arrangeEvents(normalizeItems(items), {
    from: fromLocal('2026-12-01', '00:00').toISOString(),
    to: fromLocal('2027-01-01', '00:00').toISOString(),
  })
}

const monthArgs = (year: string, month: string) => ({ params: Promise.resolve({ year, month }) })
const yearArgs = (year: string) => ({ params: Promise.resolve({ year }) })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T15:00:00Z'))
  calendar.getEventYears.mockResolvedValue({ first: 2026, last: 2027 })
  calendar.getMonthEvents.mockImplementation(async (key: string) =>
    key === '2026-12' ? december() : { weekly: [], events: [], changes: [] },
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('a month’s page', () => {
  it('shows the month: its neighbors, its calendar, the weekly services and its events by day', async () => {
    const markup = await html(MonthPage(monthArgs('2026', '12')))

    expect(markup).toMatch(/<h1[^>]*>December 2026<\/h1>/)
    expect(links(markup)).toEqual(
      expect.arrayContaining([
        ['/events', 'Events'],
        ['/events/2026', '2026'],
        // The months either side, both within the calendar's years (2026 and 2027)
        ['/events/2026/11', 'November 2026'],
        ['/events/2027/01', 'January 2027'],
      ]),
    )
    // The calendar links each day with events to its place in the list
    expect(markup).toContain('<table')
    expect(markup).toMatch(/aria-label="December 20: 1 event"[^>]*href="#day-2026-12-20"/)
    expect(markup).toMatch(/aria-label="December 23: 1 canceled"[^>]*href="#day-2026-12-23"/)
    expect(markup).toContain('id="day-2026-12-20"')
    expect(markup).toContain('id="day-2026-12-23"')
    // Today is marked
    expect(markup).toMatch(/<span aria-current="date"[^>]*>14<\/span>/)

    // The Wednesday service, once, and the week it isn't meeting; times as the rest of the site
    // writes them, a no-break space keeping "pm" with its time
    expect(markup).toContain(`Every Wednesday:</span> ${WEDNESDAY} 6:30\u00a0pm`)
    expect(markup).toContain(
      'Not meeting <time dateTime="2026-12-23">Wednesday, December\u00a023</time>',
    )
    // In the list, canceled in words, not only struck out
    expect(markup).toMatch(
      new RegExp(
        `<h4[^>]*><span[^>]*>Canceled</span><span class="sr-only">: </span><s[^>]*>${WEDNESDAY}</s></h4>`,
      ),
    )
    expect(markup).toContain('Carol sing')
    expect(markup).toMatch(/6:00\s–\s7:30\u00a0pm/)
    expect(markup.match(new RegExp(WEDNESDAY, 'g'))).toHaveLength(2)
  })

  it('leads back to Events and the month’s year, in the inner pages’ narrow column', async () => {
    const markup = await html(MonthPage(monthArgs('2027', '01')))
    expect(breadcrumbTrail(markup)).toEqual([
      ['/events', 'Events'],
      ['/events/2027', '2027'],
    ])
    expect(innerPageColumn(markup)).toBe('narrow')
  })

  it('offers no month before the first year, nor after next year', async () => {
    const first = links(await html(MonthPage(monthArgs('2026', '01')))).map(([href]) => href)
    expect(first).toContain('/events/2026/02')
    expect(first).not.toContain('/events/2025/12')
    const last = links(await html(MonthPage(monthArgs('2027', '12')))).map(([href]) => href)
    expect(last).toContain('/events/2027/11')
    expect(last).not.toContain('/events/2028/01')
  })

  it('is not found for a month or year that isn’t one, or is out of range', async () => {
    for (const [year, month] of [
      ['2027', '1'],
      ['2027', '13'],
      ['2027', '00'],
      ['2025', '12'],
      ['2028', '01'],
      ['abcd', '01'],
      ['20271', '01'],
    ]) {
      expect(await thrown(MonthPage(monthArgs(year, month)))).toBe(NOT_FOUND)
    }
    expect(calendar.getMonthEvents).not.toHaveBeenCalled()
  })

  it('says so, kindly, when the calendar can’t be read', async () => {
    calendar.getMonthEvents.mockResolvedValue(null)
    const markup = await html(MonthPage(monthArgs('2026', '12')))
    expect(markup).toContain('role="status"')
    expect(markup).toContain('We can’t show the calendar right now')
    expect(markup).not.toContain('<table')
  })

  it('has its own title and address', async () => {
    expect(await monthMetadata(monthArgs('2027', '01'))).toMatchObject({
      title: 'Events, January 2027 | Coloma Bible Church',
      alternates: { canonical: '/events/2027/01' },
    })
    expect(await monthMetadata(monthArgs('2027', '1'))).toEqual({})
  })
})

describe('a year’s page', () => {
  it('shows the weekly services as the other events pages do, then its twelve months', async () => {
    vi.stubEnv('GOOGLE_CALENDAR_ID', 'abc123@group.calendar.google.com')
    const markup = await html(YearPage(yearArgs('2026')))
    vi.unstubAllEnvs()
    expect(markup).toMatch(/<h1[^>]*>2026<\/h1>/)
    expect(markup).toContain('The church calendar for 2026. All times are Eastern.')
    // The weekly services, worded as on the month's page and /events, and the week not meeting
    expect(markup).toContain('id="every-week"')
    expect(markup).toContain(`Every Wednesday:</span> ${WEDNESDAY} 6:30\u00a0pm`)
    expect(markup).toContain(
      'Not meeting <time dateTime="2026-12-23">Wednesday, December\u00a023</time>',
    )
    expect(markup).toContain('Subscribe to the calendar')

    const months = links(markup).filter(([href]) => /^\/events\/2026\/\d\d$/.test(href))
    expect(months).toHaveLength(12)
    expect(months[0]).toEqual(['/events/2026/01', 'January'])
    expect(months[11]).toEqual(['/events/2026/12', 'December'])
    // Each month's events besides the weekly services. December: the carol sing; the canceled
    // Wednesday isn't an event.
    expect(markup).toMatch(/December<\/a><\/h2><p[^>]*>1 other event<\/p>/)
    expect(markup).toMatch(/January<\/a><\/h2><p[^>]*>No other events<\/p>/)
    expect(calendar.getMonthEvents).toHaveBeenCalledTimes(12)
  })

  it('counts plain events in a year without weekly services', async () => {
    calendar.getMonthEvents.mockImplementation(async (key: string) =>
      key === '2026-12'
        ? { ...december(), weekly: [], changes: [] }
        : { weekly: [], events: [], changes: [] },
    )
    const markup = await html(YearPage(yearArgs('2026')))
    expect(markup).not.toContain('id="every-week"')
    expect(markup).toMatch(/January<\/a><\/h2><p[^>]*>No events<\/p>/)
  })

  it('leads back to Events, in the inner pages’ narrow column', async () => {
    const markup = await html(YearPage(yearArgs('2027')))
    expect(breadcrumbTrail(markup)).toEqual([['/events', 'Events']])
    expect(innerPageColumn(markup)).toBe('narrow')
  })

  it('links to the years either side, within the calendar’s years', async () => {
    const first = links(await html(YearPage(yearArgs('2026')))).map(([href]) => href)
    expect(first).toContain('/events/2027')
    expect(first).not.toContain('/events/2025')
    const last = links(await html(YearPage(yearArgs('2027')))).map(([href]) => href)
    expect(last).toContain('/events/2026')
    expect(last).not.toContain('/events/2028')
  })

  it('is not found outside them', async () => {
    for (const year of ['2025', '2028', '27', 'next']) {
      expect(await thrown(YearPage(yearArgs(year)))).toBe(NOT_FOUND)
    }
    expect(await yearMetadata(yearArgs('2027'))).toMatchObject({
      title: 'Events, 2027 | Coloma Bible Church',
      alternates: { canonical: '/events/2027' },
    })
  })
})

describe('the coming events on /events', () => {
  it('are on an inner page with no trail above its heading, in the same narrow column', async () => {
    calendar.getUpcomingEvents.mockResolvedValue(december())
    const markup = await html(EventsPage())
    expect(markup).toMatch(/<h1[^>]*>Events<\/h1>/)
    expect(markup).not.toContain('Breadcrumb')
    expect(innerPageColumn(markup)).toBe('narrow')
  })

  it('calls out a canceled date in the next few weeks, then the weekly services and the rest by month', async () => {
    calendar.getUpcomingEvents.mockResolvedValue(december())
    const markup = await html(createElement(UpcomingEvents))

    const notice = markup.indexOf('id="canceled-soon"')
    const weekly = markup.indexOf('id="every-week"')
    const list = markup.indexOf('id="events-2026-12"')
    expect(notice).toBeGreaterThan(-1)
    expect(notice).toBeLessThan(weekly)
    expect(weekly).toBeLessThan(list)
    expect(markup).toContain(
      `<time class="font-semibold" dateTime="2026-12-23">Wednesday, December 23</time>: ${WEDNESDAY}`,
    )
    // The weekly services say the week they aren't meeting, as a month's and a year's page do
    const notMeeting = markup.indexOf(
      'Not meeting <time dateTime="2026-12-23">Wednesday, December\u00a023</time>',
    )
    expect(notMeeting).toBeGreaterThan(weekly)
    expect(notMeeting).toBeLessThan(list)
    // Each month's heading goes to its page
    expect(links(markup)).toContainEqual(['/events/2026/12', 'December 2026'])
  })

  it('says the weeks not meeting under the weekly services after the notice’s three weeks too', async () => {
    vi.setSystemTime(new Date('2026-11-01T15:00:00Z'))
    calendar.getUpcomingEvents.mockResolvedValue(december())
    const markup = await html(createElement(UpcomingEvents))
    expect(markup).not.toContain('canceled-soon')
    expect(markup).toContain(
      'Not meeting <time dateTime="2026-12-23">Wednesday, December\u00a023</time>',
    )
  })

  it('leaves the notice out when nothing is canceled soon', async () => {
    vi.setSystemTime(new Date('2026-11-01T15:00:00Z'))
    calendar.getUpcomingEvents.mockResolvedValue(december())
    expect(await html(createElement(UpcomingEvents))).not.toContain('canceled-soon')
  })

  it('links to this month and this year’s and next year’s pages', async () => {
    expect(links(await html(createElement(BrowseByMonth)))).toEqual([
      ['/events/2026/12', 'December 2026'],
      ['/events/2026', 'All of 2026'],
      ['/events/2027', 'All of 2027'],
    ])
  })

  // On a phone, "All of 2027" and "Subscribe in Apple Calendar or Outlook" each dropped to a line
  // of their own. Now both rows are one LinkRow: the label, then the links as one list, which
  // moves under the label whole and wraps a link at a time.
  it('puts its links in one list after the label, as Subscribe to the calendar does', async () => {
    vi.stubEnv('GOOGLE_CALENDAR_ID', 'abc123@group.calendar.google.com')
    const { SubscribeLinks } = await import('@/components/Events/SubscribeLinks')
    const follow = await html(createElement(SubscribeLinks))
    vi.unstubAllEnvs()
    const browse = await html(createElement(BrowseByMonth))

    const row = (markup: string, tag: string, label: string, count: number) => {
      const match = markup.match(
        new RegExp(
          `^<${tag} [^>]*class="([^"]*)"[^>]*><span class="font-semibold">${label}</span>` +
            `<ul class="([^"]*)">((?:<li><a [^>]*>[^<]*</a></li>)+)</ul></${tag}>$`,
        ),
      )
      expect(match, markup).toBeTruthy()
      expect(match![3].match(/<li>/g)).toHaveLength(count)
      return [match![1], match![2]]
    }
    const browseClasses = row(browse, 'nav', 'Browse by month:', 3)
    expect(browseClasses).toEqual(row(follow, 'div', 'Subscribe to the calendar:', 2))
    expect(browseClasses[0].split(' ')).toEqual(expect.arrayContaining(['flex', 'flex-wrap']))
    expect(browseClasses[1].split(' ')).toEqual(expect.arrayContaining(['flex', 'flex-wrap']))
    expect(browse).toContain('aria-label="Browse the calendar by month"')
  })
})

describe('the weeks not meeting', () => {
  it('keep a date’s month with its day, and its year when it’s another year’s', async () => {
    const { WeeklyServices } = await import('@/components/Events/WeeklyServices')
    const { weekly, changes: notMeeting } = december()
    const due = '2027-01-06T23:30:00.000Z'
    const nextYear = {
      ...notMeeting[0],
      id: 'wed_2027-01-06',
      start: due,
      occurrence: { seriesId: 'wed', originalStart: due },
    }
    const markup = await html(
      createElement(WeeklyServices, {
        changes: [...notMeeting, nextYear],
        now: new Date('2026-12-14T15:00:00Z'),
        services: weekly,
      }),
    )
    // A narrow screen may wrap after the weekday, never between the month and the day
    expect(markup).toContain('<time dateTime="2026-12-23">Wednesday, December\u00a023</time>')
    expect(markup).toContain('<time dateTime="2027-01-06">Wednesday, January\u00a06, 2027</time>')
  })
})
