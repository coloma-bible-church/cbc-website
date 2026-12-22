// "Not meeting Wednesday, December 23" under a service's time on the home, About and Contact pages:
// when it shows, for a date canceled on the church's Google Calendar, from the calendar snapshot and
// from the saved copy, and that all three say it as the Events pages do
import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toAboutContent, withAboutDefaults } from '@/AboutPage/data'
import { PhotoRows } from '@/components/PhotoRows'
import { WeeklyServices } from '@/components/Events/WeeklyServices'
import { ContactDetails } from '@/ContactPage/components/ContactDetails'
import { toContactFacts } from '@/ContactPage/data'
import type { CalendarSnapshot } from '@/google/calendar'
import type { CalendarCancellation, CalendarEvent } from '@/google/events'
import { getUpcomingEvents } from '@/google/upcomingEvents'
import { getWeeklyServices, saveWeeklyServices } from '@/google/weeklyServices'
import { ServiceTimes } from '@/HomePage/components/ServiceTimes'
import { toHomeContent } from '@/HomePage/data'
import { HOME_DEFAULTS } from '@/HomePage/defaults'
import { addDays, fromLocal } from '@/utilities/churchTime'
import { seenText } from '../helpers/seenText'

// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}))

// The calendar snapshot as a test sets it: null when Google can't be read
const snapshot = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('@/google/calendarSnapshot', async (original) => ({
  ...(await original<typeof import('@/google/calendarSnapshot')>()),
  getCalendarSnapshot: async () => snapshot.current,
}))

// Payload's key-value store, where the saved copy is
const store = vi.hoisted(() => new Map<string, unknown>())
const payload = vi.hoisted(() => ({
  kv: {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: unknown) =>
      void store.set(key, JSON.parse(JSON.stringify(value))),
  },
  logger: { error: vi.fn(), warn: vi.fn() },
}))
vi.mock('@/utilities/payloadClient', () => ({ payloadClient: async () => payload }))

const HOUR = 3600_000

// A weekly series' dates, an hour long, from `first` for `weeks` weeks
function series(id: string, title: string, first: string, weeks: number, time: string) {
  return Array.from({ length: weeks }, (_, week): CalendarEvent => {
    const day = addDays(first, week * 7)
    const start = fromLocal(day, time).toISOString()
    return {
      id: `${id}_${day}`,
      title,
      start,
      end: new Date(Date.parse(start) + HOUR).toISOString(),
      allDay: false,
      occurrence: { seriesId: id, originalStart: start },
    }
  })
}

const SERIES = [
  series('morning', 'Morning Worship', '2026-10-04', 40, '11:00'),
  series('evening', 'Evening Worship', '2026-10-04', 40, '18:00'),
  series('wednesday', 'Bible Study and Prayer Meeting', '2026-10-07', 40, '18:30'),
].flat()

/** The calendar with these dates of those series deleted, as an editor cancels one */
function calendar(...deleted: string[]): CalendarSnapshot {
  const cancellations: CalendarCancellation[] = []
  const events = SERIES.filter((event) => {
    if (!deleted.includes(event.id)) return true
    cancellations.push({ id: event.id, allDay: false, ...event.occurrence! })
    return false
  })
  return {
    calendarName: 'Church events',
    from: '2024-12-25T05:00:00.000Z',
    to: '2028-01-08T05:00:00.000Z',
    firstYear: 2025,
    events,
    cancellations,
    hidden: [],
  }
}

/** Each service's canceled date as the pages have it at a moment in Coloma */
async function notesAt(day: string, time: string) {
  vi.setSystemTime(fromLocal(day, time))
  const { services } = await getWeeklyServices()
  return Object.fromEntries(
    services.flatMap(({ title, notMeeting }) => (notMeeting ? [[title, notMeeting]] : [])),
  )
}

