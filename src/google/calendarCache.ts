// Reading the church calendar for pages: cached, and never failing a page
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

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

/**
 * One kind of read from the calendar (the coming weeks, a month…), cached for `seconds`, each
 * key (a month, say) on its own. It never throws, so a refresh that fails can't stop a page: it
 * gives what it read last for that key, up to a day old, or null, which pages show as a friendly
 * note. A failure is logged, and tried again after 15 minutes (however long `seconds` is), or after
 * a minute when there was nothing to show.
 */
export function cachedCalendarRead<T>(
  name: string,
  read: (key: string) => Promise<T>,
  seconds: number,
): (key: string) => Promise<T | null> {
  // What this server read last for each key (null if it never could), and when it last tried
  const memory = new Map<string, { value: T | null; readAt: number; triedAt: number }>()
  // How long a read is good for: a failure that left nothing to show, only a minute
  const maxAge = (value: T | null) =>
    (value === null ? Math.min(seconds, RETRY_FAILED_SECONDS) : seconds) * 1000

  async function readSafely(key: string): Promise<T | null> {
    const now = Date.now()
    try {
      const value = await read(key)
      memory.set(key, { value, readAt: now, triedAt: now })
      return value
    } catch (err) {
      const logger = await payloadLogger().catch(() => undefined)
      const msg = `Couldn’t read the church calendar from Google: ${(err as Error).message}`
      if (logger) logger.error(msg)
      else console.error(msg)
      const last = memory.get(key)
      const value = last && now - last.readAt < KEEP_LAST_READ_MS ? last.value : null
      memory.set(key, { value, readAt: last?.readAt ?? now, triedAt: now })
      return value
    }
  }

  // Notes when it read, since the cache hands back an old read as it refreshes (below)
  const cached = unstable_cache(
    async (key: string) => ({ value: await readSafely(key), at: Date.now() }),
    [name],
    { tags: [CALENDAR_TAG], revalidate: seconds },
  )

  return async (key) => {
    const hit = await cached(key)
    if (Date.now() - hit.at <= maxAge(hit.value)) return hit.value
    // Past its time, the cache hands back what it read last, however old, and refreshes behind
    // the scenes for the next visitor. On a quiet site that can be days old, so read afresh now,
    // unless this server has lately
    const last = memory.get(key)
    if (last && Date.now() - last.triedAt <= maxAge(last.value)) return last.value ?? hit.value
    return (await readSafely(key)) ?? hit.value
  }
}
