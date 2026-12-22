// The church's weekly services, for the home, About and Contact pages: the services that meet every
// week, as the calendar snapshot holds them, found by the same rule and over the same coming months
// as /events' "Every week" (src/events/arrange.ts). One difference, on purpose: a service in its
// last weeks (fewer than MIN_WEEKS dates left) still counts as weekly here, through its last date,
// while /events lists those dates one by one; so after a time change the pages show the old time
// until it stops (see LOOK_BACK_MS). Anything else that lists the weekly services next to these
// pages (the About page's service picker, the Google status panel) reads them here too, not from
// getUpcomingEvents, so they all use one list. When Google can't be read, the pages show a copy
// the calendar refresh saves (./refreshCalendar) in Payload's key-value store (the payload_kv
// table), however old; with neither, no times at all, never times written into the code.
import { revalidateTag } from 'next/cache'
import type { Payload } from 'payload'
import { cache } from 'react'

import {
  type ArrangedEvents,
  MIN_WEEKS,
  nextChanges,
  type WeeklyService,
  withinSpan,
} from '@/events/arrange'
import { currentServices, serviceKey } from '@/events/weekly'
import { cached } from '@/utilities/cache'
import { WEEKLY_SERVICES_TAG } from '@/utilities/cacheTags'
import { payloadClient } from '@/utilities/payloadClient'
import { addDays, fromLocal, localDate, localTime, weekdayIndex } from '@/utilities/churchTime'
import type { Address } from '@/SiteSettings/format'
import type { CalendarSnapshot } from './calendar'
import { type CalendarEvent, eventStartDay } from './events'
import { arrangeSpan, getCalendarSnapshot } from './calendarSnapshot'
import { churchAddress } from './churchAddress'
import { upcomingSpan } from './upcomingEvents'

/** The saved copy's key in Payload's key-value store */
export const WEEKLY_SERVICES_KEY = 'weekly-services'

// An unchanged copy is saved again once it's a day old, so its date says when the calendar was
// last read
const RESAVE_AFTER_MS = 24 * 60 * 60 * 1000

/**
 * The saved copy: every weekly service the calendar held over the DAYS_AHEAD days after savedAt
 * (an ISO time), with when each starts or stops (`from`, `through`) if that's within them, so the
 * pages can tell which are meeting on any later day, and the dates that are canceled, moved or
 * elsewhere. A copy saved before moved and elsewhere dates were said has the canceled ones alone,
 * as `notMeeting`, or none.
 */
export type SavedWeeklyServices = {
  savedAt: string
  services: WeeklyService[]
  changes?: CalendarEvent[]
  notMeeting?: CalendarEvent[]
}

/** The church's weekly services as the pages show them, and where they came from */
export type WeeklyServices = {
  /**
   * The weekly services meeting now (currentServices in src/events/weekly.ts), Sunday's first and
   * then by time. One whose next date is canceled, moved or elsewhere says so (`changes`).
   */
  services: WeeklyService[]
  /**
   * `calendar`: from the calendar snapshot, read from Google within the last 15 minutes, or up to a
   * day ago while Google can't be reached. `saved`: from the saved copy, when the calendar can't be
   * read at all. `none`: the site has never read the calendar (a new database, with Google out of
   * reach or not set up), so there are none to show.
   */
  source: 'calendar' | 'saved' | 'none'
  /** When the saved copy was read from the calendar, as an ISO time: only with source `saved` */
  savedAt?: string
}

// How far back the services are read from, besides what /events shows: enough weeks that a service
// with only a date or two left is still found to meet every week (MIN_WEEKS in a row), so when its
// time changes, the pages show the old time until its last date, not nothing until the new one's
// first week. So does any short weekly series (three Sundays of Advent, say) to its end, which
// /events lists date by date once fewer than MIN_WEEKS dates are left.
const LOOK_BACK_MS = MIN_WEEKS * 7 * 24 * 60 * 60 * 1000

// A service that stops, with a date moved to later than its last usual time: it's still meeting
// until that date begins (`until`), on the day it's moved to
function withMoves(service: WeeklyService, changes: CalendarEvent[]): WeeklyService {
  const { title, weekday, time, through } = service
  if (!through) return service
  // When a date on a day begins: an all-day one counts until its day is over
  const begins = (day: string, at: string | null) =>
    fromLocal(at ? day : addDays(day, 1), at ?? '00:00').getTime()
  let last = { day: through, at: begins(through, time) }
  for (const event of changes) {
    if (!event.movedFrom || event.canceled || event.title !== title) continue
    const allDay = event.movedFrom.length === 10
    const due = allDay ? event.movedFrom : localDate(event.movedFrom)
    if (weekdayIndex(due) !== weekday || (allDay ? null : localTime(event.movedFrom)) !== time) {
      continue
    }
    const at = event.allDay ? begins(event.start, null) : Date.parse(event.start)
    if (at > last.at) last = { day: eventStartDay(event), at }
  }
  if (last.at === begins(through, time)) return service
  return {
    ...service,
    through: last.day > through ? last.day : through,
    until: new Date(last.at).toISOString(),
  }
}

/**
 * Every weekly service over what /events shows (upcomingSpan, from now), found as /events finds
 * them (src/events/arrange.ts), with a few weeks before now read too, as a month's page reads a
 * week either side of it (withinSpan then keeps only what meets within the span). With them, the
 * dates within the span that are canceled, moved or elsewhere.
 */
