// Sorts what the calendar holds for a span of time into the weekly services, shown once as
// "Every Sunday: …", and everything else, listed by date. No server code.
//
// A weekly service is found from its dates, with nothing for editors to mark: a repeating event
// that falls on the same day of the week at the same time, week after week, at least
// MIN_WEEKS weeks running in the span. That's what "Every Sunday" says, so it is checked against
// the dates themselves rather than the series' repeat rule: a series that starts or stops within
// the span says "from" or "through" that day, and one that skips weeks (every other week, monthly)
// is listed date by date. A date that was deleted (a cancellation) still counts as a week, so a
// canceled Wednesday doesn't break the run. Series with the same title, day and time count as
// one, since Google splits a series in two when an editor changes "this and following events".
//
// Titles, places and descriptions come out with curly quotes, as the site shows all words
// (src/utilities/typography.ts), and titles are compared that way too: a date retyped on a phone,
// which types curly quotes ("Men’s Prayer" for "Men's Prayer"), is still the service as usual.
import {
  type CalendarCancellation,
  type CalendarEvent,
  type CalendarItems,
  eventEndsAt,
  eventStartDay,
  eventStartsAt,
  localTime,
  type Occurrence,
} from '@/google/events'
import { type Address, DEFAULT_ADDRESS } from '@/SiteSettings/format'
import { addDays, fromLocal, localDate, weekdayIndex } from '@/utilities/churchTime'
import { curlyQuotes } from '@/utilities/typography'
import { type NewPlace, newPlace } from './location'
import { serviceKey } from './weekly'

/** How many weeks running make a repeating event a weekly service */
export const MIN_WEEKS = 3

export type WeeklyService = {
  title: string
  /** Its day of the week, 0 for Sunday */
  weekday: number
  /** When it starts in Coloma, "09:45"; null for an all-day event */
  time: string | null
  /**
   * Its first day (YYYY-MM-DD) when that's within the span, so not every week of it. The pages
   * don't say it (src/components/Events/WeeklyServices.tsx), but a month leaves out a service
   * that only begins after it.
   */
  from?: string
  /** Its last day when that's within the span */
  through?: string
  /**
   * When its last meeting begins (an ISO time; for an all-day one, when its day is over), if a move
   * made that later than usual: set only for the pages that list service times
   * (src/google/weeklyServices.ts)
   */
  until?: string
  /**
   * What's different about its next date or dates (nextChanges): set only by getWeeklyServices
   * (src/google/weeklyServices.ts), for the pages that list service times
   */
  changes?: ServiceChange[]
}

/** What's different about one date of a weekly service, for its note */
export type ServiceChange = {
  /** The day (YYYY-MM-DD) the service usually has it */
  day: string
  /** Called off */
  canceled?: boolean
  /** Moved: the day and time (null for all day) it's on now */
  movedTo?: { day: string; time: string | null }
  /** At another place than usual */
  place?: NewPlace
}

export type ArrangedEvents = {
  /** The services that meet every week, Sunday's first and then by time */
  weekly: WeeklyService[]
  /**
   * Everything to list by date, soonest first: one-off events, a weekly service's date that was
   * moved, retitled or is at another place, and canceled dates (canceled: true)
   */
  events: CalendarEvent[]
  /**
   * The dates of weekly services that are canceled, moved or elsewhere, soonest first, each under
   * its service's title, with newPlace and usualEnd
   */
  changes: CalendarEvent[]
}

/** The span of time a read covers, as ISO times: events that end after from and start before to */
export type Span = { from: string; to: string }

/** Whether a read of one span holds all of another */
export const spanCovers = (outer: Span, inner: Span) =>
  Date.parse(outer.from) <= Date.parse(inner.from) && Date.parse(inner.to) <= Date.parse(outer.to)

/**
 * What a read of a narrower span would have given, from a wider one's (the calendar snapshot's), so
 * a span arranges the same either way: the events that end after it begins and start before it
 * ends, as Google picks them, and the dates deleted from or hidden in a series that would have. Such
 * a date has no times of its own, so it's taken to last as long as its series' other dates.
 */
