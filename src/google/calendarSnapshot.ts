// The one copy of the church calendar that every events page shows: /events, each month's and
// each year's page, and the years they offer. The webmaster's rule: "These event pages need to
// change together. Any data tearing between them will only confuse visitors." Each page once kept
// its own copy, read on its own clock, so after a change they could disagree for up to 15 minutes
// (in December 2026, a cancellation showed on December's and 2026's pages before /events). Now the
// calendar is read all at once, from the first day of last year through the last day of next year
// (snapshotSpan in ./calendar), and replaced as a whole, so every page shows the same read.
import { cache } from 'react'

import {
  type ArrangedEvents,
  arrangeEvents,
  itemsWithin,
  overlaps,
  type Span,
} from '@/events/arrange'
import type { Address } from '@/SiteSettings/format'
import { type CalendarSnapshot, fetchCalendarSnapshot } from './calendar'
import { cachedCalendarRead, REFRESH_SECONDS, type RefreshOutcome } from './calendarCache'
import { calendarConfigured } from './config'

// Read by the refresh job every 5 minutes (./refreshCalendar), and, should it stop, by the first
// page to need it once 15 minutes old: always the whole of it, once at a time (./calendarCache).
// Next.js' data cache keeps an entry only up to 2 MB; three years of a dozen weekly services, each
// date with a description, are about 1 MB (tests/int/calendarSnapshot.int.spec.ts checks).
const snapshot = cachedCalendarRead(
  'google-calendar-snapshot',
  () => fetchCalendarSnapshot(),
  REFRESH_SECONDS,
)

/**
 * The calendar snapshot, read from Google within the last 15 minutes, or null when the calendar
 * can't be read (Google isn't set up here, or it failed with nothing read in the last day). Within
 * one page, its metadata included, always the same one (React's cache).
 */
export const getCalendarSnapshot = cache(async (): Promise<CalendarSnapshot | null> =>
  calendarConfigured() ? snapshot('whole') : null,
)

/** Reads the whole snapshot from Google now, for pages to find (the refresh job, ./refreshCalendar) */
export const refreshCalendarSnapshot = (): Promise<RefreshOutcome> => snapshot.refresh('whole')

/**
 * A span of the snapshot (which must hold it), arranged as a read of that span alone would be: its
 * weekly services, and everything else by date (src/events/arrange.ts)
 */
export function arrangeSpan(
  calendar: CalendarSnapshot,
  span: Span,
  address?: Address,
): ArrangedEvents {
  const arranged = arrangeEvents(itemsWithin(calendar, span), span, {
    address,
    allDates: calendar.events,
  })
  // itemsWithin also gives the moved dates that were due in the span, for their notes alone
  return { ...arranged, events: arranged.events.filter(overlaps(span)) }
}
