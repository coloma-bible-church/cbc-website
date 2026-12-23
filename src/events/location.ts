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

const CHURCH_NAME = new RegExp(`(\\bthe\\s+)?${SITE_NAME}(['’]s)?`, 'gi')

/** What is left of the words before the street once the church's own name is taken out */
function roomName(before: string): string {
  let room = before
    .replace(CHURCH_NAME, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ (?=[,)])/g, '')
    .replace(/,( ?,)+/g, ',')
  // Taking one thing off an end can bare another, as in "Hall at |"
  let last
  do {
    last = room
    room = room
      .replace(/^[\s,;:|@–—-]+|[\s,;:|@(–—-]+$/g, '')
      .replace(/(^|\s)(at|in|of|the)$/i, '')
      .replace(/^\(([^()]*)\)$/, '$1')
    if (room.split('(').length !== room.split(')').length) room = room.replace(/[()]/g, '')
  } while (room !== last)
  return room
}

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
    const room = roomName(text.slice(0, at))
    const shown = [room, formatAddress(address)].filter(Boolean).join(', ')
    return { kind: 'church', text: shown, href: church }
  }
  return { kind: 'place', text, href: mapsSearchUrl(text) }
}

/** Where a date of a weekly service is, when that isn't its usual place: for its note */
export type NewPlace = {
  name: string
  href: string
  /** The link is to the online meeting itself, said as "online" rather than "at …" */
  web?: boolean
}

// Letters and numbers alone, so capitals, spaces and punctuation make no difference
const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

// Whether a location mentions the church's name or street, "Street" being "St"
function atChurch(location: string, address?: Address | null): boolean {
  const short = (text: string) => bare(text.replace(/\bstreet\b/gi, 'st'))
  const written = short(location)
  const street = short(address?.street ?? '')
  return written.includes(bare(SITE_NAME)) || (street !== '' && written.includes(street))
}

// A location as places are compared: the church is '', and so is an empty one
function placeKey(location = '', address?: Address | null): string {
  if (eventLocation(location, address).kind === 'web') return 'online'
  return atChurch(location, address) ? '' : bare(location)
}

/**
 * Where a date is, if that's not the place most of the service's dates have (`usual`, their
 * locations; the earliest wins a tie). Never for a date with no location.
 */
export function newPlace(
  location: string | undefined,
  usual: (string | undefined)[],
  address?: Address | null,
): NewPlace | undefined {
  const text = location?.trim()
  if (!text) return undefined
  const counts = new Map<string, number>()
  for (const each of usual) {
    const key = placeKey(each, address)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const [usually] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? []
  const key = placeKey(text, address)
  if (usually === undefined || key === usually) return undefined
  if (key === '') return { name: SITE_NAME, href: mapsUrl(address) ?? mapsSearchUrl(SITE_NAME) }
  const { kind, href } = eventLocation(text, address)
  if (kind === 'web') return { name: 'online', href, web: true }
  // A street address after the first comma isn't part of the name
  const [first, ...rest] = text.split(',')
  return { name: (/\d/.test(rest.join()) && first.trim()) || text, href }
}
