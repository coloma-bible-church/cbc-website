// Makes recordings' cleaned-up copies and puts them in use. The site's timer does one at a time
// (./task, cleanUpNext), and the batch several (scripts/clean-up-recordings.ts), both with
// cleanUpRecording.
//
// Several may want the same recording at once: the batch, the site, and, during a deploy, the site's
// next build. So whoever works on one first claims it, until a time a few minutes off
// (`cleaning.runningUntil`), and pushes that time forward while it works. Whatever kills it, the
// time soon passes, and the recording is free again. The time is also proof: every later write goes
// through only where it's still the one this worker wrote last, so once a recording is changed,
// replaced, deleted or taken over, nothing its old worker does can touch it.
//
// Every file is named in the database (`cleaning.leftover`) before it's written, so one that's left
// behind is deleted later without anything having to search the storage.
import { mkdtemp, rm } from 'fs/promises'
import { revalidateTag } from 'next/cache'
import os from 'os'
import path from 'path'
import type { Payload, Where } from 'payload'

import { retryDelay } from '@/bulletins/preview/make'
import type { SermonAudio } from '@/payload-types'
import { SERMONS_TAG } from '@/utilities/cacheTags'

import { audioExtension } from '../urls'
import { originalKey, soundKey, trimOf } from './inUse'
import { type MadeCopy, makeCleanedCopy, PlainError } from './make'
import { newCleanedFile, recordingStore, removeCleanedFile } from './store'

const MINUTE = 60_000
/** How long a claim lasts unless it's pushed forward, which happens every BEAT */
export const CLAIM = 5 * MINUTE
export const BEAT = MINUTE
/** The longest one try may take, in beats: 90 minutes */
export const MOST_BEATS = 90
/**
 * How long a file that isn't in use stays: a visitor's browser remembers where /sermons/audio/…
 * sent it for an hour
 */
export const LEFTOVER_KEPT = 24 * 60 * MINUTE

const SITE_FAULT = 'Something went wrong on the website’s side.'

/** The copy a recording was given, as its `cleaned` fields keep it */
export type CleanedCopy = MadeCopy & { file: string; madeFrom: string }

export type CleanUpResult =
  | { result: 'made'; cleaned: CleanedCopy }
  /**
   * gone: deleted, or has no file. busy: someone else is on it. changed: it was changed, replaced,
   * deleted or taken over meanwhile. stopped: `signal` stopped it.
   */
  | { result: 'gone' | 'busy' | 'changed' | 'stopped' }
  /** With the reason in plain words */
  | { result: 'failed'; error: string }

const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString()

/** That a time is empty or has passed */
const passed = (field: string): Where => ({
  or: [{ [field]: { exists: false } }, { [field]: { less_than_equal: new Date().toISOString() } }],
})

/**
 * Writes to a recording in one step, only where `where` still holds, and returns it as it then is,
 * or null if it didn't. Straight to the database: no hooks run, and it isn't an edit, so its
 * updatedAt stays.
 */
const writeWhere = (
  payload: Payload,
  id: SermonAudio['id'],
  where: Where,
  data: { cleaned?: CleanedCopy; cleaning?: SermonAudio['cleaning'] },
): Promise<SermonAudio | null> =>
  payload.db.updateOne({
    collection: 'sermon-audio',
    where: { and: [{ id: { equals: id } }, where] },
    data: { ...data, updatedAt: null },
    options: { atomic: true },
  })

const heldUntil = (until: string): Where => ({ 'cleaning.runningUntil': { equals: until } })

const LOST = new Error('The recording was changed, replaced, deleted or taken over')

/** Pushes a claim forward every minute. `signal` aborts once it's lost, or has taken too long. */
function keepClaim(payload: Payload, id: SermonAudio['id'], claimedUntil: string) {
  const stop = new AbortController()
  let until = claimedUntil
  let beats = 0
  let beating = Promise.resolve()
  const beat = async () => {
    const next = fromNow(CLAIM)
    try {
      if (await writeWhere(payload, id, heldUntil(until), { cleaning: { runningUntil: next } })) {
        until = next
      } else stop.abort(LOST)
    } catch (err) {
      // The claim outlasts a few missed ones
      payload.logger.warn({ err, msg: `Couldn’t renew the claim on recording ${id}` })
    }
  }
  const timer = setInterval(() => {
    if (++beats >= MOST_BEATS) stop.abort(new PlainError('It took too long.'))
    else beating = beating.then(beat)
  }, BEAT)
  return {
    signal: stop.signal,
    /** Ends the claim with one last write, which must empty runningUntil. False if it was lost. */
    finish: async (data: Parameters<typeof writeWhere>[3]): Promise<boolean> => {
      clearInterval(timer)
      await beating
      return Boolean(await writeWhere(payload, id, heldUntil(until), data))
    },
    drop: () => clearInterval(timer),
  }
}

/**
 * Makes a cleaned-up copy of recording `id`, whether or not it has one, and puts it in use in one
 * write, so there's never a moment with half of one. Never throws for a failure: it's logged, and
 * noted on the recording for the admin and the next try, unless `keepFailure` is off, which leaves
 * the recording as it was. `signal` stops it, leaving the recording as it was too.
 */
