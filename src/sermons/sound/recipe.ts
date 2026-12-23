// How a recording is cleaned up: the numbers, FFmpeg's arguments and reading what it says. Pure,
// so the tests can check the arguments word for word without FFmpeg. ./make runs them.
import type { Trim } from './inUse'

/**
 * Raised whenever a change here would make a different copy. Every copy says which it was made
 * with (soundKey), so the batch (scripts/clean-up-recordings.ts) then makes them all again.
 */
export const RECIPE = 4

/** What the pauses sound like: how loud the quietest twentieth of the windows are */
const PAUSES = 0.05
/** What full voice sounds like: only a tenth of the windows are louder */
const FULL_VOICE = 0.9
/** A window at or below this, in dB, is digital silence, which says nothing about the room */
const DIGITAL_SILENCE = -100

// The copy has at most two channels, so anything with more is mixed down before it's measured or
// cleaned: otherwise the gain would be worked out from the wrong sound
const MIX_DOWN = 'aformat=channel_layouts=mono|stereo'
const RUMBLE_CUT = 'highpass=f=70'
/**
 * The most the pauses are turned down, in dB: about as much as the leveling and compression then
 * bring them up, so the room is as loud in a pause as behind the words
 */
const MOST_TURNED_DOWN = 10
/**
 * How far under the pauses' own level the turning down starts, in dB. Without their deep noise
 * they're quieter than that, and any closer costs quiet words more.
 */
const UNDER_PAUSES = 4
/**
 * And how far under full voice at least, in dB, for a recording whose quietest parts aren't pauses,
 * such as one with music all through it
 */
const UNDER_FULL_VOICE = 35
// Turns down what's under `below` dB, without which the next two would bring the room's noise up in
// every pause. It listens to a copy with everything under 300 Hz taken out: most of the noise is
// deeper than that, and would hide quiet s, t and f sounds from it.
const turnDownPauses = (below: number) =>
  'asplit[voice][ear];[ear]highpass=f=300[heard];[voice][heard]' +
  `sidechaingate=threshold=${below}dB:ratio=2:range=-${MOST_TURNED_DOWN}dB:attack=5:release=200`
// Every word has to be heard wherever people listen, so every recording gets both of these: quiet
// stretches brought up, then the quiet words within them
const LEVELING = 'dynaudnorm=f=500:g=15:p=0.9:m=8'
const COMPRESSION = 'acompressor=threshold=-32dB:ratio=4:attack=15:release=250:knee=6'

/** As loud as podcasts are, in LUFS: -16, or -19 for one channel, which players play through two */
const target = (channels: number) => (channels === 1 ? -19 : -16)
/**
 * The limiter only sees samples, so it's run this many times a second: at the recording's own rate
 * a sharp clap or click peaks between them and gets past it
 */
const LIMITER_RATE = 96000
/** What the last step's limiter and the MP3 encoder take away, in dB, so it's added beforehand */
const TAKEN_AWAY = 0.3
/**
 * The highest the limiter lets a sample be, in dB, which leaves room under -1 dBTP for what the MP3
 * encoder adds
 */
const CEILING = -2
/**
 * The most the limiter is asked to hold a peak back, in dB. A recording whose peaks would need more
 * (one very loud bang in a faint recording, say) is left quieter than the target rather than
 * squashed.
 */
const MOST_HELD_BACK = 12
/** ebur128 says this, in LUFS, when there was nothing to hear */
const NOTHING_HEARD = -70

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

// Every command starts like this. The whitelist lets FFmpeg open only MP3 and M4A files (and, in the
// last step, the FLAC it wrote itself): a file that's really a playlist could otherwise have it open
// other files or addresses.
const inputArgs = (from: string, formats = 'mp3,mov') => [
  '-hide_banner',
  '-nostdin',
  '-nostats',
  '-threads',
  '1',
  '-filter_threads',
  '1',
  '-format_whitelist',
  formats,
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

const chain = (pausesBelow: number | undefined) =>
  [
    MIX_DOWN,
    RUMBLE_CUT,
    ...(pausesBelow === undefined ? [] : [turnDownPauses(pausesBelow)]),
    LEVELING,
    COMPRESSION,
  ].join(',')

// Steps 2 and on say on stdout how far they are (parseProgressLine)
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
  `asplit[kept][whole];[kept]${trimFilter(trim)}${MIX_DOWN},ebur128=framelog=quiet,anullsink;` +
    `[whole]${RUMBLE_CUT},asetnsamples=n=${Math.round(sampleRate * WINDOW_SECONDS)}:p=0,` +
    'astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=Peak_level,' +
    'ametadata=mode=print:key=lavfi.astats.Overall.Peak_level:file=-',
  '-f',
  'null',
  '-',
]

