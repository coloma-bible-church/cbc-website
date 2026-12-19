import { describe, expect, it } from 'vitest'

import {
  bulletinTitle,
  lastSnapshotSunday,
  snapshotSunday,
  sundayDay,
  weekdayOf,
} from '@/bulletins/sunday'
import { formatSermonDate, formatSermonDay } from '@/components/Sermons/format'
import { monthLabel } from '@/events/group'
import { monthWeeks } from '@/events/month'
import * as googleEvents from '@/google/events'
import { describeSermon } from '@/sermons/duplicates'
import * as services from '@/sermons/services'
import { DAYS, dayName } from '@/SiteSettings/format'
import {
  TIME_ZONE,
  WEEKDAYS,
  addDays,
  dayOf,
  fromLocal,
  fullDate,
  isDay,
  localDate,
  localTime,
  longDate,
  noonUTC,
  shortDate,
  shortDateWithWeekday,
  weekdayIndex,
} from '@/utilities/churchTime'

// 9:00 pm on New Year's Eve in Coloma, already 2024 in UTC; and 11:00 am that Sunday morning
const NEW_YEARS_EVE_NIGHT = '2024-01-01T02:00:00.000Z'
const NEW_YEARS_EVE_MORNING = '2023-12-31T16:00:00.000Z'

describe('the church’s calendar', () => {
  it('is still what the sermon module gave, for the files that import it from there', () => {
    expect(services.TIME_ZONE).toBe(TIME_ZONE)
    expect(services.localDate).toBe(localDate)
    expect(services.addDays).toBe(addDays)
    expect(services.fromLocal).toBe(fromLocal)
    expect(services.sermonSlug(NEW_YEARS_EVE_NIGHT, 'Watch Night')).toBe('2023-12-31-watch-night')
  })

  it('reads the day an instant is on in Coloma, and takes a bare day as that day', () => {
    expect(isDay('2024-01-01')).toBe(true)
    for (const value of [
      NEW_YEARS_EVE_NIGHT,
      new Date(NEW_YEARS_EVE_NIGHT),
      '2024-1-1',
      20240101,
    ]) {
      expect(isDay(value)).toBe(false)
    }
    expect(localDate(NEW_YEARS_EVE_NIGHT)).toBe('2023-12-31')
    expect(localDate(new Date(NEW_YEARS_EVE_MORNING))).toBe('2023-12-31')
    expect(dayOf(NEW_YEARS_EVE_NIGHT)).toBe('2023-12-31')
    expect(dayOf(new Date(NEW_YEARS_EVE_NIGHT))).toBe('2023-12-31')
    // Not midnight UTC, which is the evening before in Coloma
    expect(dayOf('2024-01-01')).toBe('2024-01-01')
    expect(sundayDay('2026-12-13')).toBe('2026-12-13')
    expect(sundayDay('2026-12-13T12:00:00.000Z')).toBe('2026-12-13')
  })

  it('counts days across months, years and the clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29')
    expect(addDays('2026-03-08', -7)).toBe('2026-03-01')
    expect(addDays('2026-11-01', 7)).toBe('2026-11-08')
  })

  it('finds when a time in Coloma happens, standard or daylight', () => {
    expect(fromLocal('2026-03-07', '11:00').toISOString()).toBe('2026-03-07T16:00:00.000Z')
    expect(fromLocal('2026-03-08', '11:00').toISOString()).toBe('2026-03-08T15:00:00.000Z')
    expect(fromLocal('2026-11-01', '18:00').toISOString()).toBe('2026-11-01T23:00:00.000Z')
    expect(fromLocal('2023-12-31', '21:00').toISOString()).toBe(NEW_YEARS_EVE_NIGHT)
  })

  it('names the days of the week Sunday first, as their index counts them', () => {
    expect(WEEKDAYS).toEqual([
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
    ])
    expect(noonUTC('2026-12-13').toISOString()).toBe('2026-12-13T12:00:00.000Z')
    expect(weekdayIndex('2026-12-13')).toBe(0)
    expect(weekdayIndex('2026-12-19')).toBe(6)
    expect(WEEKDAYS[weekdayIndex('2026-12-16')]).toBe('Wednesday')
    expect(weekdayOf('2026-12-16')).toBe('Wednesday')
    // December 2026 starts on a Tuesday
    expect(monthWeeks('2026-12')[0]).toEqual([
      null,
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ])
    // 11:00 am on a Wednesday: the Sunday before was the last snapshot
    expect(lastSnapshotSunday(fromLocal('2026-12-16', '11:00'))).toBe('2026-12-13')
  })

  it('writes the time of day in Coloma on a 24-hour clock, standard or daylight', () => {
    expect(localTime(NEW_YEARS_EVE_NIGHT)).toBe('21:00')
    expect(localTime(new Date(NEW_YEARS_EVE_MORNING))).toBe('11:00')
    expect(localTime(fromLocal('2026-03-08', '00:05'))).toBe('00:05')
    expect(localTime(fromLocal('2026-07-04', '09:45'))).toBe('09:45')
    expect(localTime('2026-11-01T23:00:00.000Z')).toBe('18:00')
    // The calendar's re-export is this one
    expect(googleEvents.localTime).toBe(localTime)
  })

  it('names the days a service can be on in Site settings as the week names them', () => {
    expect(DAYS.map(({ label }) => label)).toEqual(WEEKDAYS)
    expect(DAYS.map(({ value }) => value)).toEqual([
      'sunday',
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
    ])
    expect(dayName('wednesday')).toBe('Wednesday')
    expect(dayName('someday')).toBeUndefined()
    expect(dayName(null)).toBeUndefined()
  })
})

