// Which file the site plays for a recording: the original someone uploaded, or the cleaned-up copy
// the site made from it (./cleanUp). Pure, and safe for the browser.
import type { SermonAudio } from '@/payload-types'

import { audioExtension } from '../urls'
import { RECIPE } from './recipe'

/** The file in use: what the lists, the player, the podcast and /sermons/audio/… all go by */
export type FileInUse = {
  url: string | null | undefined
  /** Bytes */
  filesize: number | null | undefined
  /** Seconds */
  duration: number | null | undefined
  mimeType: string | null | undefined
  extension: '.mp3' | '.m4a'
  /** Whether it's the cleaned-up copy */
  cleaned: boolean
}

/** The cleaned-up copy once there is one, unless an editor chose the original */
export function fileInUse(
  audio: Pick<SermonAudio, 'url' | 'filename' | 'filesize' | 'duration' | 'mimeType'> &
    Partial<Pick<SermonAudio, 'sound' | 'cleaned'>>,
): FileInUse {
  const { cleaned, sound } = audio
  if (cleaned?.file && !sound?.useOriginal) {
    const { url, filesize, duration } = cleaned
    return {
      url,
      filesize,
      duration,
      mimeType: 'audio/mpeg',
      extension: '.mp3',
      cleaned: true,
    }
  }
  const { url, filename, filesize, duration, mimeType } = audio
  return {
    url,
    filesize,
    duration,
    mimeType,
    extension: audioExtension(filename),
    cleaned: false,
  }
}

/** Where a copy starts and ends in the original, in seconds; either left out is the original's own */
export type Trim = { start?: number; end?: number }

/** The least a trim may leave, in seconds */
export const LEAST_KEPT = 10

/**
 * The trim really used. One that can't work (a start or end past the recording's length, or less
 * than LEAST_KEPT left) is ignored, so a mistake never fails the work: the admin warns instead.
 */
export function trimOf(sound: SermonAudio['sound'], duration: number | null | undefined): Trim {
  const length = duration || Infinity
  const inside = (seconds: number | null | undefined) =>
    seconds && seconds > 0 && seconds < length ? Math.round(seconds * 1000) / 1000 : undefined
  const start = inside(sound?.startAt)
  const end = inside(sound?.endAt)
  if ((end ?? length) - (start ?? 0) < LEAST_KEPT) return {}
  return { ...(start && { start }), ...(end && { end }) }
}

/** Where the original is in storage, as the storage plugin puts it */
export const originalKey = ({
  prefix,
  _objectKey,
  filename,
}: Pick<SermonAudio, 'prefix' | '_objectKey' | 'filename'>): string =>
  [prefix, _objectKey, filename].filter(Boolean).join('/')

/**
 * What a copy of this recording is made from: the recipe, the original file and the trim. The copy
 * it has is up to date when `cleaned.madeFrom` is the same.
 */
export function soundKey(
  audio: Pick<SermonAudio, 'prefix' | '_objectKey' | 'filename' | 'filesize' | 'duration'> &
    Partial<Pick<SermonAudio, 'sound'>>,
): string {
  const { start, end } = trimOf(audio.sound, audio.duration)
  return [RECIPE, originalKey(audio), audio.filesize ?? '', `${start ?? ''}-${end ?? ''}`].join('|')
}
