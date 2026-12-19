// How much of each sermon a visitor has heard: what the browser remembers, and what the play
// button and the time left say about it. Nothing here touches the page; the player (./player.ts)
// keeps the state and saves it.

/** Where a sermon stands for this visitor */
export type Status =
  /** Never started, or not remembered */
  | 'new'
  | 'playing'
  /** Paused partway, and still loaded on this page */
  | 'paused'
  /** Started on an earlier visit (or before another sermon) and not finished: it offers Resume */
  | 'started'
  /** Finished, or within its last half minute */
  | 'played'

/** A sermon's status, where it's up to and how long it is, in whole seconds */
export type Progress = { status: Status; position: number; duration: number }

export const NOT_STARTED: Progress = { status: 'new', position: 0, duration: 0 }

/** A place in a recording, in seconds */
export type Place = { position: number; duration: number }

/** The last stretch that counts as finished: half a minute, or a tenth of a short recording */
export const isFinished = ({ position, duration }: Place) =>
  duration > 0 && duration - position <= Math.min(30, duration / 10)

// Remembering --------------------------------------------------------------------------------

/** The localStorage key all the places are kept under, as one small JSON value */
export const STORAGE_KEY = 'cbc-sermon-progress'
/** Changed if the format ever changes, so an old value is ignored rather than misread */
const STORAGE_VERSION = 1
/** The most sermons remembered; the ones heard longest ago are forgotten first */
export const MAX_REMEMBERED = 100
/**
 * A shorter listen from the start isn't remembered, so a click by mistake doesn't offer Resume next
 * time. A sermon taken back nearer the start than this on purpose forgets its place instead
 * (./player.ts), so it starts from the beginning next time.
 */
export const MIN_REMEMBERED = 10

const KEY = /^[\w-]{1,64}$/

/**
 * What a recording's place is remembered by: its public id, from its address on the site
 * (/sermons/audio/<public id>.mp3). It never changes, even when the file is replaced or the sermon
 * renamed. Nothing for an address without one.
 */
