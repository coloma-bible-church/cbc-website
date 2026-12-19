import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ServiceTimeList } from '@/components/ServiceTimes'
import type { WeeklyService } from '@/events/arrange'
import {
  currentServices,
  parseServiceKey,
  sameTitle,
  serviceDayTime,
  serviceKey,
  serviceLine,
} from '@/events/weekly'
import type { CalendarSnapshot } from '@/google/calendar'
import type { CalendarEvent } from '@/google/events'
import { getUpcomingEvents } from '@/google/upcomingEvents'
import { getWeeklyServices } from '@/google/weeklyServices'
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

// Payload, for its key-value store (where the saved copy is) and its logger
const payload = vi.hoisted(() => ({
  kv: { get: vi.fn() },
  logger: { error: vi.fn(), warn: vi.fn() },
}))
vi.mock('@/utilities/payloadClient', () => ({ payloadClient: async () => payload }))

const NBSP = '\u00a0'
const HOUR = 3600_000

// Monday, December 14, 2026, 10 AM in Coloma
const NOW = new Date('2026-12-14T15:00:00Z')

const service = (title: string, weekday: number, time: string | null, more = {}) =>
  ({ title, weekday, time, ...more }) as WeeklyService

const SUNDAY_SCHOOL = service('Sunday School', 0, '09:45')
const MORNING = service('Morning Worship', 0, '11:00')
const EVENING = service('Evening Worship', 0, '18:00')
const WEDNESDAY = service('Bible Study and Prayer Meeting', 3, '18:30')

describe('how the pages write a weekly service', () => {
  it('writes its day and time with no-break spaces, so a line never breaks inside them', () => {
    expect(serviceDayTime(MORNING)).toBe(`Sun${NBSP}11:00${NBSP}am`)
    expect(serviceDayTime(WEDNESDAY)).toBe(`Wed${NBSP}6:30${NBSP}pm`)
    expect(serviceDayTime(service('Fasting', 5, null))).toBe(`Fri,${NBSP}all${NBSP}day`)
  })

  it('writes a service on one line, with its title, a dot, and its day and time', () => {
    expect(serviceLine(MORNING)).toBe(`Morning Worship${NBSP}·${NBSP}Sun${NBSP}11:00${NBSP}am`)
    expect(serviceLine(SUNDAY_SCHOOL).replace(/\u00a0/g, ' ')).toBe('Sunday School · Sun 9:45 am')
  })
})

describe('the key an About page row points at a service by', () => {
  it('writes the title, weekday and time, and reads them back', () => {
    expect(serviceKey(MORNING)).toBe('["Morning Worship",0,"11:00"]')
    expect(parseServiceKey(serviceKey(MORNING))).toEqual({
      title: 'Morning Worship',
      weekday: 0,
      time: '11:00',
    })
    // An all-day service, and a row that knows only its service's title
    expect(parseServiceKey(serviceKey(service('Fasting', 5, null)))).toEqual({
      title: 'Fasting',
      weekday: 5,
      time: null,
    })
    expect(parseServiceKey('["Evening Worship",null,null]')).toEqual({
      title: 'Evening Worship',
      weekday: null,
      time: null,
    })
  })

  it('leaves when a service starts or stops out of its key', () => {
    const later = service('Morning Worship', 0, '11:00', { from: '2027-01-03' })
    expect(serviceKey(later)).toBe(serviceKey(MORNING))
  })

  it('reads anything else as no key', () => {
    for (const key of [
      null,
      undefined,
      '',
      'Morning Worship',
      '{"title":"Morning Worship"}',
      '["Morning Worship",0]',
      '["",0,"11:00"]',
      '["Morning Worship",7,"11:00"]',
      '["Morning Worship",0.5,"11:00"]',
      '["Morning Worship","0","11:00"]',
      '["Morning Worship",0,"11 am"]',
      '[null,0,"11:00"]',
    ]) {
      expect(parseServiceKey(key), String(key)).toBeNull()
    }
  })
})

describe('whether two titles name the same service', () => {
  it('pays no mind to case, the spaces around it, or straight and curly quotes', () => {
    expect(sameTitle('Morning Worship', 'morning worship')).toBe(true)
    expect(sameTitle(' Morning Worship ', 'Morning Worship')).toBe(true)
    expect(sameTitle('Men’s Prayer', "Men's Prayer")).toBe(true)
    expect(sameTitle('“Open” House', '"open" house')).toBe(true)
  })

  it('tells different titles apart', () => {
    expect(sameTitle('Morning Worship', 'Evening Worship')).toBe(false)
    expect(sameTitle('Morning Worship', 'MorningWorship')).toBe(false)
  })
})

