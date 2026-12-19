// The one audio element that plays sermons, from their cards, their own pages and the now-playing
// bar, and what it's up to. Starting a sermon stops the one before it. Its place in each sermon is
// remembered in the browser (localStorage, see ./progress.ts), so a visitor who comes back can
// resume where they left off.
//
// Everything that shows a sermon follows it through useProgress, and the bar through useNowPlaying.
// It does nothing while paused: the audio element's own events drive everything, with no timers.
// While playing, the times change once a second and the ring only when it has grown about half a
// pixel. Where the browser has the Media Session API, the lock screen and the system's media
// controls show the sermon and work it too.
import { useSyncExternalStore } from 'react'

import { SITE_NAME } from '@/utilities/siteName'
import {
  MIN_REMEMBERED,
  NOT_STARTED,
  STORAGE_KEY,
  forgetPlace,
  isFinished,
  readPlaces,
  recordingKey,
  rememberPlace,
  rememberedProgress,
  ringNeedsRedraw,
  writePlaces,
  type Place,
  type Progress,
} from './progress'

/** A sermon, as the player needs it */
export type Track = {
  /**
   * The recording's address: the site's own (/sermons/audio/<public id>.mp3) wherever there is
   * one, as its place is remembered by it
   */
  src: string
  title: string
  /** Who preached it, for the bar and the lock screen */
  speaker?: string | null
  /** The sermon's own page, which the bar's title links to */
  href?: string
  /** The recording's length in seconds, until the recording itself says */
  duration?: number | null
}

/** How far the skip buttons and the media keys go back and forward, in seconds (the icons say so) */
export const SKIP_BACK = 15
export const SKIP_FORWARD = 30

/**
 * The speeds the player offers, slowest first. Voices keep their pitch (the audio element's
 * preservesPitch, true unless a browser says otherwise).
 */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const
export type Speed = (typeof SPEEDS)[number]

/** How often a playing sermon's place is saved, in seconds; also on pause, and as the page closes */
const SAVE_EVERY = 15

// Created on the first click, and never preloaded: recordings are large and most visitors only
// read the list
let audio: HTMLAudioElement | undefined
/** The sermon loaded in it */
let loaded: (Track & { key?: string; duration: number }) | undefined
/** Whether the now-playing bar shows: from a sermon's first play until the visitor closes it */
let barOpen = false
/**
 * Where to start the loaded sermon once the browser knows its length: where it was left, or a place
 * chosen on its slider or skip buttons
 */
let resumeAt = 0
/**
 * Whether the visitor chose where the loaded sermon is (on its slider, by a key on it, its skip
 * buttons, Start over or the system's controls) rather than it carrying on from where it was left.
 * A place chosen past the recording's end (the slider's end is the site's length until then, which
 * can be a little more) goes to its end, where one remembered past it, from before the recording was
 * replaced, is forgotten. And one chosen near the start forgets the place remembered before (see
 * savePlace).
 */
let chosen = false
/** Whole seconds into the loaded sermon, as its time left shows it */
let second = 0
/** Seconds into it as its ring was last drawn */
let drawn = 0
/** Seconds into it when its place was last saved */
let saved = 0
/** The remembered places, read from the browser when first needed (never on the server) */
let places: Map<string, Place> | undefined

/**
 * The playback speed. Kept only in this variable, for the visit: nothing is stored, so a new visit
 * (a full page load) starts at 1×, and one sermon after another keeps it, as it's the same player.
 */
let speed: Speed = 1

const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

function remembered(): Map<string, Place> {
  if (!places) {
    try {
      places = readPlaces(localStorage.getItem(STORAGE_KEY))
    } catch {
      // Storage turned off: nothing is remembered
      places = new Map()
    }
  }
  return places
}

/** Its length: the recording's own once the browser knows it, until then the site's */
const lengthOf = (player: HTMLAudioElement) =>
  Number.isFinite(player.duration) && player.duration > 0
    ? player.duration
    : (loaded?.duration ?? 0)

/** Where it's up to, counting a resume that hasn't happened yet */
const positionOf = (player: HTMLAudioElement) => resumeAt || player.currentTime

/** Whether this sermon is the one in the player, and it hasn't failed */
const isLoaded = (src: string) => Boolean(audio && loaded?.src === src && !audio.error)

/**
 * Saves where the loaded sermon is up to, once it's far enough in to be worth resuming. Nearer the
 * start than that, it's left as the visitor left it: taken back there on purpose, it forgets the
 * place it had, so it starts from the beginning next time with no Resume; only played that far (a
 * click by mistake, or one on a finished sermon), it changes nothing. A recording that can't play
 * keeps its place, as it was never heard from where it stopped.
 */
