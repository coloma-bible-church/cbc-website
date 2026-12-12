// The church's calendar events as the site shows them, and how to write their dates and times.
// No server code, so pages and client components alike can import it.

import { TIME_ZONE, addDays, fromLocal, localDate } from '@/sermons/services'

/** One upcoming event from the church's Google Calendar */
export type CalendarEvent = {
  /** Google's id for the event (each date of a repeating event has its own) */
  id: string
  title: string
  /** Timed events: when it starts, as an ISO time in UTC. All-day events: its first day, YYYY-MM-DD. */
  start: string
  /** Timed events: when it ends, as an ISO time in UTC. All-day events: its last day, YYYY-MM-DD. */
  end: string
  allDay: boolean
  location?: string
  /** Plain text: line breaks kept, links written out as addresses. Show it with white-space: pre-line. */
  description?: string
}

/** An event as Google Calendar's events.list gives it (the fields the site asks for) */
export type GoogleEvent = {
  id?: string
  status?: string
  visibility?: string
  eventType?: string
  summary?: string
  description?: string
  location?: string
  start?: { date?: string; dateTime?: string }
  end?: { date?: string; dateTime?: string }
}

/**
 * Turns Google's events into the site's, leaving out what the public mustn't see. The site reads
 * the calendar as a service account allowed to see every event's details, so it drops events
 * marked private or confidential (whose details the public calendar hides) and canceled ones. It
 * keeps only ordinary events: never people's own entries (out of office, focus time, birthdays,
 * reservations from Gmail), nor any kind Google adds later. An event with no title is left out
 * too, in case Google hides a private event's details without saying it's private.
 */
export function normalizeEvents(items: GoogleEvent[]): CalendarEvent[] {
  return items.flatMap((item) => {
    const event = normalizeEvent(item)
    return event ? [event] : []
  })
}

export function normalizeEvent(item: GoogleEvent): CalendarEvent | undefined {
  if (item.status === 'cancelled') return undefined
  if (item.visibility === 'private' || item.visibility === 'confidential') return undefined
  if (item.eventType && item.eventType !== 'default') return undefined
  const title = item.summary?.trim()
  if (!title || !item.id || !item.start || !item.end) return undefined

  let start: string, end: string, allDay: boolean
  if (item.start.date && item.end.date) {
    allDay = true
    start = item.start.date
    // Google's end date is the day after the last
    end = item.end.date > item.start.date ? addDays(item.end.date, -1) : item.start.date
  } else if (item.start.dateTime && item.end.dateTime) {
    const from = new Date(item.start.dateTime)
    const to = new Date(item.end.dateTime)
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return undefined
    allDay = false
    start = from.toISOString()
    end = (to < from ? from : to).toISOString()
  } else {
    return undefined
  }

  const location = item.location?.trim()
  const description = item.description ? toPlainText(item.description) : ''
  return {
    id: item.id,
    title,
    start,
    end,
    allDay,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
  }
}

/** When an event is over, as a time in milliseconds */
export function eventEndsAt(event: CalendarEvent): number {
  // An all-day event lasts until its last day ends in Coloma
  return event.allDay
    ? fromLocal(addDays(event.end, 1), '00:00').getTime()
    : new Date(event.end).getTime()
}

// Google Calendar descriptions are HTML when written in Google's own editor, plain text otherwise

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    }
    return ENTITIES[name.toLowerCase()] ?? entity
  })
}

const stripTags = (html: string) => html.replace(/<\/?[a-z][^>]*>/gi, '')

// Google sends links pasted into its editor through its own redirect: google.com/url?q=<link>
function unwrapRedirect(href: string): string {
  try {
    const url = new URL(href)
    if (/^(www\.)?google\.com$/.test(url.hostname) && url.pathname === '/url') {
      return url.searchParams.get('q') || href
    }
  } catch {
    // Not a full address
  }
  return href
}

const bare = (address: string) =>
  address
    .replace(/^(https?:\/\/|mailto:)/i, '')
    .replace(/\/$/, '')
    .toLowerCase()

