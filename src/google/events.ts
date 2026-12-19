// The church's calendar events as the site shows them, and how to write their dates and times.
// No server code, so pages and client components alike can import it.

import { TIME_ZONE, addDays, fromLocal, localDate } from '@/sermons/services'
import { clockFromParts, formatClock } from '@/utilities/clock'

/** One event from the church's Google Calendar */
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
  /** One date of a repeating event: the series it belongs to, and when it was due (see Occurrence) */
  occurrence?: Occurrence
  /**
   * Called off: its title started with "Canceled" (an editor's way of canceling one date; the word
   * is taken off the title), or it's a date deleted from a weekly service (src/events/arrange.ts)
   */
  canceled?: boolean
  /** A weekly service's date moved to another day or time: when it was due, as `start` is written */
  movedFrom?: string
}

/** Which repeating event a date belongs to, and when it was due, even if it has been moved */
export type Occurrence = {
  /** Google's id for the whole series */
  seriesId: string
  /** When the series had it start: an ISO time in UTC, or YYYY-MM-DD for an all-day event */
  originalStart: string
}

/**
 * One date deleted from a repeating event. Google gives only which series, and when it was due:
 * no title, so the site shows it only for a weekly service, under that service's title.
 */
export type CalendarCancellation = Occurrence & { id: string; allDay: boolean }

/** The calendar's events and deleted dates, as one read from Google gives them */
export type CalendarItems = {
  events: CalendarEvent[]
  cancellations: CalendarCancellation[]
  /**
   * Dates of repeating events that are private, so never shown: only which series and when, never
   * a detail. They count as a week of a weekly service, so one private date doesn't break its run.
   */
  hidden?: Occurrence[]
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
  /** One date of a repeating event: the series' id */
  recurringEventId?: string
  /** One date of a repeating event: when the series has it start, even if it was moved */
  originalStartTime?: { date?: string; dateTime?: string }
}

/**
 * Turns Google's events into the site's, leaving out what the public mustn't see. The site reads
 * the calendar as a service account allowed to see every event's details, so it drops events
 * marked private or confidential (whose details the public calendar hides) and deleted ones. It
 * keeps only ordinary events: never people's own entries (out of office, focus time, birthdays,
 * reservations from Gmail), nor any kind Google adds later. An event with no title is left out
 * too, in case Google hides a private event's details without saying it's private.
 *
 * Google gives deleted events only when asked (showDeleted). A date deleted from a repeating event
 * becomes a cancellation, which names no more than its series and when it was due; any other
 * deleted event is left out.
 */
export function normalizeItems(items: GoogleEvent[]): CalendarItems {
  const events: CalendarEvent[] = []
  const cancellations: CalendarCancellation[] = []
  const hidden: Occurrence[] = []
  for (const item of items) {
    if (item.status === 'cancelled') {
      const cancellation = normalizeCancellation(item)
      if (cancellation) cancellations.push(cancellation)
    } else {
      const event = normalizeEvent(item)
      const due = item.recurringEventId ? originalStart(item) : undefined
      if (event) events.push(event)
      else if (due && (item.visibility === 'private' || item.visibility === 'confidential')) {
        hidden.push({ seriesId: item.recurringEventId!, originalStart: due.start })
      }
    }
  }
  return { events, cancellations, hidden }
}

/** The events of normalizeItems, without the cancellations */
export const normalizeEvents = (items: GoogleEvent[]): CalendarEvent[] =>
  normalizeItems(items).events

// A title an editor marked to call off one date: "Canceled: Prayer meeting", "CANCELED - …",
// "(Canceled) …", spelled with one l or (as the British do) two
const CANCELED_TITLE = /^[\s([*]*cancel{1,2}ed\b[\s:;,.)\]*–—-]*/i

// When a date of a repeating event was due, written as the site writes start: undefined if Google
// didn't say, or said something that isn't a time
function originalStart(item: GoogleEvent): { start: string; allDay: boolean } | undefined {
  const { date, dateTime } = item.originalStartTime ?? {}
  if (date) return { start: date, allDay: true }
  const time = dateTime ? new Date(dateTime) : undefined
  return time && !Number.isNaN(time.getTime())
    ? { start: time.toISOString(), allDay: false }
    : undefined
}