export function itemsWithin(
  { events, cancellations, hidden = [] }: CalendarItems,
  span: Span,
): CalendarItems {
  const [from, to] = [Date.parse(span.from), Date.parse(span.to)]
  const lengths = new Map<string, number>()
  for (const event of events) {
    const series = event.occurrence?.seriesId
    if (series && !lengths.has(series)) {
      lengths.set(series, eventEndsAt(event) - eventStartsAt(event))
    }
  }
  const dueWithin = ({ seriesId, originalStart }: Occurrence) => {
    const start = eventStartsAt({ start: originalStart, allDay: originalStart.length === 10 })
    return start < to && start + (lengths.get(seriesId) ?? 0) > from
  }
  // A moved date is kept while it was due within the span too, so its note can be said
  const meetsWithin = overlaps(span)
  return {
    events: events.filter(
      (event) =>
        meetsWithin(event) ||
        (event.occurrence && moved(event) ? dueWithin(event.occurrence) : false),
    ),
    cancellations: cancellations.filter(dueWithin),
    hidden: hidden.filter(dueWithin),
  }
}

// One weekly slot of one series: its dates, and the dates deleted from it
type Slot = {
  time: string | null
  events: CalendarEvent[]
  cancellations: CalendarCancellation[]
  // Dates hidden from the public: a week of the run, and nothing more
  hidden: string[]
}

// When a date of a series was due, in Coloma: its day and time of day. A date written as a day
// (YYYY-MM-DD) was due all day, whatever the date is now: an editor may have made it all-day since.
function due(originalStart: string) {
  return originalStart.length === 10
    ? { day: originalStart, time: null }
    : { day: localDate(originalStart), time: localTime(originalStart) }
}

// The same time of day a week earlier in Coloma, whether or not the clocks changed between
function weekBefore(ms: number): number {
  const at = new Date(ms).toISOString()
  return fromLocal(addDays(localDate(at), -7), localTime(at)).getTime()
}

// When the usual meeting of a changed date would have ended. (A copy saved before changes were
// kept has canceled dates only, whose own end is that.)
const usualEndsAt = (event: CalendarEvent) =>
  event.usualEnd ? Date.parse(event.usualEnd) : eventEndsAt(event)

/**
 * When a changed date's note goes away: a canceled date's when the meeting would have ended, a
 * place's when the meeting ends, and a moved date's when both its old and its new time are over
 */
export function changeEnds(event: CalendarEvent): number {
  if (event.canceled) return usualEndsAt(event)
  return event.movedFrom ? Math.max(usualEndsAt(event), eventEndsAt(event)) : eventEndsAt(event)
}

/** What to say of a changed date (one of arrangeEvents' `changes`) */
export function changeOf(event: CalendarEvent): ServiceChange {
  const { day } = due(event.occurrence!.originalStart)
  if (event.canceled) return { day, canceled: true }
  return {
    day,
    ...(event.movedFrom
      ? {
          movedTo: {
            day: eventStartDay(event),
            time: event.allDay ? null : localTime(event.start),
          },
        }
      : {}),
    ...(event.newPlace ? { place: event.newPlace } : {}),
  }
}

/**
 * What to say under a weekly service's time: what's different about its next date by the usual
 * time, so from when the week before's meeting would have ended; a date further ahead isn't said
 * yet. A date moved later stays said until its new meeting ends, beside the next date's if that
 * one is different too; one moved to before it would first be said is said a week before it.
 * `changes` is arrangeEvents'.
 */
export function nextChanges(
  service: Pick<WeeklyService, 'title' | 'weekday' | 'time'>,
  changes: CalendarEvent[],
  now: number,
): ServiceChange[] {
  const said = changes.filter((event) => {
    if (!event.occurrence || changeEnds(event) <= now) return false
    const { day, time } = due(event.occurrence.originalStart)
    if (
      event.title !== service.title ||
      weekdayIndex(day) !== service.weekday ||
      time !== service.time
    ) {
      return false
    }
    let begins = weekBefore(usualEndsAt(event))
    // Moved so much earlier that it would be over, or nearly, by then
    if (!event.canceled && eventStartsAt(event) < begins) begins = weekBefore(eventEndsAt(event))
    return begins <= now
  })
  return said.map(changeOf).sort((a, b) => a.day.localeCompare(b.day))
}

const byStart = (a: CalendarEvent, b: CalendarEvent) => eventStartsAt(a) - eventStartsAt(b)