// Copies of these helpers lived in other files (the calendar's, the import's, the hymns'
// collection, the bulletin snapshot's). Each was replaced only where it gives the same answer, as
// these show, for every day of a year, across both clock changes and the turn of the year.
describe('the copies the shared helpers replaced', () => {
  const days: string[] = []
  for (let day = '2026-01-01'; day <= '2027-01-01'; day = addDays(day, 1)) days.push(day)
  // Through the night of each clock change, and the evening hours when UTC is already a day ahead
  const times = [
    '00:00',
    '01:30',
    '02:00',
    '02:30',
    '03:00',
    '09:45',
    '12:00',
    '19:59',
    '20:00',
    '23:59',
  ]

  it('noon UTC of a day: the calendar’s calendarDay, the month label’s, the import’s', () => {
    for (const day of days) {
      expect(noonUTC(day)).toEqual(new Date(`${day}T12:00:00Z`))
    }
    for (let year = 2020; year <= 2030; year++) {
      for (let month = 1; month <= 12; month++) {
        const key = `${year}-${String(month).padStart(2, '0')}`
        const before = new Intl.DateTimeFormat('en-US', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(`${key}-15T12:00:00Z`))
        expect(monthLabel(key)).toBe(before)
      }
    }
    expect(monthLabel('2026-12')).toBe('December 2026')
  })

  it('a day’s weekday and the day after: the import’s weekday and nextDay', () => {
    const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay()
    const nextDay = (day: string) =>
      new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    for (const day of days) {
      expect(weekdayIndex(day)).toBe(weekday(day))
      expect(addDays(day, 1)).toBe(nextDay(day))
    }
  })

  it('the day a date is on: the hymns’ day introduced', () => {
    const before = (value: Date | string) =>
      typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : localDate(value)
    for (const day of days) {
      expect(dayOf(day)).toBe(before(day))
      expect(isDay(day)).toBe(true)
      // What a date picker sends: noon UTC of the day picked
      expect(dayOf(noonUTC(day).toISOString())).toBe(day)
      for (const time of times) {
        const instant = fromLocal(day, time)
        expect(dayOf(instant)).toBe(before(instant))
        expect(dayOf(instant.toISOString())).toBe(before(instant.toISOString()))
      }
    }
  })

  it('the time of day in Coloma: the calendar’s localTime and the bulletin snapshot’s clock', () => {
    const before = new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE,
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
    })
    for (const day of days) {
      for (const time of times) {
        const instant = fromLocal(day, time)
        expect(localTime(instant)).toBe(before.format(instant))
        expect(localTime(instant.toISOString())).toBe(before.format(instant))
      }
    }
  })

  it('when a Sunday’s bulletin snapshot is due, on every day of a year', () => {
    for (const day of days) {
      const sunday = weekdayIndex(day) === 0
      for (const [time, due] of [
        ['10:29', false],
        ['10:30', true],
        ['11:59', true],
        ['12:00', false],
      ] as const) {
        expect(snapshotSunday(fromLocal(day, time))).toBe(sunday && due ? day : null)
      }
    }
  })
})

describe('the named date formats', () => {
  it('write an instant as the day it is in Coloma, and a bare day as itself', () => {
    for (const date of [NEW_YEARS_EVE_NIGHT, new Date(NEW_YEARS_EVE_MORNING), '2023-12-31']) {
      expect(fullDate(date)).toBe('Sunday, December 31, 2023')
      expect(longDate(date)).toBe('December 31, 2023')
      expect(shortDate(date)).toBe('Dec 31, 2023')
      expect(shortDateWithWeekday(date)).toBe('Sun, Dec 31, 2023')
    }
  })

  it('are what sermons, bulletins and the admin’s notes say', () => {
    expect(formatSermonDay(NEW_YEARS_EVE_NIGHT)).toBe('Sunday, December 31, 2023')
    expect(formatSermonDate(NEW_YEARS_EVE_NIGHT)).toBe('December 31, 2023')
    expect(describeSermon({ title: 'Watch Night', date: NEW_YEARS_EVE_NIGHT })).toBe(
      '“Watch Night” (Sunday, December 31, 2023)',
    )
    expect(bulletinTitle('2026-12-13')).toBe('Sunday, December 13, 2026')
  })

  // Each replaced a formatter of its own in Coloma's time zone: the same text, every day of the
  // year, morning and evening, across both clock changes
  it('write each day as the formatters they replaced did', () => {
    const before = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat('en-US', { ...options, timeZone: TIME_ZONE })
    const formats: [(date: Date | string) => string, Intl.DateTimeFormat][] = [
      [fullDate, before({ dateStyle: 'full' })],
      [longDate, before({ dateStyle: 'long' })],
      [shortDate, before({ month: 'short', day: 'numeric', year: 'numeric' })],
      [
        shortDateWithWeekday,
        before({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
      ],
    ]
    for (let day = '2026-01-01'; day < '2027-01-01'; day = addDays(day, 1)) {
      for (const time of ['00:00', '09:45', '23:59']) {
        const instant = fromLocal(day, time)
        for (const [format, old] of formats) {
          expect(format(instant)).toBe(old.format(instant))
          expect(format(instant.toISOString())).toBe(old.format(instant))
        }
      }
      expect(fullDate(day)).toBe(before({ dateStyle: 'full' }).format(fromLocal(day, '12:00')))
    }
  })
})
