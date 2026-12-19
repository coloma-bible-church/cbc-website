// About page > Services on the server: what every save keeps up to date, against the weekly
// services the pages show (getWeeklyServices). Nothing here stops a save: a row with no service,
// or one the calendar no longer has, is left out of the pages, and the picker warns of it
// (./servicePicker, whose words the admin's parts in the browser show).
import type { FieldHook } from 'payload'

import { serviceKey } from '@/events/weekly'
import { getWeeklyServices } from '@/google/weeklyServices'
import { resolvePickedRows } from './servicePicker'
import type { RowWithService } from './serviceRows'

type Row = RowWithService & { id?: unknown }

/**
 * The services array's beforeChange: each row whose service the calendar now has under another
 * title, day or time stores it as it is now, so the row keeps following it however it changes
 * next. A row that repeats another's pick follows along, so it's still seen as a repeat. On every
 * save, drafts and autosaves too. If the calendar has never been read (or anything goes wrong),
 * the rows stay as they were and the save goes ahead.
 */
export const followCalendarServices: FieldHook = async ({ req, value }) => {
  if (!Array.isArray(value)) return value
  try {
    const weekly = await getWeeklyServices()
    if (weekly.source === 'none') return value
    const rows = value as (Row | null | undefined)[]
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
