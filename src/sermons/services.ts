import { localDate } from '@/utilities/churchTime'

// The church's calendar and clock (its time zone, its days, local times) are in
// src/utilities/churchTime.ts. These stay here too, for the files that still import them from here.
export { TIME_ZONE, addDays, fromLocal, localDate } from '@/utilities/churchTime'

// When each kind of recording happens: a sermon's date is at its service's time (serviceTime),
// which orders sermons on the same day. Each label (but Other) is the title of a weekly event on the
// church's Google Calendar, which src/google/serviceCheck.ts checks: if the church renames the event
// for good, change the label. Never the value, which is stored and in the pages' addresses.
export const SERVICES = [
  { value: 'sunday-school', label: 'Sunday School', time: '09:45' },
  { value: 'morning', label: 'Morning Worship', time: '11:00' },
  { value: 'evening', label: 'Evening Worship', time: '18:00' },
  { value: 'other', label: 'Other', time: '12:00' },
] as const

export type Service = (typeof SERVICES)[number]['value']

/**
 * When a sermon at this service was preached, in Coloma: "18:00". Noon for a service it doesn't
 * know, as for Other. The one lookup for both a saved sermon's time (the sermonTime hook) and the
 * import's times (sermonDates in src/sermons/importMapping.ts).
 */
export const serviceTime = (service: string | null | undefined): string =>
  SERVICES.find(({ value }) => value === service)?.time ?? '12:00'

/** "the-lines-that-have-fallen-for-us" */
export function kebab(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '')
}

/** Sermon slugs start with the date, so titles can repeat across years */
export function sermonSlug(date: Date | string, title: string): string {
  return `${localDate(date)}-${kebab(title) || 'sermon'}`
}
