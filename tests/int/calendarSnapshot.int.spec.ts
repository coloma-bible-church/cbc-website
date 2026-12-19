// @vitest-environment node
import { createElement, type ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import MonthPage from '@/app/(frontend)/events/[year]/[month]/page'
import YearPage from '@/app/(frontend)/events/[year]/page'
import { UpcomingEvents } from '@/components/Events/EventList'
import { arrangeEvents, withinSpan, withoutEnded } from '@/events/arrange'
import { addMonths, monthKey, monthSpan } from '@/events/month'
import { fetchMonthEvents, fetchUpcomingEvents } from '@/google/calendar'
import { forgetCalendarReads } from '@/google/calendarCache'
import { getCalendarSnapshot, refreshCalendarSnapshot } from '@/google/calendarSnapshot'
import type { GoogleEvent } from '@/google/events'
import { getEventYears, getMonthEvents } from '@/google/monthEvents'
import { getUpcomingEvents } from '@/google/upcomingEvents'
import { addDays, fromLocal } from '@/sermons/services'

// Next.js' data cache, as it fills: what a cached function first gave for its arguments, handed
// back however old (the calendar's reads check how old themselves); emptied before each test
const dataCache = vi.hoisted(() => new Map<string, Promise<unknown>>())
vi.mock('next/cache', () => ({
  unstable_cache:
    (fn: (...args: unknown[]) => Promise<unknown>, keyParts: string[]) =>
    (...args: unknown[]) => {
      const key = JSON.stringify([keyParts, args])
      if (!dataCache.has(key)) dataCache.set(key, fn(...args))
      return dataCache.get(key)
    },
}))

// Where the calendar's failures and warnings are logged, instead of starting Payload
const logError = vi.fn()
const logWarn = vi.fn()
vi.mock('payload', async (original) => ({
  ...(await original<typeof import('payload')>()),
  getPayload: async () => ({ logger: { error: logError, warn: logWarn } }),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/utilities/getGlobals', () => ({
  getCachedGlobal: () => async () => ({
    address: { street: '211 Wilson St', city: 'Coloma', state: 'MI', zip: '49038' },
  }),
}))

// Made up, and easy to spot anywhere they mustn't be
const CALENDAR_ID = 'calendar-id-test@group.calendar.google.com'
const KEY = 'AIzaTestOnly-calendar-key-0000'

const HOUR = 3600_000
const DAY = 24 * HOUR
// Monday, December 14, 2026, 10 AM in Coloma
const NOW = new Date('2026-12-14T15:00:00Z')

// The church's calendar as Google holds it, each date of a repeating event on its own (the site
// asks for singleEvents), changed by a test as an editor would
let calendar: GoogleEvent[] = []
let failing = false
// How many events Google gives on a page: no more than asked for, and sometimes fewer
let pageSize = 2500

const at = (time?: { date?: string; dateTime?: string }) =>
  time?.dateTime
    ? Date.parse(time.dateTime)
    : time?.date
      ? fromLocal(time.date, '00:00').getTime()
      : undefined
const startOf = (item: GoogleEvent) => at(item.start) ?? at(item.originalStartTime)!
// A deleted date has no end of its own: it would have lasted as long as its series' dates (an hour,
// or a day)
const endOf = (item: GoogleEvent) =>
  at(item.end) ?? startOf(item) + (item.originalStartTime?.date ? DAY : HOUR)

// Google's events.list, as the site asks it: the events that end after timeMin and start before
// timeMax, soonest first, deleted ones too when asked, a page at a time
const google = vi.fn<typeof fetch>(async (input) => {
  if (failing) {
    return Response.json(
      { error: { code: 503, message: 'Backend Error', status: 'UNAVAILABLE' } },
      { status: 503 },
    )
  }
  const query = new URL(String(input)).searchParams
  const [from, to] = [query.get('timeMin'), query.get('timeMax')]
  const matching = calendar
    .filter((item) => item.status !== 'cancelled' || query.get('showDeleted') === 'true')
    .filter((item) => !from || endOf(item) > Date.parse(from))
    .filter((item) => !to || startOf(item) < Date.parse(to))
    .sort((a, b) => startOf(a) - startOf(b))
  const offset = Number(query.get('pageToken') ?? 0)
  const next = offset + Math.min(pageSize, Number(query.get('maxResults')))
  return Response.json({
    summary: 'Church events',
    items: matching.slice(offset, next),
    ...(next < matching.length ? { nextPageToken: String(next) } : {}),
  })
})
// What Google was asked for: each request's span, and whether it went on from an earlier page
const asked = () =>
  google.mock.calls.map(([input]) => {
    const query = new URL(String(input)).searchParams
    return [query.get('timeMin'), query.get('timeMax'), query.get('pageToken')]
  })

/** A weekly series' dates, `weeks` of them from `first`, an hour long */
function weekly(series: string, title: string, first: string, weeks: number, time: string) {
  return Array.from({ length: weeks }, (_, week): GoogleEvent => {
    const day = addDays(first, week * 7)
    const start = fromLocal(day, time)
    return {
      id: `${series}_${day}`,
      summary: title,
      recurringEventId: series,
      originalStartTime: { dateTime: start.toISOString() },
      start: { dateTime: start.toISOString() },
      end: { dateTime: new Date(start.getTime() + HOUR).toISOString() },
    }
  })
}

const oneOff = (id: string, title: string, day: string, time: string): GoogleEvent => {
  const start = fromLocal(day, time)
  return {
    id,
    summary: title,
    start: { dateTime: start.toISOString() },
    end: { dateTime: new Date(start.getTime() + 1.5 * HOUR).toISOString() },
  }
}

/** An editor deletes one date of a series: Google keeps it, as deleted, with only when it was due */
function deleteDate(id: string) {
  calendar = calendar.map((item) =>
    item.id === id
      ? {
          id,
          status: 'cancelled',
          recurringEventId: item.recurringEventId,
          originalStartTime: item.originalStartTime,
        }
      : item,
  )
}

const WEDNESDAY = 'Wednesday Evening Bible Study and Prayer Meeting'

// Every Wednesday from New Year's Day, 2025 through 2027, and a carol sing on December 20, 2026
const churchCalendar = () => [
  ...weekly('wed', WEDNESDAY, '2025-01-01', 157, '18:30'),
  oneOff('carols', 'Carol sing', '2026-12-20', '18:00'),
]

/** A page's HTML, once its async components have finished, without React's text markers */
async function html(page: ReactNode | Promise<ReactNode>): Promise<string> {
  const { prelude } = await prerender(await page)
  return (await new Response(prelude).text()).replace(/<!-- -->/g, '')
}

// The three pages that show December 2026: /events, December's page and 2026's page
const pages = async () => ({
  '/events': await html(createElement(UpcomingEvents)),
  '/events/2026/12': await html(
    MonthPage({ params: Promise.resolve({ year: '2026', month: '12' }) }),
  ),
  '/events/2026': await html(YearPage({ params: Promise.resolve({ year: '2026' }) })),
})
type Pages = Awaited<ReturnType<typeof pages>>
const showing = (all: Pages, text: string) =>
  Object.entries(all)
    .filter(([, markup]) => markup.includes(text))
    .map(([path]) => path)
const ALL = ['/events', '/events/2026/12', '/events/2026']

const EVERY_WEDNESDAY = `Every Wednesday:</span> ${WEDNESDAY} 6:30\u00a0pm`
const NOT_MEETING_23RD =
  'Not meeting <time dateTime="2026-12-23">Wednesday, December\u00a023</time>'
const UNAVAILABLE = 'We can’t show the calendar right now'

const titles = (arranged: { events: { title: string }[] } | null) =>
  arranged?.events.map(({ title }) => title)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.stubGlobal('fetch', google)
  // As the staging site reads it: with the API key, without signing in
  vi.stubEnv('GOOGLE_CALENDAR_ID', CALENDAR_ID)
  vi.stubEnv('GOOGLE_CALENDAR_API_KEY', KEY)
  forgetCalendarReads()
  dataCache.clear()
  calendar = churchCalendar()
  failing = false
  pageSize = 2500
})

