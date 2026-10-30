import { addDays } from '@/sermons/services'

// A bulletin's date is a day, not a moment. The admin's day picker saves noon UTC on the day chosen,
// whatever the editor's time zone, so the day is the date's UTC calendar date. Sermon dates are
// moments instead, read on the church's calendar (localDate).

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The day a bulletin is for, as YYYY-MM-DD; undefined when its date isn't a date */
export function bulletinDay(date: Date | string | null | undefined): string | undefined {
  if (!date) return undefined
  const time = new Date(date).getTime()
  return Number.isNaN(time) ? undefined : new Date(time).toISOString().slice(0, 10)
}

/** A day as the admin's day picker stores it: noon UTC */
export const noonOn = (day: string) => `${day}T12:00:00.000Z`

/** The same time a week later, for a copy of last week's bulletin */
export function nextWeek(date: Date | string | null | undefined): string | undefined {
  const day = bulletinDay(date)
  return day && noonOn(addDays(day, 7))
}

/** Whether text looks like a bulletin's slug, which is its day; anything else can't be one */
export const isBulletinSlug = (slug: string) => DAY.test(slug)

const longDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })
const fullDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' })

/** "November 1, 2026" */
export const formatBulletinDate = (day: string) => longDate.format(new Date(noonOn(day)))

/** "Sunday, November 1, 2026" */
export const formatBulletinDay = (day: string) => fullDate.format(new Date(noonOn(day)))
