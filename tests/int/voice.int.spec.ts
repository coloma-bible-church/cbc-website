// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import {
  indexVoices,
  mismatch,
  scoreSpeakers,
  suggestSpeakers,
  voiceOf,
} from '@/sermons/voice/match'
import { embed, releaseVoiceModel, VOICE_MODEL } from '@/sermons/voice/model'
import { decodeMp3, firstFrame, frameLength } from '@/sermons/voice/mp3'
import { MODEL_RATE, resampleTo16k } from '@/sermons/voice/resample'
import { dot, fromBase64, meanOf, toBase64, unit } from '@/sermons/voice/vectors'
import { FRACTIONS, voiceprintSlices } from '@/sermons/voice/voiceprint'

// Synthetic tones made with ffmpeg: 220 Hz at 44.1 kHz and 32 kbps (MPEG-1), 330 Hz at
// 22.05 kHz and 16 kbps (MPEG-2), 24 seconds each; and a stand-in model whose "voiceprint" is
// 192 samples from the middle of the audio
const fixture = (name: string) => new URL(`../fixtures/voice/${name}`, import.meta.url)
const bytesOf = (name: string) => new Uint8Array(readFileSync(fixture(name)))

const sine = (frequency: number, rate: number, seconds: number) =>
  Float32Array.from({ length: rate * seconds }, (_, i) =>
    Math.sin((2 * Math.PI * frequency * i) / rate),
  )
// A tone's frequency from how often it crosses zero
const frequencyOf = (samples: Float32Array, rate: number) => {
  let crossings = 0
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] < 0 !== samples[i] < 0) crossings++
  return crossings / 2 / (samples.length / rate)
}
const rms = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((s, x) => s + x * x, 0) / samples.length)
const basis = (i: number) => Float32Array.from({ length: 192 }, (_, j) => (j === i ? 1 : 0))

describe('reading stretches of an MP3', () => {
  it('finds where whole frames start in the middle of a file', () => {
    for (const [name, lengths] of [
      ['tone-220.mp3', [104, 105]], // MPEG-1: 144 * 32000 / 44100, padded or not
      ['tone-330.mp3', [52, 53]], // MPEG-2: 72 * 16000 / 22050
    ] as const) {
      const middle = bytesOf(name).subarray(5000, 20000)
      const at = firstFrame(middle)
      expect(at, name).toBeGreaterThanOrEqual(0)
      expect(lengths, name).toContain(frameLength(middle, at))
    }
    expect(firstFrame(new Uint8Array(1000).fill(0xff))).toBe(-1)
  })

  it('decodes them to mono samples at their own rate', async () => {
    const mpeg1 = await decodeMp3(bytesOf('tone-220.mp3').subarray(30000, 50000))
    expect(mpeg1.sampleRate).toBe(44100)
    // 20,000 bytes at 4,000 a second, less the partial frames at either end
    expect(mpeg1.samples.length / 44100).toBeGreaterThan(4.5)
    // Measured past the first frames, which come out silent after decoding starts mid-stream
    expect(frequencyOf(mpeg1.samples.subarray(44100), 44100)).toBeCloseTo(220, -1)
    const mpeg2 = await decodeMp3(bytesOf('tone-330.mp3').subarray(10000, 20000))
    expect(mpeg2.sampleRate).toBe(22050)
    expect(frequencyOf(mpeg2.samples.subarray(22050), 22050)).toBeCloseTo(330, -1)
  })

  it('gives nothing for bytes that aren’t an MP3', async () => {
    const { samples, sampleRate } = await decodeMp3(new Uint8Array(4096).fill(7))
    expect(samples.length).toBe(0)
    expect(sampleRate).toBe(0)
  })
})

describe('resampling to 16 kHz', () => {
  it('keeps what 16 kHz can hold, at the right length and pitch', () => {
    const out = resampleTo16k(sine(1000, 44100, 2), 44100)
    expect(out.length).toBe(32000)
    expect(frequencyOf(out.subarray(1000, 31000), MODEL_RATE)).toBeCloseTo(1000, -1)
    expect(rms(out.subarray(1000, 31000))).toBeCloseTo(Math.SQRT1_2, 1)
    expect(resampleTo16k(sine(500, 22050, 1), 22050).length).toBe(16000)
  })

  it('cuts what it can’t, rather than folding it back in', () => {
    const out = resampleTo16k(sine(12000, 44100, 1), 44100)
    expect(rms(out.subarray(500, 15500))).toBeLessThan(0.03)
  })

  it('leaves 16 kHz as it is', () => {
    const input = sine(440, MODEL_RATE, 1)
    expect(resampleTo16k(input, MODEL_RATE)).toBe(input)
  })
})

describe('keeping voiceprints', () => {
  it('as base64 float32s, exactly', () => {
    const vectors = [unit(Float32Array.from({ length: 192 }, (_, i) => Math.sin(i))), basis(3)]
    const back = fromBase64(toBase64(vectors), 192)
    expect(back).toHaveLength(2)
    expect([...back[0]]).toEqual([...vectors[0]])
    expect(fromBase64(toBase64(vectors), 100)).toEqual([])
    expect(fromBase64('', 192)).toEqual([])
    expect(fromBase64(null, 192)).toEqual([])
  })
})