// The title most of its dates have; the earliest wins a tie
function usualTitle(events: CalendarEvent[]): string {
  const counts = new Map<string, number>()
  for (const { title } of events) counts.set(title, (counts.get(title) ?? 0) + 1)
  let best = events[0].title
  for (const [title, count] of counts) if (count > counts.get(best)!) best = title
  return best
}

// A date moved from when the series had it
const moved = (event: CalendarEvent) =>
  Boolean(event.occurrence) && event.start !== event.occurrence!.originalStart

// An event's words as the site shows them, with curly quotes; the event itself if that's no change.
// A web or email address, and a mark for feet or inches, stays as it was typed.
function asShown(event: CalendarEvent): CalendarEvent {
  const shown = { ...event, title: curlyQuotes(event.title) }
  if (event.location) shown.location = curlyQuotes(event.location)
  if (event.description) shown.description = curlyQuotes(event.description)
  const changed = (['title', 'location', 'description'] as const).some(
    (field) => shown[field] !== event[field],
  )
  return changed ? shown : event
}

/** What arrangeEvents needs to tell that a date is at another place than usual */
export type PlaceContext = {
  /** Site settings' address: the church's, however it's written */
  address?: Address
  /** Every date read, beyond the span, to find a service's usual place by */
  allDates?: CalendarEvent[]
}

/** The weekly services in what was read, and everything else to list by date */
export function arrangeEvents(
  { events: read, cancellations, hidden = [] }: CalendarItems,
  span: Span,
  { address = DEFAULT_ADDRESS, allDates = read }: PlaceContext = {},
): ArrangedEvents {
  const events = read.map(asShown)
  // Each series' title, from the dates it meets: a deleted date has none of its own
  const seriesTitle = titlesBySeries(events)
  const listed: CalendarEvent[] = []
  const slots = new Map<string, Slot>()
  const slotFor = (seriesId: string, originalStart: string) => {
    const { time } = due(originalStart)
    const key = slotKey(seriesId, originalStart, seriesTitle.get(seriesId))
    let slot = slots.get(key)
    if (!slot) slots.set(key, (slot = { time, events: [], cancellations: [], hidden: [] }))
    return slot
  }
  for (const event of events) {
    if (event.occurrence) {
      slotFor(event.occurrence.seriesId, event.occurrence.originalStart).events.push(event)
    } else {
      listed.push(event)
    }
  }
  for (const cancellation of cancellations) {
    slotFor(cancellation.seriesId, cancellation.originalStart).cancellations.push(cancellation)
  }

  for (const { seriesId, originalStart } of hidden)
    slotFor(seriesId, originalStart).hidden.push(originalStart)

  const usualPlaces = placesByService(allDates)

  const weekly: WeeklyService[] = []
  const changes: CalendarEvent[] = []
  for (const slot of slots.values()) {
    const service = weeklyService(slot, span)
    if (!service) {
      // Listed date by date. A deleted date of anything but a weekly service is left out: there's
      // no title to show it by.
      listed.push(...slot.events)
      continue
    }
    weekly.push(service.summary)
    const { title } = service.summary
    const length = eventEndsAt(service.usual) - eventStartsAt(service.usual)
    for (const event of slot.events) {
      const { originalStart } = event.occurrence!
      const allDay = originalStart.length === 10
      const usualEnd = new Date(
        eventStartsAt({ start: originalStart, allDay }) + length,
      ).toISOString()
      if (event.canceled) {
        const canceled = { ...event, title, usualEnd }
        listed.push(canceled)
        changes.push(canceled)
        continue
      }
      const movedFrom = moved(event) ? { movedFrom: originalStart } : undefined
      const place = event.location
        ? newPlace(event.location, usualPlaces(event.occurrence!), address)
        : undefined
      // Otherwise, unless it has its own title (a special Sunday, say), it's the service as usual,
      // which "Every …" already says
      if (movedFrom || place || event.title !== title) listed.push({ ...event, ...movedFrom })
      if (movedFrom || place) {
        changes.push({
          ...event,
          ...movedFrom,
          title,
          usualEnd,
          ...(place ? { newPlace: place } : {}),
        })
      }
    }
    for (const cancellation of slot.cancellations) {
      const canceled = canceledDate(cancellation, service)
      listed.push(canceled)
      changes.push(canceled)
    }
  }

  weekly.sort((a, b) => a.weekday - b.weekday || (a.time ?? '').localeCompare(b.time ?? ''))
  return { weekly, events: listed.sort(byStart), changes: changes.sort(byStart) }
}

