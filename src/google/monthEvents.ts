// The church calendar's months and years for the events pages, cached
import { type ArrangedEvents, arrangeEvents, withinSpan } from '@/events/arrange'
import { eventYears, monthSpan, thisMonth, type YearRange } from '@/events/month'
import { fetchFirstEventYear, fetchMonthEvents } from './calendar'
import { cachedCalendarRead, REFRESH_SECONDS } from './calendarCache'
import { calendarConfigured } from './config'

// A past month rarely changes, so it's read from Google at most once a day. This month and the
// coming ones are read at most every 15 minutes, like the coming events on /events.
const DAY_SECONDS = 24 * 60 * 60
const pastMonth = cachedCalendarRead('google-calendar-past-month', fetchMonthEvents, DAY_SECONDS)
const month = cachedCalendarRead('google-calendar-month', fetchMonthEvents, REFRESH_SECONDS)
const firstYear = cachedCalendarRead('google-calendar-first-year', fetchFirstEventYear, DAY_SECONDS)

/**
 * A month's events (YYYY-MM), past or to come: its weekly services, and everything else by date
 * (src/events/arrange.ts). Null when the calendar can't be read, as getUpcomingEvents.
 */
export async function getMonthEvents(key: string): Promise<ArrangedEvents | null> {
  if (!calendarConfigured()) return null
  const read = await (key < thisMonth() ? pastMonth : month)(key)
  if (!read) return null
  // Arranged over the wider read, then cut to the month
  const { from, to } = monthSpan(key)
  return withinSpan(arrangeEvents(read, read), { from: from.toISOString(), to: to.toISOString() })
}

/** The years the events pages cover: from the calendar's first through next year */
export async function getEventYears(): Promise<YearRange> {
  return eventYears(calendarConfigured() ? await firstYear('first') : null)
}
