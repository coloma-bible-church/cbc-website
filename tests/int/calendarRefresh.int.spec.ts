// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { revalidateTag } from 'next/cache'

import { forgetCalendarReads } from '@/google/calendarCache'
import type { GoogleEvent } from '@/google/events'
import { getMonthEvents, getEventYears } from '@/google/monthEvents'
import { CALENDAR_REFRESH_CRON, refreshCalendar } from '@/google/refreshCalendar'
import { getUpcomingEvents } from '@/google/upcomingEvents'
import { getWeeklyServices, WEEKLY_SERVICES_KEY } from '@/google/weeklyServices'
import { addDays, fromLocal } from '@/utilities/churchTime'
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

// A weekly service's dates, as Google gives each date of a repeating event, an hour long: every
// Sunday of the snapshot
function everySunday(series: string, title: string, time: string): GoogleEvent[] {
  return Array.from({ length: 157 }, (_, week) => {
    const start = fromLocal(addDays('2025-01-05', week * 7), time)
    return {
      id: `${series}_${week}`,
      summary: title,
      recurringEventId: series,
      originalStartTime: { dateTime: start.toISOString() },
      start: { dateTime: start.toISOString() },
      end: { dateTime: new Date(start.getTime() + 3600_000).toISOString() },
    }
  })
}

// Google's calendar, as the site sees it: one event a week after the start of what was asked (the
// snapshot's: New Year's Day, 2025), and the weekly services a test puts on it
let failing = false
let services: GoogleEvent[] = []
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
  const to = url.searchParams.get('timeMax')
  const start = new Date(Date.parse(from ?? '2025-03-02T15:00:00Z') + 7 * 86_400_000)
  // The services' dates within what was asked; none for the first year's read
  const within = services.filter(
    (item) =>
      from &&
      to &&
      Date.parse(item.end!.dateTime!) > Date.parse(from) &&
      Date.parse(item.start!.dateTime!) < Date.parse(to),
  )
  return Response.json({
    summary: 'Church events',
    items: [
      {
        id: `event-${start.getTime()}`,
        summary: 'Potluck',
        start: { dateTime: start.toISOString() },
        end: { dateTime: new Date(start.getTime() + 3600_000).toISOString() },
      },
      ...within,
    ],
  })
})
// Where each read from Google's calendar started. Only those count: fetch is this mock for the
// whole test, so anything else fetched meanwhile (a request still settling from the test before,
// say) mustn't look like a read
const asked = () =>
  google.mock.calls
    .map(([input]) => new URL(String(input)))
    .filter((url) => url.href.startsWith('https://www.googleapis.com/calendar/'))
    .map((url) => url.searchParams.get('timeMin'))

let payload: Payload
let stop: () => Promise<void>

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('calendar-refresh'))
})

afterAll(async () => {
  await stop?.()
})

beforeEach(async () => {
  vi.stubGlobal('fetch', google)
  // As the staging site reads it: with the API key, without signing in
  vi.stubEnv('GOOGLE_CALENDAR_ID', CALENDAR_ID)
  vi.stubEnv('GOOGLE_CALENDAR_API_KEY', KEY)
  forgetCalendarReads()
  failing = false
  services = []
  await payload.kv.delete(WEEKLY_SERVICES_KEY)
  vi.mocked(revalidateTag).mockClear()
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
    expect(asked()).toEqual([])
  })

  it('does nothing where the calendar isn’t set up', async () => {
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', '')
    await expect(refreshCalendar(payload)).resolves.toEqual({ result: 'not-configured' })
    expect(asked()).toEqual([])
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

describe('the saved copy of the weekly services', () => {
  const MORNING = { title: 'Morning Worship', weekday: 0, time: '11:00' }
  const saved = () => payload.kv.get<{ savedAt: string; services: unknown[] }>(WEEKLY_SERVICES_KEY)
  const expired = () =>
    vi.mocked(revalidateTag).mock.calls.filter(([tag]) => tag === 'weekly-services')

  it('is saved after a good read, for the pages to show when Google can’t be read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    services = everySunday('morning', 'Morning Worship', '11:00')
    await expect(refreshCalendar(payload)).resolves.toEqual({ result: 'refreshed' })
    await expect(saved()).resolves.toEqual({ savedAt: NOW.toISOString(), services: [MORNING] })
    // Pages read the new copy, not the one they cached
    expect(expired()).toEqual([['weekly-services', { expire: 0 }]])

    // The server restarts, and Google is out of reach: the pages show the saved copy
    forgetCalendarReads()
    failing = true
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    await expect(getWeeklyServices()).resolves.toEqual({
      services: [MORNING],
      source: 'saved',
      savedAt: NOW.toISOString(),
    })
  })

  it('isn’t saved again while unchanged and under a day old, but is once it’s a day old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    services = everySunday('morning', 'Morning Worship', '11:00')
    await refreshCalendar(payload)
    vi.mocked(revalidateTag).mockClear()

    vi.setSystemTime(NOW.getTime() + 23 * 3600_000)
    await expect(refreshCalendar(payload)).resolves.toEqual({ result: 'refreshed' })
    expect((await saved())?.savedAt).toBe(NOW.toISOString())
    expect(expired()).toEqual([])

    const dayLater = new Date(NOW.getTime() + 24 * 3600_000)
    vi.setSystemTime(dayLater)
    await refreshCalendar(payload)
    await expect(saved()).resolves.toEqual({
      savedAt: dayLater.toISOString(),
      services: [MORNING],
    })
    expect(expired()).toHaveLength(1)
  })

  it('is saved again as soon as the services change', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    services = everySunday('morning', 'Morning Worship', '11:00')
    await refreshCalendar(payload)

    // Retitled in Google Calendar, for all events
    services = everySunday('morning', 'Lord’s Day Worship', '11:00')
    const later = new Date(NOW.getTime() + 5 * 60_000)
    vi.setSystemTime(later)
    await refreshCalendar(payload)
    await expect(saved()).resolves.toEqual({
      savedAt: later.toISOString(),
      services: [{ ...MORNING, title: 'Lord’s Day Worship' }],
    })
  })

  it('isn’t saved when Google fails, or isn’t set up', async () => {
    services = everySunday('morning', 'Morning Worship', '11:00')
    failing = true
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    await expect(refreshCalendar(payload)).resolves.toEqual({ result: 'failed' })
    await expect(saved()).resolves.toBeNull()

    failing = false
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', '')
    await expect(refreshCalendar(payload)).resolves.toEqual({ result: 'not-configured' })
    await expect(saved()).resolves.toBeNull()
    expect(expired()).toEqual([])
  })

  it('logs one line when it can’t be saved, and the refresh still counts', async () => {
    services = everySunday('morning', 'Morning Worship', '11:00')
    vi.spyOn(payload.kv, 'set').mockRejectedValue(new Error('Connection refused'))
    const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    await expect(refreshCalendar(payload)).resolves.toEqual({ result: 'refreshed' })
    expect(error).toHaveBeenCalledTimes(1)
    const [message] = error.mock.calls[0] as unknown as [string]
    expect(message).toContain('Couldn’t save the church’s weekly services')
    expect(message).toContain('Connection refused')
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
    expect(asked()).toHaveLength(2)
    google.mockClear()
    expect(await getUpcomingEvents()).not.toBeNull()
    expect(asked()).toEqual([])
  })
})
