import { localDate } from '@/utilities/churchTime'

// The church's calendar and clock (its time zone, its days, local times) are in
// src/utilities/churchTime.ts. These stay here too, for the files that still import them from here.
export { TIME_ZONE, addDays, fromLocal, localDate } from '@/utilities/churchTime'

// When each kind of recording happens; used to order same-day sermons and to time imported ones
export const SERVICES = [
  { value: 'sunday-school', label: 'Sunday School', time: '09:45' },
  { value: 'morning', label: 'Morning worship', time: '11:00' },
  { value: 'evening', label: 'Evening service', time: '18:00' },
  { value: 'other', label: 'Other', time: '12:00' },
] as const

export type Service = (typeof SERVICES)[number]['value']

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