function savePlace() {
  if (!audio || !loaded?.key) return
  const key = loaded.key
  const duration = lengthOf(audio)
  const position = audio.ended ? duration : positionOf(audio)
  saved = position
  if (position < MIN_REMEMBERED && !isFinished({ position, duration })) {
    if (chosen && !audio.error && remembered().has(key)) keep(forgetPlace(remembered(), key))
    return
  }
  if (duration) keep(rememberPlace(remembered(), key, { position, duration }))
}

/** Stores the places, which are kept in memory meanwhile */
function keep(next: Map<string, Place>) {
  places = next
  try {
    localStorage.setItem(STORAGE_KEY, writePlaces(next))
  } catch {
    // Full or turned off: it's remembered until the visitor leaves the site
  }
}

/** Where a sermon is, `position` being where the loaded one is up to as the caller shows it */
function progressOf(src: string, position: number): Progress {
  const key = recordingKey(src)
  const left = key ? rememberedProgress(remembered().get(key)) : NOT_STARTED
  if (audio && loaded?.src === src) {
    const duration = Math.round(lengthOf(audio))
    if (!audio.paused) return { status: 'playing', position, duration }
    if (audio.ended) return { status: 'played', position: duration, duration }
    // Paused before it got anywhere (a click by mistake, or it couldn't play) is as if it weren't
    // loaded; but one started before was taken back to the start, and resumes from there
    if (position >= 1 || (left.status === 'started' && !audio.error)) {
      return { status: 'paused', position, duration }
    }
  }
  return left
}

/**
 * Where a sermon is for its seek slider: the loaded one exactly, even paused at the very start, and
 * any other where it was left
 */
function placeOf(src: string): Progress {
  if (!audio || !isLoaded(src)) return progressOf(src, second)
  const duration = Math.round(lengthOf(audio))
  const status = !audio.paused ? 'playing' : audio.ended ? 'played' : 'paused'
  return { status, position: duration ? Math.min(second, duration) : second, duration }
}

/**
 * Brings the cards up to date: the time left when the second changes, the ring only when it has
 * grown enough to show. `redraw` is for a change of state (play, pause, a seek, the end), which
 * redraws at once.
 */
function sync(redraw = false) {
  if (!audio || !loaded) return
  const position = positionOf(audio)
  let changed = redraw
  if (Math.floor(position) !== second) {
    second = Math.floor(position)
    changed = true
  }
  if ((redraw && position !== drawn) || ringNeedsRedraw(drawn, position, lengthOf(audio))) {
    drawn = position
    changed = true
  }
  if (changed) notify()
}

let region: HTMLElement | undefined

/** A polite live region for what happens without a click: a sermon finishing, or failing to play */
function announcer(): HTMLElement {
  if (!region?.isConnected) {
    region = document.createElement('div')
    region.setAttribute('role', 'status')
    region.className = 'sr-only'
    document.body.append(region)
  }
  return region
}

function announce(message: string) {
  const live = announcer()
  // Emptied first, so the same words said twice are still read
  live.textContent = ''
  window.setTimeout(() => {
    live.textContent = message
  }, 100)
}

// The lock screen and the system's media controls ------------------------------------------------

/** The site's icon, as the lock screen shows it beside the sermon */
const ARTWORK: MediaImage[] = [
  { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
]

/** The browser's media session, where it has one */
const mediaSession = () =>
  typeof navigator !== 'undefined' && 'mediaSession' in navigator
    ? navigator.mediaSession
    : undefined

/** Tells the system what's playing: the title, the preacher as its artist, the church as the album */
function describeLoaded() {
  const session = mediaSession()
  if (!session || !loaded || typeof MediaMetadata !== 'function') return
  session.metadata = new MediaMetadata({
    title: loaded.title,
    artist: loaded.speaker ?? '',
    album: SITE_NAME,
    artwork: ARTWORK,
  })
}

/** Keeps the system's controls in step: playing or not, and where (it counts on from there itself) */
function updateSession(element: HTMLAudioElement) {
  const session = mediaSession()
  if (!session || !loaded) return
  session.playbackState = element.paused ? 'paused' : 'playing'
  const duration = lengthOf(element)
  if (!duration || typeof session.setPositionState !== 'function') return
  try {
    session.setPositionState({
      duration,
      playbackRate: element.playbackRate || 1,
      position: Math.min(positionOf(element), duration),
    })
  } catch {
    // A place the browser won't take: it shows none until the next change
  }
}

/** Lets the system's controls go, once nothing is loaded */
function clearSession() {
  const session = mediaSession()
  if (!session) return
  session.metadata = null
  session.playbackState = 'none'
  try {
    session.setPositionState?.()
  } catch {
    // Nothing to clear
  }
}

/** The media keys and lock screen buttons, which work the loaded sermon as the bar's do */
function handleMediaKeys(element: HTMLAudioElement) {
  const session = mediaSession()
  if (!session) return
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => loaded && start(element)],
    ['pause', () => element.pause()],
    ['seekbackward', ({ seekOffset }) => loaded && skip(loaded, -(seekOffset || SKIP_BACK))],
    ['seekforward', ({ seekOffset }) => loaded && skip(loaded, seekOffset || SKIP_FORWARD)],
    ['seekto', ({ seekTime }) => loaded && seekTime !== undefined && seek(loaded, seekTime)],
    ['stop', () => close()],
  ]
  for (const [action, handler] of handlers) {
    try {
      session.setActionHandler(action, handler)
    } catch {
      // An action this browser doesn't know
    }
  }
}

