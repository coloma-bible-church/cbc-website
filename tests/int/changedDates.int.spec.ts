// "Wednesday, December 30 moved to Thursday, December 31, 6:30 pm" and "Sunday, December 27 at
// Hagar Park" under a service's time: which dates of the church's Google Calendar are said to be
// moved or elsewhere, in what words, when, and from the saved copy too
import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toServiceTime } from '@/AboutPage/data'
import { WeeklyServices } from '@/components/Events/WeeklyServices'
import { ServiceTimeList } from '@/components/ServiceTimes'
import { arrangeEvents, changeOf, combineMonths, withinSpan } from '@/events/arrange'
import { newPlace } from '@/events/location'
import type { CalendarSnapshot } from '@/google/calendar'
import type { CalendarEvent } from '@/google/events'
import { getUpcomingEvents } from '@/google/upcomingEvents'
import { getWeeklyServices, saveWeeklyServices } from '@/google/weeklyServices'
import { DEFAULT_ADDRESS } from '@/SiteSettings/format'
import { addDays, fromLocal } from '@/utilities/churchTime'
import { seenText } from '../helpers/seenText'

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}))

const snapshot = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('@/google/calendarSnapshot', async (original) => ({
  ...(await original<typeof import('@/google/calendarSnapshot')>()),
  getCalendarSnapshot: async () => snapshot.current,
}))

const store = vi.hoisted(() => new Map<string, unknown>())
const payload = vi.hoisted(() => ({
  findGlobal: async () => ({}),
  kv: {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: unknown) =>
      void store.set(key, JSON.parse(JSON.stringify(value))),
  },
  logger: { error: vi.fn(), warn: vi.fn() },
}))
vi.mock('@/utilities/payloadClient', () => ({ payloadClient: async () => payload }))

const HOUR = 3600_000
const WEDNESDAY = 'Bible Study and Prayer Meeting'

