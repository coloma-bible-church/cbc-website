// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { forgetCalendarReads } from '@/google/calendarCache'
import { getMonthEvents, getEventYears } from '@/google/monthEvents'
import { CALENDAR_REFRESH_CRON, monthsToRefresh, refreshCalendar } from '@/google/refreshCalendar'
import { getUpcomingEvents } from '@/google/upcomingEvents'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Made up, and easy to spot anywhere they mustn't be
const CALENDAR_ID = 'calendar-id-test@group.calendar.google.com'
const KEY = 'AIzaTestOnly-calendar-key-0000'

// Monday, December 14, 2026, 10 AM in Coloma
const NOW = new Date('2026-12-14T15:00:00Z')

// Google's calendar, as the site sees it: one event a week after the start of what was asked
let failing = false
const google = vi.fn<typeof fetch>(async (input) => {
  const url = new URL(String(input))
  if (!url.href.startsWith('https://www.googleapis.com/calendar/')) {
    return new Response('Not found', { status: 404 })
  }
  if (failing) {
    return Response.json(
      { error: { code: 503, message: `Backend Error for ${KEY}`, status: 'UNAVAILABLE' } },
      { status: 503 },
    )
  }
  const from = url.searchParams.get('timeMin')
  const start = new Date(Date.parse(from ?? '2025-03-02T15:00:00Z') + 7 * 86_400_000)
  return Response.json({
    summary: 'Church events',
    items: [
      {
        id: `event-${start.getTime()}`,
        summary: 'Potluck',
        start: { dateTime: start.toISOString() },
        end: { dateTime: new Date(start.getTime() + 3600_000).toISOString() },
      },
    ],
  })
})
const asked = () =>
  google.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('timeMin'))

let payload: Payload
let stop: () => Promise<void>

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('calendar-refresh'))
})

afterAll(async () => {
  await stop?.()
})

beforeEach(() => {
  vi.stubGlobal('fetch', google)
  // As the staging site reads it: with the API key, without signing in
  vi.stubEnv('GOOGLE_CALENDAR_ID', CALENDAR_ID)
  vi.stubEnv('GOOGLE_CALENDAR_API_KEY', KEY)
  forgetCalendarReads()
  failing = false
})

afterEach(() => {
  google.mockClear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the months the calendar refresh reads', () => {
  it('are this year’s, which its page shows together, and next month', () => {
    expect(monthsToRefresh(new Date('2027-07-04T16:00:00Z'))).toEqual([
      '2027-01',
      '2027-02',
      '2027-03',
      '2027-04',
      '2027-05',
      '2027-06',
      '2027-07',
      '2027-08',
      '2027-09',
      '2027-10',
      '2027-11',
      '2027-12',
    ])
    // In December, next month is next year's
    expect(monthsToRefresh(NOW)).toHaveLength(13)
    expect(monthsToRefresh(NOW).slice(-2)).toEqual(['2026-12', '2027-01'])
  })

  it('go by Coloma’s calendar, not UTC’s', () => {
    // 8 PM on New Year's Eve in Coloma, already 2027 in UTC
    const months = monthsToRefresh(new Date('2027-01-01T01:00:00Z'))
    expect(months[0]).toBe('2026-01')
    expect(months.at(-1)).toBe('2027-01')
  })
})

describe('the calendar refresh', () => {
  it('reads what the events pages show most, so they then find it without asking Google', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await expect(refreshCalendar(payload)).resolves.toEqual({
      result: 'refreshed',
      read: 15,
      failed: 0,
    })
    // The coming events from now, the first year (from the very beginning), and 13 months, each
    // read a week either side
    expect(asked()).toHaveLength(15)
    expect(asked()).toContain(NOW.toISOString())
    expect(asked()).toContain(null)
    expect(asked()).toContain('2025-12-25T05:00:00.000Z')
    expect(asked()).toContain('2026-12-25T05:00:00.000Z')

    google.mockClear()
    vi.setSystemTime(NOW.getTime() + 10 * 60_000)
    expect((await getUpcomingEvents())?.events).toHaveLength(1)
    await expect(getEventYears()).resolves.toEqual({ first: 2025, last: 2027 })
    for (const key of monthsToRefresh(NOW)) expect(await getMonthEvents(key)).not.toBeNull()
    expect(google).not.toHaveBeenCalled()
  })

  it('does nothing where the calendar isn’t set up', async () => {
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', '')
    await expect(refreshCalendar(payload)).resolves.toEqual({
      result: 'not-configured',
      read: 0,
      failed: 0,
    })
    expect(google).not.toHaveBeenCalled()
  })

  it('logs one line for a run Google fails, without the key, and pages keep the last read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await refreshCalendar(payload)
    const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    failing = true
    vi.setSystemTime(NOW.getTime() + 20 * 60_000)
    await expect(refreshCalendar(payload)).resolves.toEqual({
      result: 'failed',
      read: 0,
      failed: 15,
    })
    expect(error).toHaveBeenCalledTimes(1)
    const [message] = error.mock.calls[0] as unknown as [string]
    expect(message).toContain('Couldn’t refresh the church calendar from Google: 15 of 15 reads')
    expect(message).toContain('HTTP 503')
    expect(message).not.toContain(KEY)
    // The last read is still shown
    expect((await getUpcomingEvents())?.events).toHaveLength(1)
  })
})

describe('the calendar refresh job', () => {
  it('is queued by each call to the jobs endpoint, every 5 minutes', async () => {
    const task = payload.config.jobs.tasks?.find(({ slug }) => slug === 'refreshCalendar')
    expect(task?.schedule).toEqual([
      {
        cron: CALENDAR_REFRESH_CRON,
        queue: 'default',
        hooks: { beforeSchedule: expect.any(Function) },
      },
    ])
    expect(CALENDAR_REFRESH_CRON).toBe('*/5 * * * *')
    // A job of its own is waiting, and only one however often the endpoint is called
    for (let i = 0; i < 2; i++) await payload.jobs.handleSchedules()
    const { docs } = await payload.find({
      collection: 'payload-jobs',
      where: { taskSlug: { equals: 'refreshCalendar' }, completedAt: { exists: false } },
      depth: 0,
    })
    expect(docs).toHaveLength(1)
    expect(docs[0].meta).toEqual({ scheduled: true })
    expect(new Date(docs[0].waitUntil!).getMinutes() % 5).toBe(0)
  })

  it('runs as a Payload job', async () => {
    await payload.db.deleteMany({ collection: 'payload-jobs', where: {} })
    await payload.jobs.queue({ task: 'refreshCalendar', input: {} })
    await payload.jobs.run()
    expect(google).toHaveBeenCalled()
    google.mockClear()
    expect((await getUpcomingEvents())?.events).toHaveLength(1)
    expect(google).not.toHaveBeenCalled()
  })
})