function normalizeCancellation(item: GoogleEvent): CalendarCancellation | undefined {
  if (item.visibility === 'private' || item.visibility === 'confidential') return undefined
  if (item.eventType && item.eventType !== 'default') return undefined
  const due = originalStart(item)
  if (!item.id || !item.recurringEventId || !due) return undefined
  return {
    id: item.id,
    seriesId: item.recurringEventId,
    originalStart: due.start,
    allDay: due.allDay,
  }
}

export function normalizeEvent(item: GoogleEvent): CalendarEvent | undefined {
  if (item.status === 'cancelled') return undefined
  if (item.visibility === 'private' || item.visibility === 'confidential') return undefined
  if (item.eventType && item.eventType !== 'default') return undefined
  let title = item.summary?.trim()
  if (!title || !item.id || !item.start || !item.end) return undefined
  const canceled = CANCELED_TITLE.test(title)
  if (canceled) title = title.replace(CANCELED_TITLE, '').trim() || title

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
  const due = item.recurringEventId ? originalStart(item) : undefined
  return {
    id: item.id,
    title,
    start,
    end,
    allDay,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    ...(due ? { occurrence: { seriesId: item.recurringEventId!, originalStart: due.start } } : {}),
    ...(canceled ? { canceled } : {}),
  }
}

// When each day (YYYY-MM-DD) begins in Coloma, kept once worked out. Every events page picks its
// span out of the whole calendar snapshot (itemsWithin, src/events/arrange.ts), asking when each
// all-day date in three years begins and ends, twelve times over for a year's page: worked out
// afresh each time, a weekly all-day event or two took a year's page half a second. Three years
// hold about a thousand days; should it ever hold MIDNIGHTS_KEPT, it starts again.
const MIDNIGHTS_KEPT = 10_000
const midnights = new Map<string, number>()
function midnight(day: string): number {
  let at = midnights.get(day)
  if (at === undefined) {
    if (midnights.size >= MIDNIGHTS_KEPT) midnights.clear()
    at = fromLocal(day, '00:00').getTime()
    midnights.set(day, at)
  }
  return at
}

/** When an event starts, as a time in milliseconds: an all-day event, at midnight in Coloma */
export function eventStartsAt(event: Pick<CalendarEvent, 'start' | 'allDay'>): number {
  return event.allDay ? midnight(event.start) : Date.parse(event.start)
}

/** When an event is over, as a time in milliseconds */
export function eventEndsAt(event: CalendarEvent): number {
  // An all-day event lasts until its last day ends in Coloma
  return event.allDay ? midnight(addDays(event.end, 1)) : Date.parse(event.end)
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

/** "Sunday, January 17": a day written YYYY-MM-DD, with its year when it isn't this year */
export function formatDay(day: string, now: Date = new Date()): string {
  const options: Intl.DateTimeFormatOptions =
    yearOf(day) === yearOf(localDate(now)) ? DAY : { ...DAY, year: 'numeric' }
  return format(options, 'UTC').format(calendarDay(day))
}

/** "January 17": a day written YYYY-MM-DD, without its weekday, with its year when it isn't this year */
export function formatShortDay(day: string, now: Date = new Date()): string {
  const options: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric' }
  if (yearOf(day) !== yearOf(localDate(now))) options.year = 'numeric'
  return format(options, 'UTC').format(calendarDay(day))
}

/** The time of day in Coloma, 24-hour: "09:45" */
export const localTime = (date: string | Date): string =>
  format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(date))

/** "9:45 am" (src/utilities/clock.ts), from a time of day written "09:45" */
export function formatTimeOfDay(time: string): string {
  const [hour, minute] = time.split(':').map(Number)
  return formatClock({ hour, minute })
}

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
 * The event's times, or null for an all-day event: "10:30 – 11:45 am", "7:00 pm" when it starts
 * and ends together, or "Fri 6:00 pm – Sun 12:00 pm" when it ends on a later day. Written as
 * src/utilities/clock.ts writes times, like the times from Site settings.
 */
export function formatEventTime(event: CalendarEvent): string | null {
  if (event.allDay) return null
  const start = new Date(event.start)
  const end = new Date(event.end)
  if (eventStartDay(event) === eventEndDay(event)) {
    return clockFromParts(format(TIME).formatRangeToParts(start, end))
  }
  const at = (date: Date) =>
    clockFromParts(format({ weekday: 'short', ...TIME }).formatToParts(date))
  return `${at(start)} – ${at(end)}`
}
