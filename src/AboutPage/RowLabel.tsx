'use client'
import { useRowLabel } from '@payloadcms/ui'

import type { WeeklyServices } from '@/google/weeklyServices'
import { useServiceKeys } from './CalendarServiceSelect'
import { resolvePickedRows, serviceRowLabel } from './servicePicker'

/**
 * Each About service row's label, as the page shows the row: "Morning Worship · Sun 11:00 am", with
 * its title, day and time from the church's Google Calendar (`weekly`, from
 * ./CalendarServiceAdmin), or what's wrong with it ("Service 3: pick its service"). It follows the
 * picks as they're made.
 */
export const ServiceRowLabel: React.FC<{ weekly: WeeklyServices }> = ({ weekly }) => {
  const { path, rowNumber } = useRowLabel<unknown>()
  // "services.2": the list's path, and the row's place in it
  const cut = path.lastIndexOf('.')
  const keys = useServiceKeys(path.slice(0, cut))
  const index = rowNumber ?? Number(path.slice(cut + 1))
  const row = Number.isInteger(index) ? resolvePickedRows(keys, weekly)[index] : undefined
  return <div>{serviceRowLabel(row, Number.isInteger(index) ? index + 1 : undefined)}</div>
}
