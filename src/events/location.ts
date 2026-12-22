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
  /** A room at the church ("in the …"), an online meeting ("online"), or anywhere else ("at …") */
  kind: 'room' | 'web' | 'place'
  name: string
  href: string
}

// Words and numbers alone, so capitals, spaces and punctuation make no difference
const words = (text: string) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/&/g, ' and ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
const squash = (text: string) => words(text).join('').replace(/^the/, '')

// Whether two spellings are one letter apart (one wrong, missing, extra or swapped), with the same
// numbers: a slip of the keyboard, but never Room 1 for Room 2
function oneSlip(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6) return false
  if (a.replace(/\D/g, '') !== b.replace(/\D/g, '')) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i) ||
    a.slice(i) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
}
// The words of one or two letters, which tell one room or shelter from another ("A" from "B")
const shortWords = (text: string) =>
  words(text)
    .filter((word) => word.length <= 2)
    .join(' ')
// One name, spelled the same or with a slip that isn't in a short word
function sameName(a: string, b: string): boolean {
  const [x, y] = [squash(a), squash(b)]
  return x === y || (shortWords(a) === shortWords(b) && oneSlip(x, y))
}

// Words that only say where the church is, besides its address's own: none of them names a room
const ADDRESS_WORDS = [
  'cbc',
  'mi',
  'mich',
  'michigan',
  'of',
  'states',
  'street',
  'united',
  'us',
  'usa',
]
const DIRECTION = '(?:n|s|e|w|north|south|east|west)'

/**
 * The room a location names at the church ('' for none), or null if it isn't the church: it has
 * neither the church's name nor the number and street of its address, a direction between them or
 * not. The room is what's left once those and the words of the address are taken out; as on the
 * Events pages' list, only what's before the number can name one.
 */
function churchRoom(location: string, address?: Address | null): string | null {
  const [number, street] = words(address?.street ?? '')
  const atStreet = street
    ? new RegExp(`\\b${number}\\W+(?:${DIRECTION}\\b\\W*)?${street}\\b`, 'i').exec(location)
    : null
  if (!atStreet && !new RegExp(CHURCH_NAME.source, 'i').test(location)) return null
  const { city, state, zip } = address ?? {}
  const filler = new Set([
    ...ADDRESS_WORDS,
    ...words([address?.street, city, state, zip].join(' ')),
  ])
  const rooms = (atStreet ? location.slice(0, atStreet.index) : location)
    // A ZIP code's last four digits
    .replace(/(\d{5})-\d{4}\b/g, '$1')
    .split(/[,;\n|]|\s[–—-]\s/)
    .map(roomName)
    .filter((part) => words(part).some((word) => !filler.has(word)))
  return rooms[0] ?? ''
}

type Where =
  | { kind: 'church'; room: string }
  | { kind: 'web' }
  // Its name (what's written before its street address) and the whole of it
  | { kind: 'place'; name: string; full: string }

// An empty location is the church: nobody types where the services always meet
function whereIs(location: string | undefined, address?: Address | null): Where {
  const text = location?.trim() ?? ''
  if (!text) return { kind: 'church', room: '' }
  if (WEB_ADDRESS.test(text)) return { kind: 'web' }
  const room = churchRoom(text, address)
  if (room !== null) return { kind: 'church', room }
  const [first, ...rest] = text.split(/[,\n]/)
  const name = /\d/.test(rest.join()) && first.trim() ? first.trim() : text
  return { kind: 'place', name, full: text }
}

function samePlace(a: Where, b: Where): boolean {
  // A room typed without the church's name or street reads as a place of that name
  if (a.kind === 'church' && b.kind === 'place') return sameName(a.room, b.name)
  if (a.kind === 'place' && b.kind === 'church') return sameName(a.name, b.room)
  if (a.kind === 'church') return b.kind === 'church' && sameName(a.room, b.room)
  if (a.kind === 'web' || b.kind !== 'place') return a.kind === b.kind
  const [full, other] = [squash(a.full), squash(b.full)]
  return full.includes(other) || other.includes(full) || sameName(a.name, b.name)
}

// The place most of the dates have; the earliest wins a tie
function usualPlace(places: Where[]): Where {
  const groups: { where: Where; count: number }[] = []
  for (const where of places) {
    const group = groups.find((each) => samePlace(each.where, where))
    if (group) group.count++
    else groups.push({ where, count: 1 })
  }
  return groups.reduce((best, group) => (group.count > best.count ? group : best)).where
}

/**
 * Where a date is, if that's not the place most of the service's dates have (`usual`, their
 * locations). Never for a date with no location, or with the church's written another way; a room
 * at the church is said when the usual dates name none or another.
 */
export function newPlace(
  location: string | undefined,
  usual: (string | undefined)[],
  address?: Address | null,
): NewPlace | undefined {
  const text = location?.trim()
  if (!text || !usual.length) return undefined
  const where = whereIs(text, address)
  const usually = usualPlace(usual.map((each) => whereIs(each, address)))
  const church = () => mapsUrl(address) ?? mapsSearchUrl(SITE_NAME)
  if (where.kind === 'church') {
    if (!where.room) {
      return usually.kind === 'church'
        ? undefined
        : { kind: 'place', name: SITE_NAME, href: church() }
    }
    return samePlace(usually, where)
      ? undefined
      : { kind: 'room', name: where.room, href: church() }
  }
  if (samePlace(usually, where)) return undefined
  return where.kind === 'web'
    ? { kind: 'web', name: 'online', href: eventLocation(text, address).href }
    : { kind: 'place', name: where.name, href: mapsSearchUrl(where.full) }
}
