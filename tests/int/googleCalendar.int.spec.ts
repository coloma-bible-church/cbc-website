// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { arrangeEvents } from '@/events/arrange'
import {
  type CalendarEvent,
  eventEndsAt,
  eventStartDay,
  formatEventDate,
  formatEventTime,
  formatTimeOfDay,
  type GoogleEvent,
  normalizeEvents,
  toPlainText,
} from '@/google/events'
import { addDays, fromLocal } from '@/sermons/services'

// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}))

// Where the calendar's failures and warnings are logged, instead of starting Payload
const logError = vi.fn()
const logWarn = vi.fn()
vi.mock('payload', async (original) => ({
  ...(await original<typeof import('payload')>()),
  getPayload: async () => ({ logger: { error: logError, warn: logWarn } }),
}))
vi.mock('@payload-config', () => ({ default: {} }))

// Made-up values, easy to spot anywhere they mustn't be
const SETTINGS = {
  IDENTITY_ENDPOINT: 'http://identity.local/msi/token',
  IDENTITY_HEADER: 'identity-header-value',
  GOOGLE_AUDIENCE: 'api://00000000-test-audience',
  GOOGLE_WORKLOAD_PROVIDER:
    'projects/123456/locations/global/workloadIdentityPools/azure/providers/church-tenant',
  GOOGLE_SERVICE_ACCOUNT: 'site-reader@test-project.iam.gserviceaccount.com',
  GOOGLE_CALENDAR_ID: 'calendar-id-test@group.calendar.google.com',
}

// Intl writes thin spaces around a range's dash, and the site a no-break space before am or pm;
// compare with plain ones
const plain = (text: string | null) => text?.replace(/\s/g, ' ')

describe('normalizeEvents', () => {
  it('turns timed and all-day events into the site’s', () => {
    expect(
      normalizeEvents([
        {
          id: 'timed',
          status: 'confirmed',
          summary: ' Morning worship ',
          location: ' 211 Wilson St, Coloma, MI ',
          start: { dateTime: '2026-12-13T11:00:00-05:00' },
          end: { dateTime: '2026-12-13T12:15:00-05:00' },
        },
        {
          id: 'all-day',
          summary: 'Christmas break',
          // Google's end date is the day after the last
          start: { date: '2026-12-24' },
          end: { date: '2026-12-27' },
        },
        {
          id: 'one-day',
          summary: 'Work day',
          start: { date: '2027-01-02' },
          end: { date: '2027-01-03' },
        },
      ]),
    ).toEqual([
      {
        id: 'timed',
        title: 'Morning worship',
        start: '2026-12-13T16:00:00.000Z',
        end: '2026-12-13T17:15:00.000Z',
        allDay: false,
        location: '211 Wilson St, Coloma, MI',
      },
      {
        id: 'all-day',
        title: 'Christmas break',
        start: '2026-12-24',
        end: '2026-12-26',
        allDay: true,
      },
      { id: 'one-day', title: 'Work day', start: '2027-01-02', end: '2027-01-02', allDay: true },
    ])
  })

  it('leaves out private, confidential, canceled and personal events', () => {
    const when = {
      start: { dateTime: '2026-12-13T11:00:00-05:00' },
      end: { dateTime: '2026-12-13T12:00:00-05:00' },
    }
    const events = normalizeEvents([
      { id: 'public', summary: 'Potluck', visibility: 'public', ...when },
      { id: 'default', summary: 'Choir', visibility: 'default', ...when },
      { id: 'private', summary: 'Counseling: J. Smith', visibility: 'private', ...when },
      { id: 'confidential', summary: 'Elders: discipline', visibility: 'confidential', ...when },
      { id: 'canceled', summary: 'Hymn sing', status: 'cancelled', ...when },
      { id: 'away', summary: 'Out of office', eventType: 'outOfOffice', ...when },
      { id: 'flight', summary: 'Flight to Denver', eventType: 'fromGmail', ...when },
      { id: 'future', summary: 'A kind Google adds later', eventType: 'somethingNew', ...when },
      { id: 'ordinary', summary: 'Hymn sing', eventType: 'default', ...when },
    ])
    expect(events.map((event) => event.id)).toEqual(['public', 'default', 'ordinary'])
  })

  it('skips events without a title or without times', () => {
    const day = { start: { date: '2026-12-20' }, end: { date: '2026-12-21' } }
    expect(
      normalizeEvents([
        { id: 'untitled', ...day },
        { id: 'blank', summary: '  ', ...day },
        { id: 'no-times', summary: 'Broken' },
        { id: 'titled', summary: 'Work day', ...day },
      ]),
    ).toEqual([
      { id: 'titled', title: 'Work day', start: '2026-12-20', end: '2026-12-20', allDay: true },
    ])
  })
})

