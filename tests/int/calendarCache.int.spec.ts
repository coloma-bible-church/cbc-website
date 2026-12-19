import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'

import type { CalendarRead, CalendarSnapshot } from '@/google/calendar'
import type { CalendarEvent } from '@/google/events'

// Next.js' data cache: each cached function by its name, with its options, handing back what a
// test sets, or else what it read the first time it was asked, however old, as the cache does (the
// calendar's reads check how old themselves)
type Cached = { options: { revalidate?: number; tags?: string[] }; read: Mock }
const nextCache = vi.hoisted(() => ({ byName: new Map<string, Cached>() }))
vi.mock('next/cache', () => ({
  unstable_cache: (
    fn: (...args: unknown[]) => Promise<unknown>,
    keyParts: string[],
    options: Cached['options'],
  ) => {
    const held = new Map<string, Promise<unknown>>()
    const read = vi.fn((...args: unknown[]) => {
      const key = JSON.stringify(args)
      if (!held.has(key)) held.set(key, fn(...args))
      return held.get(key)
    })
    // By its name, after the build's id that src/utilities/cache.ts puts first ("dev" here)
    if (keyParts[0] !== 'dev')
      throw new Error(`The key doesn't start with the build's id: ${keyParts}`)
    nextCache.byName.set(keyParts.slice(1).join(','), { options, read })
    return read
  },
}))

// Google, as the calendar's reads go to it; the spans they're for are the real ones
const google = vi.hoisted(() => ({ fetchCalendarSnapshot: vi.fn(), fetchMonthEvents: vi.fn() }))
vi.mock('@/google/calendar', async (original) => ({
  ...(await original<typeof import('@/google/calendar')>()),
  ...google,
}))
vi.mock('@/google/config', async (original) => ({
  ...(await original<typeof import('@/google/config')>()),
  calendarConfigured: () => true,
}))
const logError = vi.hoisted(() => vi.fn())
vi.mock('payload', () => ({ getPayload: async () => ({ logger: { error: logError } }) }))
vi.mock('@payload-config', () => ({ default: {} }))

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// Monday, December 14, 2026, 10 AM in Coloma
const NOW = new Date('2026-12-14T15:00:00Z')

const event = (title: string, day: string): CalendarEvent => ({
  id: title,
  title,
  start: day,
  end: day,
  allDay: true,
})

// The snapshot, as Google gave it: 2025 through 2027, a week more either side, with one event on
// the 20th, named so a test can tell reads apart
const snapshot = (title: string, ...more: CalendarEvent[]): CalendarSnapshot => ({
  calendarName: 'Church events',
  from: '2024-12-25T05:00:00.000Z',
  to: '2028-01-08T05:00:00.000Z',
  events: [event(title, '2026-12-20'), ...more],
  cancellations: [],
  firstYear: 2023,
})

// A month's own read, with one event in it
const monthRead = (key: string, title: string): CalendarRead => ({
  calendarName: 'Church events',
  from: `${key}-01T05:00:00.000Z`,
  to: `${key}-28T05:00:00.000Z`,
  events: [event(title, `${key}-10`)],
  cancellations: [],
})

const titles = (arranged: { events: { title: string }[] } | null) =>
  arranged?.events.map(({ title }) => title)

let months: typeof import('@/google/monthEvents')
let upcoming: typeof import('@/google/upcomingEvents')
let snapshots: typeof import('@/google/calendarSnapshot')
const cached = (name: string) => nextCache.byName.get(name)!
const snapshotCache = () => cached('google-calendar-snapshot')

// What the server read last is kept for the whole process, across copies of the modules (as the
// pages' and the API's are): forgotten as each test starts, and as after a restart
const forgetReads = async () => (await import('@/google/calendarCache')).forgetCalendarReads()

