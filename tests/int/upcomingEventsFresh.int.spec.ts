import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { CalendarEvent } from '@/google/events'

// The cached read, as Next.js' cache hands it back: set per test
const cache = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('next/cache', () => ({ unstable_cache: () => cache.read }))

const google = vi.hoisted(() => ({ fetchUpcomingEvents: vi.fn() }))
vi.mock('@/google/calendar', () => google)
vi.mock('@/google/config', () => ({ calendarConfigured: () => true }))
vi.mock('payload', () => ({ getPayload: async () => ({ logger: { error: vi.fn() } }) }))
vi.mock('@payload-config', () => ({ default: {} }))

const event = (id: string): CalendarEvent => {
  const start = new Date(Date.now() + 86_400_000)
  return {
    id,
    title: id,
    start: start.toISOString(),
    end: new Date(start.getTime() + 3600_000).toISOString(),
    allDay: false,
  }
}

// What Google gave for the coming weeks
const read = (...events: CalendarEvent[]) => ({
  calendarName: 'Church events',
  from: new Date().toISOString(),
  to: new Date(Date.now() + 120 * 86_400_000).toISOString(),
  events,
  cancellations: [],
})

const MINUTE = 60_000

describe('the upcoming events pages show', () => {
  beforeEach(async () => {
    vi.resetModules()
    cache.read.mockReset()
    google.fetchUpcomingEvents.mockReset()
    // What the server read last outlasts a copy of the modules, as the pages' and the API's share it
    ;(await import('@/google/calendarCache')).forgetCalendarReads()
  })

  it('are the cached ones while the cache is under 15 minutes old', async () => {
    cache.read.mockResolvedValue({ value: read(event('cached')), at: Date.now() - 5 * MINUTE })
    const { getUpcomingEvents } = await import('@/google/upcomingEvents')
    expect((await getUpcomingEvents())?.events.map(({ id }) => id)).toEqual(['cached'])
    expect(google.fetchUpcomingEvents).not.toHaveBeenCalled()
  })

  it('are read afresh when the cache hands back an older read, as after a quiet spell', async () => {
    cache.read.mockResolvedValue({ value: read(), at: Date.now() - 2 * 24 * 60 * MINUTE })
    google.fetchUpcomingEvents.mockResolvedValue(read(event('fresh')))
    const { getUpcomingEvents } = await import('@/google/upcomingEvents')
    expect((await getUpcomingEvents())?.events.map(({ id }) => id)).toEqual(['fresh'])
    expect(google.fetchUpcomingEvents).toHaveBeenCalledTimes(1)
  })

  it('stay the cached ones when that fresh read fails', async () => {
    cache.read.mockResolvedValue({ value: read(event('cached')), at: Date.now() - 20 * MINUTE })
    google.fetchUpcomingEvents.mockRejectedValue(new Error('Google is down'))
    const { getUpcomingEvents } = await import('@/google/upcomingEvents')
    expect((await getUpcomingEvents())?.events.map(({ id }) => id)).toEqual(['cached'])
  })

  it('are tried again a minute after a failed read that left nothing to show', async () => {
    // The cache kept the failure: no events, read 2 minutes ago
    cache.read.mockResolvedValue({ value: null, at: Date.now() - 2 * MINUTE })
    google.fetchUpcomingEvents.mockResolvedValue(read(event('fresh')))
    const { getUpcomingEvents } = await import('@/google/upcomingEvents')
    expect((await getUpcomingEvents())?.events.map(({ id }) => id)).toEqual(['fresh'])
  })

  it('aren’t asked for again within that minute', async () => {
    cache.read.mockResolvedValue({ value: null, at: Date.now() - 20_000 })
    const { getUpcomingEvents } = await import('@/google/upcomingEvents')
    expect(await getUpcomingEvents()).toBeNull()
    expect(google.fetchUpcomingEvents).not.toHaveBeenCalled()
  })
})
