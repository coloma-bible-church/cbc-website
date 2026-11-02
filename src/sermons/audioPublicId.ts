import type { FieldHook, Payload } from 'payload'

import type { SermonAudio } from '@/payload-types'

/**
 * A recording's public id, which its address on the site is made from (sermonAudioPath). Stored,
 * so the address outlives the recording's id, which moving to another database changes, and
 * doesn't show it. Made by the site, never chosen or changed: a recording gets a random one when
 * it's created, whatever it was sent, or, if it was saved before there were public ids, when it's
 * next edited or the site next starts (givePublicIdsToOldRecordings). An edit keeps the one it has.
 */
export const recordingPublicId: FieldHook<SermonAudio> = ({ operation, originalDoc }) =>
  (operation === 'update' && originalDoc?.publicId) || globalThis.crypto.randomUUID()

/**
 * Gives each recording saved before there were public ids (every one, on a database the site used
 * before) a random one, like a new recording's. Their addresses change once, which is fine while
 * nobody outside links to them. Runs as the site starts: first in the deploy's preflight, against
 * the live database. Straight to the database, so no hooks run and nothing counts as an edit.
 * Never stops the site from starting: a failure is logged, and the next start carries on.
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
        data: { publicId: globalThis.crypto.randomUUID(), updatedAt: null },
        returning: false,
      })
    }
    if (docs.length) {
      payload.logger.info(`Gave ${docs.length} recordings a public id`)
    }
  } catch (err) {
    payload.logger.error({ err, msg: 'Could not give recordings their public ids' })
  }
}
