// What the admin and the batch say about a recording's cleaned-up copy, and how the admin reads and
// writes times. Pure, and safe for the browser: the panel (./SoundPanel) and the batch
// (scripts/clean-up-recordings.ts) share the words.
import { clock } from '@/components/Sermons/progress'
import type { SermonAudio } from '@/payload-types'
import { localTime } from '@/utilities/churchTime'
import { formatTimeOfDay } from '@/utilities/clock'
import { countOf } from '@/utilities/format'

import { LEAST_KEPT, type Trim, trimOf } from './inUse'

/** Where a recording's copy is up to, worked out from its fields, so no stored state can stick */
export type SoundState = 'running' | 'failed' | 'waiting' | 'done' | 'not cleaned'

type Recording = Partial<Pick<SermonAudio, 'sound' | 'cleaned' | 'cleaning'>>

export function soundState({ cleaned, cleaning }: Recording, now = Date.now()): SoundState {
  if (cleaning?.runningUntil && Date.parse(cleaning.runningUntil) > now) return 'running'
  if (cleaning?.due) return cleaning.error ? 'failed' : 'waiting'
  return cleaned?.file ? 'done' : 'not cleaned'
}

export const NOT_SAVED =
  'After you save, the website makes a cleaned-up copy by itself: as loud as other podcasts, ' +
  'with less background noise. The original is always kept.'

/** Of a file that's been chosen but not saved, while this browser cleans it up (./browser/work) */
export const STARTED_HERE =
  'This device has started on the cleaned-up copy: as loud as other podcasts, with less ' +
  'background noise. The original is always kept. Save whenever you’re ready. You don’t need to ' +
  'wait for this.'
/** Then, once it's done */
export const READY_HERE =
  'The cleaned-up copy is ready. Save, and the website will use it. The original is always kept.'

const TICKED = 'The website plays the original, as ticked below.'

/** The start and end a copy was made with: the last part of its `madeFrom` (soundKey) */
export function copyTrim(madeFrom: string | null | undefined): Trim {
  const [start, end] = (madeFrom?.split('|').pop() ?? '').split('-').map(Number)
  return { ...(start && { start }), ...(end && { end }) }
}

/**
 * A copy quieter than this, in LUFS, was held back by its loudest moments (./recipe): 2 under what
 * one channel is made
 */
const STILL_QUIET = -21

/** What was done to make a copy, in plain words */
export function doneLine({
  loudnessBefore: before,
  loudnessAfter: after,
  noiseReduced,
  madeFrom,
}: NonNullable<SermonAudio['cleaned']>): string {
  const parts: string[] = []
  if (before != null && after != null) {
    parts.push(
      after < STILL_QUIET
        ? 'Still quieter than other podcasts, because it has some very loud moments.'
        : Math.abs(after - before) <= 0.5
          ? 'Already as loud as other podcasts.'
          : `Made ${after > before ? 'louder' : 'quieter'}, to match other podcasts.`,
    )
  }
  parts.push('Quiet parts brought up.')
  if (noiseReduced) parts.push('Background noise reduced.')
  const { start, end } = copyTrim(madeFrom)
  if (start && end) parts.push(`Starts at ${clock(start)} and ends at ${clock(end)}.`)
  else if (start) parts.push(`Starts at ${clock(start)}.`)
  else if (end) parts.push(`Ends at ${clock(end)}.`)
  return parts.join(' ')
}

/** The numbers behind the Done line, which goes under it */
export function loudnessLine({
  loudnessBefore: before,
  loudnessAfter: after,
}: NonNullable<SermonAudio['cleaned']>): string | undefined {
  if (before == null || after == null) return undefined
  return `Loudness: ${before.toFixed(1)} before, ${Math.round(after)} now (LUFS).`
}

const TAKES = 'takes a few minutes'

/**
 * The line saying what was done to a saved recording, or what's happening to it: `onThisDevice` when
 * it's this browser that's cleaning it up
 */
