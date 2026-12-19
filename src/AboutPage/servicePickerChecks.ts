// About page > Services on the server: what publishing checks, and what every save keeps up to
// date, each against the weekly services the pages show (getWeeklyServices). Both let a save
// through when the calendar has never been read, so Google being down never stops an editor. The
// words are ./servicePicker's, which the admin's parts in the browser show too.
import type { FieldHook, PayloadRequest, TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

import { serviceKey } from '@/events/weekly'
import { getWeeklyServices, type WeeklyServices } from '@/google/weeklyServices'
import { resolvePickedRows, serviceProblem } from './servicePicker'
import type { RowWithService } from './serviceRows'

const NOTHING_READ: WeeklyServices = { services: [], source: 'none' }

// Each request reads the weekly services once, however many rows check themselves
const loaded = new WeakMap<PayloadRequest, Promise<WeeklyServices>>()

/** The weekly services the pages show, once per request; none if they can't be had */
export function loadWeeklyServices(req: PayloadRequest): Promise<WeeklyServices> {
  let weekly = loaded.get(req)
  if (!weekly) {
    // getWeeklyServices never throws, but nothing here may stop a save
    weekly = getWeeklyServices().catch(() => NOTHING_READ)
    loaded.set(req, weekly)
  }
  return weekly
}

type Row = RowWithService & { id?: unknown }

const rowsOf = (value: unknown): (Row | null | undefined)[] =>
  Array.isArray(value) ? (value as (Row | null | undefined)[]) : []

/**
 * Which row of `rows` is being checked. On a save, Payload gives its path
 * (["services", "2", "calendarService"]) and copies of the data; while the form is open, no path
 * but the row itself, or a row with its id.
 */
function rowIndex(
  rows: (Row | null | undefined)[],
  siblingData: unknown,
  path: (number | string)[] | undefined,
): number {
  const at = Number(path?.at(-2))
  if (path && Number.isInteger(at) && at >= 0 && at < rows.length) return at
  const same = rows.indexOf(siblingData as Row)
  if (same >= 0) return same
  const id = (siblingData as Row | undefined)?.id
  return id ? rows.findIndex((row) => row?.id === id) : -1
}

/**
 * Turns down publishing a row with no service, one no longer on the calendar, or one another row
 * already shows (SERVICE_ERRORS), as the pages would leave it out. Drafts aren't checked. With
 * nothing ever read from the calendar, every row passes: there's nothing to pick from.
 */
export const validateCalendarService: TextFieldSingleValidation = async (value, options) => {
  const { data, path, req, siblingData } = options
  const weekly = await loadWeeklyServices(req)
  if (weekly.source !== 'none') {
    const rows = rowsOf((data as { services?: unknown } | undefined)?.services)
    const index = rowIndex(rows, siblingData, path)
    const keys = rows.map((row) => row?.calendarService)
    // The row's own value as the field has it now
    if (index >= 0) keys[index] = value
    const resolved = resolvePickedRows(index >= 0 ? keys : [value], weekly)
    const problem = serviceProblem(resolved[Math.max(index, 0)])
    if (problem) return problem
  }
  return text(value, options)
}

/**
 * The services array's beforeChange: each row whose service the calendar now has under another
 * title, day or time stores it as it is now, so the row keeps following it however it changes
 * next. A row that repeats another's pick follows along, so it's still seen as a repeat. On every
 * save, drafts and autosaves too. If the calendar can't be read (or anything goes wrong), the rows
 * stay as they were and the save goes ahead.
 */
export const followCalendarServices: FieldHook = async ({ req, value }) => {
  if (!Array.isArray(value)) return value
  try {
    const weekly = await loadWeeklyServices(req)
    if (weekly.source === 'none') return value
    const rows = rowsOf(value)
    const resolved = resolvePickedRows(
      rows.map((row) => row?.calendarService),
      weekly,
    )
    let changed = false
    const followed = rows.map((row, index) => {
      const found = resolved[index]
      if (!row || (found.status !== 'followed' && found.status !== 'repeat')) return row
      const now = serviceKey(found.service)
      if (row.calendarService === now) return row
      changed = true
      return { ...row, calendarService: now }
    })
    return changed ? followed : value
  } catch (err) {
    req.payload.logger.error({
      err,
      msg: 'Couldn’t follow the About page’s services on the calendar; saved them as they were.',
    })
    return value
  }
}
