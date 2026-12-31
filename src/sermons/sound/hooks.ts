// The Sermon audio collection's part in cleaned-up copies: a save that needs a new one asks for it,
// and a deleted recording's files go with it.
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, Payload } from 'payload'

import type { SermonAudio } from '@/payload-types'
import { afterResponse } from '@/utilities/afterResponse'

import { fromNow } from './claim'
import { lookAfter } from './cleanUp'
import { BROWSER_FIRST } from './handOver'
import { originalKey, soundKey } from './inUse'
import { removeCleanedFile } from './store'

/**
 * Deletes copies' files once the save or deletion has been answered (and so is certain), or at once
 * outside a request, as in a script
 */
async function removeSoon(payload: Payload, files: (string | null | undefined)[]): Promise<void> {
  const named = files.filter((file): file is string => Boolean(file))
  if (!named.length) return
  const remove = () => Promise.all(named.map((file) => removeCleanedFile(payload, file)))
  if (!afterResponse(remove)) await remove()
}

/** A recording with no copy */
const NO_COPY = {
  file: null,
  filesize: null,
  duration: null,
  madeFrom: null,
  loudnessBefore: null,
  loudnessAfter: null,
  noiseReduced: null,
}

/**
 * Asks for a cleaned-up copy of a new recording, one whose file was replaced, or one with a new
 * trim. Emptying `runningUntil` also stops whoever is making a copy of it as it was. Written
 * straight to the database, so it doesn't run the hooks again or count as an edit. The editor's own
 * browser may take the work first (./browserEndpoints). If none has within BROWSER_FIRST of a save
 * on the site, the server starts on it; a script's or an import's waits for the timer.
 */
export const askForCleanUp: CollectionAfterChangeHook<SermonAudio> = async ({
  doc,
  operation,
  previousDoc,
  req,
}) => {
  if (!doc.filename) return doc
  const created = operation === 'create'
  const newFile =
    created ||
    originalKey(doc) !== originalKey(previousDoc) ||
    doc.filesize !== previousDoc.filesize
  // Such as only "Use the original" changed, which works at once
  if (!newFile && soundKey(doc) === soundKey(previousDoc)) return doc

  // Going back to the trim the copy already has needs no work
  const due = newFile || soundKey(doc) !== doc.cleaned?.madeFrom
  const asked = {
    due,
    tries: 0,
    runningUntil: null,
    nextTryAt: due ? fromNow(BROWSER_FIRST) : null,
    error: null,
    progress: null,
  }
  const change: Pick<SermonAudio, 'sound' | 'cleaned' | 'cleaning'> = newFile
    ? {
        // A trim is about the old file: kept, it would cut the new one in the wrong place
        sound: { startAt: null, endAt: null, useOriginal: false },
        // So the new original plays at once
        cleaned: NO_COPY,
        cleaning: {
          ...asked,
          waveform: null,
          // A duplicate's are the first recording's
          ...(created && { leftover: null, leftoverUntil: null }),
        },
      }
    : { cleaning: asked }
  await req.payload.db.updateOne({
    collection: 'sermon-audio',
    id: doc.id,
    data: { ...change, updatedAt: null },
    req,
  })
  if (newFile && !created) await removeSoon(req.payload, [previousDoc.cleaned?.file])
  if (due) lookAfter(req.payload, BROWSER_FIRST)
  return {
    ...doc,
    ...change,
    // Its address too, which is worked out from its name as it's read
    ...(change.cleaned && { cleaned: { ...change.cleaned, url: null } }),
    cleaning: { ...doc.cleaning, ...change.cleaning },
  }
}

/** Deletes a deleted recording's copy, and any file left over from making one */
export const forgetCleanedFiles: CollectionAfterDeleteHook<SermonAudio> = async ({ doc, req }) => {
  await removeSoon(req.payload, [doc.cleaned?.file, doc.cleaning?.leftover])
  return doc
}
