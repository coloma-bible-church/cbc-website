// The church calendar's months and years for the events pages, cached
import { type ArrangedEvents, arrangeEvents, withinSpan } from '@/events/arrange'
import { eventYears, monthSpan, type YearRange } from '@/events/month'
import { fetchFirstEventYear, fetchMonthEvents } from './calendar'
import { cachedCalendarRead, REFRESH_SECONDS, type RefreshOutcome } from './calendarCache'
import { calendarConfigured } from './config'

// Every month, past or to come, and the calendar's first year, are read from Google again once a
// page's copy is 15 minutes old, like the coming events on /events: one rule for editors, "changes
// reach the site within 15 minutes". A past month once kept its read for a day, so moving a weekly
// series' start back (2026-12-16) left November without its services for most of that day. The
// refresh job (./refreshCalendar) reads this year's months, next month and the first year every 5
// minutes, so their pages needn't wait for Google.
const month = cachedCalendarRead('google-calendar-month', fetchMonthEvents, REFRESH_SECONDS)
const firstYear = cachedCalendarRead(
  'google-calendar-first-year',
  fetchFirstEventYear,
  REFRESH_SECONDS,
)

/**
 * A month's events (YYYY-MM), past or to come: its weekly services, and everything else by date
 * (src/events/arrange.ts). Null when the calendar can't be read, as getUpcomingEvents.
 */
export async function getMonthEvents(key: string): Promise<ArrangedEvents | null> {
  if (!calendarConfigured()) return null
  const read = await month(key)
  if (!read) return null
  // Arranged over the wider read, then cut to the month
  const { from, to } = monthSpan(key)
  return withinSpan(arrangeEvents(read, read), { from: from.toISOString(), to: to.toISOString() })
}

/** The years the events pages cover: from the calendar's first through next year */
export async function getEventYears(): Promise<YearRange> {
  return eventYears(calendarConfigured() ? await firstYear('first') : null)
}

/** Reads a month (YYYY-MM) from Google now, for pages to find (the refresh job, ./refreshCalendar) */
export const refreshMonthEvents = (key: string): Promise<RefreshOutcome> => month.refresh(key)

/** Reads the calendar's first year from Google now, for pages to find (the refresh job) */
export const refreshEventYears = (): Promise<RefreshOutcome> => firstYear.refresh('first')