afterEach(() => {
  google.mockClear()
  logError.mockReset()
  logWarn.mockReset()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('the events pages', () => {
  it('show a cancellation together, after the one refresh that reads it, and none before', async () => {
    await expect(refreshCalendarSnapshot()).resolves.toEqual({ ok: true })
    let shown = await pages()
    expect(showing(shown, EVERY_WEDNESDAY)).toEqual(ALL)
    expect(showing(shown, NOT_MEETING_23RD)).toEqual([])

    // An editor deletes December 23rd. Minutes later, before the refresh reads it, no page shows
    // it, and none asks Google for its own piece
    deleteDate('wed_2026-12-23')
    vi.setSystemTime(NOW.getTime() + 4 * 60_000)
    google.mockClear()
    shown = await pages()
    expect(showing(shown, NOT_MEETING_23RD)).toEqual([])
    expect(google).not.toHaveBeenCalled()

    // The refresh reads it, and every page shows it at once
    vi.setSystemTime(NOW.getTime() + 5 * 60_000)
    await refreshCalendarSnapshot()
    shown = await pages()
    expect(showing(shown, NOT_MEETING_23RD)).toEqual(ALL)
    expect(showing(shown, EVERY_WEDNESDAY)).toEqual(ALL)
  })

  it('all change together when the jobs have stopped: the first page to need it reads it all', async () => {
    await refreshCalendarSnapshot()
    deleteDate('wed_2026-12-23')
    // Over 15 minutes later, no refresh has run
    vi.setSystemTime(NOW.getTime() + 16 * 60_000)
    google.mockClear()
    const shown = await pages()
    expect(showing(shown, NOT_MEETING_23RD)).toEqual(ALL)
    // One read of the whole snapshot (its events and the first year), for all three pages
    expect(asked()).toEqual([
      ['2024-12-25T05:00:00.000Z', '2028-01-08T05:00:00.000Z', null],
      [null, null, null],
    ])
  })

  it('keep the snapshot read before while Google fails, all three alike', async () => {
    await refreshCalendarSnapshot()
    deleteDate('wed_2026-12-23')
    failing = true
    vi.setSystemTime(NOW.getTime() + 20 * 60_000)
    await expect(refreshCalendarSnapshot()).resolves.toMatchObject({ ok: false })
    const shown = await pages()
    expect(showing(shown, EVERY_WEDNESDAY)).toEqual(ALL)
    expect(showing(shown, NOT_MEETING_23RD)).toEqual([])
    expect(showing(shown, UNAVAILABLE)).toEqual([])
  })

  it('all say they can’t show the calendar when Google fails with nothing read before', async () => {
    failing = true
    const shown = await pages()
    expect(showing(shown, UNAVAILABLE)).toEqual(ALL)
    expect(showing(shown, EVERY_WEDNESDAY)).toEqual([])
    // Logged once, for the one read all three pages waited on
    expect(logError).toHaveBeenCalledTimes(1)
    expect(String(logError.mock.calls[0][0])).not.toContain(KEY)
  })
})

describe('the calendar snapshot', () => {
  it('is one read, from the first day of last year through the last day of next year', async () => {
    await refreshCalendarSnapshot()
    // A week more either side, so a month at either end is arranged as any other; and the
    // calendar's first year, from the very beginning
    expect(asked()).toEqual([
      ['2024-12-25T05:00:00.000Z', '2028-01-08T05:00:00.000Z', null],
      [null, null, null],
    ])
    google.mockClear()
    for (const key of ['2025-01', '2026-12', '2027-12']) {
      expect((await getMonthEvents(key))?.weekly, key).toEqual([
        expect.objectContaining({ title: WEDNESDAY, weekday: 3, time: '18:30' }),
      ])
    }
    await expect(getEventYears()).resolves.toEqual({ first: 2025, last: 2027 })
    expect(google).not.toHaveBeenCalled()
  })

  it('arranges every month, and the coming events, as reads of their own did', async () => {
    // Weekly services with deleted dates (one under way now), moved dates (one into the next
    // month), a private date and a summer break between two series of one title; a weekly all-day
    // event; an event over several days across a month's end; and one canceled in its title
    const moved = (id: string, day: string): GoogleEvent => {
      const start = fromLocal(day, '18:30')
      return {
        ...calendar.find((item) => item.id === id)!,
        start: { dateTime: start.toISOString() },
        end: { dateTime: new Date(start.getTime() + HOUR).toISOString() },
      }
    }
    calendar.push(...weekly('mon', 'Men’s prayer breakfast', '2026-09-07', 30, '09:30'))
    for (const id of ['wed_2026-07-01', 'wed_2026-12-23', 'mon_2026-12-14']) deleteDate(id)
    calendar = calendar.map((item) =>
      item.id === 'wed_2026-03-11'
        ? moved(item.id, '2026-03-12')
        : item.id === 'wed_2026-09-30'
          ? moved(item.id, '2026-10-01')
          : item.id === 'wed_2026-08-12'
            ? { ...item, visibility: 'private' }
            : item,
    )
    const pantry = Array.from({ length: 8 }, (_, week): GoogleEvent => {
      const day = addDays('2026-06-06', week * 7)
      return {
        id: `pantry_${day}`,
        summary: 'Food pantry',
        recurringEventId: 'pantry',
        originalStartTime: { date: day },
        start: { date: day },
        end: { date: addDays(day, 1) },
      }
    })
    calendar.push(
      ...weekly('ss1', 'Sunday School', '2026-01-04', 21, '09:45'),
      ...weekly('ss2', 'Sunday School', '2026-09-06', 70, '09:45'),
      ...pantry,
      {
        id: 'camp',
        summary: 'Family camp',
        start: { date: '2026-07-30' },
        end: { date: '2026-08-03' },
      },
      oneOff('potluck', 'Canceled: Potluck', '2026-11-15', '12:00'),
    )
    await refreshCalendarSnapshot()

    for (let key = '2025-01'; key <= '2027-12'; key = addMonths(key, 1)) {
      // As each month's page once read it: a week either side, arranged, then cut to the month
      const own = await fetchMonthEvents(key)
      const { from, to } = monthSpan(key)
      const month = { from: from.toISOString(), to: to.toISOString() }
      expect(await getMonthEvents(key), key).toEqual(withinSpan(arrangeEvents(own, own), month))
    }
    const coming = await fetchUpcomingEvents(NOW)
    expect(await getUpcomingEvents()).toEqual(
      withoutEnded(arrangeEvents(coming, coming), NOW.getTime()),
    )
    // This morning's breakfast, called off, still says so until its hour is over
    expect((await getUpcomingEvents())?.notMeeting[0]).toMatchObject({
      title: 'Men’s prayer breakfast',
      start: fromLocal('2026-12-14', '09:30').toISOString(),
    })
    // Not trivially: Sunday School's summer break leaves it out of July's weekly services and keeps
    // it in March's, which arranging all three years at once wouldn't
    const weeklyIn = async (key: string) =>
      (await getMonthEvents(key))?.weekly.map(({ title }) => title)
    expect(await weeklyIn('2026-03')).toContain('Sunday School')
    expect(await weeklyIn('2026-07')).not.toContain('Sunday School')
    const whole = (await getCalendarSnapshot())!
    expect(arrangeEvents(whole, whole).weekly.map(({ title }) => title)).not.toContain(
      'Sunday School',
    )
  })

  it('is replaced as a whole by each refresh', async () => {
    calendar.push(oneOff('picnic', 'Spring picnic', '2027-05-15', '12:00'))
    await refreshCalendarSnapshot()
    expect(titles(await getUpcomingEvents())).toEqual(['Carol sing'])
    expect(titles(await getMonthEvents('2027-05'))).toEqual(['Spring picnic'])

    // An editor renames the carol sing, deletes the picnic, and adds a day last year
    calendar = [
      ...churchCalendar().map((item) =>
        item.id === 'carols' ? { ...item, summary: 'Carols by candlelight' } : item,
      ),
      oneOff('anniversary', 'Church anniversary', '2025-06-01', '14:00'),
    ]
    vi.setSystemTime(NOW.getTime() + 5 * 60_000)
    await refreshCalendarSnapshot()
    expect(titles(await getUpcomingEvents())).toEqual(['Carols by candlelight'])
    expect(titles(await getMonthEvents('2026-12'))).toEqual(['Carols by candlelight'])
    expect(titles(await getMonthEvents('2027-05'))).toEqual([])
    expect(titles(await getMonthEvents('2025-06'))).toEqual(['Church anniversary'])
  })

  it('reads every page Google gives of a large calendar', async () => {
    // A dozen weekly services, each every week of the three years, every date with a description
    // and a place, and Google giving only 250 a page: about 1,900 events, on eight pages
    const description =
      'Join us in the fellowship hall for Bible study and prayer. Childcare is provided for ' +
      'children under five. Questions? Call the church office, or see https://example.org/study.'
    calendar = Array.from({ length: 12 }, (_, index) =>
      weekly(
        `series${index}`,
        `Service ${index + 1}`,
        addDays('2025-01-01', index % 7),
        157,
        `${String(7 + index).padStart(2, '0')}:00`,
      ),
    )
      .flat()
      .map((item) => ({ ...item, description, location: '211 Wilson St, Coloma, MI 49038' }))
    pageSize = 250
    await expect(refreshCalendarSnapshot()).resolves.toEqual({ ok: true })
    const pagesAsked = asked().filter(([from]) => from)
    expect(pagesAsked).toHaveLength(8)
    expect(pagesAsked.map(([, , token]) => token)).toEqual([
      null,
      '250',
      '500',
      '750',
      '1000',
      '1250',
      '1500',
      '1750',
    ])
    expect(logWarn).not.toHaveBeenCalled()
    // Every service, every week, at both ends of the snapshot and now
    for (const key of ['2025-01', '2026-06', '2027-12']) {
      expect((await getMonthEvents(key))?.weekly, key).toHaveLength(12)
    }
    expect((await getUpcomingEvents())?.weekly).toHaveLength(12)
    // Small enough for Next.js' data cache, which keeps an entry only up to 2 MB, measured as it
    // measures one: the cached value written as JSON, within JSON
    const entry = { value: await getCalendarSnapshot(), readAt: NOW.getTime(), at: NOW.getTime() }
    expect(JSON.stringify({ body: JSON.stringify(entry) }).length).toBeLessThan(2 * 1024 * 1024)
  })

  it('gives a year’s page its months without working out every date’s time afresh', async () => {
    // A weekly all-day event through all three years, beside the Wednesdays
    calendar.push(
      ...Array.from({ length: 157 }, (_, week): GoogleEvent => {
        const day = addDays('2025-01-04', week * 7)
        return {
          id: `pantry_${day}`,
          summary: 'Food pantry',
          recurringEventId: 'pantry',
          originalStartTime: { date: day },
          start: { date: day },
          end: { date: addDays(day, 1) },
        }
      }),
    )
    await refreshCalendarSnapshot()
    const year = () =>
      Promise.all(
        Array.from({ length: 12 }, (_, index) => getMonthEvents(monthKey(2026, index + 1))),
      )
    await year()
    // Each month picks its dates out of the whole snapshot, asking when each all-day date begins
    // and ends. Building a date formatter to answer takes tens of microseconds: one for each of
    // the snapshot's dates, twelve times over, took a year's page half a second.
    const formatters = vi.spyOn(Intl, 'DateTimeFormat')
    try {
      const months = await year()
      expect(months.map((month) => month?.weekly.length)).toEqual(Array(12).fill(2))
      expect(formatters.mock.calls.length).toBeLessThan(12)
    } finally {
      formatters.mockRestore()
    }
  })
})

describe('a month older than the snapshot', () => {
  beforeEach(() => {
    calendar.push(oneOff('founding', 'Founders’ day', '2023-04-16', '14:00'))
    calendar.push(oneOff('cleanup', 'Spring cleanup', '2024-03-09', '09:00'))
  })

  it('is read on its own, a week either side, as months once all were', async () => {
    await refreshCalendarSnapshot()
    await expect(getEventYears()).resolves.toEqual({ first: 2023, last: 2027 })
    google.mockClear()
    const markup = await html(MonthPage({ params: Promise.resolve({ year: '2024', month: '03' }) }))
    expect(markup).toContain('Spring cleanup')
    expect(asked()).toEqual([['2024-02-23T05:00:00.000Z', '2024-04-08T04:00:00.000Z', null]])

    // Its year's page reads each of its months so
    google.mockClear()
    const year = await html(YearPage({ params: Promise.resolve({ year: '2024' }) }))
    expect(year).toMatch(/March<\/a><\/h2><p[^>]*>1 event<\/p>/)
    expect(asked()).toHaveLength(11)
  })
})
