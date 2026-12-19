// The church's calendar and clock: Coloma, Michigan, in Eastern time, standard or daylight as it is
// then. The server runs in UTC, so nothing here uses the computer's own time zone. A day is written
// YYYY-MM-DD. No server code, so pages, the admin and the tests can all use it (as clock.ts, which
// writes a time of day).

/** Coloma's time zone. The one place that names it: everything else imports it. */
export const TIME_ZONE = 'America/Detroit'

/** The days of the week, Sunday first as the church's week is (and as weekdayIndex counts) */
export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const

// Building a formatter is slow; the podcast feed calls localDate for every episode
const localDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The calendar date in the church's time zone, as YYYY-MM-DD */
export function localDate(date: Date | string): string {
  return localDateFormat.format(new Date(date))
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** Whether a value is a bare day, YYYY-MM-DD, rather than an instant */
export const isDay = (value: unknown): value is string =>
  typeof value === 'string' && DAY_PATTERN.test(value)

/**
 * The day a date is on in Coloma, as YYYY-MM-DD: a bare YYYY-MM-DD is that day, and an instant
 * (a Date, or an ISO time) is the day it is here
 */
export function dayOf(date: Date | string): string {
  return isDay(date) ? date : localDate(date)
}

/** The date some days before or after a YYYY-MM-DD date */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/**
 * A YYYY-MM-DD as noon UTC that day: an instant whose UTC date is the day, to read its weekday or
 * write it with a formatter in UTC
 */
export const noonUTC = (day: string) => new Date(`${day}T12:00:00Z`)

/** A YYYY-MM-DD's place in the week, 0 for Sunday: its index in WEEKDAYS */
export const weekdayIndex = (day: string) => noonUTC(day).getUTCDay()

// The church's wall clock, to the minute, for fromLocal. Built once, since building a formatter is
// slow: the events pages call fromLocal thousands of times
const wallClockFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
})

// Built once, since building a formatter is slow: the events pages write a time for each event
const localTimeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})

/**
 * The time of day an instant is in Coloma, 24-hour: "09:45". Written so as text it sorts and
 * compares as the times do ("09:45" < "18:00"); src/utilities/clock.ts writes one for people.
 */
export const localTime = (date: Date | string): string => localTimeFormat.format(new Date(date))

/** The instant at which a local date and time (in the church's time zone) happens */
export function fromLocal(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, h, mi)
  // How far the zone's wall clock is from UTC at that moment
  const parts = wallClockFormat.formatToParts(new Date(guess))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
  return new Date(guess - (wall - guess))
}

// A way of writing a date, as a function of an instant or a YYYY-MM-DD (see dayOf). Each writes
// the day itself, in UTC from noonUTC, so an instant and its day in Coloma read the same. The
// formatter is built once.
function dateFormat(options: Intl.DateTimeFormatOptions): (date: Date | string) => string {
  const format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' })
  return (date) => format.format(noonUTC(dayOf(date)))
}

/** "Sunday, October 26, 2026", on the church's calendar */
export const fullDate = dateFormat({
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
})

/** "October 26, 2026", on the church's calendar */
export const longDate = dateFormat({ month: 'long', day: 'numeric', year: 'numeric' })

/** "Oct 26, 2026", on the church's calendar */
export const shortDate = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' })

/** "Sun, Oct 26, 2026", on the church's calendar */
export const shortDateWithWeekday = dateFormat({
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