describe('the weekly services meeting now', () => {
  it('keeps a service that meets every week, with no start or stop', () => {
    expect(currentServices([MORNING, WEDNESDAY], NOW)).toEqual([MORNING, WEDNESDAY])
  })

  it('keeps a service that begins within the next seven days, but not one that begins later', () => {
    const soon = service('Youth Group', 5, '19:00', { from: '2026-12-18' })
    const later = service('Choir', 4, '19:00', { from: '2026-12-24' })
    expect(currentServices([soon, later], NOW)).toEqual([soon])
  })

  it('counts seven days from now, to the time of day', () => {
    // A week from now is Monday, December 21, 10 AM
    const before = service('Breakfast', 1, '09:00', { from: '2026-12-21' })
    const after = service('Lunch', 1, '12:00', { from: '2026-12-21' })
    expect(currentServices([before, after], NOW)).toEqual([before])
  })

  it('keeps a service until its last date begins, and leaves it out after', () => {
    // Monday, December 14 is the last date of each
    const tonight = service('Advent Prayer', 1, '18:00', { through: '2026-12-14' })
    const morning = service('Advent Breakfast', 1, '07:00', { through: '2026-12-14' })
    const stopped = service('Fall Study', 0, '17:00', { through: '2026-12-13' })
    expect(currentServices([tonight, morning, stopped], NOW)).toEqual([tonight])
    expect(currentServices([tonight], fromLocal('2026-12-14', '17:59'))).toEqual([tonight])
    expect(currentServices([tonight], fromLocal('2026-12-14', '18:00'))).toEqual([])
  })

  it('keeps an all-day service through its last day', () => {
    const fasting = service('Fasting', 1, null, { through: '2026-12-14' })
    expect(currentServices([fasting], fromLocal('2026-12-14', '23:59'))).toEqual([fasting])
    expect(currentServices([fasting], fromLocal('2026-12-15', '00:00'))).toEqual([])
  })

  const at = (day: string, time: string) => fromLocal(day, time)

  it('shows the old time through its last Sunday and the new one from the Sunday it takes effect', () => {
    // Morning Worship moves from 11:00 to 10:30 on Sunday, December 27
    const old = service('Morning Worship', 0, '11:00', { through: '2026-12-20' })
    const moved = service('Morning Worship', 0, '10:30', { from: '2026-12-27' })
    expect(currentServices([old, moved], NOW)).toEqual([old])
    // The Sunday before, before the service: still the old time
    expect(currentServices([old, moved], at('2026-12-20', '09:00'))).toEqual([old])
    // The Monday after: the new time
    expect(currentServices([old, moved], at('2026-12-21', '09:00'))).toEqual([moved])
    // The Sunday it takes effect
    expect(currentServices([old, moved], at('2026-12-27', '08:00'))).toEqual([moved])
  })

  it('never shows the old and new times together when a service moves earlier in the day', () => {
    // Evening Worship moves from 6:00 pm to 5:00 pm on Sunday, January 3: from 5:00 pm on
    // December 27, the new time's first date is within seven days, but the old time's last one
    // hasn't begun
    const old = service('Evening Worship', 0, '18:00', { through: '2026-12-27' })
    const moved = service('Evening Worship', 0, '17:00', { from: '2027-01-03' })
    expect(currentServices([old, moved], at('2026-12-27', '17:01'))).toEqual([old])
    expect(currentServices([old, moved], at('2026-12-27', '17:59'))).toEqual([old])
    // Once the last service at 6:00 pm begins, only the new time
    expect(currentServices([old, moved], at('2026-12-27', '18:00'))).toEqual([moved])
    expect(currentServices([old, moved], at('2026-12-27', '19:00'))).toEqual([moved])
  })

  it('never shows the old and new days together when a service moves earlier in the week', () => {
    // The Wednesday meeting moves to Tuesdays from January 5; its last Wednesday is December 30
    const old = service('Bible Study and Prayer Meeting', 3, '18:30', { through: '2026-12-30' })
    const moved = service('Bible Study and Prayer Meeting', 2, '18:30', { from: '2027-01-05' })
    expect(currentServices([old, moved], at('2026-12-29', '19:00'))).toEqual([old])
    expect(currentServices([old, moved], at('2026-12-30', '18:30'))).toEqual([moved])
  })

  it('keeps two services of the same title that meet at once', () => {
    // A second Sunday evening service for a few weeks, not a new time for the first: both meet
    const evening = service('Evening Worship', 0, '18:00', { through: '2027-01-10' })
    const extra = service('Evening Worship', 0, '16:00', { from: '2026-12-20' })
    expect(currentServices([evening, extra], NOW)).toEqual([evening, extra])
    // Nor does a service of another title wait for one that stops before it starts
    const stopping = service('Evening Worship', 0, '18:00', { through: '2026-12-20' })
    const other = service('Youth Group', 5, '19:00', { from: '2026-12-25' })
    expect(currentServices([stopping, other], at('2026-12-19', '20:00'))).toEqual([stopping, other])
  })
})

