/**
 * Where an event is, as the Events pages link it. The calendar's location is free text: the
 * church's own address (the church's street from Site settings is in it) is shown as the footer
 * shows it, after any room named before the street, and linked to directions to the church, a web address (an online event) is linked as it is, and any
 * other place is shown as written and linked to directions to it.
 */
import { type Address, formatAddress, mapsSearchUrl, mapsUrl } from '@/SiteSettings/format'
import { SITE_NAME } from '@/utilities/siteName'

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
  const at = street ? text.toLowerCase().indexOf(street) : -1
  if (church && at >= 0) {
    // A room typed before the street is what visitors need, so it stays
    const room = text
      .slice(0, at)
      .replace(new RegExp(SITE_NAME, 'gi'), '')
      .replace(/^[\s,;:(–—-]+|[\s,;:(–—-]+$/g, '')
    const shown = [room, formatAddress(address)].filter(Boolean).join(', ')
    return { kind: 'church', text: shown, href: church }
  }
  return { kind: 'place', text, href: mapsSearchUrl(text) }
}
