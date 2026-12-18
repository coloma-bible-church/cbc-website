// Reading the church calendar for pages: kept fresh in the background, cached, and never failing a
// page
import { getPayload } from 'payload'
import { cached } from '@/utilities/cache'

/** The calendar's reads are cached under this tag; revalidateTag(CALENDAR_TAG) refreshes them */
export const CALENDAR_TAG = 'google-calendar'
/** How long the site keeps showing what it read of the coming weeks before asking Google again */
export const REFRESH_SECONDS = 15 * 60
/**
 * After a failed read with nothing earlier to show, how long until the next try: soon, since the
 * page meanwhile says it can't show the calendar
 */
export const RETRY_FAILED_SECONDS = 60
// What was read last is shown while Google can't be reached, for up to a day
const KEEP_LAST_READ_MS = 24 * 60 * 60 * 1000

// Imported when first needed, so this module can load before the database is chosen
const payloadLogger = async () =>
  (await getPayload({ config: (await import('@payload-config')).default })).logger

/** What this server read last for a key (null if it never could), when, and when it last tried */
type LastRead = { value: unknown; readAt: number; triedAt: number }

// Next.js builds the pages and the API apart, each with its own copy of this module, but one server
// process runs both (the site has one App Service instance). So what the server last read is kept
// on globalThis, where the pages find what the refresh job (./refreshCalendar, run by the jobs
// endpoint in the API) read, and the job what they did.
const LAST_READS = Symbol.for('cbc-website.calendar-reads')
const lastReads = (): Map<string, LastRead> =>
  ((globalThis as { [LAST_READS]?: Map<string, LastRead> })[LAST_READS] ??= new Map())

/** Forgets what this server read of the calendar: for the tests */
export const forgetCalendarReads = () => lastReads().clear()

/** What a refresh did: read the calendar, or couldn't, and why (no ids, tokens or keys) */
export type RefreshOutcome = { ok: true } | { ok: false; error: string }

/** One kind of read from the calendar, by key; see cachedCalendarRead */
export type CalendarReader<T> = {
  (key: string): Promise<T | null>
  /**
   * Reads `key` from Google now, for pages to find: the refresh job's way of keeping the copy
   * fresh. Logs nothing, leaving that to the job; never throws.
   */
  refresh: (key: string) => Promise<RefreshOutcome>
}

/**
 * One kind of read from the calendar (the coming weeks, a month…), each key (a month, say) on its
 * own, good for `seconds`. The refresh job reads the ones pages use most every 5 minutes
 * (./refreshCalendar), so a page finds a fresh copy without waiting for Google. Otherwise, as when
 * the jobs have stopped, a page reads Google itself once its copy is `seconds` old: through the
 * data cache, which also keeps the copy over a restart.
 *
 * It never throws, so a read that fails can't stop a page: it gives what it read last for that
 * key, up to a day old, or null, which pages show as a friendly note. A page's failure is logged,
 * and tried again after `seconds`, or after a minute when there was nothing to show.
 */
export function cachedCalendarRead<T>(
  name: string,
  read: (key: string) => Promise<T>,
  seconds: number,
): CalendarReader<T> {
  const memoryKey = (key: string) => `${name}:${key}`
  const recall = (key: string) =>
    lastReads().get(memoryKey(key)) as (LastRead & { value: T | null }) | undefined
  // How long a read is good for: a failure that left nothing to show, only a minute
  const maxAge = (value: T | null) =>
    (value === null ? Math.min(seconds, RETRY_FAILED_SECONDS) : seconds) * 1000

  // Reads from Google now, remembering it, or on failure what was read last (up to a day old)
  async function readNow(key: string): Promise<{ value: T | null; error?: Error }> {
    const now = Date.now()
    try {
      const value = await read(key)
      lastReads().set(memoryKey(key), { value, readAt: now, triedAt: now })
      return { value }
    } catch (err) {
      const last = recall(key)
      const value = last && now - last.readAt < KEEP_LAST_READ_MS ? last.value : null
      lastReads().set(memoryKey(key), { value, readAt: last?.readAt ?? now, triedAt: now })
      return { value, error: err as Error }
    }
  }

  async function readSafely(key: string): Promise<T | null> {
    const { value, error } = await readNow(key)
    if (error) {
      const logger = await payloadLogger().catch(() => undefined)
      const msg = `Couldn’t read the church calendar from Google: ${error.message}`
      if (logger) logger.error(msg)
      else console.error(msg)
    }
    return value
  }

  // Notes when it read, since the cache hands back an old read as it refreshes (below)
  const cachedRead = cached(
    async (key: string) => ({ value: await readSafely(key), at: Date.now() }),
    [name],
    { tags: [CALENDAR_TAG], revalidate: seconds },
  )

  const reader = async (key: string): Promise<T | null> => {
    // What this server read lately, as the refresh job does every 5 minutes: nothing to wait for
    const fresh = recall(key)
    if (fresh && fresh.value !== null && Date.now() - fresh.readAt <= seconds * 1000) {
      return fresh.value
    }
    const hit = await cachedRead(key)
    if (Date.now() - hit.at <= maxAge(hit.value)) return hit.value
    // Past its time, the cache hands back what it read last, however old, and refreshes behind
    // the scenes for the next visitor. On a quiet site that can be days old, so read afresh now,
    // unless this server has lately
    const last = recall(key)
    if (last && Date.now() - last.triedAt <= maxAge(last.value)) return last.value ?? hit.value
    return (await readSafely(key)) ?? hit.value
  }

  reader.refresh = async (key: string): Promise<RefreshOutcome> => {
    const { error } = await readNow(key)
    return error ? { ok: false, error: error.message } : { ok: true }
  }
  return reader
}
