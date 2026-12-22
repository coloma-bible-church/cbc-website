// How a recording is cleaned up: the numbers, FFmpeg's arguments and reading what it says. Pure,
// so the tests can check the arguments word for word without FFmpeg. ./make runs them.
import type { Trim } from './inUse'

/**
 * Raised whenever a change here would make a different copy. Every copy says which it was made
 * with (soundKey), so the batch (scripts/clean-up-recordings.ts) then makes them all again.
 */
export const RECIPE = 1

/** Noise is reduced only where the pauses are louder than this, in dB */
export const NOISY_ABOVE = -60

/** What the pauses sound like: how loud the quietest twentieth of the windows are */
const PAUSES = 0.05
/** A window at or below this, in dB, is digital silence, which says nothing about the room */
const DIGITAL_SILENCE = -100

const RUMBLE_CUT = 'highpass=f=70'
const NOISE_REDUCTION = 'afftdn=nr=12:nf=-50'
// Every word has to be heard wherever people listen, so every recording gets both of these: quiet
// stretches brought up, then the quiet words within them
const LEVELING = 'dynaudnorm=f=500:g=31:p=0.9:m=8'
const COMPRESSION = 'acompressor=threshold=-28dB:ratio=3:attack=15:release=250:knee=6'

/** Which of the optional steps a recording needs */
export type Steps = { reduceNoise: boolean }

/** The steps for a recording with this noise floor (none if it's all silence) */
export const stepsFor = ({ noiseFloor }: { noiseFloor: number | undefined }): Steps => ({
  reduceNoise: noiseFloor !== undefined && noiseFloor > NOISY_ABOVE,
})

/** The MP3 to make: how many channels, samples a second and thousand bits a second */
export type Mp3Settings = { channels: 1 | 2; rate: number; kbps: number }

const MP3_RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]
const MP3_KBPS = [96, 112, 128, 160, 192, 224, 256, 320]

/**
 * The settings for a copy of a recording as music-metadata describes it: its own channels (at most
 * two) and sample rate, where an MP3 can have it, and at least its own bitrate
 */
export function mp3Settings({
  numberOfChannels = 1,
  sampleRate = 44100,
  bitrate = 0,
}: {
  numberOfChannels?: number
  sampleRate?: number
  /** Bits a second, on average */
  bitrate?: number
}): Mp3Settings {
  const channels = numberOfChannels > 1 ? 2 : 1
  const rate = sampleRate > 48000 ? 48000 : MP3_RATES.includes(sampleRate) ? sampleRate : 44100
  const wanted = Math.max(Math.round(bitrate / 1000), channels === 2 ? 128 : 96)
  // The most an MP3 of a low sample rate can have
  const most = rate < 32000 ? 160 : 320
  return { channels, rate, kbps: Math.min(MP3_KBPS.find((kbps) => kbps >= wanted) ?? 320, most) }
}

// Every command starts like this. The whitelist lets FFmpeg open only MP3 and M4A files: a file
// that's really a playlist could otherwise have it open other files or addresses.
const inputArgs = (from: string) => [
  '-hide_banner',
  '-nostdin',
  '-nostats',
  '-threads',
  '1',
  '-filter_threads',
  '1',
  '-format_whitelist',
  'mp3,mov',
  '-i',
  from,
]

/** The filter that cuts the ends off, exact to the sample, ahead of the others; none for no trim */
function trimFilter({ start, end }: Trim): string {
  const ends = [
    ...(start === undefined ? [] : [`start=${start}`]),
    ...(end === undefined ? [] : [`end=${end}`]),
  ]
  return ends.length ? `atrim=${ends.join(':')},asetpts=PTS-STARTPTS,` : ''
}

const chain = ({ reduceNoise }: Steps) =>
  [RUMBLE_CUT, ...(reduceNoise ? [NOISE_REDUCTION] : []), LEVELING, COMPRESSION].join(',')

/** As loud as podcasts are: -16 LUFS, or -19 for one channel, which players play through two */
const loudnorm = (channels: number) => `loudnorm=I=${channels === 1 ? -19 : -16}:TP=-1.5:LRA=7`

// Steps 2 and 3 say on stdout how far they are (parseProgressLine)
const SAY_PROGRESS = ['-progress', 'pipe:1']

/** How long each window is whose peak the first step prints */
export const WINDOW_SECONDS = 0.1

/**
 * Step 1: listens to the recording as it is. Prints each window's peak on stdout, for the whole of
 * it, which the admin's picture shows (waveformOf); and on stderr, at the end, how loud the part
 * the trim keeps is (parseLoudness).
 */
export const listenArgs = (from: string, trim: Trim, sampleRate: number): string[] => [
  ...inputArgs(from),
  '-map',
  '0:a:0',
  '-af',
  `asplit[kept][whole];[kept]${trimFilter(trim)}ebur128=framelog=quiet,anullsink;` +
    `[whole]${RUMBLE_CUT},asetnsamples=n=${Math.round(sampleRate * WINDOW_SECONDS)}:p=0,` +
    'astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=Peak_level,' +
    'ametadata=mode=print:key=lavfi.astats.Overall.Peak_level:file=-',
  '-f',
  'null',
  '-',
]