// The title each series has on most of the dates it meets
function titlesBySeries(events: CalendarEvent[]): Map<string, string> {
  const dates = new Map<string, CalendarEvent[]>()
  for (const event of events) {
    if (!event.occurrence || event.canceled) continue
    const id = event.occurrence.seriesId
    const series = dates.get(id)
    if (series) series.push(event)
    else dates.set(id, [event])
  }
  return new Map([...dates].map(([id, series]) => [id, usualTitle(series)]))
}

// One weekly service: series with the same title, day and time count as one
function slotKey(seriesId: string, originalStart: string, title: string | undefined): string {
  const { day, time } = due(originalStart)
  return JSON.stringify([title ?? { seriesId }, weekdayIndex(day), time])
}

// How far either side of a date its service's usual place is judged by
const USUAL_PLACE_WEEKS = 26
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * The locations to find a date's usual place by: those of its service's dates within half a year
 * of it, from all that were read, so every page finds the same, however narrow its span. A few
 * weeks elsewhere (July in the park) are so outnumbered, while a move for good ("This and following
 * events") is the usual place from its first week.
 */
function placesByService(allDates: CalendarEvent[]) {
  // Only their titles and places are read, so only those get curly quotes
  const dates = allDates
    .filter((event) => event.occurrence && !event.canceled)
    .map(({ location, title, ...event }) => ({
      ...event,
      title: curlyQuotes(title),
      location: location && curlyQuotes(location),
    }))
  const titles = titlesBySeries(dates)
  const keyOf = ({ seriesId, originalStart }: Occurrence) =>
    slotKey(seriesId, originalStart, titles.get(seriesId))
  const dueMs = ({ originalStart }: Occurrence) =>
    eventStartsAt({ start: originalStart, allDay: originalStart.length === 10 })
  const services = new Map<string, { at: number; location?: string }[]>()
  for (const { occurrence, location } of dates) {
    const key = keyOf(occurrence!)
    let service = services.get(key)
    if (!service) services.set(key, (service = []))
    service.push({ at: dueMs(occurrence!), location })
  }
  return (occurrence: Occurrence) => {
    const at = dueMs(occurrence)
    return (
      (services.get(keyOf(occurrence)) ?? [])
        // In whole weeks: a change of the clocks between them makes an hour's difference
        .filter((date) => Math.round(Math.abs(date.at - at) / WEEK_MS) <= USUAL_PLACE_WEEKS)
        .map((date) => date.location)
    )
  }
}

type Service = { summary: WeeklyService; usual: CalendarEvent }

// The slot as a weekly service, if its dates are one week after another and it meets on some
function weeklyService(slot: Slot, span: Span): Service | undefined {
  const starts = [
    ...slot.events.map((event) => event.occurrence!.originalStart),
    ...slot.cancellations.map(({ originalStart }) => originalStart),
    ...slot.hidden,
  ]
  const days = [...new Set(starts.map((start) => due(start).day))].sort()
  if (days.length < MIN_WEEKS) return undefined
  if (days.some((day, i) => i > 0 && addDays(days[i - 1], 7) !== day)) return undefined
  const meeting = slot.events.filter((event) => !event.canceled)
  if (!meeting.length) return undefined

  const title = usualTitle(meeting)
  // A date as usual, for the service's length and place
  const usual = meeting.find((event) => event.title === title && !moved(event)) ?? meeting[0]
  const length = eventEndsAt(usual) - eventStartsAt(usual)
  const at = (day: string) => fromLocal(day, slot.time ?? '00:00').getTime()
  // Google would have given the week before the first if it ended after the span began, and the
  // week after the last if it started before the span ended: when it didn't, there's none
  const first = days[0]
  const last = days[days.length - 1]
  const summary: WeeklyService = {
    title,
    weekday: weekdayIndex(first),
    time: slot.time,
    ...(at(addDays(first, -7)) + length > Date.parse(span.from) ? { from: first } : {}),
    ...(at(addDays(last, 7)) < Date.parse(span.to) ? { through: last } : {}),
  }
  return { summary, usual }
}

// A deleted date of a weekly service, to list: the service's title and times on that day
function canceledDate(cancellation: CalendarCancellation, { summary, usual }: Service) {
  const { originalStart } = cancellation
  const allDay = originalStart.length === 10
  let end = originalStart
  if (!allDay) {
    end = new Date(
      Date.parse(originalStart) + Date.parse(usual.end) - Date.parse(usual.start),
    ).toISOString()
  } else if (usual.allDay) {
    end = addDays(originalStart, daysBetween(usual.start, usual.end))
  }
  return {
    id: cancellation.id,
    title: summary.title,
    start: originalStart,
    end,
    allDay,
    occurrence: { seriesId: cancellation.seriesId, originalStart },
    canceled: true,
  } satisfies CalendarEvent
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** What's left to show of what was arranged, once the events that have ended are over */
export function withoutEnded(arranged: ArrangedEvents, now: number = Date.now()): ArrangedEvents {
  const upcoming = (event: CalendarEvent) => eventEndsAt(event) > now
  return {
    ...arranged,
    events: arranged.events.filter(upcoming),
    changes: arranged.changes.filter((event) => changeEnds(event) > now),
  }
}

/** Whether an event meets within a span */
export const overlaps = ({ from, to }: Span) => {
  const [start, end] = [Date.parse(from), Date.parse(to)]
  return (event: CalendarEvent) => eventStartsAt(event) < end && eventEndsAt(event) > start
}

/**
 * What's left of what was arranged over a wider read than the page shows (a week more either side,
 * so a weekly service's run doesn't seem to start or stop at the edge): the dates within the span,
 * and the services' starts and stops only when they fall within it too
 */
export function withinSpan(arranged: ArrangedEvents, { from, to }: Span): ArrangedEvents {
  const [start, end] = [Date.parse(from), Date.parse(to)]
  const inside = overlaps({ from, to })
  // A change belongs to the span its date was due in, as well as the one it's moved to
  const changedWithin = (event: CalendarEvent) => {
    if (inside(event)) return true
    const { originalStart } = event.occurrence!
    const due = eventStartsAt({ start: originalStart, allDay: originalStart.length === 10 })
    return due < end && usualEndsAt(event) > start
  }
  const day = (ms: number) => localDate(new Date(ms).toISOString())
  const [firstDay, lastDay] = [day(start), day(end - 1)]
  return {
    weekly: arranged.weekly
      .filter((service) => !service.from || service.from <= lastDay)
      .filter((service) => !service.through || service.through >= firstDay)
      .map(({ from: began, through: ended, ...service }) => ({
        ...service,
        ...(began && began >= firstDay ? { from: began } : {}),
        ...(ended && ended <= lastDay ? { through: ended } : {}),
      })),
    events: arranged.events.filter(inside),
    changes: arranged.changes.filter(changedWithin),
  }
}

/**
 * Several months, each arranged on its own (a year's, say), as one: each weekly service once, the
 * same one wherever its title, day and time are; it stops ("through") only if it stops in the last
 * month it meets. Everything listed by date, and every changed date (once, though a date moved to
 * another month is in both), soonest first.
 */
export function combineMonths(months: ArrangedEvents[]): ArrangedEvents {
  const services = new Map<string, WeeklyService>()
  for (const month of months) {
    for (const service of month.weekly) {
      const key = serviceKey(service)
      const earlier = services.get(key)
      const combined: WeeklyService = {
        title: service.title,
        weekday: service.weekday,
        time: service.time,
      }
      // When it began is the first month's to say; whether it stops, the last month's
      const from = earlier ? earlier.from : service.from
      if (from) combined.from = from
      if (service.through) combined.through = service.through
      services.set(key, combined)
    }
  }
  return {
    weekly: [...services.values()].sort(
      (a, b) => a.weekday - b.weekday || (a.time ?? '').localeCompare(b.time ?? ''),
    ),
    events: months.flatMap((month) => month.events).sort(byStart),
    changes: [
      ...new Map(months.flatMap((month) => month.changes).map((event) => [event.id, event])),
    ]
      .map(([, event]) => event)
      .sort(byStart),
  }
}
