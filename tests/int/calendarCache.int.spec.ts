import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'

import type { CalendarRead } from '@/google/calendar'

// Next.js' data cache: each cached function by its name, with its options, handing back what a
// test sets (or, by default, reading as the cache would when empty)
type Cached = { options: { revalidate?: number; tags?: string[] }; read: Mock }
const nextCache = vi.hoisted(() => ({ byName: new Map<string, Cached>() }))
vi.mock('next/cache', () => ({
  unstable_cache: (
    fn: (...args: unknown[]) => Promise<unknown>,
    keyParts: string[],
    options: Cached['options'],
  ) => {
    const read = vi.fn((...args: unknown[]) => fn(...args))
    // By its name, after the build's id that src/utilities/cache.ts puts first ("dev" here)
    if (keyParts[0] !== 'dev')
      throw new Error(`The key doesn't start with the build's id: ${keyParts}`)
    nextCache.byName.set(keyParts.slice(1).join(','), { options, read })
    return read
  },
}))

const google = vi.hoisted(() => ({
  fetchMonthEvents: vi.fn(),
  fetchFirstEventYear: vi.fn(),
  fetchUpcomingEvents: vi.fn(),
}))
vi.mock('@/google/calendar', () => google)
vi.mock('@/google/config', () => ({ calendarConfigured: () => true }))
const logError = vi.hoisted(() => vi.fn())
vi.mock('payload', () => ({ getPayload: async () => ({ logger: { error: logError } }) }))
vi.mock('@payload-config', () => ({ default: {} }))

const MINUTE = 60_000
const HOUR = 60 * MINUTE

// A month's read with one event in it, named so a test can tell reads apart
const read = (key: string, title: string): CalendarRead => ({
  calendarName: 'Church events',
  from: `${key}-01T05:00:00.000Z`,
  to: `${key}-28T05:00:00.000Z`,
  events: [{ id: title, title, start: `${key}-10`, end: `${key}-10`, allDay: true }],
  cancellations: [],
})

const titles = (arranged: { events: { title: string }[] } | null) =>
  arranged?.events.map(({ title }) => title)

let calendar: typeof import('@/google/monthEvents')
const cached = (name: string) => nextCache.byName.get(name)!

// What the server read last is kept for the whole process, across copies of the modules (as the
// pages' and the API's are), so each test starts by forgetting it
const forgetReads = async () => (await import('@/google/calendarCache')).forgetCalendarReads()

describe('a month’s events', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T15:00:00Z'))
    vi.resetModules()
    nextCache.byName.clear()
    google.fetchMonthEvents.mockReset()
    logError.mockReset()
    await forgetReads()
    calendar = await import('@/google/monthEvents')
    return () => vi.useRealTimers()
  })

  it('are kept 15 minutes, past months as well as this month and those to come', () => {
    expect(cached('google-calendar-month').options).toEqual({
      tags: ['google-calendar'],
      revalidate: 15 * 60,
    })
    expect(nextCache.byName.has('google-calendar-past-month')).toBe(false)
  })

  it('come from the cache for a past month read minutes ago', async () => {
    cached('google-calendar-month').read.mockResolvedValue({
      value: read('2026-11', 'Thanksgiving dinner'),
      at: Date.now() - 5 * MINUTE,
    })
    expect(titles(await calendar.getMonthEvents('2026-11'))).toEqual(['Thanksgiving dinner'])
    expect(cached('google-calendar-month').read).toHaveBeenCalledWith('2026-11')
    expect(google.fetchMonthEvents).not.toHaveBeenCalled()
  })

  it('are read afresh for a past month once the cache’s copy is over 15 minutes old', async () => {
    // As when an editor moved the weekly services' start back, and November still had the old read
    cached('google-calendar-month').read.mockResolvedValue({
      value: read('2026-11', 'Old'),
      at: Date.now() - 5 * HOUR,
    })
    google.fetchMonthEvents.mockResolvedValue(read('2026-11', 'Thanksgiving dinner'))
    expect(titles(await calendar.getMonthEvents('2026-11'))).toEqual(['Thanksgiving dinner'])
    expect(google.fetchMonthEvents).toHaveBeenCalledWith('2026-11')
  })

  it('are read afresh for this month once the cache’s copy is over 15 minutes old', async () => {
    cached('google-calendar-month').read.mockResolvedValue({
      value: read('2026-12', 'Old'),
      at: Date.now() - 20 * MINUTE,
    })
    google.fetchMonthEvents.mockResolvedValue(read('2026-12', 'Carol sing'))
    expect(titles(await calendar.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(google.fetchMonthEvents).toHaveBeenCalledWith('2026-12')
    // The next visitor gets that read, without asking Google again
    expect(titles(await calendar.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(google.fetchMonthEvents).toHaveBeenCalledTimes(1)
    // Next month comes from the same 15-minute cache
    await calendar.getMonthEvents('2027-01')
    expect(cached('google-calendar-month').read).toHaveBeenLastCalledWith('2027-01')
  })

  it('try Google again a minute after a past month couldn’t be read, not a day', async () => {
    const pastMonths = cached('google-calendar-month').read
    pastMonths.mockResolvedValue({ value: null, at: Date.now() - 30_000 })
    await expect(calendar.getMonthEvents('2026-10')).resolves.toBeNull()
    expect(google.fetchMonthEvents).not.toHaveBeenCalled()

    pastMonths.mockResolvedValue({ value: null, at: Date.now() - 2 * MINUTE })
    google.fetchMonthEvents.mockRejectedValueOnce(new Error('Google is down'))
    await expect(calendar.getMonthEvents('2026-10')).resolves.toBeNull()
    expect(logError).toHaveBeenCalledTimes(1)
    // Not again at once, for every visitor
    await expect(calendar.getMonthEvents('2026-10')).resolves.toBeNull()
    expect(google.fetchMonthEvents).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 2 * MINUTE)
    google.fetchMonthEvents.mockResolvedValueOnce(read('2026-10', 'Harvest party'))
    expect(titles(await calendar.getMonthEvents('2026-10'))).toEqual(['Harvest party'])
  })
})

describe('the years the events pages cover', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T15:00:00Z'))
    vi.resetModules()
    nextCache.byName.clear()
    google.fetchFirstEventYear.mockReset()
    await forgetReads()
    calendar = await import('@/google/monthEvents')
    return () => vi.useRealTimers()
  })

  it('start with the calendar’s first event, and end next year', async () => {
    google.fetchFirstEventYear.mockResolvedValue(2025)
    await expect(calendar.getEventYears()).resolves.toEqual({ first: 2025, last: 2027 })
    expect(cached('google-calendar-first-year').options.revalidate).toBe(15 * 60)
  })

  it('start this year when Google can’t say', async () => {
    google.fetchFirstEventYear.mockRejectedValue(new Error('Google is down'))
    await expect(calendar.getEventYears()).resolves.toEqual({ first: 2026, last: 2027 })
  })
})