/** Step 2: measures what the third step starts from (parseLoudnorm) */
export const measureArgs = (
  from: string,
  trim: Trim,
  steps: Steps,
  { channels }: Pick<Mp3Settings, 'channels'>,
): string[] => [
  ...inputArgs(from),
  ...SAY_PROGRESS,
  '-map',
  '0:a:0',
  '-af',
  `${trimFilter(trim)}${chain(steps)},${loudnorm(channels)}:print_format=json`,
  '-f',
  'null',
  '-',
]

/**
 * Step 3: makes the copy. aresample is needed: loudnorm raises the sample rate to 192,000 where it
 * has to hold peaks down. Cover art is left out, and the title and artist kept.
 */
export const makeArgs = (
  from: string,
  to: string,
  trim: Trim,
  steps: Steps,
  { channels, rate, kbps }: Mp3Settings,
  measured: Loudnorm,
): string[] => [
  ...inputArgs(from),
  ...SAY_PROGRESS,
  '-map',
  '0:a:0',
  '-map_metadata',
  '0',
  '-af',
  `${trimFilter(trim)}${chain(steps)},${loudnorm(channels)}` +
    `:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}` +
    `:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}` +
    `:offset=${measured.target_offset}:print_format=json,aresample=${rate}`,
  '-c:a',
  'libmp3lame',
  '-b:a',
  `${kbps}k`,
  '-ac',
  String(channels),
  '-ar',
  String(rate),
  '-id3v2_version',
  '3',
  '-f',
  'mp3',
  to,
]

/** One line of what the first step prints on stdout: when a window starts, or its peak, in dB */
export function parseWindowLine(line: string): { at?: number; peak?: number } {
  const [, at] = /\bpts_time:(\S+)/.exec(line) ?? []
  if (at) return { at: Number(at) }
  const [, peak] = /\.Peak_level=(\S+)/.exec(line) ?? []
  return peak ? { peak: peak === '-inf' ? -Infinity : Number(peak) } : {}
}

/** One line of what the second and third steps print on stdout: how many seconds are done */
export function parseProgressLine(line: string): number | undefined {
  const [, microseconds] = /^out_time_us=(\d+)$/.exec(line) ?? []
  return microseconds ? Number(microseconds) / 1e6 : undefined
}

/** The most numbers a recording's picture has */
const WAVEFORM_POINTS = 600
/** What the picture shows as nothing at all, in dB: about how loud a quiet room is */
const WAVEFORM_FLOOR = -60

/**
 * The picture of a recording, from every window's peak: how loud it is along its length, from 0 to
 * 100. Each number is the average over its stretch, since almost every stretch of a sermon has some
 * window at full voice.
 */
export function waveformOf(peaks: number[]): number[] {
  const points = Math.min(peaks.length, WAVEFORM_POINTS)
  const height = (peak: number) => Math.min(Math.max(1 - peak / WAVEFORM_FLOOR, 0), 1)
  return Array.from({ length: points }, (_, i) => {
    const [from, to] = [i, i + 1].map((point) => Math.floor((point * peaks.length) / points))
    const total = peaks.slice(from, to).reduce((sum, peak) => sum + height(peak), 0)
    return Math.round((100 * total) / (to - from))
  })
}

/**
 * How loud the pauses are, in dB, from every window's peak. Not astats' own "Noise floor", which is
 * the quietest single moment, so one short gap decides it. Nothing if it's all digital silence.
 */
export function noiseFloor(peaks: number[]): number | undefined {
  const heard = peaks.filter((peak) => peak > DIGITAL_SILENCE).sort((a, b) => a - b)
  return heard[Math.floor(heard.length * PAUSES)]
}

/** The first step's loudness, in LUFS, from ebur128's closing summary */
export function parseLoudness(stderr: string): number {
  const summary = stderr.slice(stderr.lastIndexOf('Integrated loudness:'))
  const [, loudness] = /\bI:\s+(\S+) LUFS/.exec(summary) ?? []
  if (!loudness) throw new Error('FFmpeg didn’t say how loud the recording is')
  return Number(loudness)
}

const LOUDNORM_KEYS = [
  'input_i',
  'input_tp',
  'input_lra',
  'input_thresh',
  'output_i',
  'target_offset',
] as const

/** What loudnorm measured, as it wrote it: the third step gives it the second step's back */
export type Loudnorm = Record<(typeof LOUDNORM_KEYS)[number], string>

/** loudnorm's JSON, the last thing in braces on stderr */
export function parseLoudnorm(stderr: string): Loudnorm {
  let said: Partial<Record<string, unknown>> = {}
  try {
    said = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1))
  } catch {
    // Said below
  }
  if (!LOUDNORM_KEYS.every((key) => typeof said[key] === 'string')) {
    throw new Error('FFmpeg didn’t say what it measured')
  }
  return Object.fromEntries(LOUDNORM_KEYS.map((key) => [key, said[key]])) as Loudnorm
}

/** Whether there was nothing to hear: loudnorm then measures "-inf" */
export const isSilent = ({ input_i }: Loudnorm) => !Number.isFinite(Number(input_i))
