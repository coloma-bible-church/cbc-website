import { monthSpan } from '@/events/month'
import { GoogleNotConfiguredError, googleGet } from './auth'
import { calendarId } from './config'
import { type CalendarItems, type GoogleEvent, eventStartDay, normalizeItems } from './events'

export const CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars'
/** How far ahead the site lists events */
export const DAYS_AHEAD = 120
// Far more than a church's calendar holds in that time, each date of a weekly event included
const MAX_EVENTS = 250
// Only what the site shows, whether an event may be shown at all, and which series a date of a
// repeating event belongs to (with when it was due), for finding weekly services
const FIELDS =
  'summary,items(id,status,visibility,eventType,summary,description,location,start,end,' +
  'recurringEventId,originalStartTime)'

export type CalendarRead = CalendarItems & {
  /** The calendar's name in Google Calendar */
  calendarName: string
  /** What was asked for, as ISO times: the events that end after `from` and start before `to` */
  from: string
  to: string
}

async function listEvents(params: Record<string, string>) {
  const id = calendarId()
  if (!id) throw new GoogleNotConfiguredError(['GOOGLE_CALENDAR_ID'])
  const query = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', ...params })
  const res = await googleGet(
    'calendar',
    `${CALENDAR_EVENTS_URL}/${encodeURIComponent(id)}/events?${query}`,
  )
  return (await res.json()) as { summary?: string; items?: GoogleEvent[] }
}

/**
 * The events between two times from the church's calendar (GOOGLE_CALENDAR_ID), each date of a
 * repeating event on its own, without private, confidential or deleted ones, and the dates deleted
 * from repeating events (showDeleted), which pages show for weekly services. Straight from Google,
 * uncached.
 */
export async function fetchEvents(from: Date, to: Date): Promise<CalendarRead> {
  const body = await listEvents({
    showDeleted: 'true',
    // Events still going on count: Google compares timeMin with an event's end
    timeMin: from.toISOString(),
    timeMax: to.toISOString(),
    maxResults: String(MAX_EVENTS),
    fields: FIELDS,
  })
  return {
    calendarName: body.summary ?? '',
    from: from.toISOString(),
    to: to.toISOString(),
    ...normalizeItems(body.items ?? []),
  }
}

/** The events in the next DAYS_AHEAD days, uncached; pages use getUpcomingEvents (./upcomingEvents) */
export const fetchUpcomingEvents = (now: Date = new Date()): Promise<CalendarRead> =>
  fetchEvents(now, new Date(now.getTime() + DAYS_AHEAD * 86_400_000))

/** How much more than the month is read, so a weekly service's run doesn't seem to stop at its edge */
export const MONTH_MARGIN_DAYS = 7

/**
 * A month's events (YYYY-MM), in Coloma's time, with a week more either side (the read's from and
 * to say so); pages use getMonthEvents (./monthEvents), which shows only the month
 */
export function fetchMonthEvents(key: string): Promise<CalendarRead> {
  const { from, to } = monthSpan(key)
  const margin = MONTH_MARGIN_DAYS * 86_400_000
  return fetchEvents(new Date(from.getTime() - margin), new Date(to.getTime() + margin))
}

/**
 * The year of the calendar's first event the site could show, or null if it has none: so the
 * events pages don't offer years before it
 */
export async function fetchFirstEventYear(): Promise<number | null> {
  // Earliest first, from the very beginning; a few, in case the first are private
  const body = await listEvents({
    maxResults: '25',
    fields: 'items(id,status,visibility,eventType,summary,start,end)',
  })
  const [first] = normalizeItems(body.items ?? []).events
  if (!first) return null
  return Number(eventStartDay(first).slice(0, 4))
}
