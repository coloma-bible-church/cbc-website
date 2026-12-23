// The steps that make a recording's cleaned-up copy, from one file to another: FFmpeg listens to it,
// cleans it, makes the copy, then listens to that (./recipe). The same ones on the server (./make)
// and in an editor's browser, which each bring their own FFmpeg (Tools). Safe for the browser.
import type { IFormat } from 'music-metadata'

import { clock } from '@/components/Sermons/progress'

import type { Trim } from './inUse'
import {
  checkArgs,
  cleanArgs,
  gainFor,
  isSilent,
  listenArgs,
  makeArgs,
  mp3Settings,
  type Mp3Settings,
  noiseFloor,
  parseLoudness,
  parseMeasured,
  parseProgressLine,
  parseWindowLine,
  type Steps,
  stepsFor,
  waveformOf,
  WINDOW_SECONDS,
} from './recipe'

/** What the steps need of whatever runs them */
export type Tools = {
  /** What music-metadata says of a file, its length worked out, and its size in bytes */
  describe: (path: string) => Promise<{ format: IFormat; size: number }>
  /**
   * Runs FFmpeg with `args`, giving `onLine` each line of its stdout, and returns the end of its
   * stderr. Rejects with an FfmpegError when it fails, and with the signal's reason when `signal`
   * aborts, which stops it.
   */
  run: (
    args: string[],
    options?: { signal?: AbortSignal; onLine?: (line: string) => void },
  ) => Promise<string>
}

/** FFmpeg stopped by itself, having said why on stderr */
export class FfmpegError extends Error {
  constructor(
    /** Its exit code; none if something else ended it (out of memory, say) */
    readonly code: number | null,
    stderr: string,
  ) {
    super(`FFmpeg stopped (${code ?? 'ended by the system'}): ${stderr.trim().slice(-1000)}`)
    this.name = 'FfmpegError'
  }
}

/** A failure whose message is the reason in plain words, which the admin shows as it is */
export class PlainError extends Error {}

const UNREADABLE = 'The file couldn’t be read as a recording.'

/** What the first step finds out */
export type Heard = {
  /** How long the kept part is, in seconds, as far as it could be read */
  seconds: number
  /** LUFS */
  loudness: number
  /** How loud the pauses are, in dB; nothing if it's all digital silence */
  noiseFloor: number | undefined
  /** How loud the whole recording is along its length, whatever the trim (waveformOf) */
  waveform: number[]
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
}

// How much of the time each step takes, in percent, on a 45-minute sermon
const LISTENING = 7
const CLEANING = 47
const MAKING = 37
const CHECKING = 9

// nice's own exit codes for a program it can't start, which say nothing about the recording
const NOT_STARTED = [126, 127]

/**
 * Step 1: listens to the recording at `from`, and says what its copy needs. Fails if it can't be
 * read, or not all of it: less than its length says, by 10 seconds or 2%, whichever is more.
 */
export async function listen(
  { describe, run }: Tools,
  from: string,
  trim: Trim,
  {
    signal,
    onProgress,
  }: {
    signal?: AbortSignal
    /** Given how much of it has been listened to, from 0 to 1, as it goes */
    onProgress?: (part: number) => void
  } = {},
): Promise<Heard> {
  const { format } = await describe(from).catch((cause) => {
    throw new PlainError(UNREADABLE, { cause })
  })
  // music-metadata gives 0 for a rate past what it can read, such as a 96 kHz M4A, which FFmpeg
  // reads well. A file that's no recording at all is still refused, by FFmpeg.
  const sampleRate = format.sampleRate || 48000

  // Every window of the whole recording: when it starts, and its peak
  const windows: { at: number; peak: number }[] = []
  let now = 0
  const stderr = await run(listenArgs(from, trim, sampleRate), {
    signal,
    onLine: (line) => {
      const { at, peak } = parseWindowLine(line)
      if (at !== undefined) {
        now = at
        if (format.duration) onProgress?.(now / format.duration)
      }
      if (peak !== undefined) windows.push({ at: now, peak })
    },
  }).catch((cause) => {
    if (cause instanceof FfmpegError && cause.code && !NOT_STARTED.includes(cause.code)) {
      throw new PlainError(UNREADABLE, { cause })
    }
    throw cause
  })

  const { start = 0, end = Infinity } = trim
  const kept = windows.filter(({ at }) => at >= start && at < end)
  const seconds = kept.length && kept[kept.length - 1].at - kept[0].at + WINDOW_SECONDS
  if (format.duration) {
    const expected = (trim.end ?? format.duration) - start
    if (seconds < expected - Math.max(10, expected * 0.02)) {
      throw new PlainError(`Only ${clock(seconds)} of its ${clock(expected)} could be read.`)
    }
  }
  const floor = noiseFloor(kept.map(({ peak }) => peak))
  return {
    seconds,
    loudness: parseLoudness(stderr),
    noiseFloor: floor,
    waveform: waveformOf(windows.map(({ peak }) => peak)),
    steps: stepsFor({ noiseFloor: floor }),
    settings: mp3Settings({ ...format, sampleRate }),
  }
}

/**
 * Makes the cleaned-up copy of the recording at `from`, as `to`, and says what was done. The cleaned
 * sound is kept beside `to` on the way, so `to` belongs in a temporary folder. Fails with
 * a PlainError where an editor can be told why, and with the signal's reason when it aborts.
 */
export async function makeCopy(
  tools: Tools,
  from: string,
  to: string,
  trim: Trim,
  {
    signal,
    onWaveform,
    onProgress,
  }: {
    signal?: AbortSignal
    /** Given the recording's picture once it's been listened to, long before the copy is made */
    onWaveform?: (waveform: number[]) => void
    /** Given how much is done, from 0 to 100, as it goes */
    onProgress?: (percent: number) => void
  } = {},
): Promise<MadeCopy> {
  const { describe, run } = tools
  // For a step that starts with `before` percent done and takes `share`: says how much is done once
  // `part` of it is
  const during = (before: number, share: number) => (part: number) =>
    onProgress?.(Math.round(before + share * Math.min(part, 1)))
  const heard = await listen(tools, from, trim, { signal, onProgress: during(0, LISTENING) })
  const { seconds, loudness, steps, settings } = heard
  onWaveform?.(heard.waveform)
  const follow = (say: (part: number) => void) => (line: string) => {
    const done = parseProgressLine(line)
    if (done !== undefined) say(done / seconds)
  }

  const cleaned = `${to}.flac`
  const measured = parseMeasured(
    await run(cleanArgs(from, cleaned, trim, steps, settings), {
      signal,
      onLine: follow(during(LISTENING, CLEANING)),
    }),
  )
  if (isSilent(measured)) throw new PlainError('There’s no sound in it.')

  await run(makeArgs(cleaned, to, settings, gainFor(measured, settings)), {
    signal,
    onLine: follow(during(LISTENING + CLEANING, MAKING)),
  })
  // Of the finished file, so it's what listeners get
  const loudnessAfter = parseLoudness(
    await run(checkArgs(to), {
      signal,
      onLine: follow(during(LISTENING + CLEANING + MAKING, CHECKING)),
    }),
  )
  const { format, size } = await describe(to)
  const { duration = 0 } = format
  if (Math.abs(duration - seconds) > 2) {
    throw new Error(`The copy is ${duration} seconds long, but ${seconds} were read`)
  }
  return {
    filesize: size,
    duration: Math.round(duration),
    loudnessBefore: loudness,
    loudnessAfter,
    noiseReduced: steps.reduceNoise,
  }
}