/** A link as plain text: its address, after its words when they say something else */
function linkText(attributes: string, inner: string): string {
  const text = decodeEntities(stripTags(inner)).trim()
  const quoted = /\bhref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attributes)
  const href = unwrapRedirect(decodeEntities(quoted?.[2] ?? quoted?.[3] ?? '').trim())
  if (!/^(https?:|mailto:)/i.test(href)) return text
  const address = href.replace(/^mailto:/i, '')
  if (!text || bare(text) === bare(href)) return address
  return `${text} (${address})`
}

/**
 * An event's description as plain text: tags removed, line breaks and paragraphs kept, links
 * written out as their addresses, and entities such as &amp; turned back into characters.
 */
export function toPlainText(description: string): string {
  let text = description.replace(/\r\n?/g, '\n')
  if (/<\/?[a-z][^>]*>/i.test(text)) {
    text = text
      // Line breaks in the HTML itself mean nothing; tags say where lines break
      .replace(/\n/g, ' ')
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attributes: string, inner: string) =>
        linkText(attributes, inner),
      )
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '\n• ')
      .replace(/<\/(p|div|h[1-6]|ul|ol|tr|blockquote)>/gi, '\n')
      .replace(/<(p|div|h[1-6]|ul|ol|tr|blockquote)\b[^>]*>/gi, '\n')
    text = stripTags(text)
  }
  return decodeEntities(text)
    .replace(/ /g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Dates and times are always written as they are in Coloma: the server runs in UTC

const dayFormats = new Map<string, Intl.DateTimeFormat>()
function format(options: Intl.DateTimeFormatOptions, timeZone = TIME_ZONE) {
  const key = JSON.stringify({ ...options, timeZone })
  let formatter = dayFormats.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone })
    dayFormats.set(key, formatter)
  }
  return formatter
}

const DAY: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' }
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }

// An all-day event's YYYY-MM-DD, as an instant whose UTC date is that day
const calendarDay = (day: string) => new Date(`${day}T12:00:00Z`)

/** The day an event starts in Coloma, as YYYY-MM-DD: for grouping events by day */
export function eventStartDay(event: CalendarEvent): string {
  return event.allDay ? event.start : localDate(event.start)
}

/** The day an event ends in Coloma, as YYYY-MM-DD */
export function eventEndDay(event: CalendarEvent): string {
  return event.allDay ? event.end : localDate(event.end)
}

const yearOf = (day: string) => day.slice(0, 4)

// The year is written only when the event isn't all this year
function withYear(event: CalendarEvent, now: Date): Intl.DateTimeFormatOptions {
  const thisYear = yearOf(localDate(now))
  return yearOf(eventStartDay(event)) === thisYear && yearOf(eventEndDay(event)) === thisYear
    ? DAY
    : { ...DAY, year: 'numeric' }
}

/**
 * The event's day or days: "Sunday, December 13", or "Thursday, December 24 – Saturday,
 * December 26" for one that lasts several. The year is added when it isn't this year.
 */
export function formatEventDate(event: CalendarEvent, now: Date = new Date()): string {
  return format(withYear(event, now), 'UTC').formatRange(
    calendarDay(eventStartDay(event)),
    calendarDay(eventEndDay(event)),
  )
}

/**
 * The event's times, or null for an all-day event: "10:30 – 11:45 AM", "7:00 PM" when it starts
 * and ends together, or "Fri 6:00 PM – Sun 12:00 PM" when it ends on a later day.
 */
export function formatEventTime(event: CalendarEvent): string | null {
  if (event.allDay) return null
  const start = new Date(event.start)
  const end = new Date(event.end)
  if (eventStartDay(event) === eventEndDay(event)) return format(TIME).formatRange(start, end)
  const at = (date: Date) =>
    `${format({ weekday: 'short' }).format(date)} ${format(TIME).format(date)}`
  return `${at(start)} – ${at(end)}`
}

/**
 * The event's date and time in one: "Sunday, December 13, 10:30 – 11:45 AM", "Thursday,
 * December 24" (all day), or "Friday, July 10 at 6:00 PM – Sunday, July 12 at 12:00 PM".
 */
export function formatEventWhen(event: CalendarEvent, now: Date = new Date()): string {
  if (event.allDay) return formatEventDate(event, now)
  return format({ ...withYear(event, now), ...TIME }).formatRange(
    new Date(event.start),
    new Date(event.end),
  )
}