describe('toPlainText', () => {
  it('keeps plain text as it is, line breaks included', () => {
    expect(toPlainText('Bring a dish.\r\nKids < 5 eat free & welcome\n\n\n\nSee you there')).toBe(
      'Bring a dish.\nKids < 5 eat free & welcome\n\nSee you there',
    )
  })

  it('strips HTML, keeping line breaks, lists and links', () => {
    const html =
      '<b>Bring</b> a dish&nbsp;to share.<br>Sign up: <a href="https://www.google.com/url?q=https://example.org/signup&amp;sa=D&amp;source=calendar">the sign-up sheet</a><br><br>' +
      '<ul><li>Games</li><li>Music &amp; more</li></ul>' +
      '<p>Questions? <a href="mailto:office@example.org">office@example.org</a></p>' +
      '<a href="https://example.org/map">https://example.org/map</a><br>' +
      '<script>alert(1)</script><a href="javascript:alert(1)">click</a>'
    expect(toPlainText(html)).toBe(
      [
        'Bring a dish to share.',
        'Sign up: the sign-up sheet (https://example.org/signup)',
        '',
        '• Games',
        '• Music & more',
        '',
        'Questions? office@example.org',
        'https://example.org/map',
        'click',
      ].join('\n'),
    )
  })

  it('decodes numeric entities', () => {
    expect(toPlainText('<p>Pastor&#39;s class &#x2014; Room&#160;2</p>')).toBe(
      "Pastor's class — Room 2",
    )
  })
})

