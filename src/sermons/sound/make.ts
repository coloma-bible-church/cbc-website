// Makes a recording's cleaned-up copy, from one file on this computer to another: FFmpeg listens
// to it, measures it, then makes the copy (./recipe). ./cleanUp does the rest.
import { stat } from 'fs/promises'
import { parseFile } from 'music-metadata'

import { clock } from '@/components/Sermons/progress'

import { FfmpegError, runFfmpeg } from './ffmpeg'
import type { Trim } from './inUse'
import {
  isSilent,
  listenArgs,
  makeArgs,
  measureArgs,
  mp3Settings,
  type Mp3Settings,
  noiseFloor,
  parseLoudness,
  parseLoudnorm,
  parseWindowLine,
  type Steps,
  stepsFor,
  WINDOW_SECONDS,
} from './recipe'

/** A failure whose message is the reason in plain words, which the admin shows as it is */
export class PlainError extends Error {}

const UNREADABLE = 'The file couldn’t be read as a recording.'

/** What the first step finds out */
export type Heard = {
  /** How long the kept part is, in seconds, as far as it could be read */
  seconds: number
  /** LUFS */
  loudness: number
  /** How widely the loudness ranges, in LU */
  range: number
  /** How loud the pauses are, in dB; nothing if it's all digital silence */
  noiseFloor: number | undefined
  /** What the copy needs */
  steps: Steps
  settings: Mp3Settings
}

/** What's known of a copy once it's made: `cleaned`, but for its name and what it was made from */
export type MadeCopy = {
  filesize: number
  duration: number
  loudnessBefore: number
  loudnessAfter: number
  noiseReduced: boolean
  leveled: boolean
}

// nice's own exit codes for a program it can't start, which say nothing about the recording
const NOT_STARTED = [126, 127]

/**
 * Step 1: listens to the recording at `from`, and says what its copy needs. Fails if it can't be
 * read, or not all of it: less than its length says, by 10 seconds or 2%, whichever is more.
 */
export async function listenTo(from: string, trim: Trim, signal?: AbortSignal): Promise<Heard> {
  const { format } = await parseFile(from, { duration: true, skipCovers: true }).catch((cause) => {
    throw new PlainError(UNREADABLE, { cause })
  })
  if (!format.sampleRate) throw new PlainError(UNREADABLE)

  const peaks: number[] = []
  // When the first window starts, and the last
  let first: number | undefined
  let last = 0
  const stderr = await runFfmpeg(listenArgs(from, trim, format.sampleRate), {
    signal,
    onLine: (line) => {
      const { at, peak } = parseWindowLine(line)
      if (at !== undefined) {
        first ??= at
        last = at
      }
      if (peak !== undefined) peaks.push(peak)
    },
  }).catch((cause) => {
    if (cause instanceof FfmpegError && cause.code && !NOT_STARTED.includes(cause.code)) {
      throw new PlainError(UNREADABLE, { cause })
    }
    throw cause
  })

  const seconds = first === undefined ? 0 : last - first + WINDOW_SECONDS
  if (format.duration) {
    const expected = (trim.end ?? format.duration) - (trim.start ?? 0)
    if (seconds < expected - Math.max(10, expected * 0.02)) {
      throw new PlainError(`Only ${clock(seconds)} of its ${clock(expected)} could be read.`)
    }
  }
  const floor = noiseFloor(peaks)
  const { loudness, range } = parseLoudness(stderr)
  return {
    seconds,
    loudness,
    range,
    noiseFloor: floor,
    steps: stepsFor({ noiseFloor: floor, range }),
    settings: mp3Settings(format),
  }
}

/**
 * Makes the cleaned-up copy of the recording at `from`, as `to`, and says what was done. Fails with
 * a PlainError where an editor can be told why, and with the signal's reason when it aborts.
 */
export async function makeCleanedCopy(
  from: string,
  to: string,
  trim: Trim,
  signal?: AbortSignal,
): Promise<MadeCopy> {
  const { seconds, loudness, steps, settings } = await listenTo(from, trim, signal)

  const measured = parseLoudnorm(
    await runFfmpeg(measureArgs(from, trim, steps, settings), { signal }),
  )
  if (isSilent(measured)) throw new PlainError('There’s no sound in it.')

  const made = parseLoudnorm(
    await runFfmpeg(makeArgs(from, to, trim, steps, settings, measured), { signal }),
  )
  const { duration = 0 } = (await parseFile(to, { duration: true })).format
  if (Math.abs(duration - seconds) > 2) {
    throw new Error(`The copy is ${duration} seconds long, but ${seconds} were read`)
  }
  return {
    filesize: (await stat(to)).size,
    duration: Math.round(duration),
    loudnessBefore: loudness,
    loudnessAfter: Number(made.output_i),
    noiseReduced: steps.reduceNoise,
    leveled: steps.level,
  }
}