// Fresh copies of the modules, as each test starts
async function load() {
  vi.resetModules()
  nextCache.byName.clear()
  await forgetReads()
  months = await import('@/google/monthEvents')
  upcoming = await import('@/google/upcomingEvents')
  snapshots = await import('@/google/calendarSnapshot')
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  google.fetchCalendarSnapshot.mockReset()
  google.fetchMonthEvents.mockReset()
  logError.mockReset()
  await load()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the calendar snapshot', () => {
  it('is the one copy of the calendar the events pages keep, for 15 minutes', () => {
    expect(snapshotCache().options).toEqual({ tags: ['google-calendar'], revalidate: 15 * 60 })
    // No copies of their own for the coming weeks, this year's months or the first year
    expect([...nextCache.byName.keys()].sort()).toEqual([
      'google-calendar-month',
      'google-calendar-snapshot',
    ])
  })

  it('comes from the cache when read minutes ago, for every events page', async () => {
    snapshotCache().read.mockResolvedValue({
      value: snapshot('Carol sing'),
      readAt: Date.now() - 5 * MINUTE,
      at: Date.now() - 5 * MINUTE,
    })
    expect(titles(await upcoming.getUpcomingEvents())).toEqual(['Carol sing'])
    expect(titles(await months.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    // A month that's past, one of last year, and one of next year: the snapshot holds them all
    expect(titles(await months.getMonthEvents('2026-11'))).toEqual([])
    expect(titles(await months.getMonthEvents('2025-01'))).toEqual([])
    expect(titles(await months.getMonthEvents('2027-12'))).toEqual([])
    await expect(months.getEventYears()).resolves.toEqual({ first: 2023, last: 2027 })
    expect(snapshotCache().read).toHaveBeenCalledWith('whole')
    expect(google.fetchCalendarSnapshot).not.toHaveBeenCalled()
    expect(google.fetchMonthEvents).not.toHaveBeenCalled()
  })

  it('is read afresh, whole, once the cache’s copy is over 15 minutes old', async () => {
    snapshotCache().read.mockResolvedValue({
      value: snapshot('Old'),
      readAt: Date.now() - 20 * MINUTE,
      at: Date.now() - 20 * MINUTE,
    })
    google.fetchCalendarSnapshot.mockResolvedValue(snapshot('Carol sing'))
    expect(titles(await months.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    // The next visitor, on any events page, gets that read without asking Google again
    expect(titles(await upcoming.getUpcomingEvents())).toEqual(['Carol sing'])
    expect(titles(await months.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(1)
  })

  it('is read afresh when the cache hands back a much older one, as after a quiet spell', async () => {
    snapshotCache().read.mockResolvedValue({
      value: snapshot('Old'),
      readAt: Date.now() - 2 * DAY,
      at: Date.now() - 2 * DAY,
    })
    google.fetchCalendarSnapshot.mockResolvedValue(snapshot('Carol sing'))
    expect(titles(await upcoming.getUpcomingEvents())).toEqual(['Carol sing'])
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(1)
  })

  it('is read once however many pages need it at once', async () => {
    let answer: (value: CalendarSnapshot) => void = () => undefined
    google.fetchCalendarSnapshot.mockReturnValue(
      new Promise<CalendarSnapshot>((resolve) => (answer = resolve)),
    )
    // A year's page (its twelve months), /events, a month's page and the refresh job, together
    const year = Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        months.getMonthEvents(`2026-${String(index + 1).padStart(2, '0')}`),
      ),
    )
    const coming = upcoming.getUpcomingEvents()
    const january = months.getMonthEvents('2027-01')
    const refreshed = snapshots.refreshCalendarSnapshot()
    answer(snapshot('Carol sing'))
    expect((await year).map(titles).at(-1)).toEqual(['Carol sing'])
    expect(titles(await coming)).toEqual(['Carol sing'])
    expect(titles(await january)).toEqual([])
    await expect(refreshed).resolves.toEqual({ ok: true })
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(1)

    // Once that read is done, the next starts afresh
    vi.setSystemTime(Date.now() + 5 * MINUTE)
    google.fetchCalendarSnapshot.mockResolvedValue(snapshot('Nativity play'))
    await snapshots.refreshCalendarSnapshot()
    expect(titles(await upcoming.getUpcomingEvents())).toEqual(['Nativity play'])
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(2)
  })

  it('is kept while Google can’t be reached, up to a day, then pages say they can’t show it', async () => {
    google.fetchCalendarSnapshot.mockResolvedValueOnce(snapshot('Carol sing'))
    await snapshots.refreshCalendarSnapshot()
    google.fetchCalendarSnapshot.mockRejectedValue(new Error('Google: HTTP 503 Backend Error'))

    // Over 15 minutes later, with the jobs stopped: the first page asks Google, which fails
    vi.setSystemTime(Date.now() + 16 * MINUTE)
    expect(titles(await upcoming.getUpcomingEvents())).toEqual(['Carol sing'])
    expect(titles(await months.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(logError).toHaveBeenCalledTimes(1)
    expect(String(logError.mock.calls[0][0])).toContain('HTTP 503')
    // Not asked again at once, for every visitor
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(2)

    // Hours later, still the last read
    vi.setSystemTime(NOW.getTime() + 23 * HOUR)
    expect(titles(await months.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    // A day after it was read, none: every events page says it can't show the calendar
    vi.setSystemTime(NOW.getTime() + DAY + MINUTE)
    await expect(upcoming.getUpcomingEvents()).resolves.toBeNull()
    await expect(months.getMonthEvents('2026-12')).resolves.toBeNull()
    // A month it would hold isn't read on its own meanwhile
    expect(google.fetchMonthEvents).not.toHaveBeenCalled()
    // The years go from this year until the calendar can be read
    await expect(months.getEventYears()).resolves.toEqual({ first: 2026, last: 2027 })
  })

  it('is tried again a minute after a failed read that left nothing to show', async () => {
    google.fetchCalendarSnapshot.mockRejectedValueOnce(new Error('Google is down'))
    await expect(upcoming.getUpcomingEvents()).resolves.toBeNull()
    await expect(months.getMonthEvents('2026-12')).resolves.toBeNull()
    expect(logError).toHaveBeenCalledTimes(1)
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(1)

    // The cache kept the failure: none, for a minute
    vi.setSystemTime(Date.now() + 30_000)
    await expect(upcoming.getUpcomingEvents()).resolves.toBeNull()
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 90_000)
    google.fetchCalendarSnapshot.mockResolvedValueOnce(snapshot('Carol sing'))
    expect(titles(await upcoming.getUpcomingEvents())).toEqual(['Carol sing'])
  })

  it('shows the cache’s copy while Google fails only up to a day old, as after a restart', async () => {
    // The server's memory is empty, as after a restart; the cache has a copy from before it
    google.fetchCalendarSnapshot.mockRejectedValue(new Error('Google is down'))
    snapshotCache().read.mockResolvedValue({
      value: snapshot('Carol sing'),
      readAt: Date.now() - 20 * HOUR,
      at: Date.now() - 20 * HOUR,
    })
    expect(titles(await upcoming.getUpcomingEvents())).toEqual(['Carol sing'])

    await forgetReads()
    snapshotCache().read.mockResolvedValue({
      value: snapshot('Carol sing'),
      readAt: Date.now() - 2 * DAY,
      at: Date.now() - 2 * DAY,
    })
    await expect(upcoming.getUpcomingEvents()).resolves.toBeNull()
  })
})

describe('the refresh job’s reads', () => {
  it('are what every events page shows next, without the data cache or Google', async () => {
    google.fetchCalendarSnapshot.mockResolvedValueOnce(snapshot('Carol sing'))
    await expect(snapshots.refreshCalendarSnapshot()).resolves.toEqual({ ok: true })
    vi.setSystemTime(Date.now() + 14 * MINUTE)
    expect(titles(await months.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(titles(await upcoming.getUpcomingEvents())).toEqual(['Carol sing'])
    await expect(months.getEventYears()).resolves.toEqual({ first: 2023, last: 2027 })
    expect(snapshotCache().read).not.toHaveBeenCalled()
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(1)
  })

  it('reach the pages’ copy of the modules: Next.js builds the pages and the API apart', async () => {
    google.fetchCalendarSnapshot.mockResolvedValueOnce(snapshot('Carol sing'))
    // As the jobs endpoint, in the API's copy of the modules
    await snapshots.refreshCalendarSnapshot()
    // A page, in a copy of its own
    vi.resetModules()
    const pages = await import('@/google/monthEvents')
    const coming = await import('@/google/upcomingEvents')
    expect(titles(await pages.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(titles(await coming.getUpcomingEvents())).toEqual(['Carol sing'])
    await expect(pages.getEventYears()).resolves.toEqual({ first: 2023, last: 2027 })
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(1)
  })

  it('are read afresh by a page once over 15 minutes old, as when the jobs have stopped', async () => {
    google.fetchCalendarSnapshot.mockResolvedValueOnce(snapshot('Old'))
    await snapshots.refreshCalendarSnapshot()
    vi.setSystemTime(Date.now() + 16 * MINUTE)
    snapshotCache().read.mockResolvedValue({
      value: snapshot('Old'),
      readAt: Date.now() - 16 * MINUTE,
      at: Date.now() - 16 * MINUTE,
    })
    google.fetchCalendarSnapshot.mockResolvedValueOnce(snapshot('Carol sing'))
    expect(titles(await months.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(2)
  })

  it('say why one failed, log nothing themselves, and leave pages what was read before', async () => {
    google.fetchCalendarSnapshot.mockResolvedValueOnce(snapshot('Carol sing'))
    await snapshots.refreshCalendarSnapshot()
    vi.setSystemTime(Date.now() + 20 * MINUTE)
    google.fetchCalendarSnapshot.mockRejectedValueOnce(new Error('Google: HTTP 503 Backend Error'))
    await expect(snapshots.refreshCalendarSnapshot()).resolves.toEqual({
      ok: false,
      error: 'Google: HTTP 503 Backend Error',
    })
    expect(logError).not.toHaveBeenCalled()
    // The page keeps the last read, without asking Google again so soon after the job did
    snapshotCache().read.mockResolvedValue({
      value: snapshot('Carol sing'),
      readAt: Date.now() - 20 * MINUTE,
      at: Date.now() - 20 * MINUTE,
    })
    expect(titles(await months.getMonthEvents('2026-12'))).toEqual(['Carol sing'])
    expect(google.fetchCalendarSnapshot).toHaveBeenCalledTimes(2)
  })
})

describe('a month older than the snapshot', () => {
  beforeEach(async () => {
    google.fetchCalendarSnapshot.mockResolvedValue(snapshot('Carol sing'))
    await snapshots.refreshCalendarSnapshot()
  })

  it('is read on its own, and kept 15 minutes', async () => {
    expect(cached('google-calendar-month').options).toEqual({
      tags: ['google-calendar'],
      revalidate: 15 * 60,
    })
    google.fetchMonthEvents.mockResolvedValue(monthRead('2024-11', 'Thanksgiving dinner'))
    expect(titles(await months.getMonthEvents('2024-11'))).toEqual(['Thanksgiving dinner'])
    expect(google.fetchMonthEvents).toHaveBeenCalledWith('2024-11')
    // The next visitor gets that read
    expect(titles(await months.getMonthEvents('2024-11'))).toEqual(['Thanksgiving dinner'])
    expect(google.fetchMonthEvents).toHaveBeenCalledTimes(1)
    // Read again once the cache's copy is over 15 minutes old
    vi.setSystemTime(Date.now() + 16 * MINUTE)
    cached('google-calendar-month').read.mockResolvedValue({
      value: monthRead('2024-11', 'Thanksgiving dinner'),
      readAt: Date.now() - 16 * MINUTE,
      at: Date.now() - 16 * MINUTE,
    })
    google.fetchMonthEvents.mockResolvedValue(monthRead('2024-11', 'Harvest supper'))
    expect(titles(await months.getMonthEvents('2024-11'))).toEqual(['Harvest supper'])
  })

  it('is read on its own even while the snapshot can’t be', async () => {
    await forgetReads()
    google.fetchCalendarSnapshot.mockRejectedValue(new Error('Google is down'))
    google.fetchMonthEvents.mockResolvedValue(monthRead('2024-11', 'Thanksgiving dinner'))
    expect(titles(await months.getMonthEvents('2024-11'))).toEqual(['Thanksgiving dinner'])
  })

  it('includes next year’s months for the minutes after New Year until the snapshot is read again', async () => {
    // Read 2 minutes before midnight on New Year's Eve in Coloma
    vi.setSystemTime(new Date('2027-01-01T04:58:00Z'))
    await snapshots.refreshCalendarSnapshot()
    // 2027 in Coloma: 2028 is now next year, which that snapshot doesn't hold
    vi.setSystemTime(new Date('2027-01-01T05:02:00Z'))
    google.fetchMonthEvents.mockResolvedValue(monthRead('2028-01', 'New Year’s Day brunch'))
    expect(titles(await months.getMonthEvents('2028-01'))).toEqual(['New Year’s Day brunch'])
    // The snapshot's own months still come from it
    expect(titles(await months.getMonthEvents('2027-12'))).toEqual([])
    expect(google.fetchMonthEvents).toHaveBeenCalledTimes(1)
  })
})