describe('formatting in Coloma’s time zone', () => {
  const now = new Date('2026-12-11T17:00:00Z')
  const event = (fields: Partial<CalendarEvent>): CalendarEvent => ({
    id: 'e',
    title: 'Event',
    start: '',
    end: '',
    allDay: false,
    ...fields,
  })

  it('writes a timed event in Eastern time, in winter and summer', () => {
    const winter = event({ start: '2026-12-13T16:00:00.000Z', end: '2026-12-13T17:15:00.000Z' })
    expect(eventStartDay(winter)).toBe('2026-12-13')
    expect(formatEventDate(winter, now)).toBe('Sunday, December 13')
    expect(plain(formatEventTime(winter))).toBe('11:00 am – 12:15 pm')

    const summer = event({ start: '2027-07-04T15:00:00.000Z', end: '2027-07-04T16:00:00.000Z' })
    expect(formatEventDate(summer, now)).toBe('Sunday, July 4, 2027')
    expect(plain(formatEventTime(summer))).toBe('11:00 am – 12:00 pm')
  })

  it('puts a late-evening event on its own day, not UTC’s', () => {
    // 8:30 pm Saturday in Coloma is already Sunday in UTC
    const late = event({ start: '2026-12-13T01:30:00.000Z', end: '2026-12-13T03:00:00.000Z' })
    expect(eventStartDay(late)).toBe('2026-12-12')
    expect(formatEventDate(late, now)).toBe('Saturday, December 12')
    expect(plain(formatEventTime(late))).toBe('8:30 – 10:00 pm')
  })

  it('writes all-day events without times', () => {
    const one = event({ allDay: true, start: '2026-12-24', end: '2026-12-24' })
    expect(formatEventDate(one, now)).toBe('Thursday, December 24')
    expect(formatEventTime(one)).toBeNull()

    const several = event({ allDay: true, start: '2026-12-24', end: '2026-12-26' })
    expect(plain(formatEventDate(several, now))).toBe(
      'Thursday, December 24 – Saturday, December 26',
    )
  })

  it('writes an event over several days with its days', () => {
    const retreat = event({ start: '2027-07-09T22:00:00.000Z', end: '2027-07-11T16:00:00.000Z' })
    expect(plain(formatEventDate(retreat, now))).toBe('Friday, July 9 – Sunday, July 11, 2027')
    expect(plain(formatEventTime(retreat))).toBe('Fri 6:00 pm – Sun 12:00 pm')
  })

  it('writes times as Site settings’ are: lowercase am and pm, never on a line of their own', () => {
    const NBSP = '\u00a0'
    expect(formatTimeOfDay('09:45')).toBe(`9:45${NBSP}am`)
    expect(formatTimeOfDay('12:00')).toBe(`12:00${NBSP}pm`)
    expect(formatTimeOfDay('00:15')).toBe(`12:15${NBSP}am`)
    expect(formatTimeOfDay('18:30')).toBe(`6:30${NBSP}pm`)
    // One time, a range sharing its pm, and a range over two days
    const at = (start: string, end: string) => formatEventTime(event({ start, end }))
    expect(at('2026-12-13T23:30:00.000Z', '2026-12-13T23:30:00.000Z')).toBe(`6:30${NBSP}pm`)
    const evening = at('2026-12-13T23:30:00.000Z', '2026-12-14T01:00:00.000Z')
    expect(plain(evening)).toBe('6:30 – 8:00 pm')
    expect(evening).toContain(`8:00${NBSP}pm`)
    expect(at('2027-07-09T22:00:00.000Z', '2027-07-11T16:00:00.000Z')).toBe(
      `Fri 6:00${NBSP}pm – Sun 12:00${NBSP}pm`,
    )
  })

  it('knows when an event is over', () => {
    const allDay = event({ allDay: true, start: '2026-12-24', end: '2026-12-24' })
    // Midnight after the last day, in Coloma
    expect(new Date(eventEndsAt(allDay)).toISOString()).toBe('2026-12-25T05:00:00.000Z')
    const timed = event({ start: '2026-12-13T16:00:00.000Z', end: '2026-12-13T17:15:00.000Z' })
    expect(eventEndsAt(timed)).toBe(Date.parse('2026-12-13T17:15:00.000Z'))
  })
})

