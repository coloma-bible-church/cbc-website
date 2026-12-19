// The church's weekly services as the home, About and Contact pages show them, from the weekly
// services the calendar holds (./arrange.ts finds them, as the Events pages' "Every week" does):
// how one is written ("Morning Worship · Sun 11:00 am"), which of them are meeting now, and the key
// an About page row points at one by. No server code, so pages, the admin and the tests can all
// use it.
import { formatTimeOfDay } from '@/utilities/clock'
import { fromLocal, localDate } from '@/utilities/churchTime'
import type { WeeklyService } from './arrange'

/** The days of the week as the site shortens them, Sunday first (as weekdayIndex counts) */
export const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

// Between the words of a service's day and time, so a line never breaks inside "Sun 11:00 am"
const NO_BREAK = '\u00a0'

/**
 * A service's day and time: "Sun 11:00 am", or "Sun, all day" for an all-day event. Its spaces are
 * no-break ones, so a narrow line never breaks inside it.
 */
export function serviceDayTime({ weekday, time }: Pick<WeeklyService, 'weekday' | 'time'>) {
  const day = SHORT_WEEKDAYS[weekday]
  return time ? `${day}${NO_BREAK}${formatTimeOfDay(time)}` : `${day},${NO_BREAK}all${NO_BREAK}day`
}

/**
 * A service on one line, as plain text: "Morning Worship · Sun 11:00 am", for the admin and the
 * Google status panel. The same words, dot and spaces as a line of the pages' ServiceTimeList
 * (src/components/ServiceTimes), so the two always read alike.
 */
export const serviceLine = (service: Pick<WeeklyService, 'title' | 'weekday' | 'time'>) =>
  `${service.title}${NO_BREAK}·${NO_BREAK}${serviceDayTime(service)}`

/**
 * What an About page row stores to point at a service: its title, day of the week and time as they
 * were when it was picked. The weekday and time are null when the row knows only the title.
 */
export type ServiceKey = { title: string; weekday: number | null; time: string | null }

/**
 * A service's key, written as the About page stores it: `["Morning Worship",0,"11:00"]`. The Events
 * pages' combineMonths (./arrange.ts) counts a service once by the same key.
 */
export const serviceKey = ({ title, weekday, time }: ServiceKey): string =>
  JSON.stringify([title, weekday, time])

/** A key written by serviceKey, or null if it isn't one */
export function parseServiceKey(key: string | null | undefined): ServiceKey | null {
  if (!key) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(key)
  } catch {
    return null
  }
  if (!Array.isArray(parsed) || parsed.length !== 3) return null
  const [title, weekday, time] = parsed as unknown[]
  if (typeof title !== 'string' || !title.trim()) return null
  if (weekday !== null && !(typeof weekday === 'number' && SHORT_WEEKDAYS[weekday])) return null
  if (time !== null && !(typeof time === 'string' && /^\d\d:\d\d$/.test(time))) return null
  return { title, weekday, time }
}

// A title as compared: lowercase, without the spaces around it, and with straight quotes, as an
// editor types on a computer, for the curly ones a phone types (and the site shows)
const comparable = (title: string) =>
  title.trim().toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"')

/**
 * Whether two titles name the same service: "Men’s Prayer" and " men's prayer" do. Case, the
 * spaces around it, and straight or curly quotes make no difference.
 */
export const sameTitle = (a: string, b: string) => comparable(a) === comparable(b)

/** How far ahead a service that hasn't begun yet counts as meeting now */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * The weekly services meeting now, out of those the calendar holds over the coming months (or a
 * saved copy of them): those with a date in the next seven days, or that began already, and that
 * haven't stopped before today. So when a service's time changes, the home page shows the old time
 * through its last date, and the new one from the week of its first.
 */
export function currentServices(weekly: WeeklyService[], now: Date = new Date()): WeeklyService[] {
  const today = localDate(now)
  const weekAhead = now.getTime() + WEEK_MS
  return weekly.filter(
    ({ from, through, time }) =>
      (!from || fromLocal(from, time ?? '00:00').getTime() < weekAhead) &&
      (!through || through >= today),
  )
}
