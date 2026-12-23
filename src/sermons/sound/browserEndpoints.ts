// What an editor's browser asks while it cleans up a recording in the server's place: for a saved
// recording, by the bytes it has or by its number (claim), every few seconds whether it may go on
// (check-in), and at the end that its copy be used (finish). It holds the recording as the server's
// worker would (./claim), but for a minute at a time. Whenever it lets go, goes quiet, or its copy
// can't be used, the server does the work (lookAfter). ./handOver says what's sent and answered.
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { parseBuffer } from 'music-metadata'
import { revalidateTag } from 'next/cache'
import os from 'os'
import path from 'path'
import { type Endpoint, Forbidden, type Payload, type PayloadRequest, type Where } from 'payload'

import { canEdit } from '@/access/roles'
import type { SermonAudio } from '@/payload-types'
import { SERMONS_TAG } from '@/utilities/cacheTags'

import { claimRecording, held, passed, putInUse, releaseClaim, renewClaim } from './claim'
import { lookAfter } from './cleanUp'
import {
  BROWSER_CLAIM,
  type CheckInAnswer,
  type CheckInSent,
  type ClaimAnswer,
  type ClaimSent,
  CLEAN_UP_PATHS,
  type FinishAnswer,
  type FinishSent,
  MOST_WHY,
  printOf,
} from './handOver'
import { originalKey, soundKey, type Trim, trimOf } from './inUse'
import { RECIPE } from './recipe'
import { sameTrim } from './status'
import { isCleanedFile, recordingStore, type RecordingStore, removeCleanedFile } from './store'

/** The most a body may be, in bytes: the largest, a finish with its picture, is under 3,000 */
const MOST_SENT = 20_000
/** The most numbers a recording's picture has (waveformOf) */
const MOST_POINTS = 600
/** The largest id the database can look for: a larger one would be an error of its own */
const MOST_ID = 2 ** 31 - 1

const between = (value: unknown, least: number, most: number): value is number =>
  typeof value === 'number' && value >= least && value <= most
const whole = (value: unknown, least = 0, most = Number.MAX_SAFE_INTEGER): value is number =>
  Number.isInteger(value) && between(value, least, most)

type Fields = Record<string, unknown>
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isTrim = (value: unknown): value is Trim =>
  isFields(value) &&
  [value.start, value.end].every(
    (seconds) => seconds === undefined || between(seconds, 0, Number.MAX_SAFE_INTEGER),
  )
const isWaveform = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length <= MOST_POINTS &&
  value.every((height) => whole(height, 0, 100))
const isLoudness = (value: unknown): value is number => between(value, -200, 200)

const isClaimed = ({ id, claim }: Fields) => whole(id, 1, MOST_ID) && isCleanedFile(claim)

const isClaimSent = (sent: Fields): sent is ClaimSent =>
  sent.id !== undefined
    ? whole(sent.id, 1, MOST_ID) && typeof sent.sound === 'string'
    : whole(sent.recipe) &&
      whole(sent.size, 1) &&
      typeof sent.print === 'string' &&
      /^[0-9a-f]{64}$/.test(sent.print) &&
      isTrim(sent.trim)

const isCheckInSent = (sent: Fields): sent is CheckInSent =>
  isClaimed(sent) &&
  (sent.leaving === undefined
    ? between(sent.progress, 0, 100) && (sent.waveform === undefined || isWaveform(sent.waveform))
    : typeof sent.leaving === 'string' && sent.leaving.length <= MOST_WHY)

const isFinishSent = (sent: Fields): sent is FinishSent =>
  isClaimed(sent) &&
  whole(sent.recipe) &&
  whole(sent.filesize, 1) &&
  isLoudness(sent.loudnessBefore) &&
  isLoudness(sent.loudnessAfter) &&
  typeof sent.noiseReduced === 'boolean' &&
  isWaveform(sent.waveform)

const refuse = (status: number, error: string) => Response.json({ error }, { status })

/**
 * A POST endpoint for accounts whose roles change recordings, the collection's own rule for that. A
 * body is read as JSON whatever type it's sent as, since a page that's closing can only send text
 * (navigator.sendBeacon).
 */
const post = <Sent extends object, Answer extends object>(
  endpoint: string,
  isSent: (sent: Fields) => sent is Fields & Sent,
  answer: (req: PayloadRequest, sent: Sent) => Promise<Answer>,
): Endpoint => ({
  path: endpoint,
  method: 'post',
  handler: async (req) => {
    if (!canEdit(req.user, 'sermon-audio')) throw new Forbidden(req.t)
    // Turned away unread when the browser says it's too big, and once read when it didn't say
    const declared = Number(req.headers.get('content-length'))
    const body = declared > MOST_SENT ? undefined : await req.text?.().catch(() => '')
    if (body === undefined || body.length > MOST_SENT) return refuse(413, 'Too much was sent')
    let sent: unknown
    try {
      sent = JSON.parse(body)
    } catch {
      // Not JSON: refused below
    }
    if (!isFields(sent) || !isSent(sent)) return refuse(400, 'That isn’t what a browser sends')
    return Response.json(await answer(req, sent))
  },
})