describe('reading the calendar', () => {
  const fetchMock = vi.fn<typeof fetch>()
  let calendar: typeof import('@/google/calendar') & typeof import('@/google/upcomingEvents')

  // Fresh modules, and the server's last reads forgotten (they outlast a copy of the modules), so
  // no token or last read is left over from another test
  const load = async () => {
    vi.resetModules()
    ;(await import('@/google/calendarCache')).forgetCalendarReads()
    calendar = {
      ...(await import('@/google/calendar')),
      ...(await import('@/google/upcomingEvents')),
    }
  }

  const signIn = () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ access_token: 'azure', expires_on: String(Date.now() / 1000 + 3600) }),
      )
      .mockResolvedValueOnce(Response.json({ access_token: 'ya29.federated' }))
      .mockResolvedValueOnce(
        Response.json({
          accessToken: 'ya29.google',
          expireTime: new Date(Date.now() + 3600_000).toISOString(),
        }),
      )
  }

  beforeAll(async () => {
    // The first import loads Payload, which takes a while
    await load()
  })

  beforeEach(async () => {
    vi.stubGlobal('fetch', fetchMock)
    for (const [name, value] of Object.entries(SETTINGS)) vi.stubEnv(name, value)
    await load()
  })

  afterEach(() => {
    fetchMock.mockReset()
    logError.mockReset()
    logWarn.mockReset()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('asks for the next 120 days, soonest first, and only the fields it needs', async () => {
    signIn()
    fetchMock.mockResolvedValueOnce(
      Response.json({
        summary: 'Church events',
        items: [
          {
            id: 'a',
            summary: 'Potluck',
            start: { dateTime: '2026-12-13T12:30:00-05:00' },
            end: { dateTime: '2026-12-13T14:00:00-05:00' },
          },
          {
            id: 'b',
            summary: 'Private',
            visibility: 'private',
            start: { date: '2026-12-14' },
            end: { date: '2026-12-15' },
          },
        ],
      }),
    )
    const now = new Date('2026-12-11T17:00:00.000Z')
    const { calendarName, events } = await calendar.fetchUpcomingEvents(now)
    expect(calendarName).toBe('Church events')
    expect(events.map((event) => event.id)).toEqual(['a'])

    const [url, init] = fetchMock.mock.calls[3]
    const address = new URL(String(url))
    expect(address.origin + address.pathname).toBe(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(SETTINGS.GOOGLE_CALENDAR_ID)}/events`,
    )
    expect(Object.fromEntries(address.searchParams)).toEqual({
      singleEvents: 'true',
      orderBy: 'startTime',
      // The dates deleted from weekly services, to show them canceled
      showDeleted: 'true',
      timeMin: '2026-12-11T17:00:00.000Z',
      timeMax: '2027-04-10T17:00:00.000Z',
      maxResults: '2500',
      fields:
        'summary,nextPageToken,items(id,status,visibility,eventType,summary,description,location,' +
        'start,end,recurringEventId,originalStartTime)',
    })
    expect(init?.headers).toEqual({ Authorization: 'Bearer ya29.google' })
  })

  // Every Sunday at 11 for the next 120 days from Friday, December 11, 2026: 17 dates
  const SUNDAYS = Array.from({ length: 17 }, (_, week) => addDays('2026-12-13', week * 7))
  const worship = (day: string): GoogleEvent => {
    const start = fromLocal(day, '11:00')
    return {
      id: `worship_${day}`,
      summary: 'Sunday Morning Worship',
      recurringEventId: 'worship',
      originalStartTime: { dateTime: start.toISOString() },
      start: { dateTime: start.toISOString() },
      end: { dateTime: new Date(start.getTime() + 3600_000).toISOString() },
    }
  }

  it('reads every page Google gives, so a weekly service doesn’t seem to stop', async () => {
    signIn()
    // Google may end a page short of maxResults, with more to come
    fetchMock
      .mockResolvedValueOnce(
        Response.json({
          summary: 'Church events',
          nextPageToken: 'page-2',
          items: SUNDAYS.slice(0, 9).map(worship),
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ summary: 'Church events', items: SUNDAYS.slice(9).map(worship) }),
      )
    const now = new Date('2026-12-11T17:00:00.000Z')
    const read = await calendar.fetchUpcomingEvents(now)
    expect(read.calendarName).toBe('Church events')
    expect(read.events.map((event) => event.id)).toEqual(SUNDAYS.map((day) => `worship_${day}`))
    // Every Sunday, with no last date: it goes on past what was read
    expect(arrangeEvents(read, read).weekly).toEqual([
      { title: 'Sunday Morning Worship', weekday: 0, time: '11:00' },
    ])

    const [first, second] = fetchMock.mock.calls
      .slice(3)
      .map(([url]) => Object.fromEntries(new URL(String(url)).searchParams))
    expect(first.pageToken).toBeUndefined()
    // The same question, for the next page
    expect(second).toEqual({ ...first, pageToken: 'page-2' })
    expect(logWarn).not.toHaveBeenCalled()
  })

  it('stops after twenty pages, and logs that it did', async () => {
    signIn()
    for (let page = 1; page <= 21; page++) {
      fetchMock.mockResolvedValueOnce(
        Response.json({
          summary: 'Church events',
          nextPageToken: `page-${page + 1}`,
          items: [worship(addDays('2026-12-13', page * 7))],
        }),
      )
    }
    const read = await calendar.fetchUpcomingEvents(new Date('2026-12-11T17:00:00.000Z'))
    expect(read.events).toHaveLength(20)
    // Signing in, then twenty pages
    expect(fetchMock).toHaveBeenCalledTimes(23)
    expect(logWarn).toHaveBeenCalledTimes(1)
    const [message] = logWarn.mock.calls[0] as [string]
    expect(message).toContain('Read only the first 20 pages of the church calendar')
    expect(message).not.toContain(SETTINGS.GOOGLE_CALENDAR_ID)
  })

  it('reads the snapshot every events page shows: last year through next year, and the first year', async () => {
    signIn()
    fetchMock.mockImplementation(async (url) =>
      new URL(String(url)).searchParams.has('timeMin')
        ? Response.json({ summary: 'Church events', items: SUNDAYS.map(worship) })
        : Response.json({ items: [worship('2019-05-05')] }),
    )
    const snapshot = await calendar.fetchCalendarSnapshot(new Date('2026-12-11T17:00:00.000Z'))
    expect(snapshot).toMatchObject({
      calendarName: 'Church events',
      // January 1, 2025 through December 31, 2027 in Coloma, a week more either side
      from: '2024-12-25T05:00:00.000Z',
      to: '2028-01-08T05:00:00.000Z',
      firstYear: 2019,
    })
    expect(snapshot.events).toHaveLength(SUNDAYS.length)
    const params = new URL(String(fetchMock.mock.calls[3][0])).searchParams
    expect(params.get('timeMin')).toBe('2024-12-25T05:00:00.000Z')
    expect(params.get('timeMax')).toBe('2028-01-08T05:00:00.000Z')
    expect(params.get('showDeleted')).toBe('true')
    // Signing in once, then both reads
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })

  it('reads no snapshot unless both its reads succeed', async () => {
    signIn()
    fetchMock.mockImplementation(async (url) =>
      new URL(String(url)).searchParams.has('timeMin')
        ? Response.json({ summary: 'Church events', items: SUNDAYS.map(worship) })
        : new Response('Backend Error', { status: 503 }),
    )
    await expect(calendar.fetchCalendarSnapshot()).rejects.toThrow('HTTP 503')
  })

  it('asks for a month from midnight to midnight in Coloma, with the dates deleted from series', async () => {
    signIn()
    fetchMock.mockResolvedValueOnce(
      Response.json({
        summary: 'Church events',
        items: [
          {
            id: 'wed_20270317T223000Z',
            status: 'cancelled',
            recurringEventId: 'wed',
            originalStartTime: { dateTime: '2027-03-17T18:30:00-04:00' },
          },
          {
            id: 'wed_20270324T223000Z',
            status: 'confirmed',
            summary: 'Prayer meeting',
            recurringEventId: 'wed',
            originalStartTime: { dateTime: '2027-03-24T18:30:00-04:00' },
            start: { dateTime: '2027-03-24T18:30:00-04:00' },
            end: { dateTime: '2027-03-24T19:30:00-04:00' },
          },
        ],
      }),
    )
    // March 2027, a week more either side
    const read = await calendar.fetchMonthEvents('2027-03')
    expect(read.from).toBe('2027-02-22T05:00:00.000Z')
    expect(read.to).toBe('2027-04-08T04:00:00.000Z')
    expect(read.cancellations).toEqual([
      {
        id: 'wed_20270317T223000Z',
        seriesId: 'wed',
        originalStart: '2027-03-17T22:30:00.000Z',
        allDay: false,
      },
    ])
    expect(read.events[0].occurrence).toEqual({
      seriesId: 'wed',
      originalStart: '2027-03-24T22:30:00.000Z',
    })

    const params = new URL(String(fetchMock.mock.calls[3][0])).searchParams
    expect(params.get('timeMin')).toBe('2027-02-22T05:00:00.000Z')
    expect(params.get('timeMax')).toBe('2027-04-08T04:00:00.000Z')
    expect(params.get('showDeleted')).toBe('true')
    expect(params.get('singleEvents')).toBe('true')
  })

  it('finds the year of the first event the site could show, from the very beginning', async () => {
    signIn()
    fetchMock.mockResolvedValueOnce(
      Response.json({
        items: [
          {
            id: 'old',
            summary: 'Counseling',
            visibility: 'private',
            start: { date: '2019-05-01' },
            end: { date: '2019-05-02' },
          },
          // 8 PM on New Year's Eve in Coloma, already 2025 in UTC
          {
            id: 'first',
            summary: 'Watch night service',
            start: { dateTime: '2025-01-01T01:00:00Z' },
            end: { dateTime: '2025-01-01T02:00:00Z' },
          },
        ],
      }),
    )
    await expect(calendar.fetchFirstEventYear()).resolves.toBe(2024)
    const params = new URL(String(fetchMock.mock.calls[3][0])).searchParams
    expect(params.get('timeMin')).toBeNull()
    expect(params.get('orderBy')).toBe('startTime')
  })

  it('gives pages null where Google isn’t set up, without calling it', async () => {
    vi.stubEnv('IDENTITY_ENDPOINT', '')
    await expect(calendar.getUpcomingEvents()).resolves.toBeNull()
    vi.stubEnv('IDENTITY_ENDPOINT', SETTINGS.IDENTITY_ENDPOINT)
    vi.stubEnv('GOOGLE_CALENDAR_ID', '')
    await expect(calendar.getUpcomingEvents()).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(logError).not.toHaveBeenCalled()
  })

  it('gives pages null when Google fails, and logs it once, without the calendar’s id', async () => {
    signIn()
    fetchMock.mockImplementation(async () =>
      Response.json(
        {
          error: {
            code: 404,
            message: `Calendar ${SETTINGS.GOOGLE_CALENDAR_ID} not found`,
            status: 'NOT_FOUND',
          },
        },
        { status: 404 },
      ),
    )
    await expect(calendar.getUpcomingEvents()).resolves.toBeNull()
    expect(logError).toHaveBeenCalledTimes(1)
    const [message] = logError.mock.calls[0] as [string]
    expect(message).toContain('Couldn’t read the church calendar from Google')
    expect(message).toContain('HTTP 404 NOT_FOUND - Calendar <calendar> not found')
    expect(message).not.toContain(SETTINGS.GOOGLE_CALENDAR_ID)
    expect(message).not.toContain('ya29')
  })

  it('keeps showing the last events read while Google fails, leaving out ended ones', async () => {
    const soon = new Date(Date.now() + 3600_000)
    let failing = false
    signIn()
    fetchMock.mockImplementation(async () =>
      failing
        ? new Response('Backend Error', { status: 503 })
        : Response.json({
            summary: 'Church events',
            items: [
              {
                id: 'soon',
                summary: 'Prayer meeting',
                start: { dateTime: new Date(Date.now() + 1800_000).toISOString() },
                end: { dateTime: soon.toISOString() },
              },
            ],
          }),
    )
    expect((await calendar.getUpcomingEvents())?.events.map((event) => event.id)).toEqual(['soon'])

    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // Read again once 15 minutes old: Google fails, so the last read stays
      failing = true
      vi.setSystemTime(Date.now() + 16 * 60_000)
      expect((await calendar.getUpcomingEvents())?.events.map((event) => event.id)).toEqual([
        'soon',
      ])
      expect(logError).toHaveBeenCalledTimes(1)

      // Once it has ended, it's left out, even from what was read before
      vi.setSystemTime(soon.getTime() + 60_000)
      expect((await calendar.getUpcomingEvents())?.events).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('reading the calendar with an API key', () => {
  const fetchMock = vi.fn<typeof fetch>()
  // Made up, and easy to spot anywhere it mustn't be
  const KEY = 'AIzaTestOnly-calendar-key-0000'
  let calendar: typeof import('@/google/calendar') & typeof import('@/google/upcomingEvents')

  const load = async () => {
    vi.resetModules()
    ;(await import('@/google/calendarCache')).forgetCalendarReads()
    calendar = {
      ...(await import('@/google/calendar')),
      ...(await import('@/google/upcomingEvents')),
    }
  }

  const events = () =>
    Response.json({
      summary: 'Church events',
      items: [
        {
          id: 'potluck',
          summary: 'Potluck',
          start: { dateTime: new Date(Date.now() + 86_400_000).toISOString() },
          end: { dateTime: new Date(Date.now() + 90_000_000).toISOString() },
        },
      ],
    })

  beforeEach(async () => {
    vi.stubGlobal('fetch', fetchMock)
    // As the staging site has it: the calendar's id and the key, and no way to sign in
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    vi.stubEnv('GOOGLE_CALENDAR_ID', SETTINGS.GOOGLE_CALENDAR_ID)
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', KEY)
    await load()
  })

  afterEach(() => {
    fetchMock.mockReset()
    logError.mockReset()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('reads the public calendar on the staging site, with the key in a header, never signing in', async () => {
    const config = await import('@/google/config')
    expect(config.calendarAccess()).toBe('api-key')
    expect(config.calendarConfigured()).toBe(true)
    // Nothing else of Google's
    expect(config.googleSignIn()).toBeUndefined()
    expect(config.bulletinConfigured()).toBe(false)

    fetchMock.mockImplementation(async () => events())
    expect((await calendar.getUpcomingEvents())?.events.map(({ title }) => title)).toEqual([
      'Potluck',
    ])
    // The snapshot's two reads: its events, and the first year
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [url] = fetchMock.mock.calls[0]
    const address = new URL(String(url))
    // The same question as the service account asks, with the key in Google's header, not the address
    expect(address.origin + address.pathname).toBe(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(SETTINGS.GOOGLE_CALENDAR_ID)}/events`,
    )
    expect(address.searchParams.get('showDeleted')).toBe('true')
    for (const [address, init] of fetchMock.mock.calls) {
      expect(String(address)).not.toContain(KEY)
      expect(init?.headers).toEqual({ 'X-Goog-Api-Key': KEY })
    }
  })

  it('reads as the service account wherever the site can sign in, even with a key', async () => {
    vi.stubEnv('SITE_ENVIRONMENT', 'production')
    for (const [name, value] of Object.entries(SETTINGS)) vi.stubEnv(name, value)
    const config = await import('@/google/config')
    expect(config.calendarAccess()).toBe('service-account')
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ access_token: 'azure', expires_on: String(Date.now() / 1000 + 3600) }),
      )
      .mockResolvedValueOnce(Response.json({ access_token: 'ya29.federated' }))
      .mockResolvedValueOnce(
        Response.json({
          accessToken: 'ya29.google',
          expireTime: new Date(Date.now() + 3600_000).toISOString(),
        }),
      )
      .mockResolvedValueOnce(events())
    await calendar.fetchUpcomingEvents()
    expect(fetchMock.mock.calls[3][1]?.headers).toEqual({ Authorization: 'Bearer ya29.google' })
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain(KEY)
  })

  it('leaves the calendar off without the key, as the staging site was', async () => {
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', '')
    expect((await import('@/google/config')).calendarConfigured()).toBe(false)
    await expect(calendar.getUpcomingEvents()).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('never puts the key in an error or the log, even when Google quotes it', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: 400,
            message: `API key not valid: ${KEY}. Please pass a valid API key.`,
            status: 'INVALID_ARGUMENT',
          },
        },
        { status: 400 },
      ),
    )
    const error = await calendar.fetchUpcomingEvents().catch((err: Error) => err)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('API key not valid: <API key>.')
    expect((error as Error).message).not.toContain(KEY)

    // A page logs its failure; a network failure says nothing of the key either
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    await expect(calendar.getUpcomingEvents()).resolves.toBeNull()
    expect(logError).toHaveBeenCalledTimes(1)
    for (const [message] of logError.mock.calls) expect(String(message)).not.toContain(KEY)
  })
})
