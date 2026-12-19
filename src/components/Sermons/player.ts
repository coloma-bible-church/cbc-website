// The one audio element that plays sermons from their cards, and what it's up to. Starting a
// sermon stops the one before it. Its place in each sermon is remembered in the browser
// (localStorage, see ./progress.ts), so a visitor who comes back can resume where they left off.
//
// The cards follow it through useProgress. It does nothing while paused: the audio element's own
// events drive everything, with no timers. While playing, the time left changes once a second and
// the ring only when it has grown about half a pixel.
import { useSyncExternalStore } from 'react'

import {
  MIN_REMEMBERED,
  NOT_STARTED,
  STORAGE_KEY,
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

/** How often a playing sermon's place is saved, in seconds; also on pause, and as the page closes */
const SAVE_EVERY = 15

// Created on the first click, and never preloaded: recordings are large and most visitors only
// read the list
let audio: HTMLAudioElement | undefined
/** The sermon loaded in it */
let loaded: { src: string; key?: string; title: string; duration: number } | undefined
/** Where to start the loaded sermon once the browser knows its length, when resuming it */
let resumeAt = 0
/** Whole seconds into the loaded sermon, as its time left shows it */
let second = 0
/** Seconds into it as its ring was last drawn */
let drawn = 0
/** Seconds into it when its place was last saved */
let saved = 0
/** The remembered places, read from the browser when first needed (never on the server) */
let places: Map<string, Place> | undefined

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

/** Saves where the loaded sermon is up to, once it's far enough in to be worth resuming */
function savePlace() {
  if (!audio || !loaded?.key) return
  const duration = lengthOf(audio)
  const position = audio.ended ? duration : positionOf(audio)
  saved = position
  if (!duration || (position < MIN_REMEMBERED && !isFinished({ position, duration }))) return
  places = rememberPlace(remembered(), loaded.key, { position, duration })
  try {
    localStorage.setItem(STORAGE_KEY, writePlaces(places))
  } catch {
    // Full or turned off: it's remembered until the visitor leaves the site
  }
}

/** Where a sermon is, `position` being where the loaded one is up to as the caller shows it */
function progressOf(src: string, position: number): Progress {
  if (audio && loaded?.src === src) {
    const duration = Math.round(lengthOf(audio))
    if (!audio.paused) return { status: 'playing', position, duration }
    if (audio.ended) return { status: 'played', position: duration, duration }
    // Paused before it got anywhere (or it couldn't play): as if it weren't loaded
    if (position >= 1) return { status: 'paused', position, duration }
  }
  const key = recordingKey(src)
  return key ? rememberedProgress(remembered().get(key)) : NOT_STARTED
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

function player(): HTMLAudioElement {
  if (audio) return audio
  const element = new Audio()
  element.preload = 'none'
  for (const type of ['play', 'playing', 'durationchange']) {
    element.addEventListener(type, () => sync(true))
  }
  element.addEventListener('loadedmetadata', () => {
    // Resuming: start where they left off, now the browser can go there
    if (resumeAt && resumeAt < lengthOf(element)) element.currentTime = resumeAt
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
  window.addEventListener('pagehide', savePlace)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') savePlace()
  })
  audio = element
  return element
}

const start = (element: HTMLAudioElement) => element.play().catch(() => sync(true))

/**
 * The play button: plays a sermon, pauses it, or carries on with it. A sermon started before
 * resumes where it was left; one finished starts again.
 */
export function toggle(src: string, title: string, duration?: number | null) {
  const element = player()
  // Made now, so it's on the page before it has anything to say
  announcer()
  if (loaded?.src === src && !element.error) {
    if (element.paused) start(element)
    else element.pause()
    return
  }
  // Where the one before stopped, before it goes
  savePlace()
  const from = progressOf(src, 0)
  loaded = { src, key: recordingKey(src), title, duration: duration || from.duration }
  resumeAt = from.status === 'started' ? from.position : 0
  second = Math.floor(resumeAt)
  drawn = saved = resumeAt
  element.src = src
  start(element)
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
const shown = { second: new Map<string, Progress>(), ring: new Map<string, Progress>() }

function snapshot(src: string | undefined, cadence: keyof typeof shown): Progress {
  if (!src) return NOT_STARTED
  const next = progressOf(src, cadence === 'ring' ? Math.floor(drawn) : second)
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
 * left; with `ring`, only when the ring needs drawing again. The server, and the first render in
 * the browser, always say it hasn't started, so every visitor gets the same HTML: what the browser
 * remembers shows once the page is interactive.
 */
export const useProgress = (src: string | undefined, cadence: keyof typeof shown) =>
  useSyncExternalStore(
    subscribe,
    () => snapshot(src, cadence),
    () => NOT_STARTED,
  )
