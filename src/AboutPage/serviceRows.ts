// Which of the church's weekly services each About page row is about. A row stores the service it
// picked as it was then (its `calendarService`, a key written by serviceKey in src/events/weekly.ts:
// title, day of the week and start time), and is looked up among the calendar's weekly services as
// they are now, so a rename or a time change in Google Calendar is followed without an editor:
//
// 1. Its title, day and time all match: the row claims that service first.
// 2. Else a service of the same title no row claimed, preferring the same day, then the nearest
//    time (the time or day changed, or a "this and following" split moved it).
// 3. Else the one service no row claimed at the same day and time, if there's exactly one (a
//    rename). A rename and a time change at once can't be told apart from a service that ended, so
//    the row is then gone, and the admin asks for another.
//
// Titles compare as sameTitle does: case, outer spaces and straight or curly quotes aside. No
// server code, so the admin's parts in the browser, the pages and the tests can all use it.
import type { WeeklyService } from '@/events/arrange'
import { parseServiceKey, sameTitle, type ServiceKey } from '@/events/weekly'

/**
 * A row's service, looked up:
 *
 * - `found`: the calendar has it as the row stored it
 * - `followed`: the calendar has it under a new title, or at a new day or time; saving the row
 *   again stores the new one
 * - `repeat`: an earlier row picked the same service (`service`), so the pages show it for that
 *   row only
 * - `gone`: no longer a weekly service on the calendar, or not one the lookup can tell (and so is
 *   a later row that picked the same)
 * - `unpicked`: the row has no service
 * - `unread`: the website has never read the calendar, so nothing can be looked up; `key` is what
 *   the row stored, if anything
 */
export type ServiceRow =
  | { status: 'found' | 'followed' | 'repeat'; key: ServiceKey; service: WeeklyService }
  | { status: 'gone'; key: ServiceKey }
  | { status: 'unpicked'; key: null }
  | { status: 'unread'; key: ServiceKey | null }

/** An About page row, as saved: only its service matters here */
export type RowWithService = { calendarService?: string | null }

// Two keys for the same pick: what one row picked, another picked again
const sameKey = (a: ServiceKey, b: ServiceKey) =>
  sameTitle(a.title, b.title) && a.weekday === b.weekday && a.time === b.time

// "18:30" as minutes into the day
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/**
 * How far a service is from what the row stored, for step 2: another day of the week counts more
 * than any time on the same day. A row that knows only the title prefers none.
 */
function distance(key: ServiceKey, service: WeeklyService): number {
  const day = key.weekday === null || key.weekday === service.weekday ? 0 : 1
  let time = 0
  if (key.time !== null) {
    time =
      service.time === null ? 1 : Math.abs(minutesOf(key.time) - minutesOf(service.time)) / 1440
  }
  return day * 2 + time
}

/**
 * Each row's service among the weekly services meeting now (getWeeklyServices' `services`), in the
 * rows' order. `weekly` is null when the website has never read the calendar (its `source` is
 * `none`): then every row is `unread`. Each service goes to one row at most, so the rows never
 * show a service twice.
 */
export function resolveServiceRows(
  rows: readonly (RowWithService | null | undefined)[],
  weekly: readonly WeeklyService[] | null,
): ServiceRow[] {
  const keys = rows.map((row) => parseServiceKey(row?.calendarService))
  if (!weekly) return keys.map((key) => ({ status: 'unread', key }))

  const results: (ServiceRow | undefined)[] = keys.map((key) =>
    key ? undefined : { status: 'unpicked', key: null },
  )
  // A row that picked what an earlier one picked is that row's repeat, whatever the calendar says
  const firstWithKey = keys.map((key, index) =>
    key ? keys.findIndex((other) => other !== null && sameKey(other, key)) : index,
  )
  const claimed = new Set<WeeklyService>()
  const claim = (index: number, status: 'found' | 'followed', service: WeeklyService) => {
    claimed.add(service)
    results[index] = { status, key: keys[index]!, service }
  }
  // The rows each step looks up: each first of its key, not yet looked up
  const open = () =>
    keys.flatMap((key, index) =>
      key && !results[index] && firstWithKey[index] === index ? [{ key, index }] : [],
    )

  // 1. As stored: the same title, day and time (and of two services whose titles differ only in
  // case or quotes, the one with the very same title)
  for (const { key, index } of open()) {
    const exact = weekly
      .filter(
        (service) =>
          !claimed.has(service) &&
          service.weekday === key.weekday &&
          service.time === key.time &&
          sameTitle(service.title, key.title),
      )
      .sort((a, b) => Number(a.title !== key.title) - Number(b.title !== key.title))
    if (exact.length) claim(index, 'found', exact[0])
  }

  // 2. The same title, at its new day or time
  for (const { key, index } of open()) {
    const [nearest] = weekly
      .filter((service) => !claimed.has(service) && sameTitle(service.title, key.title))
      .map((service) => ({ service, distance: distance(key, service) }))
      .sort((a, b) => a.distance - b.distance)
    if (nearest) claim(index, 'followed', nearest.service)
  }

  // 3. Renamed: the one unclaimed service at the same day and time
  for (const { key, index } of open()) {
    if (key.weekday === null) continue
    const there = weekly.filter(
      (service) =>
        !claimed.has(service) && service.weekday === key.weekday && service.time === key.time,
    )
    if (there.length === 1) claim(index, 'followed', there[0])
  }

  return results.map((result, index): ServiceRow => {
    if (result) return result
    const key = keys[index]!
    const picked = shownService(results[firstWithKey[index]])
    return picked ? { status: 'repeat', key, service: picked } : { status: 'gone', key }
  })
}

/** The service a row shows: its own (found or followed), or none */
export function shownService(row: ServiceRow | undefined): WeeklyService | undefined {
  return row?.status === 'found' || row?.status === 'followed' ? row.service : undefined
}
