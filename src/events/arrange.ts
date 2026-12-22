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
import { addDays, fromLocal, localDate, weekdayIndex } from '@/utilities/churchTime'
import { curlyQuotes } from '@/utilities/typography'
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
   * The day (YYYY-MM-DD) of its next date, when that one is called off: set only by
   * getWeeklyServices (src/google/weeklyServices.ts), for the pages that list service times
   */
  notMeeting?: string
}

export type ArrangedEvents = {
  /** The services that meet every week, Sunday's first and then by time */
  weekly: WeeklyService[]
  /**
   * Everything to list by date, soonest first: one-off events, a weekly service's date that was
   * moved or retitled, and canceled dates (canceled: true)
   */
  events: CalendarEvent[]
  /** The dates a weekly service isn't meeting, soonest first (these are in events too) */
  notMeeting: CalendarEvent[]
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
  return {
    events: events.filter((event) => eventStartsAt(event) < to && eventEndsAt(event) > from),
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

/**
 * The day (YYYY-MM-DD) to say a weekly service isn't meeting, under its time: the next date it
 * would have met, if that one is called off. So from when the week before's meeting would have
 * ended until the canceled one would have; a date further ahead isn't said yet. `notMeeting` is
 * arrangeEvents', soonest first.
 */
export function nextNotMeeting(
  service: Pick<WeeklyService, 'title' | 'weekday' | 'time'>,
  notMeeting: CalendarEvent[],
  now: number,
): string | undefined {
  const next = notMeeting.find((event) => {
    if (!event.occurrence || eventEndsAt(event) <= now) return false
    const { day, time } = due(event.occurrence.originalStart)
    return (
      event.title === service.title &&
      weekdayIndex(day) === service.weekday &&
      time === service.time
    )
  })
  return next && weekBefore(eventEndsAt(next)) <= now ? eventStartDay(next) : undefined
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

/** The weekly services in what was read, and everything else to list by date */
export function arrangeEvents(
  { events: read, cancellations, hidden = [] }: CalendarItems,
  span: Span,
): ArrangedEvents {
  const events = read.map(asShown)
  // Each series' title, from the dates it meets: a deleted date has none of its own
  const seriesDates = new Map<string, CalendarEvent[]>()
  for (const event of events) {
    if (!event.occurrence || event.canceled) continue
    const id = event.occurrence.seriesId
    seriesDates.set(id, [...(seriesDates.get(id) ?? []), event])
  }
  const seriesTitle = new Map([...seriesDates].map(([id, dates]) => [id, usualTitle(dates)]))

  const listed: CalendarEvent[] = []
  const slots = new Map<string, Slot>()
  const slotFor = (seriesId: string, originalStart: string) => {
    const { day, time } = due(originalStart)
    const title = seriesTitle.get(seriesId)
    const key = JSON.stringify([title ?? { seriesId }, weekdayIndex(day), time])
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

  const weekly: WeeklyService[] = []
  const notMeeting: CalendarEvent[] = []
  for (const slot of slots.values()) {
    const service = weeklyService(slot, span)
    if (!service) {
      // Listed date by date. A deleted date of anything but a weekly service is left out: there's
      // no title to show it by.
      listed.push(...slot.events)
      continue
    }
    weekly.push(service.summary)
    for (const event of slot.events) {
      if (event.canceled) {
        const canceled = { ...event, title: service.summary.title }
        listed.push(canceled)
        notMeeting.push(canceled)
      } else if (moved(event)) {
        listed.push({ ...event, movedFrom: event.occurrence!.originalStart })
      } else if (event.title !== service.summary.title) {
        // A special Sunday, say: worth listing under its own title
        listed.push(event)
      }
      // Otherwise it's the service as usual, which "Every …" already says
    }
    for (const cancellation of slot.cancellations) {
      const canceled = canceledDate(cancellation, service)
      listed.push(canceled)
      notMeeting.push(canceled)
    }
  }

  weekly.sort((a, b) => a.weekday - b.weekday || (a.time ?? '').localeCompare(b.time ?? ''))
  return { weekly, events: listed.sort(byStart), notMeeting: notMeeting.sort(byStart) }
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
    notMeeting: arranged.notMeeting.filter(upcoming),
  }
}

/**
 * What's left of what was arranged over a wider read than the page shows (a week more either side,
 * so a weekly service's run doesn't seem to start or stop at the edge): the dates within the span,
 * and the services' starts and stops only when they fall within it too
 */
export function withinSpan(arranged: ArrangedEvents, { from, to }: Span): ArrangedEvents {
  const [start, end] = [Date.parse(from), Date.parse(to)]
  const inside = (event: CalendarEvent) => eventStartsAt(event) < end && eventEndsAt(event) > start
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
    notMeeting: arranged.notMeeting.filter(inside),
  }
}

/**
 * Several months, each arranged on its own (a year's, say), as one: each weekly service once, the
 * same one wherever its title, day and time are; it stops ("through") only if it stops in the last
 * month it meets. Everything listed by date, and every date not meeting, soonest first.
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
    notMeeting: months.flatMap((month) => month.notMeeting).sort(byStart),
  }
}
