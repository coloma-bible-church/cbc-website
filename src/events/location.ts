/**
 * Where an event is, as the Events pages link it. The calendar's location is free text: the
 * church's own address (the church's street from Site settings is in it) is shown as the footer
 * shows it and linked to directions, a web address (an online event) is linked as it is, and any
 * other place is shown as written and linked to directions to it.
 */
import { type Address, formatAddress, mapsSearchUrl, mapsUrl } from '@/SiteSettings/format'

export type EventPlace = { kind: 'church' | 'place' | 'web'; text: string; href: string }

const WEB_ADDRESS = /^https?:\/\/\S+$/i

export function eventLocation(location: string, address?: Address | null): EventPlace {
  const text = location.trim()
  if (WEB_ADDRESS.test(text)) {
    try {
      new URL(text)
      return { kind: 'web', text, href: text }
    } catch {
      // Not a usable address: treat it as a place
    }
  }
  const street = address?.street?.trim().toLowerCase()
  const church = mapsUrl(address)
  if (street && church && text.toLowerCase().includes(street)) {
    return { kind: 'church', text: formatAddress(address), href: church }
  }
  return { kind: 'place', text, href: mapsSearchUrl(text) }
}
