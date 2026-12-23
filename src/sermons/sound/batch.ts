// Cleans up the recordings that have no up-to-date copy, several at once, from an admin's computer
// (scripts/clean-up-recordings.ts), with the same cleanUpRecording as the site. Safe to stop and
// run again: it goes by what each recording's copy was made from, and whether that copy is still in
// storage, so it also makes them all again after RECIPE is raised, and repairs a database restored
// from an older dump.
import { mkdtemp, rm } from 'fs/promises'
import os from 'os'
import path from 'path'
import type { Payload } from 'payload'

import type { SermonAudio } from '@/payload-types'

import { audioExtension } from '../urls'
import { cleanUpRecording } from './cleanUp'
import { originalKey, soundKey, trimOf } from './inUse'
import { type Heard, listenTo, PlainError } from './make'
import { type RecordingStore, recordingStore } from './store'

/**
 * Why the database and the recordings' storage may not be one site's, or nothing if they may. The
 * site's are named alike (main.bicep): pg-<letters> or pg-staging-<letters>, and staud<letters>.
 * Mixed, one site's recordings would get copies that are in the other's storage.
 */
export function siteMismatch(
  databaseUrl: string | undefined,
  storageConnectionString: string | undefined,
): string | undefined {
  const { database, storage } = siteNames(databaseUrl, storageConnectionString)
  const azureDatabase = Boolean(database?.endsWith('.postgres.database.azure.com'))
  const siteStorage = Boolean(storage?.startsWith('staud'))
  if (!azureDatabase && !siteStorage) return
  const server = database?.split('.')[0]
  if (azureDatabase && siteStorage && server?.endsWith(`-${storage!.slice('staud'.length)}`)) return
  return (
    `The database (${server ?? 'on this computer'}) and the recordings’ storage ` +
    `(${storage ?? 'a folder on this computer'}) aren’t the same site’s: set DATABASE_URL and ` +
    'AZURE_AUDIO_CONNECTION_STRING from the same web app.'
  )
}

/** The database server's name and the storage account's, without anything secret */
export function siteNames(
  databaseUrl: string | undefined,
  storageConnectionString: string | undefined,
): { database: string | undefined; storage: string | undefined } {
  let database: string | undefined
  try {
    database = new URL(databaseUrl ?? '').hostname || undefined
  } catch {
    // Not a server's address
  }
  const [, storage] = /(?:^|;)AccountName=([^;]+)/i.exec(storageConnectionString ?? '') ?? []
  return { database, storage }
}

/** What happened to one recording */
export type BatchOutcome =
  /** With the copy it was given */
  | { result: 'made'; recording: SermonAudio }
  /** A dry run: what listening to it found */
  | { result: 'heard'; recording: SermonAudio; heard: Heard }
  /** With the reason in plain words */
  | { result: 'failed'; recording: SermonAudio; error: string }
  /** Left alone: see CleanUpResult */
  | { result: 'gone' | 'busy' | 'changed'; recording: SermonAudio }

export type BatchOptions = {
  /** Only listens to each, and writes nothing */
  dryRun?: boolean
  /** The most recordings to take */
  limit?: number
  /** Just this one, whether or not it needs a copy */
  recording?: number
  /** How many at once */
  jobs?: number
  /** Stops it, releasing what it was working on */
  signal?: AbortSignal
  /** Given how many it's about to take, before the first */
  onStart?: (count: number) => void
  onOutcome?: (outcome: BatchOutcome) => void
}

/** Whether the copy this recording has, if any, is up to date and still in storage */
const needsCopy = async (store: RecordingStore, audio: SermonAudio): Promise<boolean> =>
  !audio.cleaned?.file ||
  audio.cleaned.madeFrom !== soundKey(audio) ||
  !(await store.has(audio.cleaned.file))

/** The recordings to work on, newest first */
async function chooseRecordings(
  payload: Payload,
  { limit = Infinity, recording, signal }: BatchOptions,
): Promise<SermonAudio[]> {
  // Straight from the database, as cleanUpRecording reads them
  const { docs } = await payload.db.find<SermonAudio>({
    collection: 'sermon-audio',
    where: recording === undefined ? {} : { id: { equals: recording } },
    sort: '-createdAt',
    limit: 0,
    pagination: false,
  })
  if (recording !== undefined) {
    if (!docs.length) throw new Error(`There’s no recording ${recording}`)
    return docs
  }
  const store = recordingStore(payload)
  const chosen: SermonAudio[] = []
  for (const audio of docs) {
    if (chosen.length >= limit || signal?.aborted) break
    if (audio.filename && (await needsCopy(store, audio))) chosen.push(audio)
  }
  return chosen
}

/** The first step of cleaning it up, on a copy of the original that's deleted after */
async function listen(
  payload: Payload,
  recording: SermonAudio,
  signal?: AbortSignal,
): Promise<Heard> {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'cbc-recording-'))
  try {
    const from = path.join(folder, `original${audioExtension(recording.filename)}`)
    await recordingStore(payload).download(originalKey(recording), from, signal)
    signal?.throwIfAborted()
    return await listenTo(from, trimOf(recording.sound, recording.duration), { signal })
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** What happens to one recording, or nothing if it was stopped */
async function takeOne(
  payload: Payload,
  recording: SermonAudio,
  { dryRun, signal }: BatchOptions,
): Promise<BatchOutcome | undefined> {
  try {
    if (dryRun) {
      if (!recording.filename) return { result: 'gone', recording }
      return { result: 'heard', recording, heard: await listen(payload, recording, signal) }
    }
    // A failure isn't kept: it's left for the next run, so a dropped connection can't hand the
    // server hundreds of retries
    const done = await cleanUpRecording(payload, recording.id, { keepFailure: false, signal })
    if (done.result === 'stopped') return
    if (done.result === 'failed') return { result: 'failed', recording, error: done.error }
    if (done.result !== 'made') return { result: done.result, recording }
    const cleaned = { ...recording.cleaned, ...done.cleaned }
    return { result: 'made', recording: { ...recording, cleaned } }
  } catch (err) {
    if (signal?.aborted) return
    if (err instanceof PlainError) return { result: 'failed', recording, error: err.message }
    payload.logger.error({ err, msg: `Couldn’t clean up recording ${recording.id}` })
    return { result: 'failed', recording, error: 'Something went wrong: see above.' }
  }
}

/** Cleans up the recordings that need it, `jobs` at a time, and says how each went */
export async function cleanUpBatch(
  payload: Payload,
  options: BatchOptions = {},
): Promise<BatchOutcome[]> {
  const { jobs = 1, signal, onStart, onOutcome } = options
  const waiting = await chooseRecordings(payload, options)
  onStart?.(waiting.length)
  const outcomes: BatchOutcome[] = []
  const work = async () => {
    let recording: SermonAudio | undefined
    while (!signal?.aborted && (recording = waiting.shift())) {
      const outcome = await takeOne(payload, recording, options)
      if (!outcome) continue
      outcomes.push(outcome)
      onOutcome?.(outcome)
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs, waiting.length) }, work))
  return outcomes
}