// The audio element -----------------------------------------------------------------------------

function player(): HTMLAudioElement {
  if (audio) return audio
  const element = new Audio()
  element.preload = 'none'
  // A new source resets playbackRate to defaultPlaybackRate, so both carry the chosen speed
  element.defaultPlaybackRate = speed
  element.playbackRate = speed
  // Any play opens the bar, a media key's included, so what's playing can always be stopped
  element.addEventListener('play', () => {
    barOpen = true
  })
  for (const type of ['play', 'playing', 'durationchange']) {
    element.addEventListener(type, () => sync(true))
  }
  element.addEventListener('loadedmetadata', () => {
    // Resuming, or going to a place chosen before: start there, now the browser can go there
    const length = lengthOf(element)
    if (resumeAt && (chosen || resumeAt < length)) element.currentTime = Math.min(resumeAt, length)
    resumeAt = 0
    sync(true)
  })
  element.addEventListener('timeupdate', () => {
    sync()
    if (element.paused) return
    const place = { position: element.currentTime, duration: lengthOf(element) }
    const finishing = isFinished(place) && !isFinished({ ...place, position: saved })
    if (finishing || Math.abs(place.position - saved) >= SAVE_EVERY) savePlace()
  })
  for (const type of ['pause', 'seeked']) {
    element.addEventListener(type, () => {
      savePlace()
      sync(true)
    })
  }
  element.addEventListener('ended', () => {
    savePlace()
    if (loaded) announce(`${loaded.title} has finished.`)
    sync(true)
  })
  element.addEventListener('error', () => {
    if (loaded) announce(`${loaded.title} couldn’t be played.`)
    resumeAt = 0
    // A failed recording still counts as playing until it's paused
    element.pause()
    sync(true)
  })
  // 'playing' as well as 'play': the system counts on from the position it's given, so it's given
  // it again when the audio really starts, after loading and after any stall
  for (const type of [
    'play',
    'playing',
    'pause',
    'seeked',
    'loadedmetadata',
    'durationchange',
    'ratechange',
  ]) {
    element.addEventListener(type, () => updateSession(element))
  }
  window.addEventListener('pagehide', savePlace)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') savePlace()
  })
  handleMediaKeys(element)
  audio = element
  return element
}

const start = (element: HTMLAudioElement) => element.play().catch(() => sync(true))

/** Loads a sermon and plays it from `from`, or where it was left; the one before stops */
function load(track: Track, from?: number) {
  const element = player()
  // Made now, so it's on the page before it has anything to say
  announcer()
  // Where the one before stopped, before it goes
  savePlace()
  const before = progressOf(track.src, 0)
  loaded = { ...track, key: recordingKey(track.src), duration: track.duration || before.duration }
  resumeAt = from ?? (before.status === 'started' ? before.position : 0)
  chosen = from !== undefined
  second = Math.floor(resumeAt)
  drawn = saved = resumeAt
  element.src = track.src
  describeLoaded()
  start(element)
  notify()
}

/**
 * The play button: plays a sermon, pauses it, or carries on with it. A sermon started before
 * resumes where it was left; one finished starts again.
 */
export function toggle(track: Track) {
  const element = player()
  if (!isLoaded(track.src)) load(track)
  else if (element.paused) start(element)
  else element.pause()
}

/**
 * The seek slider, and the skip buttons: takes the loaded sermon to `seconds`, playing or not as it
 * was. Any other sermon starts playing from there, as choosing a place is choosing to listen.
 */
