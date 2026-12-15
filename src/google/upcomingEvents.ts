// The church calendar's events for the site's pages, cached
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import { fetchUpcomingEvents } from './calendar'
import { calendarConfigured } from './config'
import { type CalendarEvent, eventEndsAt } from './events'

/** The calendar's events are cached under this tag; revalidateTag(CALENDAR_TAG) refreshes them */
export const CALENDAR_TAG = 'google-calendar'
// How long the site keeps showing events it read before asking Google again
const REFRESH_SECONDS = 15 * 60

// What was read last, shown while Google can't be reached for a while
let lastRead: { events: CalendarEvent[]; at: number } | undefined
const KEEP_LAST_READ_MS = 24 * 60 * 60 * 1000

// Imported when first needed, so this module can load before the database is chosen
const payloadLogger = async () =>
  (await getPayload({ config: (await import('@payload-config')).default })).logger

async function readEvents(): Promise<CalendarEvent[] | null> {
  try {
    const { events } = await fetchUpcomingEvents()
    lastRead = { events, at: Date.now() }
    return events
  } catch (err) {
    // One line each time the cache asks Google again, at most every 15 minutes
    const logger = await payloadLogger().catch(() => undefined)
    const msg = `Couldn’t read the church calendar from Google: ${(err as Error).message}`
    if (logger) logger.error(msg)
    else console.error(msg)
    if (lastRead && Date.now() - lastRead.at < KEEP_LAST_READ_MS) return lastRead.events
    return null
  }
}

// Never throws, so a refresh that fails can't stop a page; null is kept for 15 minutes too. Notes
// when it read, since the cache hands back an old read as it refreshes (see getUpcomingEvents)
const cachedEvents = unstable_cache(
  async () => ({ events: await readEvents(), at: Date.now() }),
  ['google-calendar-events-read'],
  { tags: [CALENDAR_TAG], revalidate: REFRESH_SECONDS },
)

/**
 * The church calendar's upcoming events for pages, soonest first, read from Google at most every
 * 15 minutes. Null when the calendar can't be read (Google isn't set up here, or it failed and the
 * failure is logged): show a fallback then, such as a link to the calendar's public page. Events
 * that have ended since the last read are left out. Write their dates and times with
 * formatEventDate, formatEventTime or formatEventWhen (./events), which use Coloma's time zone.
 */
export async function getUpcomingEvents(): Promise<CalendarEvent[] | null> {
  if (!calendarConfigured()) return null
  const cached = await cachedEvents()
  let events = cached.events
  // Past its 15 minutes, the cache hands back what it read last, however old, and refreshes behind
  // the scenes for the next visitor. On a quiet site that can be days old, so read afresh now
  if (Date.now() - cached.at > REFRESH_SECONDS * 1000) events = (await readEvents()) ?? events
  if (!events) return null
  const now = Date.now()
  return events.filter((event) => eventEndsAt(event) > now)
}