export function recordingKey(src: string): string | undefined {
  const name = src
    .split(/[?#]/)[0]
    .split('/')
    .pop()
    ?.replace(/\.\w+$/, '')
  return name && KEY.test(name) ? name : undefined
}

const isSeconds = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 100_000

/**
 * The places stored, most recent first. Anything that isn't what this version saves (another
 * format, a value edited by hand, a broken write) is ignored: the sermon just starts afresh.
 */
export function readPlaces(stored: string | null | undefined): Map<string, Place> {
  const places = new Map<string, Place>()
  if (!stored) return places
  let value: unknown
  try {
    value = JSON.parse(stored)
  } catch {
    return places
  }
  if (!value || typeof value !== 'object') return places
  const { v, s } = value as { v?: unknown; s?: unknown }
  if (v !== STORAGE_VERSION || !Array.isArray(s)) return places
  for (const entry of s.slice(0, MAX_REMEMBERED)) {
    if (!Array.isArray(entry) || entry.length !== 3) continue
    const [key, position, duration] = entry as unknown[]
    if (typeof key !== 'string' || !KEY.test(key) || places.has(key)) continue
    if (!isSeconds(position) || !isSeconds(duration) || duration < 1 || position > duration) {
      continue
    }
    places.set(key, { position, duration })
  }
  return places
}

/** The places as stored: `{"v":1,"s":[["<public id>",432,1500],…]}`, most recent first */
export const writePlaces = (places: Map<string, Place>) =>
  JSON.stringify({
    v: STORAGE_VERSION,
    s: [...places].map(([key, { position, duration }]) => [key, position, duration]),
  })

/** The places with this one first, in whole seconds, and the oldest dropped past the limit */
export function rememberPlace(
  places: Map<string, Place>,
  key: string,
  { position, duration }: Place,
): Map<string, Place> {
  const whole = Math.max(1, Math.round(duration))
  const next = new Map([
    [key, { position: Math.min(Math.floor(position), whole), duration: whole }],
  ])
  for (const [other, place] of places) {
    if (next.size >= MAX_REMEMBERED) break
    if (other !== key) next.set(other, place)
  }
  return next
}

/** The places without this one, the rest in the same order */
export function forgetPlace(places: Map<string, Place>, key: string): Map<string, Place> {
  const next = new Map(places)
  next.delete(key)
  return next
}

/** A remembered place as the cards show it: played, started, or nothing worth offering */
export function rememberedProgress(place: Place | undefined): Progress {
  if (!place) return NOT_STARTED
  if (isFinished(place))
    return { status: 'played', position: place.duration, duration: place.duration }
  if (place.position < MIN_REMEMBERED) return NOT_STARTED
  return { status: 'started', ...place }
}

// The ring ------------------------------------------------------------------------------------

// The ring is drawn in the button's own 52-unit square, just inside its edge, so a thin band of
// orange stays outside it and it never runs into a navy background
export const RING_RADIUS = 22.75
export const RING_WIDTH = 2.5
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
/** How long the ring is on the larger (60px) button, in CSS pixels: about 165 */
export const RING_LENGTH = (RING_CIRCUMFERENCE * 60) / 52

/**
 * How far a recording plays before its ring is drawn again: as long as it takes the arc to grow
 * half a pixel (about 3.6 seconds of a 20-minute sermon), and never less than a second.
 */
export const ringStep = (duration: number) => Math.max(1, (duration * 0.5) / RING_LENGTH)

/** Whether the ring has fallen far enough behind the recording to draw it again */
export const ringNeedsRedraw = (drawn: number, position: number, duration: number) =>
  Math.abs(position - drawn) >= ringStep(duration)

/** How much of the ring to leave undrawn, in the units of its stroke-dasharray */
export function ringOffset({ status, position, duration }: Progress): number {
  const played = status === 'played' ? 1 : duration > 0 ? Math.min(1, position / duration) : 0
  return Math.round(RING_CIRCUMFERENCE * (1 - played) * 100) / 100
}

export const RING_DASH = Math.round(RING_CIRCUMFERENCE * 100) / 100

// What it says -------------------------------------------------------------------------------

/** "7:12", "1:02:05" */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const s = String(whole % 60).padStart(2, '0')
  const minutes = Math.floor(whole / 60)
  return minutes < 60
    ? `${minutes}:${s}`
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${s}`
}

/** Where the seek slider is, as screen readers say it: "12:05 of 45:10" */
export const positionText = (position: number, duration: number) =>
  `${clock(position)} of ${clock(duration)}`

/** "18 min", "1 hr 5 min": what's left, never less than a minute */
function minutesLeft(seconds: number): string {
  const minutes = Math.max(1, Math.floor(seconds / 60))
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`
}

/**
 * The time left, as a card's details say it: "18:42 left" while it plays or is paused partway,
 * "18 min left" when started before (the card adds Resume), "Played" once finished, and nothing
 * before it's started (the card shows its length).
 */
export function timeLeft({ status, position, duration }: Progress): string | undefined {
  if (status === 'played') return 'Played'
  if (!duration) return undefined
  if (status === 'playing' || status === 'paused') return `${clock(duration - position)} left`
  if (status === 'started') return `${minutesLeft(duration - position)} left`
  return undefined
}

/** The play button's name: what it does, to which sermon, and from where */
export function playButtonName(title: string, { status, position }: Progress): string {
  if (status === 'playing') return `Pause ${title}`
  if (status === 'paused' || status === 'started') return `Resume ${title} at ${clock(position)}`
  return `Play ${title}`
}

/** "7 of 25 minutes played", or "Played"; nothing before it's started */
export function progressDescription({ status, position, duration }: Progress): string | undefined {
  if (status === 'played') return 'Played'
  if (status === 'new' || !duration) return undefined
  const total = Math.max(1, Math.round(duration / 60))
  const heard = Math.min(total, Math.floor(position / 60))
  return `${heard} of ${total} ${total === 1 ? 'minute' : 'minutes'} played`
}
