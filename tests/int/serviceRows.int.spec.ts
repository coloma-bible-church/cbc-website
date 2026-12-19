// @vitest-environment node
// How the About page's Services rows find their weekly services on the church's Google Calendar,
// through renames, time changes and splits there, and what the home and Contact pages list from them
import { afterEach, describe, expect, it, vi } from 'vitest'

import { getChurchServices } from '@/AboutPage/churchServices'
import { ABOUT_DEFAULTS } from '@/AboutPage/defaults'
import { resolveServiceRows, shownService, type ServiceRow } from '@/AboutPage/serviceRows'
import type { WeeklyService } from '@/events/arrange'
import { currentServices, serviceKey } from '@/events/weekly'
import type { WeeklyServices } from '@/google/weeklyServices'
import type { AboutPage } from '@/payload-types'

// What the published About page and the calendar give getChurchServices, as each test sets them
const read = vi.hoisted(() => ({
  about: {} as Partial<AboutPage>,
  weekly: { services: [], source: 'none' } as WeeklyServices,
}))
vi.mock('@/AboutPage/data', async (original) => ({
  ...(await original<typeof import('@/AboutPage/data')>()),
  getAboutPage: async () => read.about,
}))
vi.mock('@/google/weeklyServices', () => ({ getWeeklyServices: async () => read.weekly }))

const service = (title: string, weekday: number, time: string | null, more = {}) =>
  ({ title, weekday, time, ...more }) as WeeklyService

const SCHOOL = service('Sunday School', 0, '09:45')
const MORNING = service('Morning Worship', 0, '11:00')
const EVENING = service('Evening Worship', 0, '18:00')
const WEDNESDAY = service('Bible Study and Prayer Meeting', 3, '18:30')
const CALENDAR = [SCHOOL, MORNING, EVENING, WEDNESDAY]

/** A row that picked this service, as the admin saves it */
const row = (picked: Pick<WeeklyService, 'title' | 'weekday' | 'time'>) => ({
  calendarService: serviceKey(picked),
})
const ROWS = CALENDAR.map(row)

/** Each row's status and the title, day and time it shows: "Morning Worship 0 11:00" */
const shown = (rows: ServiceRow[]) =>
  rows.map((resolved) => {
    const it = shownService(resolved) ?? ('service' in resolved ? resolved.service : undefined)
    return [resolved.status, it ? `${it.title} ${it.weekday} ${it.time}` : null]
  })