/** What a log line says a request is about */
const about = (req: PayloadRequest, recording: number) => ({ recording, user: req.user?.id })

/**
 * Whether a recording has what the browser would make its copy from: the file and the trim, and the
 * same recipe. A page opened before a deploy may have another, and its copy wouldn't be the server's.
 */
async function isAskedFor(
  { part }: Pick<RecordingStore, 'part'>,
  found: SermonAudio,
  sent: ClaimSent,
): Promise<boolean> {
  if (sent.id !== undefined) return soundKey(found) === sent.sound
  const { recipe, size, print, trim } = sent
  if (recipe !== RECIPE || !sameTrim(trimOf(found.sound, found.duration), trim)) return false
  return (await printOf(size, (from, to) => part(originalKey(found), from, to))) === print
}

/**
 * Gives a browser a recording that's waiting to be cleaned up, saved with the file and the trim it
 * has. It goes by the file's bytes where the browser has the file, since it may never be told the
 * recording's number: a sermon's drawer closes once it's saved. A page that has the recording open
 * without its file asks by number, and downloads the file once it holds the recording.
 */
const claim = post(CLEAN_UP_PATHS.claim, isClaimSent, async (req, sent): Promise<ClaimAnswer> => {
  const { payload } = req
  const store = recordingStore(payload)
  const due: Where = { 'cleaning.due': { equals: true } }
  const { docs } = await payload.find({
    collection: 'sermon-audio',
    where: {
      and: [
        due,
        passed('cleaning.runningUntil'),
        { filename: { exists: true } },
        sent.id !== undefined ? { id: { equals: sent.id } } : { filesize: { equals: sent.size } },
      ],
    },
    sort: '-updatedAt',
    depth: 0,
    limit: 5,
    pagination: false,
  })
  for (const found of docs) {
    // The finished copy's length is checked against the recording's
    if (!found.duration || !(await isAskedFor(store, found, sent))) continue
    const claimed = await claimRecording(payload, found, {
      lasts: BROWSER_CLAIM,
      // Not if a save changed it meanwhile
      where: { and: [due, { updatedAt: { equals: found.updatedAt } }] },
      // So the server can start as soon as the browser lets go
      cleaning: { nextTryAt: null },
    })
    if (!claimed) continue
    const { file } = claimed
    lookAfter(payload, BROWSER_CLAIM)
    payload.logger.info({
      msg: 'A browser is cleaning up a recording',
      ...about(req, found.id),
      file,
    })
    return { id: found.id, claim: file, uploadTo: await store.uploadURL(file) }
  }
  return {}
})

/**
 * Keeps a browser's claim for another minute, saving how far it is, or ends it when it's leaving.
 * Each one that still holds has the server look a minute later, which finds nothing if another came
 * meanwhile. So nothing has to watch a claim, and a restart loses nothing.
 */
const checkIn = post(
  CLEAN_UP_PATHS.checkIn,
  isCheckInSent,
  async (req, sent): Promise<CheckInAnswer> => {
    const { payload } = req
    const { id, claim: file } = sent
    if (sent.leaving !== undefined) {
      if (await releaseClaim(payload, id, file)) {
        const msg = `A browser let go of a recording: ${sent.leaving}`
        payload.logger.info({ msg, ...about(req, id), file })
        lookAfter(payload)
      }
      return { held: false }
    }
    const { progress, waveform } = sent
    const cleaning = { progress, ...(waveform && { waveform }) }
    if (!(await renewClaim(payload, id, file, { lasts: BROWSER_CLAIM, cleaning }))) {
      return { held: false }
    }
    lookAfter(payload, BROWSER_CLAIM)
    return { held: true }
  },
)

/** How much of a copy is read to check it, in bytes. FFmpeg puts an MP3's length at the start. */
const START = 64 * 1024

/**
 * Checks that a browser's copy is an MP3 of the right length, and returns its length in seconds. It
 * goes by the file's size, type and start, which takes a moment: the browser listened to all of it
 * before sending it. Fails with why it can't be used, for the log.
 */