const WEDNESDAY = 'Bible Study and Prayer Meeting'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(fromLocal('2026-12-14', '10:00'))
  snapshot.current = null
  store.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('when a canceled date is said under its service’s time', () => {
  it('is from the end of the week before’s meeting until the canceled one would have ended', async () => {
    snapshot.current = calendar('wednesday_2026-12-23')
    const note = { [WEDNESDAY]: '2026-12-23' }
    expect(await notesAt('2026-12-16', '19:29')).toEqual({})
    expect(await notesAt('2026-12-16', '19:30')).toEqual(note)
    expect(await notesAt('2026-12-23', '19:29')).toEqual(note)
    expect(await notesAt('2026-12-23', '19:30')).toEqual({})
    expect(await notesAt('2026-12-24', '09:00')).toEqual({})
  })

  it('isn’t said for a cancellation further ahead, which the Events pages show', async () => {
    snapshot.current = calendar('wednesday_2027-01-13')
    expect(await notesAt('2026-12-14', '10:00')).toEqual({})
    expect((await getUpcomingEvents())?.notMeeting).toHaveLength(1)
  })

  it('passes to the second of two weeks running once the first has passed', async () => {
    snapshot.current = calendar('wednesday_2026-12-23', 'wednesday_2026-12-30')
    expect(await notesAt('2026-12-23', '19:29')).toEqual({ [WEDNESDAY]: '2026-12-23' })
    expect(await notesAt('2026-12-23', '19:30')).toEqual({ [WEDNESDAY]: '2026-12-30' })
    expect(await notesAt('2026-12-30', '19:30')).toEqual({})
  })

  it('is said for each canceled service of a day, and only those', async () => {
    snapshot.current = calendar('evening_2026-12-27')
    expect(await notesAt('2026-12-21', '09:00')).toEqual({ 'Evening Worship': '2026-12-27' })
    snapshot.current = calendar('morning_2026-12-27', 'evening_2026-12-27')
    expect(await notesAt('2026-12-21', '09:00')).toEqual({
      'Morning Worship': '2026-12-27',
      'Evening Worship': '2026-12-27',
    })
    // The morning's is over at noon; the evening's isn't
    expect(await notesAt('2026-12-27', '12:00')).toEqual({ 'Evening Worship': '2026-12-27' })
  })

  it('is said for a date retitled “Canceled: …” too', async () => {
    const marked = calendar()
    marked.events = marked.events.map((event) =>
      event.id === 'wednesday_2026-12-23' ? { ...event, canceled: true } : event,
    )
    snapshot.current = marked
    expect(await notesAt('2026-12-21', '09:00')).toEqual({ [WEDNESDAY]: '2026-12-23' })
  })

  it('keeps to the clock when the clocks change between the two weeks', async () => {
    // Clocks go forward on Sunday, March 14, 2027
    snapshot.current = calendar('wednesday_2027-03-17')
    expect(await notesAt('2027-03-10', '19:29')).toEqual({})
    expect(await notesAt('2027-03-10', '19:30')).toEqual({ [WEDNESDAY]: '2027-03-17' })
  })
})

describe('the saved copy, when Google can’t be read', () => {
  it('carries the canceled dates, and drops each note at its date', async () => {
    snapshot.current = calendar('wednesday_2026-12-23', 'wednesday_2026-12-30')
    await expect(saveWeeklyServices(payload as never)).resolves.toBe('saved')
    snapshot.current = null
    expect(await notesAt('2026-12-16', '19:29')).toEqual({})
    expect(await notesAt('2026-12-21', '09:00')).toEqual({ [WEDNESDAY]: '2026-12-23' })
    expect(await notesAt('2026-12-23', '19:30')).toEqual({ [WEDNESDAY]: '2026-12-30' })
    expect(await notesAt('2027-02-01', '09:00')).toEqual({})
  })

  it('is saved again when a date is canceled, or a cancellation undone', async () => {
    const save = () => saveWeeklyServices(payload as never)
    snapshot.current = calendar()
    await expect(save()).resolves.toBe('saved')
    await expect(save()).resolves.toBe('unchanged')
    snapshot.current = calendar('wednesday_2026-12-23')
    await expect(save()).resolves.toBe('saved')
    await expect(save()).resolves.toBe('unchanged')
    snapshot.current = calendar()
    await expect(save()).resolves.toBe('saved')
  })

  it('reads a copy saved before canceled dates were kept in it', async () => {
    store.set('weekly-services', {
      savedAt: '2026-12-13T12:00:00.000Z',
      services: [{ title: WEDNESDAY, weekday: 3, time: '18:30' }],
    })
    expect(await notesAt('2026-12-21', '09:00')).toEqual({})
    expect((await getWeeklyServices()).services).toHaveLength(1)
  })
})

describe('the home, About and Contact pages', () => {
  it('say it in the Events pages’ words, in the service’s own item', async () => {
    vi.setSystemTime(fromLocal('2026-12-21', '09:00'))
    snapshot.current = calendar('wednesday_2026-12-23')
    const { services } = await getWeeklyServices()
    const picture = { src: '/test.jpg', width: 1200, height: 600 }
    const photo = { image: picture, alt: '' }

    const home = toHomeContent({
      home: HOME_DEFAULTS,
      services,
      bulletin: null,
      sermon: null,
      hymns: null,
      photos: { hero: photo, whatToExpect: photo, community: [] },
    })
    const about = toAboutContent({
      about: withAboutDefaults(null),
      weekly: services,
      photos: { hero: photo, services: [photo] },
    })

    const notes = (part: HTMLElement) =>
      [...part.querySelectorAll('time')].map((time) => ({
        item: seenText(time.closest('li')!),
        note: time.closest('p')!.textContent,
        icon: Boolean(time.closest('p')!.querySelector('svg[aria-hidden="true"]')),
      }))
    const events = render(
      createElement(WeeklyServices, {
        services,
        notMeeting: (await getUpcomingEvents())!.notMeeting,
      }),
    ).container
    const words = 'Not meeting Wednesday, December\u00a023'
    expect(events.textContent).toContain(words)

    for (const page of [
      createElement(ServiceTimes, { times: home.serviceTimes }),
      createElement(PhotoRows, { heading: 'Services', id: 'services', rows: about.services }),
      createElement(ContactDetails, {
        intro: [],
        note: [],
        facts: toContactFacts(null, services),
      }),
    ]) {
      const found = notes(render(page).container)
      expect(found).toHaveLength(1)
      expect(found[0].note).toBe(words)
      expect(found[0].icon).toBe(true)
      expect(found[0].item).toContain(WEDNESDAY)
    }
  })
})
