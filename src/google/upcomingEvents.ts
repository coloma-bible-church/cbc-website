// The church calendar's coming events for the site's pages, from the calendar snapshot
import { type ArrangedEvents, type Span, withoutEnded } from '@/events/arrange'
import { DAYS_AHEAD } from './calendar'
import { arrangeSpan, getCalendarSnapshot } from './calendarSnapshot'
import { churchAddress } from './churchAddress'

/**
 * What /events lists: the next DAYS_AHEAD days, from now, as Google would give them if asked now (a
 * weekly service isn't taken to start next week because this week's date has ended). The home,
 * About and Contact pages find the weekly services over the same span (./weeklyServices), with a
 * few weeks before it read too, so a service in its last weeks still counts as weekly there while
 * /events lists those last dates one by one. A snapshot is at most a day old, and holds all of next
 * year, so it always holds this span.
 */
export const upcomingSpan = (now: Date = new Date()): Span => ({
  from: now.toISOString(),
  to: new Date(now.getTime() + DAYS_AHEAD * 86_400_000).toISOString(),
})

/**
 * The church calendar's coming events for pages: the weekly services, and everything else soonest
 * first (src/events/arrange.ts), over the next DAYS_AHEAD days, from the calendar snapshot that
 * every events page shows (./calendarSnapshot), read from Google within the last 15 minutes. Null
 * when the calendar can't be read (Google isn't set up here, or it failed and the failure is
 * logged): show a fallback then, such as a link to the calendar's public page. Write their dates
 * and times with formatEventDate and formatEventTime (./events), which use Coloma's time zone.
 */
export async function getUpcomingEvents(now: Date = new Date()): Promise<ArrangedEvents | null> {
  const calendar = await getCalendarSnapshot()
  if (!calendar) return null
  const arranged = arrangeSpan(calendar, upcomingSpan(now), await churchAddress())
  return withoutEnded(arranged, now.getTime())
}
