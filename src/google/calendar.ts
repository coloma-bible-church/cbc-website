import { GoogleNotConfiguredError, googleGet } from './auth'
import { calendarId } from './config'
import { type CalendarEvent, type GoogleEvent, normalizeEvents } from './events'

export const CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars'
/** How far ahead the site lists events */
export const DAYS_AHEAD = 120
// Far more than a church's calendar holds in that time, each date of a weekly event included
const MAX_EVENTS = 250
// Only what the site shows, and whether an event may be shown at all
const FIELDS =
  'summary,items(id,status,visibility,eventType,summary,description,location,start,end)'

export type UpcomingEvents = {
  /** The calendar's name in Google Calendar */
  calendarName: string
  events: CalendarEvent[]
}

/**
 * The events in the next DAYS_AHEAD days from the church's calendar (GOOGLE_CALENDAR_ID), soonest
 * first, each date of a repeating event on its own, without private, confidential or canceled
 * ones. Straight from Google, uncached; pages use getUpcomingEvents (./upcomingEvents).
 */
export async function fetchUpcomingEvents(now: Date = new Date()): Promise<UpcomingEvents> {
  const id = calendarId()
  if (!id) throw new GoogleNotConfiguredError(['GOOGLE_CALENDAR_ID'])
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    // Events still going on count: Google compares timeMin with an event's end
    timeMin: now.toISOString(),
    timeMax: new Date(now.getTime() + DAYS_AHEAD * 86_400_000).toISOString(),
    maxResults: String(MAX_EVENTS),
    fields: FIELDS,
  })
  const res = await googleGet(
    'calendar',
    `${CALENDAR_EVENTS_URL}/${encodeURIComponent(id)}/events?${params}`,
  )
  const body = (await res.json()) as { summary?: string; items?: GoogleEvent[] }
  return { calendarName: body.summary ?? '', events: normalizeEvents(body.items ?? []) }
}