export function statusLine(
  recording: Recording,
  { anotherRunning = false, onThisDevice = false, now = Date.now() } = {},
): string {
  const { sound, cleaned, cleaning } = recording
  const ticked = Boolean(sound?.useOriginal)
  const copy = cleaned?.file ? 'last copy' : undefined
  const plays = (otherwise: string) => (ticked ? TICKED : otherwise)
  // When the next try is, if it's still ahead: the timer gets to it soon after
  const next = cleaning?.nextTryAt
  const later =
    next && Date.parse(next) > now ? `soon after ${formatTimeOfDay(localTime(next))}` : undefined

  switch (onThisDevice ? 'running' : soundState(recording, now)) {
    case 'waiting': {
      const first = copy
        ? 'Waiting to be made again with the new start and end.'
        : 'Waiting to be cleaned up.'
      // A try that was cut short waits its turn. Otherwise the editor's browser or the server
      // starts within seconds of a save.
      const wait =
        later && cleaning?.tries
          ? `${first} It starts again ${later}.`
          : anotherRunning
            ? 'Waiting for another recording to finish. They’re done one at a time, newest first.'
            : `${first} It usually starts right away and ${TAKES}.`
      if (copy) return `${wait} ${plays('The website plays the last copy until then.')}`
      return `${wait} You don’t need to wait to publish${ticked ? `. ${TICKED}` : ': the website plays the original until then.'}`
    }
    case 'running':
      return `${
        onThisDevice
          ? `Being cleaned up on this device. It usually ${TAKES}. You can close this page: the website will finish it.`
          : `Being cleaned up now. It usually ${TAKES}.`
      } ${plays(`The website plays the ${copy ?? 'original'} until it’s done.`)}`
    case 'failed': {
      const again = later ?? 'within 5 minutes'
      const rest = ticked
        ? `${TICKED} It tries again by itself ${again}.`
        : `The website plays the ${copy ?? 'original'}, and tries again by itself ${again}.`
      return `Couldn’t be cleaned up. ${cleaning?.error} ${rest}`
    }
    case 'done':
      return ticked ? `${doneLine(cleaned!)} ${TICKED}` : doneLine(cleaned!)
    default:
      return `Not cleaned up yet. ${plays('The website plays the original.')}`
  }
}

/** How far some work was when it was first seen, and when that was */
export type Seen = { at: number; progress: number }

/** How long the rest takes at the pace so far, in seconds; nothing while too little is done to say */
export function secondsLeft(first: Seen, progress: number): number | undefined {
  const done = progress - first.progress
  return done < 3 ? undefined : ((100 - progress) * (Date.now() - first.at)) / done / 1000
}

/** "About 4 minutes left", rounded up to a minute */
export const timeLeftLine = (seconds: number) =>
  `About ${countOf(Math.max(1, Math.ceil(seconds / 60)), 'minute')} left`

/** The seconds in a time written 1:05 or 1:02:05, or nothing if it isn't one */
export function parseClock(text: string): number | undefined {
  const [, hours, minutes, seconds] =
    /^(?:(\d+):(?=[0-5]\d:))?(\d+):([0-5]\d)$/.exec(text.trim()) ?? []
  if (minutes === undefined) return undefined
  return Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds)
}

/** A time as screen readers say it: "1 hour 2 minutes 5 seconds" */
export function spokenTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor(whole / 60) % 60
  const rest = whole % 60
  return [
    hours && countOf(hours, 'hour'),
    minutes && countOf(minutes, 'minute'),
    (rest || !whole) && countOf(rest, 'second'),
  ]
    .filter(Boolean)
    .join(' ')
}

export const NOT_A_TIME =
  'Write the time like 1:05, or 1:02:05 past an hour. The last time that worked is kept.'

export const TICKED_WARNING =
  'Use the original is ticked, so the website plays the whole recording.'

/** A warning about how much a trim keeps of a recording `length` seconds long, if any */
export function keptWarning(sound: SermonAudio['sound'], length: number): string | undefined {
  const { startAt: start, endAt: end } = sound ?? {}
  if (!length || (start == null && end == null)) return undefined
  const kept = Math.min(end ?? length, length) - (start ?? 0)
  if (kept < LEAST_KEPT) {
    return 'The end has to come after the start, so nothing is cut off. Change one of them.'
  }
  if (kept < length / 2) {
    return `This keeps only ${clock(kept)} of ${clock(length)}. Is that right?`
  }
  return undefined
}

export const sameTrim = (a: Trim, b: Trim) => a.start === b.start && a.end === b.end

/** A warning that the trim chosen needs a save before there's a copy with it, if it does */
export function unsavedWarning(
  sound: SermonAudio['sound'],
  { sound: saved, cleaned }: Recording,
  length: number,
): string | undefined {
  if (sound?.useOriginal) return undefined
  const chosen = trimOf(sound, length)
  if (sameTrim(chosen, trimOf(saved, length))) return undefined
  // Going back to the times the copy was made with needs nothing made
  if (cleaned?.file && sameTrim(chosen, copyTrim(cleaned.madeFrom))) return undefined
  const [again, plays] = cleaned?.file ? ['again ', 'last copy'] : ['', 'original']
  return `Save to make the copy ${again}with these times. The website plays the ${plays} until it’s ready.`
}
