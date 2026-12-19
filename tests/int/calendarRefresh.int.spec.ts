// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { forgetCalendarReads } from '@/google/calendarCache'
import { getMonthEvents, getEventYears } from '@/google/monthEvents'
import { CALENDAR_REFRESH_CRON, refreshCalendar } from '@/google/refreshCalendar'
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

// Google's calendar, as the site sees it: one event a week after the start of what was asked (the
// snapshot's: New Year's Day, 2025)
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

describe('the calendar refresh', () => {
  it('reads the whole calendar snapshot, so every events page then finds it without asking Google', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await expect(refreshCalendar(payload)).resolves.toEqual({ result: 'refreshed' })
    // One read from the first day of last year through the last day of next year, a week more
    // either side, and the first year (from the very beginning)
    expect(asked()).toEqual(expect.arrayContaining(['2024-12-25T05:00:00.000Z', null]))
    expect(asked()).toHaveLength(2)

    google.mockClear()
    vi.setSystemTime(NOW.getTime() + 10 * 60_000)
    expect((await getUpcomingEvents())?.events).toEqual([])
    await expect(getEventYears()).resolves.toEqual({ first: 2025, last: 2027 })
    // Every month of last year, this year and next year
    for (let year = 2025; year <= 2027; year++) {
      for (let month = 1; month <= 12; month++) {
        const key = `${year}-${String(month).padStart(2, '0')}`
        expect(await getMonthEvents(key), key).not.toBeNull()
      }
    }
    expect(google).not.toHaveBeenCalled()
  })

  it('does nothing where the calendar isn’t set up', async () => {
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', '')
    await expect(refreshCalendar(payload)).resolves.toEqual({ result: 'not-configured' })
    expect(google).not.toHaveBeenCalled()
  })

  it('logs one line for a run Google fails, without the key, and pages keep the last read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await refreshCalendar(payload)
    const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    failing = true
    vi.setSystemTime(NOW.getTime() + 20 * 60_000)
    await expect(refreshCalendar(payload)).resolves.toEqual({ result: 'failed' })
    expect(error).toHaveBeenCalledTimes(1)
    const [message] = error.mock.calls[0] as unknown as [string]
    expect(message).toContain(
      'Couldn’t refresh the church calendar from Google, so the events pages show what was read last.',
    )
    expect(message).toContain('HTTP 503')
    expect(message).not.toContain(KEY)
    // The last read is still shown
    expect(await getMonthEvents('2025-01')).toMatchObject({ events: [{ title: 'Potluck' }] })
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
    expect(google).toHaveBeenCalledTimes(2)
    google.mockClear()
    expect(await getUpcomingEvents()).not.toBeNull()
    expect(google).not.toHaveBeenCalled()
  })
})