export function seek(track: Track, seconds: number) {
  const element = player()
  if (!isLoaded(track.src)) {
    load(track, Math.max(0, seconds))
    return
  }
  const length = lengthOf(element)
  const to = Math.max(0, length ? Math.min(seconds, length) : seconds)
  chosen = true
  // Still loading: it goes there once the browser knows the length (loadedmetadata, above)
  if (Number.isNaN(element.duration)) resumeAt = to
  else element.currentTime = to
  sync(true)
  updateSession(element)
}

/**
 * Back or forward from where the sermon is, as its slider shows it: the loaded one's place, or
 * where any other was left (the end of a finished one, as when it has just finished playing)
 */
export function skip(track: Track, by: number) {
  let from = 0
  if (audio && isLoaded(track.src)) {
    from = positionOf(audio)
  } else {
    const left = progressOf(track.src, 0)
    if (left.status === 'started') from = left.position
    else if (left.status === 'played') from = left.duration
  }
  seek(track, from + by)
}

/** Start over: the sermon from 0:00, playing */
export function startOver(track: Track) {
  const element = player()
  if (!isLoaded(track.src)) {
    load(track, 0)
    return
  }
  seek(track, 0)
  if (element.paused) start(element)
}

/**
 * Plays at `next` times the speed from here on, this visit: the sermon playing, and any started
 * after it. The system's controls hear of it by the audio's ratechange.
 */
export function setSpeed(next: Speed) {
  speed = next
  if (audio) {
    audio.defaultPlaybackRate = next
    audio.playbackRate = next
    updateSession(audio)
  }
  notify()
}

/** The playback speed; 1 on the server and the first render, as a new visit starts */
export const useSpeed = (): Speed =>
  useSyncExternalStore(
    subscribe,
    () => speed,
    () => 1,
  )

/**
 * The bar's Close, and the system's Stop: stops the sermon and hides the bar. Its place is saved
 * first, so its play button and Resume carry on from there (or, taken back to the start, it starts
 * there); unloading it lets the system's media controls go too.
 */
export function close() {
  if (!audio) return
  const element = audio
  savePlace()
  loaded = undefined
  barOpen = false
  resumeAt = 0
  element.pause()
  element.removeAttribute('src')
  element.load()
  clearSession()
  // The keyboard was in the bar, which goes: it moves to the page's content, which stays put
  if (document.activeElement?.closest('[data-now-playing]')) {
    document.getElementById('main-content')?.focus({ preventScroll: true })
  }
  notify()
}

function onStorage(event: StorageEvent) {
  // Another tab saved a place
  if (event.key !== STORAGE_KEY && event.key !== null) return
  places = undefined
  notify()
}

function subscribe(listener: () => void) {
  if (!listeners.size) window.addEventListener('storage', onStorage)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) window.removeEventListener('storage', onStorage)
  }
}

// What each sermon last showed, so a card only renders again when what it shows changes
const shown = {
  second: new Map<string, Progress>(),
  ring: new Map<string, Progress>(),
  place: new Map<string, Progress>(),
}

function snapshot(src: string | undefined, cadence: keyof typeof shown): Progress {
  if (!src) return NOT_STARTED
  const next =
    cadence === 'place'
      ? placeOf(src)
      : progressOf(src, cadence === 'ring' ? Math.floor(drawn) : second)
  const last = shown[cadence].get(src)
  if (
    last?.status === next.status &&
    last.position === next.position &&
    last.duration === next.duration
  ) {
    return last
  }
  shown[cadence].set(src, next)
  return next
}

/**
 * Where a sermon is up to. With `second` it follows a playing sermon every second, for the time
 * left; with `ring`, only when the ring needs drawing again; with `place`, every second too, for
 * the seek slider, which shows the loaded sermon exactly where it is (even paused at 0:00, where
 * the cards show one not started before as if it weren't loaded). The server, and the first render
 * in the browser, always say it hasn't started, so every visitor gets the same HTML: what the
 * browser remembers shows once the page is interactive.
 */
export const useProgress = (src: string | undefined, cadence: keyof typeof shown) =>
  useSyncExternalStore(
    subscribe,
    () => snapshot(src, cadence),
    () => NOT_STARTED,
  )

/**
 * The sermon the now-playing bar shows, from its first play until the visitor closes the bar.
 * Never on the server or the first render: a full page load starts with nothing playing.
 */
export const useNowPlaying = (): Track | undefined =>
  useSyncExternalStore(
    subscribe,
    () => (barOpen ? loaded : undefined),
    () => undefined,
  )
