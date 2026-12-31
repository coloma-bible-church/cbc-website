// Makes recordings' cleaned-up copies on the server and puts them in use. The site does one at a
// time (cleanUpNext), a little after a save asks for one (./hooks), so that the editor's own browser
// can take it first (./browserEndpoints), or once that browser lets go of it, and on its timer
// (./task). The batch does several (scripts/clean-up-recordings.ts). Both use cleanUpRecording, and
// whoever works on a recording claims it first (./claim).
import { mkdtemp, rm } from 'fs/promises'
import { revalidateTag } from 'next/cache'
import os from 'os'
import path from 'path'
import type { Payload } from 'payload'

import { retryDelay } from '@/bulletins/preview/make'
import type { SermonAudio } from '@/payload-types'
import { afterResponse } from '@/utilities/afterResponse'
import { SERMONS_TAG } from '@/utilities/cacheTags'

import { audioExtension } from '../urls'
import {
  claimRecording,
  fromNow,
  passed,
  putInUse,
  releaseClaim,
  renewClaim,
  writeWhere,
} from './claim'
import { originalKey, trimOf } from './inUse'
import { makeCleanedCopy, PlainError } from './make'
import { recordingStore, removeCleanedFile } from './store'

/** How long the server's claim lasts unless it's pushed forward, which happens every BEAT */
export const CLAIM = 5 * 60_000
/** Often, since each also saves how far the work is, for the admin to show */
export const BEAT = 10_000
/** The longest one try may take, in beats: 90 minutes */
export const MOST_BEATS = 540

const SITE_FAULT = 'Something went wrong on the website’s side.'

export type CleanUpResult =
  /** With the copy, as the recording now has it */
  | { result: 'made'; cleaned: SermonAudio['cleaned'] }
  /**
   * gone: deleted, or has no file. busy: someone else is on it. changed: it was changed, replaced,
   * deleted or taken over meanwhile. stopped: `signal` stopped it.
   */
  | { result: 'gone' | 'busy' | 'changed' | 'stopped' }
  /** With the reason in plain words */
  | { result: 'failed'; error: string }

const LOST = new Error('The recording was changed, replaced, deleted or taken over')

/**
 * Pushes the claim on `file` forward every BEAT. `signal` aborts once it's lost, or has taken too
 * long.
 */
function keepClaim(payload: Payload, id: SermonAudio['id'], file: string) {
  const stop = new AbortController()
  let progress: number | null = null
  let picture: Promise<void> | undefined
  let beats = 0
  const renew = async (found: Pick<NonNullable<SermonAudio['cleaning']>, 'waveform'> = {}) => {
    try {
      const cleaning = { progress, ...found }
      if (!(await renewClaim(payload, id, file, { lasts: CLAIM, cleaning }))) stop.abort(LOST)
    } catch (err) {
      // The claim outlasts a few missed ones
      payload.logger.warn({ err, msg: `Couldn’t renew the claim on recording ${id}` })
    }
  }
  const timer = setInterval(() => {
    if (++beats >= MOST_BEATS) stop.abort(new PlainError('It took too long.'))
    else void renew()
  }, BEAT)
  return {
    signal: stop.signal,
    /** Notes how far the work is, from 0 to 100, for the next beat to save */
    noteProgress: (percent: number) => {
      progress = percent
    },
    /** Saves the recording's picture at once, for the admin to show while the work goes on */
    saveWaveform: (waveform: number[]) => {
      picture = renew({ waveform })
    },
    /** Once the picture is saved: the claim's end would leave it out */
    pictureSaved: () => picture,
    /** Stops pushing it forward. A push that comes after the claim's end does nothing. */
    drop: () => clearInterval(timer),
  }
}

/**
 * Makes a cleaned-up copy of recording `id`, whether or not it has one, and puts it in use in one
 * write, so there's never a moment with half of one. Never throws for a failure: it's logged, and
 * noted on the recording for the admin and the next try, unless `keepFailure` is off, which leaves
 * the recording as it was, but for its picture. `signal` stops it, leaving the recording the same way.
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

  const { tries, nextTryAt } = found.cleaning ?? {}
  const attempt = (tries ?? 0) + 1
  // Noted as if it will fail, so whatever stops it, the next try waits its turn
  const cleaning = { tries: attempt, nextTryAt: fromNow(retryDelay(attempt)) }
  const claimed = await claimRecording(payload, found, { lasts: CLAIM, cleaning })
  if (!claimed) return { result: 'busy' }

  const { recording, file } = claimed
  const claim = keepClaim(payload, id, file)
  const signal = asked ? AbortSignal.any([claim.signal, asked]) : claim.signal
  const about = { recording: id, file: recording.filename }
  let folder: string | undefined
  // Whether the write that puts the copy in use has been tried: from then on the copy may be in
  // use, even if the write seemed to fail, so it isn't deleted
  let settled = false
  try {
    folder = await mkdtemp(path.join(os.tmpdir(), 'cbc-recording-'))
    const from = path.join(folder, `original${audioExtension(recording.filename)}`)
    const to = path.join(folder, 'cleaned.mp3')
    const store = recordingStore(payload)
    payload.logger.info({ msg: `Cleaning up a recording (try ${attempt})`, ...about })
    await store.download(originalKey(recording), from, signal)
    signal.throwIfAborted()
    const trim = trimOf(recording.sound, recording.duration)
    const copy = await makeCleanedCopy(from, to, trim, {
      signal,
      onWaveform: claim.saveWaveform,
      onProgress: claim.noteProgress,
    })
    await store.upload(to, file, signal)
    await claim.pictureSaved()
    signal.throwIfAborted()

    settled = true
    const inUse = await putInUse(payload, recording, file, copy)
    if (!inUse) {
      await removeCleanedFile(payload, file)
      return { result: 'changed' }
    }
    payload.logger.info({ msg: 'Cleaned up a recording', ...about, ...copy })
    return { result: 'made', cleaned: inUse.cleaned }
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
    const asBefore = { tries: tries ?? null, nextTryAt: nextTryAt ?? null }
    try {
      const note = stopped || !keepFailure ? asBefore : { due: true, error }
      if (!(await releaseClaim(payload, id, file, note))) return { result: 'changed' }
    } catch (releaseError) {
      // The claim runs out by itself
      payload.logger.error({ err: releaseError, msg: 'Couldn’t release a recording', ...about })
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

/** cleanUpNext, once it's its turn. If it ever threw, no later call would have a turn. */
async function doNext(payload: Payload): Promise<void> {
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
  }
}

// One at a time in this process: the server has one core, and pages come first
let last = Promise.resolve()

/**
 * Deletes the files whose time is up, then makes the copy of the newest recording that's due one,
 * if any and if nobody holds it. One a call, so the pages, which are told once it's done, show each
 * as it's ready. A call made while another works waits its turn, and then looks. Never throws.
 */
export const cleanUpNext = (payload: Payload): Promise<void> =>
  (last = last.then(() => doNext(payload)))

/** So that whatever time was agreed on has surely passed when it's looked at */
const MARGIN = 500

/**
 * Once the request has been answered, and `wait` has passed, looks for a recording to clean up. The
 * one way the server starts, but for its timer: after a save, in case no browser takes it (./hooks);
 * and after a browser's claim, each of its check-ins, and when it lets go (./browserEndpoints).
 * Outside a request, as in a script, it does nothing: the work waits for the timer.
 */
export function lookAfter(payload: Payload, wait = 0): void {
  afterResponse(async () => {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait + MARGIN))
    await cleanUpNext(payload)
  })
}
