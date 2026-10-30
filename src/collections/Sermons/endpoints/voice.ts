import { revalidateTag } from 'next/cache'
import { Forbidden, type Endpoint } from 'payload'

import { mismatch, scoreSpeakers, strengthOf, suggestSpeakers } from '@/sermons/voice/match'
import { getReferences, VOICES_TAG, voiceOfRecording } from '@/sermons/voice/recordings'

const isId = (value: unknown): value is number | string =>
  (typeof value === 'number' && Number.isSafeInteger(value)) ||
  // SQLite's numbers, or MongoDB's ObjectIds
  (typeof value === 'string' && /^(\d{1,15}|[\da-f]{24})$/i.test(value))

const idOf = (value: unknown) =>
  value && typeof value === 'object' && 'id' in value
    ? String(value.id)
    : value == null
      ? ''
      : String(value)

/**
 * POST /api/sermons/voice-matches with a recording's id: who it sounds like, for the note under a
 * sermon's speaker. The first time a recording is asked about, it's listened to (a few seconds).
 * Also how much it sounds like each speaker, so the note can say whether the chosen one fits.
 */
export const voiceMatchesEndpoint: Endpoint = {
  path: '/voice-matches',
  method: 'post',
  handler: async (req) => {
    if (!req.user) throw new Forbidden(req.t)
    const body: Record<string, unknown> = (await req.json?.().catch(() => undefined)) ?? {}
    if (!isId(body.audio)) return Response.json({ status: 'none' })
    const recording = await req.payload
      .findByID({ collection: 'sermon-audio', id: body.audio, depth: 0, overrideAccess: true })
      .catch(() => undefined)
    if (!recording) return Response.json({ status: 'none' })
    const { voice, error } = await voiceOfRecording(req.payload, recording, {
      onMade: () => revalidateTag(VOICES_TAG, { expire: 0 }),
    }).catch((err: unknown) => {
      req.payload.logger.error({ err, msg: `Couldn't listen to ${recording.filename}` })
      return { voice: undefined, error: 'It couldn’t be listened to just now' }
    })
    if (!voice) return Response.json({ status: 'unheard', reason: error })
    const { references, speakers } = await getReferences()
    const exclude = String(recording.id)
    const { suggestions, closeCall } = suggestSpeakers(voice, references, exclude)
    const scores = Object.fromEntries(
      [...scoreSpeakers(voice, references, exclude)].map(([id, score]) => [
        id,
        { score: Math.round(score * 100) / 100, strength: strengthOf(score) ?? null },
      ]),
    )
    return Response.json({
      status: 'heard',
      suggestions: suggestions.map((s) => ({ ...s, name: speakers[s.speaker] ?? '' })),
      closeCall,
      scores,
    })
  },
}

/**
 * GET /api/sermons/voice-check: published sermons whose recording sounds strongly like someone
 * other than their speaker, and not like them, for the dashboard. Only recordings already
 * listened to count.
 */
export const voiceCheckEndpoint: Endpoint = {
  path: '/voice-check',
  method: 'get',
  handler: async (req) => {
    if (!req.user) throw new Forbidden(req.t)
    const { references, speakers } = await getReferences()
    const { docs } = await req.payload.find({
      collection: 'sermons',
      where: { _status: { equals: 'published' } },
      select: { title: true, date: true, audio: true, speaker: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    const voices = new Map(references.map((r) => [r.recording, r]))
    const mismatches = docs.flatMap((sermon) => {
      const reference = voices.get(idOf(sermon.audio))
      if (!reference) return []
      const found = mismatch(reference.voice, reference.speaker, references, reference.recording)
      return found
        ? [
            {
              id: sermon.id,
              title: sermon.title,
              date: sermon.date,
              speaker: speakers[reference.speaker] ?? '',
              soundsLike: speakers[found.soundsLike] ?? '',
              score: Math.round(found.score * 100) / 100,
            },
          ]
        : []
    })
    mismatches.sort((a, b) => b.date.localeCompare(a.date))
    return Response.json({ mismatches, heard: references.length })
  },
}
