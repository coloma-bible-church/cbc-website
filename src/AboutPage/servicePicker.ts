// What the admin says about each row of About page > Services: the weekly service it picked on the
// church's Google Calendar (its `calendarService`, a key written by serviceKey in
// src/events/weekly.ts), looked up as the pages look it up (./serviceRows). The list to pick from,
// the warnings under it, the row's label and the version diff's words are all here, in one place.
// No server code, so the admin's parts in the browser, the save's hook on the server
// (./servicePickerChecks) and the tests all use the same words.
import type { OptionObject } from 'payload'

import { parseServiceKey, serviceKey, serviceLine, type ServiceKey } from '@/events/weekly'
import type { WeeklyServices } from '@/google/weeklyServices'
import { fullDate, localTime } from '@/utilities/churchTime'
import { formatTimeOfDay } from '@/utilities/clock'
import { resolveServiceRows, type ServiceRow } from './serviceRows'

/** The Services tab's description */
export const SERVICES_TAB_DESCRIPTION =
  'One row for each of the church’s services, with a photo, in the order people see them. Each ' +
  'row picks a weekly service from the church’s Google Calendar, and shows its name, day and ' +
  'time from there. The home page’s Service Times and the Contact page list these same ' +
  'services, in this order. To change a name or time, change the event in Google Calendar; the ' +
  'website follows within 15 minutes. Change one, then the other: with both at once, its row here ' +
  'loses it. To cancel one week, delete that date there (“This event”), or start its title with ' +
  '“Canceled:”.'

/** The help under each row's service */
export const SERVICE_PICKER_HELP =
  'From the church’s Google Calendar. To change its name, day or time, change the event there.'

/** In the list before a service is picked */
export const SERVICE_PICKER_PLACEHOLDER = 'Pick a service'

/**
 * Why the pages leave a row out, and what to do. A warning, never a refusal: the page can still be
 * published, without the row.
 */
export const SERVICE_PROBLEMS = {
  none:
    'No service is picked, so the page leaves this row out. Pick the service this row is about, ' +
    'from the church’s Google Calendar.',
  gone:
    'This service is no longer on the church’s Google Calendar, so the page leaves this row out. ' +
    'Pick another, or delete the row.',
  repeat: (line: string) =>
    `Another row already shows ${line}, so the page leaves this row out. Pick a different ` +
    'service, or delete this row.',
}

/** Under each row while the website has never read the calendar (a new database, Google down) */
export const NEVER_READ_WARNING =
  'The website hasn’t read the church’s Google Calendar yet, so this list is empty. Your choice ' +
  'is kept.'

/** "Friday, December 18, 2026 at 3:05 pm": when the website read the calendar, in Coloma */
export const readOn = (time: string) => `${fullDate(time)} at ${formatTimeOfDay(localTime(time))}`

/** Under each row while the calendar can't be read, and the list is the copy saved at `savedAt` */
export const savedCopyWarning = (savedAt: string | undefined) =>
  'The website can’t read the church’s Google Calendar right now. ' +
  (savedAt ? `This list is what it read on ${readOn(savedAt)}.` : 'This list is what it read last.')

/** Under a row whose service the calendar now has under another title, day or time */
export const followedWarning = (service: Parameters<typeof serviceLine>[0]) =>
  `On the calendar this is now ${serviceLine(service)}, which the page shows. Saving keeps it ` +
  'that way.'

/**
 * A key as the row stored it, without asking the calendar: "Morning Worship · Sun 11:00 am", or
 * its title alone when it has no day (a row the migration filled in from a service gone by then)
 */
export const keyLine = ({ title, weekday, time }: ServiceKey): string =>
  weekday === null ? title.trim() : serviceLine({ title: title.trim(), weekday, time })

/** A row's stored service, as the version diff names it; nothing if it has none */
export function pickedText(value: unknown): string {
  const key = parseServiceKey(typeof value === 'string' ? value : null)
  return key ? keyLine(key) : ''
}

/**
 * Each row's service among the weekly services the calendar has now (or the saved copy), as the
 * pages look them up; every row `unread` when the website has never read the calendar
 */
export const resolvePickedRows = (
  keys: readonly (string | null | undefined)[],
  weekly: WeeklyServices,
): ServiceRow[] =>
  resolveServiceRows(
    keys.map((calendarService) => ({ calendarService })),
    weekly.source === 'none' ? null : weekly.services,
  )

/**
 * The list a row picks from: the weekly services meeting now, as the pages write them, each kept
 * as its key. The row's own pick is added when the list doesn't have it (renamed, moved, gone, or
 * nothing read), so it shows as picked rather than as a blank.
 */
export function serviceOptions(
  weekly: WeeklyServices,
  value: string | null | undefined,
): OptionObject[] {
  const options = weekly.services.map((service) => ({
    label: serviceLine(service),
    value: serviceKey(service),
  }))
  const key = parseServiceKey(value)
  if (value && key && !options.some((option) => option.value === value)) {
    options.push({ label: keyLine(key), value })
  }
  return options
}

/** Why the pages leave this row out, if they do (SERVICE_PROBLEMS) */
export function serviceProblem(row: ServiceRow | undefined): string | undefined {
  switch (row?.status) {
    case 'unpicked':
      return SERVICE_PROBLEMS.none
    case 'gone':
      return SERVICE_PROBLEMS.gone
    case 'repeat':
      return SERVICE_PROBLEMS.repeat(serviceLine(row.service))
    default:
      return undefined
  }
}

/**
 * The other warnings under a row's service: what the calendar calls it now, and where the list
 * came from when it isn't the calendar itself
 */
export function serviceWarnings(row: ServiceRow | undefined, weekly: WeeklyServices): string[] {
  const warnings: string[] = []
  if (row?.status === 'followed') warnings.push(followedWarning(row.service))
  if (weekly.source === 'saved') warnings.push(savedCopyWarning(weekly.savedAt))
  if (weekly.source === 'none') warnings.push(NEVER_READ_WARNING)
  return warnings
}

/**
 * A row's label in the admin, as the page shows it: "Morning Worship · Sun 11:00 am", else what's
 * wrong ("Evening Worship: no longer on the calendar, pick its service"). With nothing read, the
 * title it stored, as the page shows it then. `number` counts from 1.
 */
export function serviceRowLabel(row: ServiceRow | undefined, number?: number): string {
  const numbered = number ? `Service ${number}` : 'Service'
  switch (row?.status) {
    case 'found':
    case 'followed':
      return serviceLine(row.service)
    case 'repeat':
      return `${serviceLine(row.service)}: another row already shows it, pick a different service`
    case 'gone':
      return `${row.key.title.trim()}: no longer on the calendar, pick its service`
    case 'unread':
      return row.key ? row.key.title.trim() : numbered
    default:
      return `${numbered}: pick its service`
  }
}