async function lengthOfCopy(
  payload: Payload,
  recording: SermonAudio,
  { claim: file, recipe, filesize }: FinishSent,
): Promise<number> {
  if (recipe !== RECIPE) throw new Error(`It was made with recipe ${recipe}, not ${RECIPE}`)
  const store = recordingStore(payload)
  const { size, type } = await store.about(file)
  if (size !== filesize || type !== 'audio/mpeg') {
    throw new Error(`It’s ${size} bytes of ${type}, not ${filesize} of audio/mpeg`)
  }
  const bytes = await store.part(file, 0, Math.min(size, START))
  const { format } = await parseBuffer(bytes, { mimeType: type, size }, { skipCovers: true })
  if (!/^MPEG (1|2|2\.5) Layer 3$/.test(format.codec ?? '')) {
    throw new Error(`It’s not an MP3 but ${format.codec}`)
  }
  const { start = 0, end = recording.duration ?? 0 } = trimOf(recording.sound, recording.duration)
  const { duration = 0 } = format
  const expected = end - start
  // As the first step allows of a recording's own (./steps)
  if (!(Math.abs(duration - expected) <= Math.max(10, expected * 0.02))) {
    throw new Error(`It’s ${duration} seconds long, not ${expected}`)
  }
  return Math.round(duration)
}

/**
 * For a copy whose claim is over: whether recording `id` uses it. One that no recording names is
 * deleted: every claim makes a new name, so none ever will. It looks at them all, so naming another
 * recording's copy does nothing.
 */
async function settled(req: PayloadRequest, { id, claim: file }: FinishSent): Promise<boolean> {
  const { payload } = req
  const { docs } = await payload.find({
    collection: 'sermon-audio',
    where: {
      or: [{ 'cleaned.file': { equals: file } }, { 'cleaning.leftover': { equals: file } }],
    },
    select: { cleaned: true },
    depth: 0,
    pagination: false,
  })
  if (!docs.length) await removeCleanedFile(payload, file)
  const used = docs.some(({ id: theirs, cleaned }) => theirs === id && cleaned?.file === file)
  const msg = used
    ? 'A browser asked again about its copy, which is in use'
    : 'A browser’s copy came too late'
  payload.logger.info({ msg, ...about(req, id), file })
  return used
}

/**
 * Checks a browser's finished copy and puts it in use. Several calls about the same copy may
 * overlap, since a browser that gets no answer asks again. One write ends the claim, and whichever
 * call made it settles what happens to the file: only the call that ended the claim without putting
 * the copy in use deletes it, as from then on nobody can put it in use. The others go by what the
 * recordings say.
 */
async function takeCopy(req: PayloadRequest, sent: FinishSent): Promise<boolean> {
  const { payload } = req
  const { id, claim: file, filesize, loudnessBefore, loudnessAfter, noiseReduced, waveform } = sent
  const recording = await payload.db.findOne<SermonAudio>({
    collection: 'sermon-audio',
    where: { and: [{ id: { equals: id } }, held(file)] },
  })
  if (!recording) return settled(req, sent)
  try {
    const duration = await lengthOfCopy(payload, recording, sent)
    const copy = { filesize, duration, loudnessBefore, loudnessAfter, noiseReduced }
    if (!(await putInUse(payload, recording, file, copy, { waveform }))) return settled(req, sent)
    payload.logger.info({
      msg: 'Cleaned up a recording, in a browser',
      ...about(req, id),
      file,
      ...copy,
    })
    return true
  } catch (err) {
    payload.logger.warn({ err, msg: 'Couldn’t use a browser’s copy', ...about(req, id), file })
    // If this fails too, the answer is a 500, and the browser asks again
    if (!(await releaseClaim(payload, id, file))) return settled(req, sent)
    await removeCleanedFile(payload, file)
    lookAfter(payload)
    return false
  }
}

const finish = post(
  CLEAN_UP_PATHS.finish,
  isFinishSent,
  async (req, sent): Promise<FinishAnswer> => {
    const used = await takeCopy(req, sent)
    // For an earlier call's too, which may have ended before it got this far
    if (used) revalidateTag(SERMONS_TAG, { expire: 0 })
    return { used }
  },
)

/**
 * PUT …/clean-up/copy?name=…: takes a copy itself where there's no Azure for the browser to send it
 * to, on a developer's computer. Next.js cuts what's sent off at 10 MB there, about 13 minutes.
 */
const copy: Endpoint = {
  path: CLEAN_UP_PATHS.copy,
  method: 'put',
  handler: async (req) => {
    if (process.env.AZURE_AUDIO_CONNECTION_STRING) return refuse(404, 'Not found')
    if (!canEdit(req.user, 'sermon-audio')) throw new Forbidden(req.t)
    const { payload } = req
    const name = req.searchParams.get('name')
    if (!isCleanedFile(name)) return refuse(400, 'That isn’t a cleaned-up copy’s name')
    const { totalDocs } = await payload.count({ collection: 'sermon-audio', where: held(name) })
    if (!totalDocs) return refuse(403, 'No recording is waiting for that copy')
    const folder = await mkdtemp(path.join(os.tmpdir(), 'cbc-copy-'))
    try {
      const from = path.join(folder, 'copy.mp3')
      await writeFile(from, Buffer.from(await req.arrayBuffer!()))
      await recordingStore(payload).upload(from, name)
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
    return new Response(null, { status: 201 })
  },
}

export const browserEndpoints: Endpoint[] = [claim, checkIn, finish, copy]