function weeklyOver(
  calendar: CalendarSnapshot,
  now: Date,
  address: Address,
): Pick<ArrangedEvents, 'weekly' | 'changes'> {
  const span = upcomingSpan(now)
  const read = { from: new Date(now.getTime() - LOOK_BACK_MS).toISOString(), to: span.to }
  const { weekly, changes, events } = arrangeSpan(calendar, read, address)
  // So a service whose last date was moved later is still meeting until then
  const lasting = weekly.map((service) => withMoves(service, changes))
  return withinSpan({ weekly: lasting, changes, events }, span)
}

// The services meeting now, each noting what's different about its next date
const meetingNow = (weekly: WeeklyService[], changes: CalendarEvent[], now: Date) =>
  currentServices(weekly, now).map((service) => {
    const said = nextChanges(service, changes, now.getTime())
    return said.length ? { ...service, changes: said } : service
  })

const isSaved = (value: unknown): value is SavedWeeklyServices =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as SavedWeeklyServices).savedAt === 'string' &&
  Array.isArray((value as SavedWeeklyServices).services)

// The saved copy, cached until the calendar refresh saves a new one
const readSaved = cached(
  async (): Promise<SavedWeeklyServices | null> => {
    const saved = await (await payloadClient()).kv.get(WEEKLY_SERVICES_KEY)
    return isSaved(saved) ? saved : null
  },
  ['weekly-services'],
  { tags: [WEEKLY_SERVICES_TAG] },
)

// Logged through Payload when it can be, as the calendar's own failures are (./calendarCache)
async function logFailure(error: unknown) {
  const logger = await payloadClient()
    .then((payload) => payload.logger)
    .catch(() => undefined)
  const msg =
    'Couldn’t read the saved copy of the church’s weekly services, so the pages show no service ' +
    `times. ${error instanceof Error ? error.message : String(error)}`
  if (logger) logger.error(msg)
  else console.error(msg)
}

/**
 * The church's weekly services, meeting now: from the calendar snapshot every events page shows,
 * else from the copy the calendar refresh saved, else none. Never throws. Within one page, its
 * metadata included, always the same (React's cache). Like the Events pages, a page may wait for
 * Google when the snapshot is over 15 minutes old.
 */
export const getWeeklyServices = cache(async (): Promise<WeeklyServices> => {
  const now = new Date()
  // getCalendarSnapshot doesn't throw, but nothing here may stop a page
  const calendar = await getCalendarSnapshot().catch(() => null)
  if (calendar) {
    const { weekly, changes } = weeklyOver(calendar, now, await churchAddress())
    return { services: meetingNow(weekly, changes, now), source: 'calendar' }
  }
  try {
    const saved = await readSaved()
    if (saved) {
      return {
        services: meetingNow(saved.services, saved.changes ?? saved.notMeeting ?? [], now),
        source: 'saved',
        savedAt: saved.savedAt,
      }
    }
  } catch (err) {
    await logFailure(err)
  }
  return { services: [], source: 'none' }
})

// The same services, whatever their order, starting and stopping on the same days, with the same
// dates changed the same way
const sameCopy = (a: SavedWeeklyServices, b: SavedWeeklyServices) => {
  const written = ({ services, changes = [] }: SavedWeeklyServices) =>
    JSON.stringify([
      services
        .map((service) => [serviceKey(service), service.from, service.through, service.until])
        .sort(),
      changes
        .map(({ title, start, end, canceled, movedFrom, usualEnd, newPlace }) =>
          JSON.stringify([title, start, end, canceled, movedFrom, usualEnd, newPlace]),
        )
        .sort(),
    ])
  return written(a) === written(b)
}

/** What saveWeeklyServices did */
export type SaveOutcome = 'saved' | 'unchanged' | 'unread'

/**
 * Saves the weekly services the calendar snapshot holds now, for pages to show should Google later
 * be out of reach: when they or their changed dates have, or the copy is a day old. The calendar refresh calls it
 * after each good read (./refreshCalendar). Does nothing when the calendar can't be read: the copy
 * keeps what was read last. A database failure is thrown, for the job to log.
 */
export async function saveWeeklyServices(
  payload: Payload,
  now: Date = new Date(),
): Promise<SaveOutcome> {
  const calendar = await getCalendarSnapshot()
  if (!calendar) return 'unread'
  const { weekly, changes } = weeklyOver(calendar, now, await churchAddress())
  const copy: SavedWeeklyServices = {
    savedAt: now.toISOString(),
    services: weekly,
    ...(changes.length ? { changes } : {}),
  }
  const saved = await payload.kv.get(WEEKLY_SERVICES_KEY)
  if (
    isSaved(saved) &&
    sameCopy(saved, copy) &&
    now.getTime() - Date.parse(saved.savedAt) < RESAVE_AFTER_MS
  ) {
    return 'unchanged'
  }
  await payload.kv.set(WEEKLY_SERVICES_KEY, copy)
  try {
    revalidateTag(WEEKLY_SERVICES_TAG, { expire: 0 })
  } catch {
    // Outside Next.js (a script) there's no data cache to expire
  }
  return 'saved'
}