/**
 * Step 2: cleans the recording once, turning down what's under `pausesBelow` dB (none if it's not
 * given), keeps that sound as a FLAC file at `to`, with the copy's channels and sample rate, and
 * measures it (parseMeasured). Cover art is left out, and the title and artist kept.
 */
export const cleanArgs = (
  from: string,
  to: string,
  trim: Trim,
  pausesBelow: number | undefined,
  { channels, rate }: Mp3Settings,
): string[] => [
  ...inputArgs(from),
  ...SAY_PROGRESS,
  '-map',
  '0:a:0',
  '-af',
  `${trimFilter(trim)}${chain(pausesBelow)},ebur128=framelog=quiet:peak=true`,
  '-c:a',
  'flac',
  '-compression_level',
  '0',
  '-sample_fmt',
  's16',
  '-ac',
  String(channels),
  '-ar',
  String(rate),
  '-f',
  'flac',
  to,
]

/** How much louder, in dB, the last step makes what the second step measured */
export function gainFor(
  { loudness, truePeak }: Measured,
  { channels }: Pick<Mp3Settings, 'channels'>,
): number {
  const wanted = target(channels) - loudness + TAKEN_AWAY
  // To the hundredth, never as 1e-7
  return Math.round(Math.min(wanted, CEILING - truePeak + MOST_HELD_BACK) * 100) / 100
}

/**
 * Step 3: makes the copy from the second step's file: louder or quieter by `gain` (gainFor), with a
 * limiter holding the peaks down. level=false, or the limiter turns its output up by itself.
 */
export const makeArgs = (
  from: string,
  to: string,
  { channels, rate, kbps }: Mp3Settings,
  gain: number,
): string[] => [
  ...inputArgs(from, 'flac'),
  ...SAY_PROGRESS,
  '-map',
  '0:a:0',
  '-map_metadata',
  '0',
  '-af',
  `volume=${gain}dB,aresample=${LIMITER_RATE},alimiter=limit=${(10 ** (CEILING / 20)).toFixed(4)}:attack=5:release=50:level=false`,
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

/** Then: how loud the finished copy is (parseLoudness) */
export const checkArgs = (copy: string): string[] => [
  ...inputArgs(copy),
  ...SAY_PROGRESS,
  '-map',
  '0:a:0',
  '-af',
  'ebur128=framelog=quiet',
  '-f',
  'null',
  '-',
]

/** One line of what the first step prints on stdout: when a window starts, or its peak, in dB */
export function parseWindowLine(line: string): { at?: number; peak?: number } {
  const [, at] = /\bpts_time:(\S+)/.exec(line) ?? []
  if (at) return { at: Number(at) }
  const [, peak] = /\.Peak_level=(\S+)/.exec(line) ?? []
  return peak ? { peak: peak === '-inf' ? -Infinity : Number(peak) } : {}
}

/** One line of what the later steps print on stdout: how many seconds are done */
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
 * How quiet a recording has to be, in dB, to be turned down as a pause, from every window's peak.
 * Not from astats' own "Noise floor", which is the quietest single moment, so one short gap decides
 * it. Nothing if it's all digital silence.
 */
export function pausesBelow(peaks: number[]): number | undefined {
  const heard = peaks.filter((peak) => peak > DIGITAL_SILENCE).sort((a, b) => a - b)
  if (!heard.length) return undefined
  const [pauses, fullVoice] = [PAUSES, FULL_VOICE].map(
    (part) => heard[Math.floor(heard.length * part)],
  )
  return Math.round((Math.min(pauses, fullVoice - UNDER_FULL_VOICE) - UNDER_PAUSES) * 10) / 10
}

/** A number from ebur128's closing summary, the last on stderr; "-inf" is nothing at all */
function summed(stderr: string, pattern: RegExp): number {
  const summary = stderr.slice(stderr.lastIndexOf('Integrated loudness:'))
  const [, said] = pattern.exec(summary) ?? []
  const value = said === '-inf' ? -Infinity : Number(said)
  if (Number.isNaN(value)) throw new Error('FFmpeg didn’t say how loud the recording is')
  return value
}

/** The loudness, in LUFS, from ebur128's closing summary */
export const parseLoudness = (stderr: string): number => summed(stderr, /\bI:\s+(\S+) LUFS/)

/** What the second step measured of the cleaned sound: LUFS, and its highest true peak in dBTP */
export type Measured = { loudness: number; truePeak: number }

export const parseMeasured = (stderr: string): Measured => ({
  loudness: parseLoudness(stderr),
  truePeak: summed(stderr, /\bPeak:\s+(\S+) dBFS/),
})

/** Whether there was nothing to hear */
export const isSilent = ({ loudness }: Measured) => loudness <= NOTHING_HEARD
