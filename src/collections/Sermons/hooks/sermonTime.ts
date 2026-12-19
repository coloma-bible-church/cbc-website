import type { CollectionBeforeValidateHook } from 'payload'

import type { Sermon } from '@/payload-types'
import { fromLocal, localDate, SERVICES } from '@/sermons/services'

/**
 * Pass `context: { [KEEP_SERMON_TIME]: true }` to save a sermon's date exactly as sent. Only the
 * import does, through importContext in src/sermons/importMapping.ts: it times each sermon by its
 * service itself, a minute apart where the old site has several for one service on one day.
 */
export const KEEP_SERMON_TIME = 'keepSermonTime'

// An unknown service at noon, as the import times one
const serviceTime = (service: unknown) =>
  SERVICES.find(({ value }) => value === service)?.time ?? '12:00'

/** The day a date stands for in Coloma. A bare YYYY-MM-DD is that day. */
const dayOf = (value: unknown): string | undefined => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  if (typeof value !== 'string' && !(value instanceof Date)) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : localDate(date)
}

/**
 * A sermon's date is the day it was preached, at its service's time, which orders sermons on the
 * same day. The date picker shows only the day, and sends the day picked at noon UTC (the same day
 * in Coloma). The time is set as a sermon is created, and again whenever its day or service
 * changes. A save that changes neither keeps the time stored, so a sermon timed some other way
 * before (by hand, or by the import) keeps it until its day or service changes.
 *
 * A save that leaves the date out (an API update) keeps the stored day; one that clears the date
 * is left for the required check to turn away. Runs before sermonAddress, which makes the slug from
 * the final date.
 */
export const sermonTime: CollectionBeforeValidateHook<Sermon> = ({
  context,
  data,
  originalDoc,
}) => {
  if (!data || context[KEEP_SERMON_TIME]) return data
  if ('date' in data && !data.date) return data
  const day = dayOf(data.date ?? originalDoc?.date)
  if (!day) return data

  const service = 'service' in data ? data.service : originalDoc?.service
  const storedDay = dayOf(originalDoc?.date)
  if (storedDay === day && (service ?? null) === (originalDoc?.service ?? null)) {
    // The day picked again comes as noon UTC: the stored time stays
    return data.date === undefined ? data : { ...data, date: originalDoc!.date }
  }
  return { ...data, date: fromLocal(day, serviceTime(service)).toISOString() }
}