describe('matching voices', () => {
  const a = basis(0)
  const b = basis(1)
  const halfway = unit(Float32Array.from({ length: 192 }, (_, i) => (i < 2 ? 1 : 0)))
  const near = (v: Float32Array, k: number) => unit(v.map((x, i) => x + (i === 2 + k ? 0.1 : 0)))
  // Pruitt has four known recordings, a guest one
  const references = [
    ...[0, 1, 2, 3].map((k) => ({ recording: `p${k}`, speaker: 'pruitt', voice: near(a, k) })),
    { recording: 'g', speaker: 'guest', voice: b },
  ]
  const index = indexVoices(references)

  it('takes a recording’s voice from its stretches, leaving out those unlike the rest', () => {
    const voice = voiceOf([a, a, near(a, 1), b])!
    expect(dot(voice, a)).toBeGreaterThan(0.99)
    expect(voiceOf([])).toBeUndefined()
    // When they're all unlike each other, all of them
    expect(dot(voiceOf([a, b])!, halfway)).toBeCloseTo(1, 5)
  })

  it('compares with a regular speaker’s average voice, and with a guest’s one recording', () => {
    const scores = scoreSpeakers(a, index)
    expect(scores.get('pruitt')).toBeCloseTo(
      dot(a, meanOf(references.slice(0, 4).map((r) => r.voice))),
      5,
    )
    expect(scoreSpeakers(b, index).get('guest')).toBeCloseTo(1, 5)
    // Leaving a recording out of the average: the average of the other three
    expect(scoreSpeakers(a, index, 'p0').get('pruitt')).toBeCloseTo(
      dot(a, meanOf(references.slice(1, 4).map((r) => r.voice))),
      5,
    )
  })

  it('suggests every strong or possible match, best first, and says when two are close', () => {
    expect(suggestSpeakers(a, index)).toEqual({
      suggestions: [{ speaker: 'pruitt', score: 1, strength: 'strong' }],
      closeCall: false,
    })
    const both = suggestSpeakers(halfway, index)
    expect(both.suggestions.map((s) => [s.speaker, s.strength])).toEqual([
      ['guest', 'possible'],
      ['pruitt', 'possible'],
    ])
    expect(both.closeCall).toBe(true)
    expect(suggestSpeakers(basis(100), index)).toEqual({ suggestions: [], closeCall: false })
  })

  it('leaves the recording itself out, so a guest’s only recording doesn’t suggest them', () => {
    expect(suggestSpeakers(b, index, 'g').suggestions).toEqual([])
  })

  it('flags a speaker the recording doesn’t sound like when it strongly sounds like another', () => {
    const given = indexVoices([...references, { recording: 'x', speaker: 'guest', voice: a }])
    expect(mismatch(a, 'guest', given, 'x')).toEqual({
      soundsLike: 'pruitt',
      score: expect.closeTo(1, 2),
      ownScore: expect.closeTo(0, 5),
    })
    expect(mismatch(a, 'pruitt', index, 'x')).toBeUndefined()
    // A speaker with no other recordings can't be judged
    expect(mismatch(a, 'nobody', index, 'x')).toBeUndefined()
  })
})

describe('the model', () => {
  // Never the real model a machine may have downloaded: a cache of the test's own, and the model
  // loaded afresh for each test
  let cache: string
  beforeAll(() => {
    cache = mkdtempSync(path.join(os.tmpdir(), 'cbc-voice-model-'))
    process.env.VOICE_MODEL_CACHE = cache
  })
  afterAll(async () => {
    await releaseVoiceModel()
    delete process.env.VOICE_MODEL_CACHE
    rmSync(cache, { recursive: true, force: true })
  })
  beforeEach(() => releaseVoiceModel())

  it('needs a file or the audio account to load from', async () => {
    const saved = {
      path: process.env.VOICE_MODEL_PATH,
      azure: process.env.AZURE_AUDIO_CONNECTION_STRING,
    }
    delete process.env.VOICE_MODEL_PATH
    delete process.env.AZURE_AUDIO_CONNECTION_STRING
    try {
      await expect(embed(new Float32Array(160000))).rejects.toThrow(/No voice model/)
    } finally {
      if (saved.path) process.env.VOICE_MODEL_PATH = saved.path
      if (saved.azure) process.env.AZURE_AUDIO_CONNECTION_STRING = saved.azure
    }
  })

  it('runs in ONNX Runtime and gives voiceprints at length 1', async () => {
    process.env.VOICE_MODEL_PATH = fileURLToPath(fixture('tiny.onnx'))
    const audio = Float32Array.from({ length: 160000 }, (_, i) =>
      i >= 80000 && i < 80192 ? i - 79999 : 0,
    )
    const v = await embed(audio)
    expect(v).toHaveLength(VOICE_MODEL.dimensions)
    expect(dot(v, v)).toBeCloseTo(1, 5)
    expect(v[191] / v[0]).toBeCloseTo(192, 3)
    // Silence gives zeros, not NaN
    expect([...(await embed(new Float32Array(160000)))].every((x) => x === 0)).toBe(true)
  })

  it('voiceprints each tenth of a recording that it can read whole', async () => {
    process.env.VOICE_MODEL_PATH = fileURLToPath(fixture('tiny.onnx'))
    const bytes = bytesOf('tone-220.mp3')
    const reads: number[][] = []
    const slices = await voiceprintSlices(
      async (start, end) => {
        reads.push([start, end])
        return bytes.slice(start, end)
      },
      { filesize: bytes.length, duration: 24 },
    )
    // 11.5 seconds from each tenth, of 24: the first five fit
    expect(FRACTIONS).toHaveLength(9)
    expect(reads.map(([start]) => Math.round((start / bytes.length) * 10))).toEqual([1, 2, 3, 4, 5])
    expect(slices).toHaveLength(5)
    for (const slice of slices) expect(dot(slice, slice)).toBeCloseTo(1, 5)
    expect(await voiceprintSlices(async () => bytes, { filesize: 0 })).toEqual([])
  })
})
