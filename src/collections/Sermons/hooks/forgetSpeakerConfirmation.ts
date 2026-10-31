import type { CollectionAfterChangeHook } from 'payload'

import type { Sermon } from '../../../payload-types'
import { expireVoices } from './revalidateSermon'

const idOf = (value: unknown) =>
  value && typeof value === 'object' && 'id' in value
    ? String(value.id)
    : value == null
      ? ''
      : String(value)

/**
 * An editor's word that a sermon's recording is by its speaker (see the speaker check) is taken
 * back when the sermon is saved with a different speaker, so choosing someone else, and later the
 * first one again, lets the check speak up again. A word about the speaker being saved stays: the
 * note under the speaker offers it before the sermon is saved. Written straight to the database,
 * like the word was. Only a note for the editors, so a failure here is logged, not the save's.
 */
export const forgetSpeakerConfirmation: CollectionAfterChangeHook<Sermon> = async ({
  doc,
  previousDoc,
  operation,
  req,
}) => {
  // A new sermon had no speaker before; the word, if any, was about the one it's created with
  if (operation !== 'update' || idOf(previousDoc?.speaker) === idOf(doc.speaker)) return doc
  const speaker = idOf(doc.speaker)
  const recordings = [...new Set([idOf(doc.audio), idOf(previousDoc?.audio)].filter(Boolean))]
  if (!recordings.length) return doc
  try {
    const { docs } = await req.payload.find({
      collection: 'sermon-audio',
      where: {
        and: [{ id: { in: recordings } }, { 'speakerConfirmed.speaker': { exists: true } }],
      },
      select: { speakerConfirmed: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
      req,
    })
    const stale = docs.filter((recording) => {
      const about = idOf(recording.speakerConfirmed?.speaker)
      return about && about !== speaker
    })
    for (const recording of stale) {
      await req.payload.db.updateOne({
        collection: 'sermon-audio',
        id: recording.id,
        data: { speakerConfirmed: { speaker: null, by: null, at: null } },
        req,
      })
    }
    if (stale.length && !req.context.disableRevalidate) expireVoices()
  } catch (err) {
    req.payload.logger.warn({ err, msg: `Couldn't take back a speaker confirmation for ${doc.id}` })
  }
  return doc
}
