// The church calendar's coming events for the site's pages, cached
import { type ArrangedEvents, arrangeEvents, withoutEnded } from '@/events/arrange'
import { fetchUpcomingEvents } from './calendar'
import { cachedCalendarRead, REFRESH_SECONDS, type RefreshOutcome } from './calendarCache'
import { calendarConfigured } from './config'

export { CALENDAR_TAG } from './calendarCache'

// Read from Google every 5 minutes by the refresh job, and by a page once its copy is 15 minutes old
const cachedUpcoming = cachedCalendarRead(
  'google-calendar-upcoming',
  () => fetchUpcomingEvents(),
  REFRESH_SECONDS,
)

/**
 * The church calendar's coming events for pages: the weekly services, and everything else soonest
 * first (src/events/arrange.ts), read from Google within the last 15 minutes. Null when the calendar
 * can't be read (Google isn't set up here, or it failed and the failure is logged): show a fallback
 * then, such as a link to the calendar's public page. Events that have ended since the last read
 * are left out. Write their dates and times with formatEventDate and formatEventTime (./events),
 * which use Coloma's time zone.
 */
export async function getUpcomingEvents(): Promise<ArrangedEvents | null> {
  if (!calendarConfigured()) return null
  const read = await cachedUpcoming('next')
  if (!read) return null
  // Arranged over the span it was read for, so a weekly service isn't taken to start next week
  // because this week's date has ended since
  return withoutEnded(arrangeEvents(read, read))
}

/** Reads the coming events from Google now, for pages to find (the refresh job, ./refreshCalendar) */
export const refreshUpcomingEvents = (): Promise<RefreshOutcome> => cachedUpcoming.refresh('next')
