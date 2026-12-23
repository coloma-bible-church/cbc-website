import { dot, meanOf } from './vectors'

/**
 * Who a recording sounds like. Cosine similarity between voiceprints: the same speaker usually
 * scores well above STRONG, different speakers well below POSSIBLE. Measured on this church's 947
 * recordings with a known speaker (2026-10-30), holding each out in turn: at least 0.76 with its
 * own speaker (above 0.86 for 99% of them), and never above 0.50 with another.
 */
export const STRONG = 0.75
export const POSSIBLE = 0.55
// Two suggestions this close are a toss-up, and the note says so
const CLOSE = 0.05
// A speaker with this many known recordings is compared with their average voice; one with fewer
// with each recording, so a guest heard once can still be recognized
const AVERAGE_FROM = 3
// Stretches less like the rest than this are likely someone else (a reading, an announcement) or
// music, and are left out
const OUTLIER = 0.5

/** A recording's voice from its stretches' voiceprints, leaving out those unlike the rest */
export function voiceOf(slices: Float32Array[]): Float32Array | undefined {
  if (!slices.length) return undefined
  const all = meanOf(slices)
  const kept = slices.filter((slice) => dot(slice, all) >= OUTLIER)
  return meanOf(kept.length ? kept : slices)
}

/** A recording whose speaker is known: on a published sermon with that speaker */
export type Reference = { recording: string; speaker: string; voice: Float32Array }

/**
 * The known voices by speaker, with each speaker's voices summed once, so a speaker's average
 * without one recording is a subtraction rather than a new sum: the speaker check compares every
 * known recording with every speaker
 */
export type VoiceIndex = Map<string, { sum: Float32Array; voices: Map<string, Float32Array> }>

export function indexVoices(references: Reference[]): VoiceIndex {
  const index: VoiceIndex = new Map()
  for (const { recording, speaker, voice } of references) {
    let entry = index.get(speaker)
    if (!entry) {
      entry = { sum: new Float32Array(voice.length), voices: new Map() }
      index.set(speaker, entry)
    }
    entry.voices.set(recording, voice)
    for (let i = 0; i < voice.length; i++) entry.sum[i] += voice[i]
  }
  return index
}

export type Strength = 'strong' | 'possible'
export type Suggestion = { speaker: string; score: number; strength: Strength }

export const strengthOf = (score: number): Strength | undefined =>
  score >= STRONG ? 'strong' : score >= POSSIBLE ? 'possible' : undefined

/** How much the voice sounds like each speaker the index knows, leaving out `exclude`'s voice */
export function scoreSpeakers(
  voice: Float32Array,
  index: VoiceIndex,
  exclude?: string,
): Map<string, number> {
  const scores = new Map<string, number>()
  for (const [speaker, { sum, voices }] of index) {
    const left = exclude !== undefined ? voices.get(exclude) : undefined
    const count = voices.size - (left ? 1 : 0)
    if (count === 0) continue
    let score: number
    if (count >= AVERAGE_FROM) {
      // The average of the rest: their sum, at length 1
      const rest = left ? sum.map((x, i) => x - left[i]) : sum
      score = dot(voice, rest) / Math.sqrt(dot(rest, rest))
    } else {
      score = -Infinity
      for (const [recording, v] of voices) {
        if (recording !== exclude) score = Math.max(score, dot(voice, v))
      }
    }
    scores.set(speaker, score)
  }
  return scores
}

/**
 * The speakers the voice may be, most likely first: every strong or possible match, not just the
 * best, and whether the top two are too close to call
 */
export function suggestSpeakers(
  voice: Float32Array,
  index: VoiceIndex,
  exclude?: string,
): { suggestions: Suggestion[]; closeCall: boolean } {
  // Ordered and compared unrounded; rounded only for showing
  const ranked = [...scoreSpeakers(voice, index, exclude)]
    .filter(([, score]) => strengthOf(score))
    .sort((a, b) => b[1] - a[1])
  const closeCall = ranked.length > 1 && ranked[0][1] - ranked[1][1] < CLOSE
  const suggestions = ranked.map(([speaker, score]) => ({
    speaker,
    score: Math.round(score * 100) / 100,
    strength: strengthOf(score)!,
  }))
  return { suggestions, closeCall }
}

/**
 * Whether a sermon's speaker looks wrong: its recording sounds strongly like someone else and not
 * like them. Speakers with no other known recordings can't be judged.
 */
export function mismatch(
  voice: Float32Array,
  speaker: string,
  index: VoiceIndex,
  recording: string,
): { soundsLike: string; score: number; ownScore: number } | undefined {
  const scores = scoreSpeakers(voice, index, recording)
  const own = scores.get(speaker)
  if (own === undefined || own >= POSSIBLE) return undefined
  let best: { speaker: string; score: number } | undefined
  for (const [other, score] of scores) {
    if (other !== speaker && score >= STRONG && (!best || score > best.score))
      best = { speaker: other, score }
  }
  return best && { soundsLike: best.speaker, score: best.score, ownScore: own }
}
