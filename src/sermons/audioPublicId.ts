import type { FieldHook, Payload } from 'payload'

import type { SermonAudio } from '@/payload-types'

/**
 * A recording's public id, which its address on the site is made from (sermonAudioPath). Stored,
 * so the address outlives the recording's id, which moving to another database changes, and
 * doesn't show it. Made by the site, never chosen or changed: a new recording gets a random one,
 * whatever it was sent, and an edit keeps the one it has. One saved before there were public ids,
 * which givePublicIdsToOldRecordings hasn't reached yet, gets its id as it is, as that would give.
 */
export const recordingPublicId: FieldHook<SermonAudio> = ({ operation, originalDoc }) =>
  operation === 'update' && originalDoc
    ? originalDoc.publicId || String(originalDoc.id)
    : globalThis.crypto.randomUUID()

/**
 * Gives each recording saved before there were public ids (every one, on a database the site used
 * before) its id as it is, so the addresses the site and the podcast feed gave it keep working.
 * Runs as the site starts: first in the deploy's preflight, against the live database, while the
 * live site still runs the build before, which gives addresses by id. Straight to the database, so
 * no hooks run and nothing counts as an edit. Never stops the site from starting: a failure is
 * logged, and the next start carries on.
 */
export async function givePublicIdsToOldRecordings(payload: Payload) {
  try {
    const { docs } = await payload.db.find<SermonAudio>({
      collection: 'sermon-audio',
      // Missing or null, on every database
      where: { publicId: { exists: false } },
      limit: 0,
      pagination: false,
    })
    // Keeping their updatedAt (null leaves it as it is), which the admin's list of recordings shows
    for (const { id } of docs) {
      await payload.db.updateOne({
        collection: 'sermon-audio',
        id,
        data: { publicId: String(id), updatedAt: null },
        returning: false,
      })
    }
    if (docs.length) {
      payload.logger.info(`Gave ${docs.length} recordings their id as their public id`)
    }
  } catch (err) {
    payload.logger.error({ err, msg: 'Could not give recordings their public ids' })
  }
}
