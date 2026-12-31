// Who holds a recording while its cleaned-up copy is made: the site, the batch (./cleanUp for both),
// or an editor's browser (./browserEndpoints). Only one of them ever does.
//
// Whoever wants it claims it, until a time soon to come (`cleaning.runningUntil`), and pushes that
// time forward while they work. Whatever stops them, the time soon passes, and the recording is free
// again. A claim names a new file for the copy (`cleaning.leftover`), and that name is its proof:
// every later write goes through only where the recording is still held for that file. A save that
// changes the sound empties the time, and a later claim names another file, so once a recording is
// changed, replaced, deleted or taken over, nothing its last worker does can touch it.
//
// Naming the file before it's written also means one that's left behind is deleted later without
// anything having to search the storage.
import type { Payload, Where } from 'payload'

import type { SermonAudio } from '@/payload-types'

import { soundKey } from './inUse'
import type { MadeCopy } from './steps'
import { newCleanedFile, removeCleanedFile } from './store'

/**
 * How long a file that isn't in use stays: a visitor's browser remembers where /sermons/audio/…
 * sent it for an hour
 */
export const LEFTOVER_KEPT = 24 * 60 * 60_000

/** The copy a recording was given, as its `cleaned` fields keep it */
export type CleanedCopy = MadeCopy & { file: string; madeFrom: string }

type Cleaning = NonNullable<SermonAudio['cleaning']>

export const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString()

/** That a time is empty or has passed */
export const passed = (field: string): Where => ({
  or: [{ [field]: { exists: false } }, { [field]: { less_than_equal: new Date().toISOString() } }],
})

/**
 * Writes to a recording in one step, only where `where` still holds, and returns it as it then is,
 * or null if it didn't. Straight to the database: no hooks run, and it isn't an edit, so its
 * updatedAt stays.
 */
export const writeWhere = (
  payload: Payload,
  id: SermonAudio['id'],
  where: Where,
  data: { cleaned?: CleanedCopy; cleaning?: Cleaning },
): Promise<SermonAudio | null> =>
  payload.db.updateOne({
    collection: 'sermon-audio',
    where: { and: [{ id: { equals: id } }, where] },
    data: { ...data, updatedAt: null },
    options: { atomic: true },
  })

/**
 * Claims the recording `found`, unless someone holds it or `where` no longer holds, for `lasts`
 * milliseconds, noting `cleaning` too. Returns it as it then is, so nothing that changed since
 * `found` is missed, and the name for its copy.
 */
export async function claimRecording(
  payload: Payload,
  found: Pick<SermonAudio, 'id' | 'cleaning'>,
  { lasts, where, cleaning }: { lasts: number; where?: Where; cleaning: Cleaning },
): Promise<{ recording: SermonAudio; file: string } | undefined> {
  const file = newCleanedFile()
  const leftover = found.cleaning?.leftover
  const recording = await writeWhere(
    payload,
    found.id,
    {
      and: [
        passed('cleaning.runningUntil'),
        // The one deleted below
        { 'cleaning.leftover': leftover ? { equals: leftover } : { exists: false } },
        ...(where ? [where] : []),
      ],
    },
    {
      cleaning: {
        ...cleaning,
        runningUntil: fromNow(lasts),
        progress: null,
        leftover: file,
        leftoverUntil: fromNow(LEFTOVER_KEPT),
      },
    },
  )
  if (!recording) return undefined
  if (leftover) await removeCleanedFile(payload, leftover)
  return { recording, file }
}

/**
 * That a recording is still held by whoever is making `file`. Even past its time, if nobody took it
 * over meanwhile.
 */
export const held = (file: string): Where => ({
  and: [{ 'cleaning.leftover': { equals: file } }, { 'cleaning.runningUntil': { exists: true } }],
})

/** What the end of a claim empties, however it ends */
const RELEASED = { runningUntil: null, progress: null }

/** Pushes the claim on `file` forward by `lasts`, noting `cleaning`. Null if it was lost. */
export const renewClaim = (
  payload: Payload,
  id: SermonAudio['id'],
  file: string,
  { lasts, cleaning }: { lasts: number; cleaning: Cleaning },
) =>
  writeWhere(payload, id, held(file), { cleaning: { ...cleaning, runningUntil: fromNow(lasts) } })

/** Ends the claim on `file` without its copy, noting `cleaning`. Null if it was lost already. */
export const releaseClaim = (
  payload: Payload,
  id: SermonAudio['id'],
  file: string,
  cleaning?: Cleaning,
) => writeWhere(payload, id, held(file), { cleaning: { ...cleaning, ...RELEASED } })

/**
 * Puts the finished copy `file` in use and ends its claim, in one write, so there's never a moment
 * with half of one. Null if the claim was lost. The copy it replaces, if any, becomes the leftover.
 */
export const putInUse = (
  payload: Payload,
  /** As it was when the copy was made from it, or since */
  recording: SermonAudio,
  file: string,
  copy: MadeCopy,
  cleaning?: Cleaning,
) => {
  const replaced = recording.cleaned?.file ?? null
  return writeWhere(payload, recording.id, held(file), {
    cleaned: { file, madeFrom: soundKey(recording), ...copy },
    cleaning: {
      ...cleaning,
      ...RELEASED,
      due: false,
      tries: 0,
      nextTryAt: null,
      error: null,
      leftover: replaced,
      leftoverUntil: replaced ? fromNow(LEFTOVER_KEPT) : null,
    },
  })
}
