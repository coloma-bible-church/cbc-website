import { describe, expect, it } from 'vitest'

import { bulletinTitle, lastSnapshotSunday, sundayDay, weekdayOf } from '@/bulletins/sunday'
import { formatSermonDate, formatSermonDay } from '@/components/Sermons/format'
import { monthWeeks } from '@/events/month'
import { describeSermon } from '@/sermons/duplicates'
import * as services from '@/sermons/services'
import {
  TIME_ZONE,
  WEEKDAYS,
  addDays,
  dayOf,
  fromLocal,
  fullDate,
  localDate,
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
