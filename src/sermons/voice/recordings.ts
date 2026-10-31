import { unstable_cache } from 'next/cache'
import type { Payload } from 'payload'
import { getPayload } from 'payload'

import { SERMONS_TAG, VOICES_TAG } from '@/collections/Sermons/hooks/revalidateSermon'
import type { SermonAudio } from '@/payload-types'
import { storedFileURL } from '@/sermons/urls'
import { getServerSideURL } from '@/utilities/getURL'
import { type Reference, voiceOf } from './match'
import { VOICE_MODEL } from './model'
import { fromBase64, toBase64 } from './vectors'
import { canListenTo, readRangeFrom, SLICING, voiceprintSlices } from './voiceprint'

export { VOICES_TAG }

export type Recording = Pick<
  SermonAudio,
  'id' | 'url' | 'filename' | 'mimeType' | 'filesize' | 'duration'
>

const idOf = (value: unknown) =>
  value && typeof value === 'object' && 'id' in value
    ? String(value.id)
    : value == null
      ? ''
      : String(value)

/** The current model's voiceprint of a recording, if one was made */
async function storedVoiceprint(payload: Payload, recording: Recording['id']) {
  const { docs } = await payload.find({
    collection: 'voiceprints',
    where: {
      and: [
        { recording: { equals: recording } },
        { model: { equals: VOICE_MODEL.sha256 } },
        { slicing: { equals: SLICING } },
      ],
    },
    depth: 0,
    limit: 1,
    overrideAccess: true,
  })
  return docs[0]
}

// Recordings being listened to now, so two editors asking at once share the work
const inFlight = new Map<string, Promise<{ voice?: Float32Array; error?: string }>>()

/**
 * A recording's voice, made from the recording the first time it's asked for (taking a few
 * seconds) and kept, with why there's none when it can't be.
 */
export function voiceOfRecording(
  payload: Payload,
  recording: Recording,
  { onMade }: { onMade?: () => void } = {},
): Promise<{ voice?: Float32Array; error?: string }> {
  const key = String(recording.id)
  const running = inFlight.get(key)
  if (running) return running
  const work = (async () => {
    const stored = await storedVoiceprint(payload, recording.id)
    if (stored) {
      const [voice] = fromBase64(stored.voice, VOICE_MODEL.dimensions)
      return voice ? { voice } : { error: stored.error ?? 'It couldn’t be listened to' }
    }
    let error: string | undefined
    let slices: Float32Array[] = []
    if (!canListenTo(recording.mimeType)) {
      error = 'Only MP3 recordings can be listened to'
    } else {
      const stored = storedFileURL(recording.url)
      if (!stored) error = 'It has no address'
      else {
        const url = stored.startsWith('http') ? stored : `${getServerSideURL()}${stored}`
        slices = await voiceprintSlices(readRangeFrom(url), recording)
        if (!slices.length) error = 'No part of it could be read'
      }
    }
    const voice = voiceOf(slices)
    await payload.create({
      collection: 'voiceprints',
      data: {
        recording: recording.id,
        model: VOICE_MODEL.sha256,
        slicing: SLICING,
        slices: slices.length ? toBase64(slices) : null,
        voice: voice ? toBase64([voice]) : null,
        error: error ?? null,
      },
      overrideAccess: true,
      depth: 0,
    })
    onMade?.()
    return voice ? { voice } : { error }
  })().finally(() => inFlight.delete(key))
  inFlight.set(key, work)
  return work
}

/** Deletes a recording's voiceprints, e.g. when it's deleted or its file is replaced */
export async function forgetVoiceprints(payload: Payload, recording: number | string) {
  await payload.db.deleteMany({
    collection: 'voiceprints',
    where: { recording: { equals: recording } },
  })
}

/** A known recording's sermon, for listing it in the speaker check */
export type KnownSermon = { id: string; title: string; date: string }

type StoredReferences = {
  references: { recording: string; speaker: string; voice: string; sermon: KnownSermon }[]
  speakers: Record<string, string>
  /** Recordings an editor said are by a speaker although they sound like someone else */
  confirmed: Record<string, string>
}

/**
 * The recordings whose speaker is known, with their voices: those on published sermons that have a
 * speaker, made with the current model. A recording on sermons with different speakers is left out.
 */
export async function loadReferences(payload: Payload): Promise<StoredReferences> {
  const [prints, sermons, speakers, confirmations] = [
    await payload.find({
      collection: 'voiceprints',
      where: {
        and: [{ model: { equals: VOICE_MODEL.sha256 } }, { slicing: { equals: SLICING } }],
      },
      select: { recording: true, voice: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    }),
    await payload.find({
      collection: 'sermons',
      where: { _status: { equals: 'published' } },
      select: { audio: true, speaker: true, title: true, date: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    }),
    await payload.find({
      collection: 'speakers',
      select: { name: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    }),
    await payload.find({
      collection: 'sermon-audio',
      where: { 'speakerConfirmed.speaker': { exists: true } },
      select: { speakerConfirmed: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    }),
  ]
  const speakerOf = new Map<string, string | null>()
  const sermonOf = new Map<string, KnownSermon>()
  for (const sermon of sermons.docs) {
    const recording = idOf(sermon.audio)
    const speaker = idOf(sermon.speaker)
    if (!recording || !speaker) continue
    const before = speakerOf.get(recording)
    speakerOf.set(recording, before === undefined || before === speaker ? speaker : null)
    if (!sermonOf.has(recording)) {
      sermonOf.set(recording, { id: String(sermon.id), title: sermon.title, date: sermon.date })
    }
  }
  const references: StoredReferences['references'] = []
  for (const print of prints.docs) {
    const recording = idOf(print.recording)
    const speaker = speakerOf.get(recording)
    const sermon = sermonOf.get(recording)
    if (speaker && sermon && print.voice) {
      references.push({ recording, speaker, voice: print.voice, sermon })
    }
  }
  const confirmed: StoredReferences['confirmed'] = {}
  for (const recording of confirmations.docs) {
    const speaker = idOf(recording.speakerConfirmed?.speaker)
    if (speaker) confirmed[String(recording.id)] = speaker
  }
  return {
    references,
    speakers: Object.fromEntries(speakers.docs.map((s) => [String(s.id), s.name])),
    confirmed,
  }
}

const cachedReferences = unstable_cache(
  async () =>
    loadReferences(await getPayload({ config: (await import('@payload-config')).default })),
  // A new shape of what's kept needs a new key, so a copy kept in the old shape is never read
  ['voice-references', VOICE_MODEL.sha256, SLICING, 'with-confirmed'],
  // VOICES_TAG expires it at once on changes; SERMONS_TAG too, like every cache of sermon data
  { tags: [VOICES_TAG, SERMONS_TAG], revalidate: 3600 },
)

/** loadReferences, cached between requests, as vectors */
export async function getReferences(): Promise<{
  references: (Reference & { sermon: KnownSermon })[]
  speakers: Record<string, string>
  confirmed: Record<string, string>
}> {
  const { references, speakers, confirmed } = await cachedReferences()
  return {
    references: references.flatMap(({ voice, ...rest }) => {
      const [v] = fromBase64(voice, VOICE_MODEL.dimensions)
      return v ? [{ ...rest, voice: v }] : []
    }),
    speakers,
    confirmed,
  }
}