describe('an About page row’s service on the calendar', () => {
  it('is the service it picked, as the calendar has it', () => {
    expect(shown(resolveServiceRows(ROWS, CALENDAR))).toEqual([
      ['found', 'Sunday School 0 09:45'],
      ['found', 'Morning Worship 0 11:00'],
      ['found', 'Evening Worship 0 18:00'],
      ['found', 'Bible Study and Prayer Meeting 3 18:30'],
    ])
    // Whatever order the calendar lists them in, each row keeps its own
    expect(shown(resolveServiceRows(ROWS, [...CALENDAR].reverse()))).toEqual(
      shown(resolveServiceRows(ROWS, CALENDAR)),
    )
    // The key it stored, read back
    expect(resolveServiceRows([ROWS[1]], CALENDAR)[0].key).toEqual({
      title: 'Morning Worship',
      weekday: 0,
      time: '11:00',
    })
  })

  it('ignores case, the spaces around a title, and straight or curly quotes', () => {
    const calendar = [service('Men’s Prayer', 6, '07:00'), MORNING]
    expect(
      shown(
        resolveServiceRows(
          [row(service(" men's prayer ", 6, '07:00')), row(service('MORNING WORSHIP', 0, '11:00'))],
          calendar,
        ),
      ),
    ).toEqual([
      ['found', 'Men’s Prayer 6 07:00'],
      ['found', 'Morning Worship 0 11:00'],
    ])
  })

  it('follows a rename at the same day and time', () => {
    const renamed = service('Lord’s Day Worship', 0, '11:00')
    expect(shown(resolveServiceRows(ROWS, [SCHOOL, renamed, EVENING, WEDNESDAY]))).toEqual([
      ['found', 'Sunday School 0 09:45'],
      ['followed', 'Lord’s Day Worship 0 11:00'],
      ['found', 'Evening Worship 0 18:00'],
      ['found', 'Bible Study and Prayer Meeting 3 18:30'],
    ])
  })

  it('follows a service of the same title to its new time or day', () => {
    const moved = [SCHOOL, service('Morning Worship', 0, '10:30'), EVENING, WEDNESDAY]
    expect(shown(resolveServiceRows(ROWS, moved))[1]).toEqual([
      'followed',
      'Morning Worship 0 10:30',
    ])
    const thursday = [
      SCHOOL,
      MORNING,
      EVENING,
      service('Bible Study and Prayer Meeting', 4, '19:00'),
    ]
    expect(shown(resolveServiceRows(ROWS, thursday))[3]).toEqual([
      'followed',
      'Bible Study and Prayer Meeting 4 19:00',
    ])
  })

  it('prefers, of two services of its title, the one on its day, then the one nearest its time', () => {
    const early = service('Morning Worship', 0, '08:30')
    const late = service('Morning Worship', 0, '10:45')
    const saturday = service('Morning Worship', 6, '11:00')
    expect(shown(resolveServiceRows([ROWS[1]], [saturday, early, late]))).toEqual([
      ['followed', 'Morning Worship 0 10:45'],
    ])
    // The one the row already has is its own, and the other row follows to the one left
    expect(
      shown(
        resolveServiceRows(
          [row(service('Morning Worship', 0, '09:00')), row(early)],
          [early, late],
        ),
      ),
    ).toEqual([
      ['followed', 'Morning Worship 0 10:45'],
      ['found', 'Morning Worship 0 08:30'],
    ])
  })

  it('shows the old time until a split series’ last date, then follows the new one by title', () => {
    // "This and following" in Google: the 11:00 series stops on January 3, and a 10:30 one starts
    // on January 10 (as the calendar's weekly services say, src/events/weekly.ts)
    const old = service('Morning Worship', 0, '11:00', { through: '2027-01-03' })
    const next = service('Morning Worship', 0, '10:30', { from: '2027-01-10' })
    const calendar = [SCHOOL, old, next, EVENING, WEDNESDAY]
    const on = (when: string) =>
      shown(resolveServiceRows(ROWS, currentServices(calendar, new Date(when))))[1]
    expect(on('2026-12-30T17:00:00Z')).toEqual(['found', 'Morning Worship 0 11:00'])
    // Once the last 11:00 service has begun (11:00 in Coloma is 16:00 UTC in January)
    expect(on('2027-01-03T16:30:00Z')).toEqual(['followed', 'Morning Worship 0 10:30'])
    expect(on('2027-01-20T17:00:00Z')).toEqual(['followed', 'Morning Worship 0 10:30'])
  })

  it('is gone after a rename and a time change at once, or once the service stops', () => {
    const both = [SCHOOL, service('Lord’s Day Worship', 0, '10:30'), EVENING, WEDNESDAY]
    const rows = resolveServiceRows(ROWS, both)
    expect(rows[1]).toEqual({
      status: 'gone',
      key: { title: 'Morning Worship', weekday: 0, time: '11:00' },
    })
    expect(shownService(rows[1])).toBeUndefined()
    expect(shown(resolveServiceRows(ROWS, [SCHOOL, MORNING, EVENING]))[3]).toEqual(['gone', null])
    // A calendar with no weekly services at all
    expect(shown(resolveServiceRows(ROWS, [])).map(([status]) => status)).toEqual([
      'gone',
      'gone',
      'gone',
      'gone',
    ])
  })

  it('doesn’t take a service another row picked as it is, even for a rename', () => {
    // A row for a class at Sunday School's time that's no longer on the calendar isn't taken for
    // Sunday School renamed: Sunday School's row has it as it is
    const classRow = row(service('Adult Class', 0, '09:45'))
    expect(shown(resolveServiceRows([classRow, ...ROWS], CALENDAR))).toEqual([
      ['gone', null],
      ['found', 'Sunday School 0 09:45'],
      ['found', 'Morning Worship 0 11:00'],
      ['found', 'Evening Worship 0 18:00'],
      ['found', 'Bible Study and Prayer Meeting 3 18:30'],
    ])
    // Nor one a later row follows by its title: every row's title is looked up before any rename.
    // Sunday School moved to 9:30, where a prayer time no longer on the calendar used to be.
    const prayerRow = row(service('Prayer', 0, '09:30'))
    expect(
      shown(resolveServiceRows([prayerRow, ROWS[0]], [service('Sunday School', 0, '09:30')])),
    ).toEqual([
      ['gone', null],
      ['followed', 'Sunday School 0 09:30'],
    ])
  })

  it('takes a rename only when one service no row has meets at that day and time', () => {
    const two = [service('Bible Hour', 0, '09:45'), service('Nursery', 0, '09:45')]
    expect(shown(resolveServiceRows([ROWS[0]], two))).toEqual([['gone', null]])
  })

  it('is a repeat when an earlier row picked the same service, which the pages show once', () => {
    const rows = resolveServiceRows(
      [ROWS[1], ROWS[0], row(service('morning worship', 0, '11:00'))],
      CALENDAR,
    )
    expect(shown(rows)).toEqual([
      ['found', 'Morning Worship 0 11:00'],
      ['found', 'Sunday School 0 09:45'],
      ['repeat', 'Morning Worship 0 11:00'],
    ])
    expect(shownService(rows[2])).toBeUndefined()
    // Still a repeat once its service moves, and gone with it once it stops
    const moved = [service('Morning Worship', 0, '10:30')]
    expect(shown(resolveServiceRows([ROWS[1], ROWS[1]], moved))).toEqual([
      ['followed', 'Morning Worship 0 10:30'],
      ['repeat', 'Morning Worship 0 10:30'],
    ])
    expect(shown(resolveServiceRows([ROWS[1], ROWS[1]], [SCHOOL]))).toEqual([
      ['gone', null],
      ['gone', null],
    ])
  })

  it('is unpicked without a service, or with one it can’t read', () => {
    for (const calendarService of [null, undefined, '', 'Sunday School', '["",0,"09:45"]']) {
      expect(resolveServiceRows([{ calendarService }], CALENDAR)).toEqual([
        { status: 'unpicked', key: null },
      ])
    }
    expect(resolveServiceRows([null, undefined], CALENDAR)).toEqual([
      { status: 'unpicked', key: null },
      { status: 'unpicked', key: null },
    ])
  })

  it('knows only the title of a row the migration couldn’t give a day and time', () => {
    const titleOnly = { calendarService: JSON.stringify(['Evening Worship', null, null]) }
    expect(shown(resolveServiceRows([titleOnly], CALENDAR))).toEqual([
      ['followed', 'Evening Worship 0 18:00'],
    ])
    expect(shown(resolveServiceRows([titleOnly], [SCHOOL]))).toEqual([['gone', null]])
  })

  it('is unread, with what the row stored, when the website has never read the calendar', () => {
    expect(resolveServiceRows([ROWS[0], { calendarService: null }], null)).toEqual([
      { status: 'unread', key: { title: 'Sunday School', weekday: 0, time: '09:45' } },
      { status: 'unread', key: null },
    ])
  })
})

