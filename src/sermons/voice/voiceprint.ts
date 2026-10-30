import { VOICE_MODEL, embed } from './model'
import { decodeMp3 } from './mp3'
import { MODEL_RATE, resampleTo16k } from './resample'

/**
 * How a recording is sampled: a 10-second stretch at each tenth of the file (10% to 90%), by
 * byte. Each stretch's voiceprint is kept, so how they're combined (match.ts) can change without
 * reading the recordings again; changing these needs a new SLICING name, and new voiceprints.
 */
export const SLICING = 'tenths-10s'
export const FRACTIONS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]

const SAMPLES = MODEL_RATE * VOICE_MODEL.seconds
// When the length isn't known: 128 kbps, which most of the recordings are
const DEFAULT_BYTES_PER_SECOND = 16_000
// Read a little more than a stretch: decoding starts at the first whole frame
const EXTRA_SECONDS = 1.5

/** Bytes `start` to `end` (exclusive) of the recording */
export type ReadRange = (start: number, end: number) => Promise<Uint8Array>

/** Reads byte ranges of the file at `url`, as a browser seeking in a recording does */
export const readRangeFrom =
  (url: string): ReadRange =>
  async (start, end) => {
    const res = await fetch(url, { headers: { range: `bytes=${start}-${end - 1}` } })
    if (res.status !== 206 && res.status !== 200) throw new Error(`${res.status} reading ${url}`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    // A server that ignores ranges sends the whole file
    return res.status === 200 ? bytes.subarray(start, end) : bytes
  }

export type RecordingFacts = { filesize?: number | null; duration?: number | null }

/** Whether the import can listen to a recording: MP3s only, for now */
export const canListenTo = (mimeType?: string | null) => mimeType === 'audio/mpeg'

/**
 * The voiceprint of each stretch of the recording that could be read whole, in FRACTIONS order.
 * Waits a moment between stretches, so a server handling requests too gets a turn.
 */
export async function voiceprintSlices(
  read: ReadRange,
  { filesize, duration }: RecordingFacts,
): Promise<Float32Array[]> {
  if (!filesize) return []
  const bytesPerSecond = duration ? filesize / duration : DEFAULT_BYTES_PER_SECOND
  const length = Math.ceil(bytesPerSecond * (VOICE_MODEL.seconds + EXTRA_SECONDS))
  const slices: Float32Array[] = []
  for (const fraction of FRACTIONS) {
    const start = Math.floor(filesize * fraction)
    if (start + length > filesize) continue
    const { samples, sampleRate } = await decodeMp3(await read(start, start + length))
    if (!sampleRate) continue
    const audio = resampleTo16k(samples, sampleRate)
    if (audio.length < SAMPLES) continue
    slices.push(await embed(audio.slice(0, SAMPLES)))
    await new Promise((resolve) => setImmediate(resolve))
  }
  return slices
}