// A weekly series' dates in the calendar snapshot, an hour long, from `first` for `weeks` weeks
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

// The calendar snapshot, from the first day of last year through the last day of next year
const calendar = (events: CalendarEvent[]): CalendarSnapshot => ({
  calendarName: 'Church events',
  from: '2024-12-25T05:00:00.000Z',
  to: '2028-01-08T05:00:00.000Z',
  firstYear: 2025,
  events,
  cancellations: [],
  hidden: [],
})

// The church's four services, every week of the snapshot
const CHURCH = calendar([
  ...series('school', 'Sunday School', '2025-01-05', 157, '09:45'),
  ...series('morning', 'Morning Worship', '2025-01-05', 157, '11:00'),
  ...series('evening', 'Evening Worship', '2025-01-05', 157, '18:00'),
  ...series('wednesday', 'Bible Study and Prayer Meeting', '2025-01-01', 157, '18:30'),
])

describe('the weekly services the pages show', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    snapshot.current = null
    payload.kv.get.mockReset().mockResolvedValue(null)
    payload.logger.error.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('come from the calendar snapshot, as the Events pages’ “Every week” does', async () => {
    snapshot.current = CHURCH
    const read = await getWeeklyServices()
    expect(read).toEqual({
      services: [SUNDAY_SCHOOL, MORNING, EVENING, WEDNESDAY],
      source: 'calendar',
    })
    // The same services /events lists every week, while none is in its last weeks (see below)
    expect(read.services).toEqual((await getUpcomingEvents(NOW))?.weekly)
    expect(payload.kv.get).not.toHaveBeenCalled()
  })

  it('show the old time until its last date, then the new one', async () => {
    // From Sunday, January 3, the evening service is at 5:00 pm. The old time has only two dates
    // left, but it's still a weekly service, from the weeks before.
    snapshot.current = calendar([
      ...series('evening', 'Evening Worship', '2025-01-05', 104, '18:00'),
      ...series('evening-new', 'Evening Worship', '2027-01-03', 53, '17:00'),
    ])
    expect((await getWeeklyServices()).services).toEqual([
      service('Evening Worship', 0, '18:00', { through: '2026-12-27' }),
    ])
    vi.setSystemTime(fromLocal('2026-12-28', '10:00'))
    expect((await getWeeklyServices()).services).toEqual([
      service('Evening Worship', 0, '17:00', { from: '2027-01-03' }),
    ])
  })

  it('never show the old and new times together, from the calendar or the saved copy', async () => {
    // As above: the new time, 5:00 pm, is within seven days from 5:00 pm on December 27, an hour
    // before the last service at 6:00 pm
    snapshot.current = calendar([
      ...series('evening', 'Evening Worship', '2025-01-05', 104, '18:00'),
      ...series('evening-new', 'Evening Worship', '2027-01-03', 53, '17:00'),
    ])
    const old = service('Evening Worship', 0, '18:00', { through: '2026-12-27' })
    const moved = service('Evening Worship', 0, '17:00', { from: '2027-01-03' })
    vi.setSystemTime(fromLocal('2026-12-27', '17:30'))
    expect((await getWeeklyServices()).services).toEqual([old])
    vi.setSystemTime(fromLocal('2026-12-27', '19:00'))
    expect((await getWeeklyServices()).services).toEqual([moved])

    // A copy saved the week before, while Google can't be read
    snapshot.current = null
    payload.kv.get.mockResolvedValue({
      savedAt: '2026-12-20T12:00:00.000Z',
      services: [old, moved],
    })
    vi.setSystemTime(fromLocal('2026-12-27', '17:30'))
    expect((await getWeeklyServices()).services).toEqual([old])
    vi.setSystemTime(fromLocal('2026-12-27', '19:00'))
    expect((await getWeeklyServices()).services).toEqual([moved])
  })

  it('count a short weekly series as weekly to its last date, where /events lists its last dates one by one', async () => {
    // Advent Prayer meets three Sunday evenings: December 6, 13 and 20. On Monday the 14th, with one
    // date left, /events no longer counts it as weekly and lists that date; these pages still do,
    // through its last date, as they do a service whose time is about to change. On purpose: the
    // About page's picker and the Google status panel read getWeeklyServices too, so the pages and
    // the admin use one list.
    snapshot.current = calendar([
      ...CHURCH.events,
      ...series('advent', 'Advent Prayer', '2026-12-06', 3, '19:30'),
    ])
    const advent = service('Advent Prayer', 0, '19:30', { through: '2026-12-20' })
    expect((await getWeeklyServices()).services).toEqual([
      SUNDAY_SCHOOL,
      MORNING,
      EVENING,
      advent,
      WEDNESDAY,
    ])
    const upcoming = await getUpcomingEvents(NOW)
    expect(upcoming?.weekly).toEqual([SUNDAY_SCHOOL, MORNING, EVENING, WEDNESDAY])
    expect(upcoming?.events.map(({ title, start }) => [title, start])).toEqual([
      ['Advent Prayer', fromLocal('2026-12-20', '19:30').toISOString()],
    ])
  })

  it('come from the saved copy when the calendar can’t be read, however old', async () => {
    payload.kv.get.mockResolvedValue({
      savedAt: '2026-09-01T12:00:00.000Z',
      services: [
        SUNDAY_SCHOOL,
        // Stopped since the copy was saved
        service('Fall Study', 0, '17:00', { through: '2026-11-29' }),
        MORNING,
      ],
    })
    await expect(getWeeklyServices()).resolves.toEqual({
      services: [SUNDAY_SCHOOL, MORNING],
      source: 'saved',
      savedAt: '2026-09-01T12:00:00.000Z',
    })
    expect(payload.kv.get).toHaveBeenCalledWith('weekly-services')
  })

  it('are none when the site has never read the calendar', async () => {
    await expect(getWeeklyServices()).resolves.toEqual({ services: [], source: 'none' })
    // Nor from a copy that isn't one
    payload.kv.get.mockResolvedValue({ services: 'Morning Worship' })
    await expect(getWeeklyServices()).resolves.toEqual({ services: [], source: 'none' })
    expect(payload.logger.error).not.toHaveBeenCalled()
  })

  it('are none, without failing the page, when the database can’t be read', async () => {
    payload.kv.get.mockRejectedValue(new Error('Connection refused'))
    await expect(getWeeklyServices()).resolves.toEqual({ services: [], source: 'none' })
    expect(payload.logger.error).toHaveBeenCalledTimes(1)
    expect(payload.logger.error.mock.calls[0][0]).toContain('Connection refused')
  })
})