describe('the About page’s default services', () => {
  it('pick the calendar’s four weekly services, by their titles there', () => {
    expect(shown(resolveServiceRows(ABOUT_DEFAULTS.services, CALENDAR))).toEqual([
      ['found', 'Sunday School 0 09:45'],
      ['found', 'Morning Worship 0 11:00'],
      ['found', 'Evening Worship 0 18:00'],
      ['found', 'Bible Study and Prayer Meeting 3 18:30'],
    ])
  })
})

describe('the services the home and Contact pages list', () => {
  afterEach(() => {
    read.about = {}
    read.weekly = { services: [], source: 'none' }
  })

  const titles = async () => (await getChurchServices()).map(({ title }) => title)

  it('are the About page’s default rows while it was never published', async () => {
    read.weekly = { services: CALENDAR, source: 'calendar' }
    expect(await titles()).toEqual([
      'Sunday School',
      'Morning Worship',
      'Evening Worship',
      'Bible Study and Prayer Meeting',
    ])
  })

  it('are the published rows the calendar has, in their order, each once', async () => {
    read.about = {
      updatedAt: '2026-12-19T12:00:00.000Z',
      services: [WEDNESDAY, MORNING, SCHOOL, MORNING, service('Choir', 2, '19:00')].map((s) => ({
        ...row(s),
        lines: [{ text: 'Come.' }],
      })),
    }
    read.weekly = {
      services: [SCHOOL, service('Lord’s Day Worship', 0, '11:00'), EVENING, WEDNESDAY],
      source: 'saved',
      savedAt: '2026-12-18T20:05:00.000Z',
    }
    expect(await getChurchServices()).toEqual([
      WEDNESDAY,
      service('Lord’s Day Worship', 0, '11:00'),
      SCHOOL,
    ])
  })

  it('are none when the website has never read the calendar', async () => {
    read.weekly = { services: [], source: 'none' }
    expect(await getChurchServices()).toEqual([])
  })
})
