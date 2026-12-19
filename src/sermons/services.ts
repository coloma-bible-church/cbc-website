// Coloma, Michigan
export const TIME_ZONE = 'America/Detroit'

// When each kind of recording happens; used to order same-day sermons and to time imported ones
export const SERVICES = [
  { value: 'sunday-school', label: 'Sunday School', time: '09:45' },
  { value: 'morning', label: 'Morning worship', time: '11:00' },
  { value: 'evening', label: 'Evening service', time: '18:00' },
  { value: 'other', label: 'Other', time: '12:00' },
] as const

export type Service = (typeof SERVICES)[number]['value']

/** The calendar date in the church's time zone, as YYYY-MM-DD */
// Building a formatter is slow; the podcast feed calls this for every episode
const localDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function localDate(date: Date | string): string {
  return localDateFormat.format(new Date(date))
}

/** The date some days before or after a YYYY-MM-DD date */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

// The church's wall clock, to the minute, for fromLocal. Built once, since building a formatter is
// slow: the events pages call fromLocal thousands of times
const wallClockFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
})

/** The instant at which a local date and time (in the church's time zone) happens */
export function fromLocal(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, h, mi)
  // How far the zone's wall clock is from UTC at that moment
  const parts = wallClockFormat.formatToParts(new Date(guess))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
  return new Date(guess - (wall - guess))
}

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