describe('the list of service times', () => {
  afterEach(cleanup)

  const services = [SUNDAY_SCHOOL, MORNING].map((each) => ({
    title: each.title,
    when: serviceDayTime(each),
  }))

  it('lists each service on a line, word for word as serviceLine writes it', () => {
    const { container } = render(createElement(ServiceTimeList, { className: 'mt-1', services }))
    const list = container.querySelector('ul')
    expect(list?.className).toBe('mt-1')
    const lines = [...container.querySelectorAll('li')].map(seenText)
    expect(lines).toEqual([serviceLine(SUNDAY_SCHOOL), serviceLine(MORNING)])
  })

  it('reads a comma where the dot is, and keeps the day and time together', () => {
    const { container } = render(createElement(ServiceTimeList, { services }))
    const [first] = container.querySelectorAll('li')
    // The shared dot (src/components/Sermons/Dot.tsx): hidden from screen readers, which hear a
    // comma instead
    expect(first.querySelector('[aria-hidden="true"]')?.textContent).toBe(`${NBSP}·`)
    expect(first.querySelector('.sr-only')?.textContent).toBe(',')
    const when = first.querySelector('.whitespace-nowrap')
    expect(when?.textContent).toBe(`Sun${NBSP}9:45${NBSP}am`)
  })

  it('shows nothing when there are no services', () => {
    const { container } = render(createElement(ServiceTimeList, { services: [] }))
    expect(container.innerHTML).toBe('')
  })
})