// A weekly series' dates, an hour long, from `first` for `weeks` weeks
function series(id: string, title: string, first: string, weeks: number, time: string) {
  return Array.from({ length: weeks }, (_, week): CalendarEvent => {
    const start = fromLocal(addDays(first, week * 7), time).toISOString()
    return {
      id: `${id}_${addDays(first, week * 7)}`,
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
  series('wednesday', WEDNESDAY, '2026-10-07', 40, '18:30'),
].flat()

type Edit = { day?: string; time?: string; location?: string; title?: string; canceled?: boolean }

/** The calendar with "This event" edits made to some dates, by their ids */
function calendar(edits: Record<string, Edit> = {}): CalendarSnapshot {
  const events = SERIES.map((event) => {
    const edit = edits[event.id]
    if (!edit) return event
    const { day, time, ...rest } = edit
    const [, due] = event.id.split('_')
    const usual = new Date(event.start).toLocaleTimeString('en-GB', {
      timeZone: 'America/Detroit',
      hour: '2-digit',
      minute: '2-digit',
    })
    const start = fromLocal(day ?? due, time ?? usual).toISOString()
    return { ...event, ...rest, start, end: new Date(Date.parse(start) + HOUR).toISOString() }
  })
  return {
    calendarName: 'Church events',
    from: '2024-12-25T05:00:00.000Z',
    to: '2028-01-08T05:00:00.000Z',
    firstYear: 2025,
    events,
    cancellations: [],
    hidden: [],
  }
}

/** Each service's notes, as the pages write them, at a moment in Coloma */
async function notesAt(day: string, time: string) {
  vi.setSystemTime(fromLocal(day, time))
  const { services } = await getWeeklyServices()
  const { container } = render(
    createElement(ServiceTimeList, { services: services.map(toServiceTime) }),
  )
  const notes = [...container.querySelectorAll('p')].map((note) => {
    const words = note.cloneNode(true) as HTMLElement
    words.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove())
    return words.textContent!.replace(/\s+/g, ' ').trim()
  })
  cleanup()
  return notes
}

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

describe('a moved date', () => {
  it('to another day is said from the week before until both its times are over', async () => {
    snapshot.current = calendar({ 'wednesday_2026-12-30': { day: '2026-12-31' } })
    const note = ['Wednesday, December 30 moved to Thursday, December 31, 6:30 pm']
    expect(await notesAt('2026-12-23', '19:29')).toEqual([])
    expect(await notesAt('2026-12-23', '19:30')).toEqual(note)
    expect(await notesAt('2026-12-31', '19:29')).toEqual(note)
    expect(await notesAt('2026-12-31', '19:30')).toEqual([])
  })

  it('to an earlier day is still said until the usual time would have ended', async () => {
    snapshot.current = calendar({ 'wednesday_2026-12-30': { day: '2026-12-29' } })
    const note = ['Wednesday, December 30 moved to Tuesday, December 29, 6:30 pm']
    expect(await notesAt('2026-12-30', '19:29')).toEqual(note)
    expect(await notesAt('2026-12-30', '19:30')).toEqual([])
    // /events keeps it under "Every week" too, though no longer in its list
    vi.setSystemTime(fromLocal('2026-12-30', '09:00'))
    const upcoming = (await getUpcomingEvents())!
    expect(upcoming.changes).toHaveLength(1)
    expect(upcoming.events).toEqual([])
    expect(upcoming.weekly).toHaveLength(3)
  })

  it('to another time that day says the time alone', async () => {
    snapshot.current = calendar({ 'morning_2026-12-27': { time: '10:00' } })
    expect(await notesAt('2026-12-21', '09:00')).toEqual(['Sunday, December 27 moved to 10:00 am'])
    expect(await notesAt('2026-12-27', '11:59')).toHaveLength(1)
    expect(await notesAt('2026-12-27', '12:00')).toEqual([])
  })

  it('past the next regular one, into another year, is said beside the next change', async () => {
    snapshot.current = calendar({
      'wednesday_2026-12-23': { day: '2027-01-08' },
      'wednesday_2026-12-30': { time: '19:00' },
    })
    const far = 'Wednesday, December 23 moved to Friday, January 8, 2027, 6:30 pm'
    expect(await notesAt('2026-12-21', '09:00')).toEqual([far])
    expect(await notesAt('2026-12-24', '09:00')).toEqual([
      far,
      'Wednesday, December 30 moved to 7:00 pm',
    ])
  })

  it('that’s also marked Canceled says only that the usual day is off', async () => {
    snapshot.current = calendar({
      'wednesday_2026-12-30': { day: '2026-12-31', canceled: true },
    })
    expect(await notesAt('2026-12-28', '09:00')).toEqual(['Not meeting Wednesday, December 30'])
  })

  it('is said for a retitled date too', async () => {
    snapshot.current = calendar({
      'morning_2026-12-27': { time: '10:00', title: 'Christmas Service' },
    })
    expect(await notesAt('2026-12-21', '09:00')).toEqual(['Sunday, December 27 moved to 10:00 am'])
  })

  it('that was a stopping service’s last is said until the new time is over', async () => {
    const all = calendar({ 'wednesday_2026-12-30': { day: '2026-12-31' } })
    all.events = all.events.filter(
      ({ occurrence }) =>
        occurrence!.seriesId !== 'wednesday' || occurrence!.originalStart < '2027-01-01',
    )
    snapshot.current = all
    expect(await notesAt('2026-12-31', '09:00')).toEqual([
      'Wednesday, December 30 moved to Thursday, December 31, 6:30 pm',
    ])
  })

  it.each([
    ['later that day', { time: '20:00' }, '2026-12-30', 'Wednesday, December 30 moved to 8:00 pm'],
    [
      'to a later time the next day',
      { day: '2026-12-31', time: '20:00' },
      '2026-12-31',
      'Wednesday, December 30 moved to Thursday, December 31, 8:00 pm',
    ],
  ])(
    'keeps a stopping service until its last date, moved %s, begins',
    async (_, edit, day, note) => {
      const all = calendar({ 'wednesday_2026-12-30': edit })
      all.events = all.events.filter(
        ({ occurrence }) =>
          occurrence!.seriesId !== 'wednesday' || occurrence!.originalStart < '2027-01-01',
      )
      snapshot.current = all
      expect(await notesAt(day, '19:00')).toEqual([note])
      expect((await getWeeklyServices()).services).toHaveLength(3)
      await saveWeeklyServices(payload as never)
      snapshot.current = null
      expect(await notesAt(day, '19:59')).toEqual([note])
      await notesAt(day, '20:00')
      expect((await getWeeklyServices()).services).toHaveLength(2)
    },
  )

  it('keeps to the clock when the clocks change', async () => {
    snapshot.current = calendar({ 'wednesday_2027-03-17': { day: '2027-03-18' } })
    expect(await notesAt('2027-03-10', '19:29')).toEqual([])
    expect(await notesAt('2027-03-10', '19:30')).toHaveLength(1)
  })

  it('is in the notes of both months it’s moved between, and once in the year', () => {
    const { events } = calendar({ 'wednesday_2026-12-30': { day: '2027-01-01' } })
    const items = { events, cancellations: [] }
    const month = (from: string, to: string) => {
      const span = {
        from: fromLocal(from, '00:00').toISOString(),
        to: fromLocal(to, '00:00').toISOString(),
      }
      return withinSpan(arrangeEvents(items, span), span)
    }
    const months = [month('2026-12-01', '2027-01-01'), month('2027-01-01', '2027-02-01')]
    expect(months.map(({ changes }) => changes.length)).toEqual([1, 1])
    expect(combineMonths(months).changes).toHaveLength(1)
  })
})

describe('a date at another place', () => {
  it('is said until the meeting ends, and listed with its place', async () => {
    snapshot.current = calendar({ 'morning_2026-12-27': { location: 'Hagar Park' } })
    const note = ['Sunday, December 27 at Hagar Park']
    expect(await notesAt('2026-12-21', '09:00')).toEqual(note)
    expect(await notesAt('2026-12-27', '11:59')).toEqual(note)
    expect(await notesAt('2026-12-27', '12:00')).toEqual([])
    vi.setSystemTime(fromLocal('2026-12-21', '09:00'))
    expect((await getUpcomingEvents())!.events.map(({ location }) => location)).toEqual([
      'Hagar Park',
    ])
  })

  it('is said with a move, and online', async () => {
    snapshot.current = calendar({
      'morning_2026-12-27': { time: '10:00', location: 'Hagar Park' },
      'evening_2026-12-27': { location: 'https://example.com/meet' },
    })
    expect(await notesAt('2026-12-21', '09:00')).toEqual([
      'Sunday, December 27 moved to 10:00 am at Hagar Park',
      'Sunday, December 27 online',
    ])
  })

  it('names a place without its street address, linked to directions', () => {
    const place = newPlace(
      'Hagar Park, 100 Lake Road, Coloma, MI 49038',
      [undefined],
      DEFAULT_ADDRESS,
    )
    expect(place).toMatchObject({ kind: 'place', name: 'Hagar Park' })
    expect(place!.href).toContain('query=Hagar%20Park%2C%20100')
  })

  it.each([
    '',
    'Coloma Bible Church',
    'coloma bible church.',
    '211 Wilson St, Coloma, MI 49038',
    '211 Wilson Street, Coloma',
    'Coloma Bible Church, 211 Wilson St, Coloma, MI 49038, USA',
    'Coloma Bible Church, 211 Wilson Street, Coloma, Michigan 49038',
    '211 Wilson St, Coloma, Michigan 49038, United States',
    'Coloma Bible Church, 211 Wilson St, Coloma, MI 49038-1234',
    'Coloma Bible Church, 211 Wilson St, Coloma, MI 49038, US',
    'Coloma Bible Church, 211 Wilson St., Coloma MI',
    'Coloma Bible Church, 211 N Wilson St, Coloma, MI 49038',
    '211 N. Wilson St, Coloma',
    'Coloma Bible Church, Wilson Street, Coloma, MI',
    'Coloma Bible Church, Coloma, Michigan',
    'Coloma Bible Church (CBC)',
    'Coloma Bible Church of Coloma',
  ])('isn’t the church written as “%s”', (location) => {
    expect(newPlace(location, [undefined, undefined], DEFAULT_ADDRESS)).toBeUndefined()
    const usual = 'Coloma Bible Church, 211 Wilson St, Coloma, MI 49038'
    expect(newPlace(location, [usual, usual], DEFAULT_ADDRESS)).toBeUndefined()
  })

  it.each([
    ['Coloma Bible Church Sanctuary', 'Sanctuary'],
    ['Fellowship Hall, 211 Wilson St', 'Fellowship Hall'],
    ['Gym', 'Coloma Bible Church Gym'],
  ])('takes “%s” and “%s” for one room, whichever is usual', (one, other) => {
    expect(newPlace(one, [other, other, other], DEFAULT_ADDRESS)).toBeUndefined()
    expect(newPlace(other, [one, one, one], DEFAULT_ADDRESS)).toBeUndefined()
  })

  it.each([
    ['Coloma Bible Church Classroom A', 'Coloma Bible Church Classroom B', 'Classroom B'],
    ['Hagar Park Shelter A', 'Hagar Park Shelter B', 'Hagar Park Shelter B'],
  ])('tells “%s” from “%s”', (usual, location, name) => {
    expect(newPlace(location, [usual, usual, usual], DEFAULT_ADDRESS)?.name).toBe(name)
  })

  it('counts the whole service’s dates: a few weeks elsewhere are noted, a move for good isn’t', () => {
    const span = {
      from: fromLocal('2027-06-01', '00:00').toISOString(),
      to: fromLocal('2027-09-01', '00:00').toISOString(),
    }
    // As “This and following events” splits a series: a new one from a Sunday on
    const part = (id: string, first: string, weeks: number, location?: string) =>
      series(id, 'Morning Worship', first, weeks, '11:00').map((event) => ({ ...event, location }))
    const placed = (events: CalendarEvent[]) =>
      arrangeEvents({ events, cancellations: [] }, span).changes.map(
        ({ newPlace }) => newPlace?.name,
      )
    const july = [
      ...part('before', '2027-01-03', 26),
      ...part('july', '2027-07-04', 4, 'Hagar Park'),
      ...part('after', '2027-08-01', 22),
    ]
    expect(placed(july)).toEqual(Array(4).fill('Hagar Park'))
    const forGood = [
      ...part('before', '2027-01-03', 26),
      ...part('after', '2027-07-04', 30, 'Hagar Park'),
    ]
    expect(placed(forGood)).toEqual([])
  })

  it('is a room at the church when the usual dates name none, or another', () => {
    const at = 'Fellowship Hall, 211 Wilson St, Coloma, MI 49038'
    expect(newPlace(at, [undefined], DEFAULT_ADDRESS)).toMatchObject({
      kind: 'room',
      name: 'Fellowship Hall',
    })
    expect(newPlace('Coloma Bible Church Gym', [at], DEFAULT_ADDRESS)?.name).toBe('Gym')
    expect(newPlace(at, ['Coloma Bible Church fellowship hall'], DEFAULT_ADDRESS)).toBeUndefined()
    expect(newPlace('Coloma Bible Church', [at], DEFAULT_ADDRESS)).toBeUndefined()
  })

  it('isn’t the usual place spelled a little differently', () => {
    const usual = ['Lincoln School, 100 Main St, Coloma', 'Lincoln School, 100 Main St, Coloma']
    for (const same of ['Lincoln School', 'lincoln  school!', 'Lincon School']) {
      expect(newPlace(same, usual, DEFAULT_ADDRESS)).toBeUndefined()
    }
    expect(newPlace('Washington School', usual, DEFAULT_ADDRESS)?.name).toBe('Washington School')
    expect(newPlace('Coloma Bible Church', usual, DEFAULT_ADDRESS)?.name).toBe(
      'Coloma Bible Church',
    )
  })
})

describe('the saved copy, when Google can’t be read', () => {
  it('carries moved and elsewhere dates, and drops each note at its date', async () => {
    snapshot.current = calendar({
      'wednesday_2026-12-23': { day: '2026-12-24', location: 'Hagar Park' },
    })
    const save = () => saveWeeklyServices(payload as never)
    await expect(save()).resolves.toBe('saved')
    await expect(save()).resolves.toBe('unchanged')
    snapshot.current = calendar({ 'wednesday_2026-12-23': { day: '2026-12-24' } })
    await expect(save()).resolves.toBe('saved')
    snapshot.current = null
    expect(await notesAt('2026-12-21', '09:00')).toEqual([
      'Wednesday, December 23 moved to Thursday, December 24, 6:30 pm',
    ])
    expect(await notesAt('2026-12-24', '19:30')).toEqual([])
  })

  it('still reads the canceled dates of a copy saved before moved ones were', async () => {
    store.set('weekly-services', {
      savedAt: '2026-12-13T12:00:00.000Z',
      services: [{ title: WEDNESDAY, weekday: 3, time: '18:30' }],
      notMeeting: [
        { ...series('wednesday', WEDNESDAY, '2026-12-23', 1, '18:30')[0], canceled: true },
      ],
    })
    expect(await notesAt('2026-12-21', '09:00')).toEqual(['Not meeting Wednesday, December 23'])
  })
})

describe('the Events pages’ weekly services', () => {
  it('say the same note, naming the service when the day has others', async () => {
    snapshot.current = calendar({ 'morning_2026-12-27': { location: 'Hagar Park' } })
    const { weekly, changes } = (await getUpcomingEvents())!
    const { container } = render(createElement(WeeklyServices, { changes, services: weekly }))
    expect(changes.map(changeOf)).toHaveLength(1)
    const note = container.querySelector('time')!.closest('p')!
    expect(seenText(note).replace(/\s+/g, ' ')).toContain(
      'Morning Worship: Sunday, December 27 at Hagar Park',
    )
    expect(note.querySelector('a')!.getAttribute('target')).toBe('_blank')
  })
})
