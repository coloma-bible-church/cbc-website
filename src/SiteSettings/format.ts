/**
 * Site settings' facts, as the site shows them: the address and its map link, and the phone number
 * as a link to call. No Payload here, so the frontend and the tests can use it. The service times
 * come from the church's Google Calendar (src/events/weekly.ts).
 */
import { SITE_NAME } from '@/utilities/siteName'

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
