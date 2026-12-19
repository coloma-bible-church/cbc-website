// The events pages' months and years: their addresses, their days, and when they begin and end in
// Coloma. A month is written YYYY-MM ("2027-01"), a day YYYY-MM-DD. No server code.
import type { Breadcrumb } from '@/components/Breadcrumbs'
import { addDays, fromLocal, localDate } from '@/sermons/services'

export const EVENTS_PATH = '/events'

/** The first step of a year's or a month's breadcrumb trail */
export const EVENTS_CRUMB: Breadcrumb = { href: EVENTS_PATH, label: 'Events' }

/** "2027-01" */
export const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`

/** The month some months after or before: addMonths('2027-01', -1) is '2026-12' */
export function addMonths(key: string, months: number): string {
  const [year, month] = key.split('-').map(Number)
  const index = year * 12 + month - 1 + months
  return monthKey(Math.floor(index / 12), (index % 12) + 1)
}

/** The month it is in Coloma */
export const thisMonth = (now: Date = new Date()) => localDate(now).slice(0, 7)

/** A month's page: /events/2027/01 */
export const eventsMonthPath = (key: string) => `${EVENTS_PATH}/${key.replace('-', '/')}`

/** A year's page: /events/2027 */
export const eventsYearPath = (year: number) => `${EVENTS_PATH}/${year}`

/** A month's first and last days */
export const firstDayOf = (key: string) => `${key}-01`
export const lastDayOf = (key: string) => addDays(`${addMonths(key, 1)}-01`, -1)

/**
 * When a month begins and ends in Coloma: midnight on its first day and on the next month's, in
 * Eastern time, standard or daylight as it is then
 */
export function monthSpan(key: string): { from: Date; to: Date } {
  return {
    from: fromLocal(firstDayOf(key), '00:00'),
    to: fromLocal(`${addMonths(key, 1)}-01`, '00:00'),
  }
}

/** Where a month's calendar links a day to: its place in the month's list */
export const dayAnchor = (day: string) => `day-${day}`

/** A day's place in the week, 0 for Sunday */
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay()

/**
 * A month's weeks for a calendar, Sunday first as the church's week is: each week its seven days,
 * with null for the days of the months either side
 */
export function monthWeeks(key: string): (string | null)[][] {
  const days: (string | null)[] = Array(weekdayOf(firstDayOf(key))).fill(null)
  for (let day = firstDayOf(key); day.startsWith(key); day = addDays(day, 1)) days.push(day)
  while (days.length % 7) days.push(null)
  return Array.from({ length: days.length / 7 }, (_, week) => days.slice(week * 7, week * 7 + 7))
}

/** The years the events pages cover, first and last */
export type YearRange = { first: number; last: number }

/**
 * From the first year the calendar has events in (this year until that's known, or if it's later)
 * through next year: pages further out would only ever be empty.
 */
export function eventYears(
  firstYear: number | null | undefined,
  now: Date = new Date(),
): YearRange {
  const year = Number(localDate(now).slice(0, 4))
  return { first: Math.min(firstYear ?? year, year), last: year + 1 }
}

/** The year in an address, if it's four digits within the range */
export function parseYear(value: string | undefined, years: YearRange): number | undefined {
  if (!value || !/^\d{4}$/.test(value)) return undefined
  const year = Number(value)
  return year >= years.first && year <= years.last ? year : undefined
}

/** The month in an address, if it's 01 to 12: always two digits, the one way the site links */
export const parseMonth = (value: string | undefined): number | undefined =>
  value && /^(0[1-9]|1[0-2])$/.test(value) ? Number(value) : undefined

/** Whether a month is on the events pages */
export const monthInRange = (key: string, years: YearRange) => {
  const year = Number(key.slice(0, 4))
  return year >= years.first && year <= years.last
}

/** How many months ahead the sitemap lists, after this one */
const SITEMAP_MONTHS_AHEAD = 3

/** The events pages for the sitemap: this year's and next year's, and this month's and the next few */
export function eventsSitemapPaths(now: Date = new Date()): string[] {
  const month = thisMonth(now)
  const year = Number(month.slice(0, 4))
  return [
    eventsYearPath(year),
    eventsYearPath(year + 1),
    ...Array.from({ length: SITEMAP_MONTHS_AHEAD + 1 }, (_, ahead) =>
      eventsMonthPath(addMonths(month, ahead)),
    ),
  ]
}
