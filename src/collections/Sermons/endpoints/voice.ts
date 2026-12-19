import { revalidateTag } from 'next/cache'
import { Forbidden, type Endpoint, type PayloadRequest } from 'payload'

import { canEdit, canRead } from '@/access/roles'
import { logDirectChange } from '@/activity/hooks'
import type { SermonAudio } from '@/payload-types'
import {
  indexVoices,
  mismatch,
  scoreSpeakers,
  strengthOf,
  suggestSpeakers,
} from '@/sermons/voice/match'
import { getReferences, voiceOfRecording } from '@/sermons/voice/recordings'
import { VOICES_TAG } from '@/utilities/cacheTags'

const isId = (value: unknown): value is number | string =>
  (typeof value === 'number' && Number.isSafeInteger(value)) ||
  // SQLite's numbers, or MongoDB's ObjectIds
  (typeof value === 'string' && /^(\d{1,15}|[\da-f]{24})$/i.test(value))

// As the database keeps it: a number on SQLite and PostgreSQL, an ObjectId string on MongoDB
const asId = (value: number | string) =>
  typeof value === 'string' && /^\d{1,15}$/.test(value) ? Number(value) : value

const idOf = (value: unknown) =>
  value && typeof value === 'object' && 'id' in value
    ? String(value.id)
    : value == null
      ? ''
      : String(value)

/** Who said whose voice a recording is, and when, for the note under a sermon's speaker */
async function confirmationOf(
  req: PayloadRequest,
  recording: Pick<SermonAudio, 'speakerConfirmed'>,
) {
  const { speaker, by, at } = recording.speakerConfirmed ?? {}
  if (!speaker) return null
  const user = by
    ? await req.payload
        .findByID({ collection: 'users', id: idOf(by), depth: 0, overrideAccess: true })
        .catch(() => undefined)
    : undefined
  // Accounts always have a name; one deleted since leaves just "An editor"
  return { speaker: idOf(speaker), by: user?.name || 'An editor', at: at ?? null }
}

/**
 * POST /api/sermons/voice-matches with a recording's id: who it sounds like, for the note under a
 * sermon's speaker. The first time a recording is asked about, it's listened to (a few seconds).
 * Also how much it sounds like each speaker, so the note can say whether the chosen one fits.
 * For accounts whose roles read sermons, as this and voice-check do.
 */
export const voiceMatchesEndpoint: Endpoint = {
  path: '/voice-matches',
  method: 'post',
  handler: async (req) => {
    if (!canRead(req.user, 'sermons')) throw new Forbidden(req.t)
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
    const index = indexVoices(references)
    const exclude = String(recording.id)
    const { suggestions, closeCall } = suggestSpeakers(voice, index, exclude)
    const scores = Object.fromEntries(
      [...scoreSpeakers(voice, index, exclude)].map(([id, score]) => [
        id,
        { score: Math.round(score * 100) / 100, strength: strengthOf(score) ?? null },
      ]),
    )
    return Response.json({
      status: 'heard',
      suggestions: suggestions.map((s) => ({ ...s, name: speakers[s.speaker] ?? '' })),
      closeCall,
      scores,
      confirmed: await confirmationOf(req, recording),
    })
  },
}

/**
 * GET /api/sermons/voice-check: published sermons whose recording sounds strongly like someone
 * other than their speaker, and not like them, for the dashboard. Only recordings already
 * listened to count, and not those an editor said are by their speaker.
 */
export const voiceCheckEndpoint: Endpoint = {
  path: '/voice-check',
  method: 'get',
  handler: async (req) => {
    if (!canRead(req.user, 'sermons')) throw new Forbidden(req.t)
    // Everything it needs comes from the cached known voices: no query of its own
    const { references, speakers, confirmed } = await getReferences()
    const index = indexVoices(references)
    const mismatches = references.flatMap(({ recording, speaker, voice, sermon }) => {
      if (confirmed[recording] === speaker) return []
      const found = mismatch(voice, speaker, index, recording)
      return found
        ? [
            {
              id: sermon.id,
              title: sermon.title,
              date: sermon.date,
              recording,
              speakerId: speaker,
              speaker: speakers[speaker] ?? '',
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

/**
 * POST /api/sermons/voice-confirm with a recording's id and a speaker's: an editor's word that the
 * recording is by that speaker although it sounds like someone else, so the speaker check and the
 * note under a sermon's speaker stop doubting it. A speaker of null takes it back. Kept on the
 * recording straight in the database, so it isn't an edit and runs none of its hooks; the activity
 * log is told here instead. Only for accounts whose roles edit recordings.
 */
export const voiceConfirmEndpoint: Endpoint = {
  path: '/voice-confirm',
  method: 'post',
  handler: async (req) => {
    if (!req.user || !canEdit(req.user, 'sermon-audio')) throw new Forbidden(req.t)
    const body: Record<string, unknown> = (await req.json?.().catch(() => undefined)) ?? {}
    if (!isId(body.audio) || !(body.speaker === null || isId(body.speaker))) {
      return Response.json({ error: 'A recording and a speaker are needed' }, { status: 400 })
    }
    const [recording, speaker] = await Promise.all([
      req.payload
        .findByID({
          collection: 'sermon-audio',
          id: asId(body.audio),
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => undefined),
      body.speaker === null
        ? null
        : req.payload
            .findByID({
              collection: 'speakers',
              id: asId(body.speaker),
              depth: 0,
              overrideAccess: true,
            })
            .catch(() => undefined),
    ])
    if (!recording || speaker === undefined) {
      return Response.json({ error: 'No such recording or speaker' }, { status: 404 })
    }
    const speakerConfirmed = speaker
      ? { speaker: speaker.id, by: req.user.id, at: new Date().toISOString() }
      : { speaker: null, by: null, at: null }
    await req.payload.db.updateOne({
      collection: 'sermon-audio',
      id: recording.id,
      // A copy: MongoDB's adapter turns the ids it's given into ObjectIds in place, and the
      // answer below is made from the originals
      data: { speakerConfirmed: { ...speakerConfirmed } },
      req,
    })
    // Taking back a word nobody gave changes nothing
    if (speaker || recording.speakerConfirmed?.speaker) {
      await logDirectChange(req, {
        action: speaker ? 'speakerConfirmed' : 'speakerUnconfirmed',
        audience: 'editors',
        changedFields: ['speakerConfirmed'],
        collection: 'sermon-audio',
        doc: recording,
      })
    }
    revalidateTag(VOICES_TAG, { expire: 0 })
    return Response.json({ confirmed: await confirmationOf(req, { speakerConfirmed }) })
  },
}
