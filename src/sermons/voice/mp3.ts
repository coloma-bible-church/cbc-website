/**
 * Decoding stretches of an MP3 for voiceprints. A stretch is read from the middle of the file, so it
 * starts partway through a frame; the decoder needs it to start on one.
 */

// Layer III bitrates in kbps: MPEG-1, then MPEG-2 and 2.5
const BITRATES = [
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
]
// Sample rates by the version bits: 3 is MPEG-1, 2 MPEG-2, 0 MPEG-2.5 (1 is reserved)
const RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000],
}

/** The length of the MP3 (Layer III) frame whose header starts at `at`, or 0 if none does */
export function frameLength(bytes: Uint8Array, at: number): number {
  if (at + 4 > bytes.length || bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) return 0
  const version = (bytes[at + 1] >> 3) & 3
  const layer = (bytes[at + 1] >> 1) & 3
  const bitrateIndex = bytes[at + 2] >> 4
  const rateIndex = (bytes[at + 2] >> 2) & 3
  if (
    version === 1 ||
    layer !== 1 ||
    bitrateIndex === 0 ||
    bitrateIndex === 15 ||
    rateIndex === 3
  ) {
    return 0
  }
  const bitrate = BITRATES[version === 3 ? 0 : 1][bitrateIndex] * 1000
  const rate = RATES[version][rateIndex]
  const padding = (bytes[at + 2] >> 1) & 1
  return Math.floor(((version === 3 ? 144 : 72) * bitrate) / rate) + padding
}

/** Where the first of three frames in a row starts, or -1: a lone match may be chance */
export function firstFrame(bytes: Uint8Array): number {
  for (let at = 0; at + 4 <= bytes.length; at++) {
    const first = frameLength(bytes, at)
    if (!first) continue
    const second = frameLength(bytes, at + first)
    if (second && frameLength(bytes, at + first + second)) return at
  }
  return -1
}

// The decoder takes a little at a time
const CHUNK = 32 * 1024

/** A stretch of MP3 as mono samples, from its first whole frame; nothing if it has none */
export async function decodeMp3(
  bytes: Uint8Array,
): Promise<{ samples: Float32Array; sampleRate: number }> {
  const start = firstFrame(bytes)
  if (start < 0) return { samples: new Float32Array(0), sampleRate: 0 }
  const { MPEGDecoder } = await import('mpg123-decoder')
  const decoder = new MPEGDecoder()
  await decoder.ready
  try {
    const parts: Float32Array[] = []
    let sampleRate = 0
    for (let at = start; at < bytes.length; at += CHUNK) {
      const {
        channelData,
        samplesDecoded,
        sampleRate: rate,
      } = decoder.decode(bytes.subarray(at, at + CHUNK))
      if (!samplesDecoded) continue
      sampleRate = rate
      const mono = new Float32Array(samplesDecoded)
      for (const channel of channelData) {
        for (let i = 0; i < samplesDecoded; i++) mono[i] += channel[i] / channelData.length
      }
      parts.push(mono)
    }
    const samples = new Float32Array(parts.reduce((n, part) => n + part.length, 0))
    let at = 0
    for (const part of parts) {
      samples.set(part, at)
      at += part.length
    }
    return { samples, sampleRate }
  } finally {
    decoder.free()
  }
}
