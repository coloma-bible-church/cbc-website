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
 * back whenever the sermon's speaker changes, so choosing someone else, or choosing the first one
 * again later, lets the check speak up again. Written straight to the database, like the word was.
 */
export const forgetSpeakerConfirmation: CollectionAfterChangeHook<Sermon> = async ({
  doc,
  previousDoc,
  req,
}) => {
  if (!previousDoc || idOf(previousDoc.speaker) === idOf(doc.speaker)) return doc
  const recordings = [...new Set([idOf(doc.audio), idOf(previousDoc.audio)].filter(Boolean))]
  if (!recordings.length) return doc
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
  const confirmed = docs.filter((recording) => recording.speakerConfirmed?.speaker)
  for (const recording of confirmed) {
    await req.payload.db.updateOne({
      collection: 'sermon-audio',
      id: recording.id,
      data: { speakerConfirmed: { speaker: null, by: null, at: null } },
      req,
    })
  }
  if (confirmed.length && !req.context.disableRevalidate) expireVoices()
  return doc
}
