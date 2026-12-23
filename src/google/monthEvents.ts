// The church calendar's months and years for the events pages, from the calendar snapshot
import { type ArrangedEvents, arrangeEvents, spanCovers, withinSpan } from '@/events/arrange'
import { eventYears, monthSpan, type YearRange } from '@/events/month'
import { type CalendarSnapshot, fetchMonthEvents, monthReadSpan, snapshotSpan } from './calendar'
import { cachedCalendarRead, REFRESH_SECONDS } from './calendarCache'
import { arrangeSpan, getCalendarSnapshot } from './calendarSnapshot'
import { churchAddress } from './churchAddress'
import { calendarConfigured } from './config'

// A month the snapshot doesn't hold, from before last year (or, for the few minutes after New Year
// until the snapshot is read again, from the new next year), is read on its own, as every month
// once was: older months rarely change, and are seldom visited. Read again once a page's copy is 15
// minutes old, the one rule for editors: "changes reach the site within 15 minutes".
const ownMonth = cachedCalendarRead('google-calendar-month', fetchMonthEvents, REFRESH_SECONDS)

// A month from the snapshot, arranged over the week either side it would have been read with, then
// cut to the month; or, for one the snapshot doesn't hold, from a read of its own. None when the
// snapshot that would hold it can't be read: the month isn't read on its own then.
async function arrangeMonth(
  calendar: CalendarSnapshot | null,
  key: string,
): Promise<ArrangedEvents | null> {
  const read = monthReadSpan(key)
  const { from, to } = monthSpan(key)
  const month = { from: from.toISOString(), to: to.toISOString() }
  if (calendar ? spanCovers(calendar, read) : spanCovers(snapshotSpan(), read)) {
    return calendar && withinSpan(arrangeSpan(calendar, read, await churchAddress()), month)
  }
  const own = await ownMonth(key)
  return own && withinSpan(arrangeEvents(own, own, { address: await churchAddress() }), month)
}

/**
 * A month's events (YYYY-MM), past or to come: its weekly services, and everything else by date
 * (src/events/arrange.ts). Null when the calendar can't be read, as getUpcomingEvents.
 */
export async function getMonthEvents(key: string): Promise<ArrangedEvents | null> {
  if (!calendarConfigured()) return null
  return arrangeMonth(await getCalendarSnapshot(), key)
}

/** The years the events pages cover: from the calendar's first through next year */
export async function getEventYears(): Promise<YearRange> {
  const calendar = calendarConfigured() ? await getCalendarSnapshot() : null
  return eventYears(calendar?.firstYear)
}
