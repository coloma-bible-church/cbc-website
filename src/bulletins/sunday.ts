// Which Sunday a bulletin is for, and when the weekly snapshot is taken, always in Coloma's time.
// The server runs in UTC, so nothing here uses the computer's own time zone.

import { TIME_ZONE, addDays, fromLocal, localDate } from '@/sermons/services'

/**
 * A bulletin's Sunday is stored as noon in Coloma that day (12:00 Eastern, 16:00 or 17:00 UTC).
 * Noon is the same calendar day in every US time zone and in UTC, so the date reads the same
 * wherever it's shown, and Payload's own day filters (which compare whole UTC days) find it.
 */
export const SUNDAY_TIME = '12:00'

// The weekly snapshot is taken from 10:30 until noon each Sunday, Coloma time, retrying every
// 5 minutes until it works
export const SNAPSHOT_FROM = '10:30'
export const SNAPSHOT_UNTIL = '12:00'

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** The stored value for a Sunday given as YYYY-MM-DD: noon in Coloma, as an ISO time */
export function sundayValue(day: string): string {
  return fromLocal(day, SUNDAY_TIME).toISOString()
}

/**
 * The calendar day, YYYY-MM-DD, a stored or picked date is on in Coloma. A bare YYYY-MM-DD is
 * that day. Payload's date picker sends noon UTC of the day picked, which is the same day here.
 */
export function sundayDay(value: Date | string): string {
  if (typeof value === 'string' && DAY_PATTERN.test(value)) return value
  return localDate(value)
}

/** The whole of a day in Coloma, for finding a stored Sunday whatever its time */
export function dayRange(day: string): { from: string; to: string } {
  return {
    from: fromLocal(day, '00:00').toISOString(),
    to: fromLocal(addDays(day, 1), '00:00').toISOString(),
  }
}

const weekdayFormat = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })
const titleFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})
// A YYYY-MM-DD as an instant on that UTC day, to format the day itself
const asUTC = (day: string) => new Date(`${day}T12:00:00Z`)

/** The day of the week of a YYYY-MM-DD: "Sunday" */
export const weekdayOf = (day: string): string => weekdayFormat.format(asUTC(day))

/** What a bulletin is called: "Sunday, December 13, 2026" */
export const bulletinTitle = (day: string): string => titleFormat.format(asUTC(day))

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})

/** A bulletin's Sunday without the weekday, where every one is a Sunday: "December 13, 2026" */
export const bulletinDate = (day: string): string => dateFormat.format(asUTC(day))

/**
 * The name a bulletin's PDF is saved under: 2026-12-13-bulletin.pdf. Not ending in the date:
 * Payload makes a name that's taken unique by counting up a number at its end, which would turn
 * bulletin-2026-12-13.pdf into bulletin-2026-12-14.pdf, another Sunday's date. This way a second
 * file for the 13th is 2026-12-13-bulletin-1.pdf.
 */
export const bulletinFilename = (day: string): string => `${day}-bulletin.pdf`

const clockFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})

/**
 * The Sunday whose snapshot is due at `now`, as YYYY-MM-DD: on a Sunday in Coloma from 10:30 up to
 * (not including) noon. Null at any other time, when the snapshot task does nothing.
 */
export function snapshotSunday(now: Date): string | null {
  const day = localDate(now)
  if (weekdayOf(day) !== 'Sunday') return null
  const clock = clockFormat.format(now)
  return clock >= SNAPSHOT_FROM && clock < SNAPSHOT_UNTIL ? day : null
}

/**
 * The latest Sunday whose snapshot time is over at `now` (today after noon on a Sunday, otherwise
 * the Sunday before), as YYYY-MM-DD: the most recent week that should have a bulletin by now.
 */
export function lastSnapshotSunday(now: Date): string {
  const today = localDate(now)
  const daysSinceSunday = asUTC(today).getUTCDay()
  if (daysSinceSunday === 0 && clockFormat.format(now) >= SNAPSHOT_UNTIL) return today
  return addDays(today, -(daysSinceSunday || 7))
}

/** The next Sunday whose snapshot hasn't been taken yet at `now`, as YYYY-MM-DD */
export function nextSnapshotSunday(now: Date): string {
  return addDays(lastSnapshotSunday(now), 7)
}
