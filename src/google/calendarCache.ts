// Reading the church calendar for pages: kept fresh in the background, cached, and never failing a
// page
import { cached } from '@/utilities/cache'
import { payloadClient } from '@/utilities/payloadClient'

// The tag on the calendar's cached reads. Nothing expires it with revalidateTag: a read refreshes
// itself once it's `seconds` old (cachedCalendarRead), and the refresh job reads the snapshot sooner
const CALENDAR_TAG = 'google-calendar'
/** How long the site keeps showing what it read of the calendar before asking Google again */
export const REFRESH_SECONDS = 15 * 60
/**
 * After a failed read with nothing earlier to show, how long until the next try: soon, since the
 * page meanwhile says it can't show the calendar
 */
export const RETRY_FAILED_SECONDS = 60
// What was read last is shown while Google can't be reached, for up to a day
const KEEP_LAST_READ_MS = 24 * 60 * 60 * 1000

/** What this server read last for a key (null if it never could), when, and when it last tried */
type LastRead = { value: unknown; readAt: number; triedAt: number }

/**
 * One read from Google: what it gave, or when it failed what was read last (up to a day old, else
 * null) and why; and when that was read
 */
type Read<T> = { value: T | null; readAt: number; error?: Error }

// Next.js builds the pages and the API apart, each with its own copy of this module, but one server
// process runs both (the site has one App Service instance). So what the server last read, and
// the reads under way, are kept on globalThis, where the pages find what the refresh job
// (./refreshCalendar, run by the jobs endpoint in the API) read, and the job what they did.
const LAST_READS = Symbol.for('cbc-website.calendar-reads')
const READING = Symbol.for('cbc-website.calendar-reading')
type Shared = {
  [LAST_READS]?: Map<string, LastRead>
  [READING]?: Map<string, Promise<Read<unknown>>>
}
const lastReads = (): Map<string, LastRead> => ((globalThis as Shared)[LAST_READS] ??= new Map())
const reading = (): Map<string, Promise<Read<unknown>>> =>
  ((globalThis as Shared)[READING] ??= new Map())

/** Forgets what this server read of the calendar, and any read under way: for the tests */
export const forgetCalendarReads = () => {
  lastReads().clear()
  reading().clear()
}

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

// Logged through Payload, whose config payloadClient imports only now, so this module can load
// before the database is chosen
async function logFailure(error: Error) {
  const logger = await payloadClient()
    .then((payload) => payload.logger)
    .catch(() => undefined)
  const msg = `Couldn’t read the church calendar from Google: ${error.message}`
  if (logger) logger.error(msg)
  else console.error(msg)
}

/**
 * One kind of read from the calendar (the snapshot every events page shows, or a month older than
 * it holds), each key on its own, good for `seconds`. The refresh job reads the snapshot every 5
 * minutes (./refreshCalendar), so a page finds a fresh copy without waiting for Google. Otherwise,
 * as when the jobs have stopped, the first page to need it once its copy is `seconds` old reads
 * Google itself: through the data cache, which also keeps the copy over a restart. A key is read
 * once at a time on this server: every page (and the job) that asks meanwhile waits for that read.
 *
 * It never throws, so a read that fails can't stop a page: it gives what it read last for that
 * key, up to a day old, or null, which pages show as a friendly note. A page's failure is logged
 * once, and tried again after `seconds`, or after a minute when there was nothing to show.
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
  async function readFromGoogle(key: string, log: boolean): Promise<Read<T>> {
    const now = Date.now()
    try {
      const value = await read(key)
      lastReads().set(memoryKey(key), { value, readAt: now, triedAt: now })
      return { value, readAt: now }
    } catch (err) {
      const last = recall(key)
      const value = last && now - last.readAt < KEEP_LAST_READ_MS ? last.value : null
      const readAt = last?.readAt ?? now
      lastReads().set(memoryKey(key), { value, readAt, triedAt: now })
      if (log) await logFailure(err as Error)
      return { value, readAt, error: err as Error }
    }
  }

  // readFromGoogle, once at a time: whoever asks while a read is under way gets that read. Whoever
  // started it says whether its failure is logged (a page's is; the job logs its own).
  function readNow(key: string, log: boolean): Promise<Read<T>> {
    const id = memoryKey(key)
    const underWay = reading().get(id) as Promise<Read<T>> | undefined
    if (underWay) return underWay
    const pending: Promise<Read<T>> = readFromGoogle(key, log).finally(() => {
      if (reading().get(id) === pending) reading().delete(id)
    })
    reading().set(id, pending)
    return pending
  }

  // Notes when it was cached, since the cache hands back an old read as it refreshes (below), and
  // when what it holds was read from Google
  const cachedRead = cached(
    async (key: string) => {
      const { value, readAt } = await readNow(key, true)
      return { value, readAt, at: Date.now() }
    },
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
    // unless this server has lately, and show the cache's copy meanwhile only up to a day old
    const kept = Date.now() - hit.readAt < KEEP_LAST_READ_MS ? hit.value : null
    const last = recall(key)
    if (last && Date.now() - last.triedAt <= maxAge(last.value)) return last.value ?? kept
    return (await readNow(key, true)).value ?? kept
  }

  reader.refresh = async (key: string): Promise<RefreshOutcome> => {
    const { error } = await readNow(key, false)
    return error ? { ok: false, error: error.message } : { ok: true }
  }
  return reader
}
