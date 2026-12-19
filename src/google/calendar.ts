import { getPayload } from 'payload'

import type { Span } from '@/events/arrange'
import { monthKey, monthSpan, thisMonth } from '@/events/month'
import { GoogleNotConfiguredError, googleGet, googleGetWithKey } from './auth'
import { calendarAccess, calendarApiKey, calendarId } from './config'
import { type CalendarItems, type GoogleEvent, eventStartDay, normalizeItems } from './events'

export const CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars'
/** How far ahead the site lists events */
export const DAYS_AHEAD = 120
// Google gives events a page at a time, up to this many on a page (its most), though it may give
// fewer, even with more to come; the site reads on until the last page, or MAX_PAGES. Even at 250
// a page, Google's own default, that's 5,000 events: over twice what the snapshot's three years or
// so hold for a church with a dozen weekly services (about 2,000), each date of a weekly event and
// each deleted date included.
const MAX_EVENTS = 2500
const MAX_PAGES = 20
// Only what the site shows, whether an event may be shown at all, and which series a date of a
// repeating event belongs to (with when it was due), for finding weekly services; and the next
// page's token, which Google leaves out unless asked for
const FIELDS =
  'summary,nextPageToken,items(id,status,visibility,eventType,summary,description,location,' +
  'start,end,recurringEventId,originalStartTime)'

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
  const url = `${CALENDAR_EVENTS_URL}/${encodeURIComponent(id)}/events?${query}`
  // As the service account where the site signs in to Google; with the API key where it can't
  // (the staging site), which Google answers the same way for a public calendar
  const key = calendarAccess() === 'api-key' ? calendarApiKey() : undefined
  const res = key ? await googleGetWithKey('calendar', url, key) : await googleGet('calendar', url)
  return (await res.json()) as { summary?: string; items?: GoogleEvent[]; nextPageToken?: string }
}

// Logged through Payload, imported when first needed, as ./calendarCache does
async function warn(msg: string) {
  const logger = await import('@payload-config')
    .then(({ default: config }) => getPayload({ config }))
    .then((payload) => payload.logger)
    .catch(() => undefined)
  if (logger) logger.warn(msg)
  else console.warn(msg)
}

/**
 * The events between two times from the church's calendar (GOOGLE_CALENDAR_ID), each date of a
 * repeating event on its own, without private, confidential or deleted ones, and the dates deleted
 * from repeating events (showDeleted), which pages show for weekly services. Read page after page,
 * as Google gives them, up to MAX_PAGES. Straight from Google, uncached.
 */
export async function fetchEvents(from: Date, to: Date): Promise<CalendarRead> {
  const params = {
    showDeleted: 'true',
    // Events still going on count: Google compares timeMin with an event's end
    timeMin: from.toISOString(),
    timeMax: to.toISOString(),
    maxResults: String(MAX_EVENTS),
    fields: FIELDS,
  }
  const pages = [await listEvents(params)]
  let token = pages[0].nextPageToken
  while (token) {
    if (pages.length === MAX_PAGES) {
      await warn(
        `Read only the first ${MAX_PAGES} pages of the church calendar from ${params.timeMin} to ` +
          `${params.timeMax}: its later events are left out, and a weekly service may seem to stop early`,
      )
      break
    }
    const page = await listEvents({ ...params, pageToken: token })
    pages.push(page)
    token = page.nextPageToken
  }
  return {
    calendarName: pages[0].summary ?? '',
    from: params.timeMin,
    to: params.timeMax,
    ...normalizeItems(pages.flatMap((page) => page.items ?? [])),
  }
}

/**
 * The events in the next DAYS_AHEAD days, uncached: for the admin's check that the site can read
 * the calendar (./status). Pages show them from the calendar snapshot (./upcomingEvents).
 */
export const fetchUpcomingEvents = (now: Date = new Date()): Promise<CalendarRead> =>
  fetchEvents(now, new Date(now.getTime() + DAYS_AHEAD * 86_400_000))

/** How much more than the month is read, so a weekly service's run doesn't seem to stop at its edge */
export const MONTH_MARGIN_DAYS = 7

/** What's read for a month (YYYY-MM): the month in Coloma's time, with a week more either side */
export function monthReadSpan(key: string): Span {
  const { from, to } = monthSpan(key)
  const margin = MONTH_MARGIN_DAYS * 86_400_000
  return {
    from: new Date(from.getTime() - margin).toISOString(),
    to: new Date(to.getTime() + margin).toISOString(),
  }
}

/**
 * A month's events (YYYY-MM), over monthReadSpan (the read's from and to say so): for a month the
 * calendar snapshot doesn't hold. Pages use getMonthEvents (./monthEvents), which shows only the
 * month.
 */
export function fetchMonthEvents(key: string): Promise<CalendarRead> {
  const { from, to } = monthReadSpan(key)
  return fetchEvents(new Date(from), new Date(to))
}

/**
 * What the calendar snapshot covers: from the first day of last year through the last day of next
 * year, in Coloma's time, which the events pages normally show, with a month's week more either
 * side, so the first and last months are read as any other
 */
export function snapshotSpan(now: Date = new Date()): Span {
  const year = Number(thisMonth(now).slice(0, 4))
  return {
    from: monthReadSpan(monthKey(year - 1, 1)).from,
    to: monthReadSpan(monthKey(year + 1, 12)).to,
  }
}

/** The calendar as every events page shows it, read at once: see ./calendarSnapshot */
export type CalendarSnapshot = CalendarRead & {
  /** The year of the calendar's first event the site could show (fetchFirstEventYear) */
  firstYear: number | null
}

/**
 * The calendar snapshot from Google now, uncached: the events over snapshotSpan, page after page,
 * and the calendar's first year. Fails if either read does, so it's only ever whole.
 */
export async function fetchCalendarSnapshot(now: Date = new Date()): Promise<CalendarSnapshot> {
  const { from, to } = snapshotSpan(now)
  const [read, firstYear] = await Promise.all([
    fetchEvents(new Date(from), new Date(to)),
    fetchFirstEventYear(),
  ])
  return { ...read, firstYear }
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
