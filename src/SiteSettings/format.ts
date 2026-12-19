/**
 * Site settings' facts, as the site shows them: service times, the address and its map link, and
 * the phone number as a link to call. No Payload here, so the frontend and the tests can use it.
 */
import { WEEKDAYS } from '@/utilities/churchTime'
import { formatClock } from '@/utilities/clock'
import { SITE_NAME } from '@/utilities/siteName'

/**
 * The days a service can be on, Sunday first: each day's name (src/utilities/churchTime.ts), and
 * the value Site settings stores for it, "sunday"
 */
export const DAYS = WEEKDAYS.map((label) => ({
  label,
  value: label.toLowerCase() as Lowercase<typeof label>,
}))

export type Day = (typeof DAYS)[number]['value']

/** "Sunday" */
export const dayName = (day?: string | null) => DAYS.find(({ value }) => value === day)?.label

/**
 * A time as an editor might type it: "9:45 am", "9:45am", "6 PM", "6:30 p.m.", "noon" or "18:30".
 * Nothing when it isn't one.
 */
export function parseTime(value?: string | null): { hour: number; minute: number } | null {
  const text = (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  if (text === 'noon') return { hour: 12, minute: 0 }

  const twelveHour = /^(\d{1,2})(?:[:.](\d{2}))? ?([ap])\.? ?m?\.?$/.exec(text)
  if (twelveHour) {
    const hour = Number(twelveHour[1])
    const minute = Number(twelveHour[2] ?? 0)
    if (hour < 1 || hour > 12 || minute > 59) return null
    return { hour: (hour % 12) + (twelveHour[3] === 'p' ? 12 : 0), minute }
  }

  const twentyFourHour = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (twentyFourHour) {
    const hour = Number(twentyFourHour[1])
    const minute = Number(twentyFourHour[2])
    if (hour > 23 || minute > 59) return null
    return { hour, minute }
  }

  return null
}

/**
 * "9:45 am", "6:00 pm", however it was typed, as the site writes every time (src/utilities/clock.ts);
 * as typed if it isn't a time
 */
export function formatTime(value?: string | null): string {
  const time = parseTime(value)
  return time ? formatClock(time) : (value ?? '').trim()
}

export type ServiceTime = {
  id?: string | null
  name?: string | null
  shortName?: string | null
  day?: string | null
  time?: string | null
}

/** "Sunday, 9:45 am": a service's day and time, as the site writes them; what's blank is left out */
export const serviceWhen = (service: Pick<ServiceTime, 'day' | 'time'>): string =>
  [dayName(service.day), service.time ? formatTime(service.time) : ''].filter(Boolean).join(', ')

/**
 * The church's services on a new site, from https://www.colomabible.org/service-times, with the
 * short names the top of the home page uses. Each has an id of its own, which it keeps when Site
 * settings is first saved: the About page's services point at them by id (src/AboutPage/defaults.ts),
 * and without one Payload would make up a new id each time the unsaved settings are read. Never
 * change them.
 */
export const DEFAULT_SERVICE_TIMES: {
  id: string
  name: string
  shortName: string
  day: Day
  time: string
}[] = [
  {
    id: 'sunday-school',
    name: 'Sunday School',
    shortName: 'Sunday School',
    day: 'sunday',
    time: '9:45 am',
  },
  {
    id: 'sunday-morning-worship',
    name: 'Sunday Morning Worship',
    shortName: 'Sun. Morning',
    day: 'sunday',
    time: '11:00 am',
  },
  {
    id: 'sunday-evening-worship',
    name: 'Sunday Evening Worship',
    shortName: 'Sun. Evening',
    day: 'sunday',
    time: '6:00 pm',
  },
  {
    id: 'wednesday-evening',
    name: 'Wednesday Evening Bible Study and Prayer Meeting',
    shortName: 'Wed. Evening',
    day: 'wednesday',
    time: '6:30 pm',
  },
]

/**
 * A service's name for small spaces: its short name ("Sun. Morning") or, left empty, its name, as
 * the Short name field's help says. The services saved before short names existed got the
 * defaults' from the migration that added them (20261212_053826_home_page_and_hymns).
 */
export const serviceShortName = (service: Pick<ServiceTime, 'name' | 'shortName'>): string =>
  service.shortName?.trim() || (service.name ?? '').trim()

export type Address = {
  street?: string | null
  city?: string | null
  state?: string | null
  zip?: string | null
}

export const DEFAULT_ADDRESS = {
  street: '211 Wilson St',
  city: 'Coloma',
  state: 'MI',
  zip: '49038',
}
export const DEFAULT_PHONE = '(269) 468-3411'
export const DEFAULT_EMAIL = 'info@colomabible.org'

/** ["211 Wilson St", "Coloma, MI 49038"], leaving out whatever is blank */
export function addressLines(address?: Address | null): string[] {
  const clean = (text?: string | null) => (text ?? '').trim()
  const street = clean(address?.street)
  const town = [clean(address?.city), [clean(address?.state), clean(address?.zip)].join(' ').trim()]
    .filter(Boolean)
    .join(', ')
  return [street, town].filter(Boolean)
}

/** "211 Wilson St, Coloma, MI 49038" */
export const formatAddress = (address?: Address | null) => addressLines(address).join(', ')

/**
 * Directions to the church in Google Maps, which opens the Maps app on a phone. With the church's
 * name, so the pin is labeled. Nothing without an address.
 */
export function mapsUrl(address?: Address | null): string | null {
  const text = formatAddress(address)
  return text ? mapsSearchUrl(`${SITE_NAME}, ${text}`) : null
}

/** A search for any place in Google Maps, as an event's location is linked */
export const mapsSearchUrl = (query: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`

/** A US phone number's ten digits, from however it's written; nothing if it isn't one */
export function phoneDigits(phone?: string | null): string | null {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length === 10) return digits
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1)
  return null
}

/** "tel:+12694683411", so a phone calls it when tapped */
export function telHref(phone?: string | null): string | null {
  const digits = phoneDigits(phone)
  return digits ? `tel:+1${digits}` : null
}