describe('the refresh job’s reads', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T15:00:00Z'))
    vi.resetModules()
    nextCache.byName.clear()
    google.fetchMonthEvents.mockReset()
    google.fetchFirstEventYear.mockReset()
    google.fetchUpcomingEvents.mockReset()
    logError.mockReset()
    await forgetReads()
    calendar = await import('@/google/monthEvents')
    return () => vi.useRealTimers()
  })

  it('are what pages show next, without the data cache or Google', async () => {
    google.fetchMonthEvents.mockResolvedValueOnce(read('2026-12', 'Carol sing'))
    await expect(calendar.refreshMonthEvents('2026-12')).resolves.toEqual({ ok: true })
    vi.setSystemTime(Date.now() + 14 * MINUTE)
    expect(titles(await calendar.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(cached('google-calendar-month').read).not.toHaveBeenCalled()
    expect(google.fetchMonthEvents).toHaveBeenCalledTimes(1)
  })

  it('reach the pages’ copy of the module: Next.js builds the pages and the API apart', async () => {
    google.fetchMonthEvents.mockResolvedValueOnce(read('2026-12', 'Carol sing'))
    // The coming weeks, from the 14th
    google.fetchUpcomingEvents.mockResolvedValueOnce({
      ...read('2026-12', 'Carol sing'),
      events: [
        { id: 'carols', title: 'Carol sing', start: '2026-12-20', end: '2026-12-20', allDay: true },
      ],
    })
    google.fetchFirstEventYear.mockResolvedValueOnce(2025)
    // As the jobs endpoint, in the API's copy of the modules
    await calendar.refreshMonthEvents('2026-12')
    await calendar.refreshEventYears()
    await (await import('@/google/upcomingEvents')).refreshUpcomingEvents()
    // A page, in a copy of its own
    vi.resetModules()
    const pages = await import('@/google/monthEvents')
    const upcoming = await import('@/google/upcomingEvents')
    expect(titles(await pages.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    await expect(pages.getEventYears()).resolves.toEqual({ first: 2025, last: 2027 })
    expect((await upcoming.getUpcomingEvents())?.events.map(({ title }) => title)).toEqual([
      'Carol sing',
    ])
    expect(google.fetchMonthEvents).toHaveBeenCalledTimes(1)
    expect(google.fetchFirstEventYear).toHaveBeenCalledTimes(1)
    expect(google.fetchUpcomingEvents).toHaveBeenCalledTimes(1)
  })

  it('are read afresh by a page once over 15 minutes old, as when the jobs have stopped', async () => {
    google.fetchMonthEvents.mockResolvedValueOnce(read('2026-12', 'Old'))
    await calendar.refreshMonthEvents('2026-12')
    vi.setSystemTime(Date.now() + 16 * MINUTE)
    cached('google-calendar-month').read.mockResolvedValue({
      value: read('2026-12', 'Old'),
      at: Date.now() - 16 * MINUTE,
    })
    google.fetchMonthEvents.mockResolvedValueOnce(read('2026-12', 'Carol sing'))
    expect(titles(await calendar.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(google.fetchMonthEvents).toHaveBeenCalledTimes(2)
  })

  it('say why one failed, log nothing themselves, and leave pages what was read before', async () => {
    google.fetchMonthEvents.mockResolvedValueOnce(read('2026-12', 'Carol sing'))
    await calendar.refreshMonthEvents('2026-12')
    vi.setSystemTime(Date.now() + 20 * MINUTE)
    google.fetchMonthEvents.mockRejectedValueOnce(new Error('Google: HTTP 503 Backend Error'))
    await expect(calendar.refreshMonthEvents('2026-12')).resolves.toEqual({
      ok: false,
      error: 'Google: HTTP 503 Backend Error',
    })
    expect(logError).not.toHaveBeenCalled()
    // The page keeps the last read, without asking Google again so soon after the job did
    cached('google-calendar-month').read.mockResolvedValue({
      value: read('2026-12', 'Carol sing'),
      at: Date.now() - 20 * MINUTE,
    })
    expect(titles(await calendar.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(google.fetchMonthEvents).toHaveBeenCalledTimes(2)
  })
})