export async function cleanUpRecording(
  payload: Payload,
  id: SermonAudio['id'],
  { keepFailure = true, signal: asked }: { keepFailure?: boolean; signal?: AbortSignal } = {},
): Promise<CleanUpResult> {
  if (asked?.aborted) return { result: 'stopped' }
  const found = await payload.db.findOne<SermonAudio>({
    collection: 'sermon-audio',
    where: { id: { equals: id } },
  })
  if (!found?.filename) return { result: 'gone' }

  const file = newCleanedFile()
  const { leftover, tries, nextTryAt } = found.cleaning ?? {}
  const until = fromNow(CLAIM)
  const attempt = (tries ?? 0) + 1
  // As it is once claimed, so nothing changed since `found` is missed
  const recording = await writeWhere(
    payload,
    id,
    {
      and: [
        passed('cleaning.runningUntil'),
        // The one deleted below
        { 'cleaning.leftover': leftover ? { equals: leftover } : { exists: false } },
      ],
    },
    {
      cleaning: {
        runningUntil: until,
        // Noted as if it will fail, so whatever stops it, the next try waits its turn
        tries: attempt,
        nextTryAt: fromNow(retryDelay(attempt)),
        leftover: file,
        leftoverUntil: fromNow(LEFTOVER_KEPT),
      },
    },
  )
  if (!recording) return { result: 'busy' }

  const claim = keepClaim(payload, id, until)
  const signal = asked ? AbortSignal.any([claim.signal, asked]) : claim.signal
  const about = { recording: id, file: recording.filename }
  let folder: string | undefined
  // Whether the write that puts the copy in use has been tried: from then on the copy may be in
  // use, even if the write seemed to fail, so it isn't deleted
  let settled = false
  try {
    if (leftover) await removeCleanedFile(payload, leftover)
    folder = await mkdtemp(path.join(os.tmpdir(), 'cbc-recording-'))
    const from = path.join(folder, `original${audioExtension(recording.filename)}`)
    const to = path.join(folder, 'cleaned.mp3')
    const store = recordingStore(payload)
    payload.logger.info({ msg: `Cleaning up a recording (try ${attempt})`, ...about })
    await store.download(originalKey(recording), from, signal)
    signal.throwIfAborted()
    const trim = trimOf(recording.sound, recording.duration)
    const copy = await makeCleanedCopy(from, to, trim, signal)
    await store.upload(to, file, signal)
    signal.throwIfAborted()

    const cleaned = { file, madeFrom: soundKey(recording), ...copy }
    const replaced = recording.cleaned?.file ?? null
    settled = true
    const inUse = await claim.finish({
      cleaned,
      cleaning: {
        due: false,
        tries: 0,
        runningUntil: null,
        nextTryAt: null,
        error: null,
        leftover: replaced,
        leftoverUntil: replaced ? fromNow(LEFTOVER_KEPT) : null,
      },
    })
    if (!inUse) {
      await removeCleanedFile(payload, file)
      return { result: 'changed' }
    }
    payload.logger.info({ msg: 'Cleaned up a recording', ...about, ...copy })
    return { result: 'made', cleaned }
  } catch (err) {
    if (!settled) await removeCleanedFile(payload, file)
    const reason = signal.aborted ? signal.reason : err
    if (reason === LOST) return { result: 'changed' }
    const stopped = Boolean(asked?.aborted)
    const error = reason instanceof PlainError ? reason.message : SITE_FAULT
    if (!stopped) {
      payload.logger.error({
        err: reason,
        msg: `Couldn’t clean up a recording (try ${attempt}). ${error}`,
        ...about,
      })
    }
    const asBefore = { runningUntil: null, tries: tries ?? null, nextTryAt: nextTryAt ?? null }
    try {
      const ours = await claim.finish({
        cleaning: stopped || !keepFailure ? asBefore : { runningUntil: null, due: true, error },
      })
      if (!ours) return { result: 'changed' }
    } catch (finishError) {
      // The claim runs out by itself
      payload.logger.error({ err: finishError, msg: 'Couldn’t release a recording', ...about })
    }
    return stopped ? { result: 'stopped' } : { result: 'failed', error }
  } finally {
    claim.drop()
    if (folder) await rm(folder, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** Deletes the files whose time not in use is up */
async function deleteLeftovers(payload: Payload): Promise<void> {
  const { docs } = await payload.find({
    collection: 'sermon-audio',
    where: {
      and: [
        { 'cleaning.leftover': { exists: true } },
        { 'cleaning.leftoverUntil': { less_than_equal: new Date().toISOString() } },
      ],
    },
    select: { cleaning: true },
    depth: 0,
    pagination: false,
  })
  for (const { id, cleaning } of docs) {
    const leftover = cleaning?.leftover
    if (!leftover || !(await removeCleanedFile(payload, leftover))) continue
    await writeWhere(
      payload,
      id,
      { 'cleaning.leftover': { equals: leftover } },
      { cleaning: { leftover: null, leftoverUntil: null } },
    )
  }
}

// One at a time in this process: the server has one core, and pages come first
let working = false

/**
 * What the timer does (./task): deletes the files whose time is up, then makes the copy of the
 * newest recording that's due one, if any. One a call, so the pages, which are told once it's
 * done, show each as it's ready. Never throws.
 */
export async function cleanUpNext(payload: Payload): Promise<void> {
  if (working) return
  working = true
  try {
    await deleteLeftovers(payload)
    const {
      docs: [next],
    } = await payload.find({
      collection: 'sermon-audio',
      where: {
        and: [
          { 'cleaning.due': { equals: true } },
          { filename: { exists: true } },
          passed('cleaning.nextTryAt'),
          passed('cleaning.runningUntil'),
        ],
      },
      sort: '-createdAt',
      select: { filename: true },
      depth: 0,
      limit: 1,
      pagination: false,
    })
    if (!next) return
    const { result } = await cleanUpRecording(payload, next.id)
    if (result === 'made') revalidateTag(SERMONS_TAG, { expire: 0 })
  } catch (err) {
    payload.logger.error({ err, msg: 'Couldn’t look for recordings to clean up' })
  } finally {
    working = false
  }
}
