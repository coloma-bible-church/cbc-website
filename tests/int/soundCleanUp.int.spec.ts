// @vitest-environment node
// How the server gives a recording its cleaned-up copy: asked for by a save, made by one worker at a
// time, put in use in one write, and never by a worker whose recording has changed. FFmpeg doesn't
// run here (soundFfmpeg does that): making the copy is made up. soundBrowserEndpoints has an editor's
// browser make it instead.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import os from 'os'
import path from 'path'
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { retryDelay } from '@/bulletins/preview/make'
import type { SermonAudio } from '@/payload-types'
import { LEFTOVER_KEPT } from '@/sermons/sound/claim'
import { BEAT, CLAIM, cleanUpNext, cleanUpRecording, MOST_BEATS } from '@/sermons/sound/cleanUp'
import { BROWSER_FIRST } from '@/sermons/sound/handOver'
import { fileInUse, soundKey } from '@/sermons/sound/inUse'
import { makeCleanedCopy, PlainError } from '@/sermons/sound/make'
import { cleanedFileURL, newCleanedFile, recordingStore } from '@/sermons/sound/store'
import { CLEAN_UP_CRON } from '@/sermons/sound/task'
import { startTestPayload } from '../helpers/testPayload'

vi.setConfig({ testTimeout: 60_000 })

// Recordings stored by Payload itself, whatever .env says: nothing here may reach a real Azure
// container. The storage plugins read their settings when the config loads.
vi.hoisted(() => {
  delete process.env.AZURE_AUDIO_CONNECTION_STRING
  delete process.env.AZURE_AUDIO_ACCOUNT_BASEURL
  delete process.env.AZURE_AUDIO_CONTAINER_NAME
  delete process.env.AZURE_STORAGE_CONNECTION_STRING
})

const revalidateTag = vi.hoisted(() => vi.fn())
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag,
}))

// Next.js runs what `after` is given once the response has gone. Here it waits until the test says
// so (runAfterResponse). Outside a request, as in a script, it throws.
const next = vi.hoisted(() => ({ waiting: [] as (() => unknown)[], inRequest: true }))
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: () => unknown) => {
    if (!next.inRequest) throw new Error('`after` was called outside a request scope')
    next.waiting.push(task)
  },
}))
const runAfterResponse = async () => {
  fakeClock()
  while (next.waiting.length) {
    const work = next.waiting.shift()!()
    passTheWait()
    await work
  }
}

/** The clock and the timers that renew a claim or wait, so that a test can move them along */
const fakeClock = () => {
  if (vi.isFakeTimers()) return
  // Clearing them too: PostgreSQL's pool sets one on an idle connection, and takes it off in use
  vi.useFakeTimers({
    toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  })
}
/** Moves the clock past what a save leaves a browser before the server starts */
const passTheWait = () => {
  fakeClock()
  vi.advanceTimersByTime(BROWSER_FIRST + 500)
}
/** Has the server look for work, as its timer does, once a save's wait has passed */
const lookForWork = () => {
  passTheWait()
  return cleanUpNext(payload)
}

vi.mock('@/sermons/sound/make', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/sermons/sound/make')>()),
  makeCleanedCopy: vi.fn(),
}))
const make = vi.mocked(makeCleanedCopy)

const COPY = 'A cleaned-up copy'
const MADE = {
  filesize: COPY.length,
  duration: 8,
  loudnessBefore: -33.2,
  loudnessAfter: -19.02,
  noiseReduced: true,
}
const WAVEFORM = [0, 62, 70, 0]
/** Makes the copy at once */
const makeAtOnce: typeof makeCleanedCopy = async (_from, to, _trim, { onWaveform } = {}) => {
  onWaveform?.(WAVEFORM)
  writeFileSync(to, COPY)
  return MADE
}
/**
 * Makes the copy only when `finish` is called, so a test can do something meanwhile, once `started`,
 * such as `say` how far it is. Stops when told to, as FFmpeg does.
 */
function makeSlowly() {
  let finish = () => {}
  let say: NonNullable<Parameters<typeof makeCleanedCopy>[3]> = {}
  const started = new Promise<void>((nowRunning) => {
    make.mockImplementationOnce(
      (from, to, trim, options = {}) =>
        new Promise((resolve, reject) => {
          const { signal } = options
          say = options
          finish = () => resolve(makeAtOnce(from, to, trim))
          signal?.addEventListener('abort', () => reject(signal.reason))
          nowRunning()
        }),
    )
  })
  return {
    started,
    finish: () => finish(),
    progress: (percent: number) => say.onProgress?.(percent),
    waveform: (waveform: number[]) => say.onWaveform?.(waveform),
  }
}

// Silent MP3 frames (MPEG 1 Layer III, 128 kbps, 44.1 kHz, mono): 417 bytes, about 26 ms each
const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc0]), Buffer.alloc(413)])
const silence = (seconds: number) =>
  Buffer.concat(Array<Buffer>(Math.round((seconds * 44100) / 1152)).fill(frame))
const fileOf = (name: string, seconds: number) => {
  const data = silence(seconds)
  return { data, mimetype: 'audio/mpeg', name, size: data.length }
}

let payload: Payload
let stop: () => Promise<void>
let dir: string
let originalDir: string | undefined

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('sound-clean-up'))
  const upload = payload.collections['sermon-audio'].config.upload
  originalDir = upload.staticDir
  dir = mkdtempSync(path.join(os.tmpdir(), 'cbc-sound-files-'))
  upload.staticDir = dir
})

afterAll(async () => {
  if (payload) payload.collections['sermon-audio'].config.upload.staticDir = originalDir
  if (dir) rmSync(dir, { recursive: true, force: true })
  await stop?.()
})

beforeEach(async () => {
  next.waiting.length = 0
  next.inRequest = true
  await payload.db.deleteMany({ collection: 'sermon-audio', where: {} })
  for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { recursive: true })
  make.mockReset().mockImplementation(makeAtOnce)
  // The length check fetches the file from the site, which isn't running here
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
    handleEndpoints({ config: payload.config, request: new Request(input, init) }),
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Saves as an editor does on the site, where the work starts once the save has been answered */
const uploadOnSite = (name = 'sermon.mp3', seconds = 40): Promise<SermonAudio> =>
  payload.create({ collection: 'sermon-audio', data: {}, file: fileOf(name, seconds) })
const setTrimOnSite = (id: number, sound: SermonAudio['sound']) =>
  payload.update({ collection: 'sermon-audio', id, data: { sound } })

/** Does something as a script does, outside a request, which leaves the work to the test */
async function inScript<T>(act: () => Promise<T>): Promise<T> {
  next.inRequest = false
  try {
    return await act()
  } finally {
    next.inRequest = true
  }
}
const upload = (name?: string, seconds?: number) => inScript(() => uploadOnSite(name, seconds))
const setTrim = (id: number, sound: SermonAudio['sound']) =>
  inScript(() => setTrimOnSite(id, sound))

const read = (id: number): Promise<SermonAudio> =>
  payload.findByID({ collection: 'sermon-audio', id, depth: 0 })

/** Sets what only the site sets, as if it had */
const set = (id: number, data: Partial<SermonAudio>) =>
  payload.db.updateOne({ collection: 'sermon-audio', id, data: { ...data, updatedAt: null } })

const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
const stored = (file: string | null | undefined) => existsSync(path.join(dir, file!))
const copies = () =>
  existsSync(path.join(dir, 'cleaned'))
    ? readdirSync(path.join(dir, 'cleaned')).map((name) => `cleaned/${name}`)
    : []
/** Nothing left to do, and nothing left over */
const SETTLED = {
  due: false,
  tries: 0,
  runningUntil: null,
  progress: null,
  nextTryAt: null,
  error: null,
  leftover: null,
  leftoverUntil: null,
  waveform: WAVEFORM,
}

describe('a save', () => {
  it('starts the copy of a new recording, which plays as it is until then', async () => {
    const before = Date.now()
    const saved = await uploadOnSite()
    expect(saved).toMatchObject({
      duration: 40,
      sound: { startAt: null, endAt: null, useOriginal: false },
      cleaned: { file: null, url: null },
      cleaning: { due: true, tries: 0, error: null, progress: null, waveform: null },
    })
    const doc = await read(saved.id)
    expect(doc.cleaning).toMatchObject({ due: true, tries: 0, runningUntil: null })
    expect(fileInUse(doc)).toMatchObject({ url: doc.url, duration: 40, cleaned: false })
    // Left to the editor's browser first, for 15 seconds
    expect(BROWSER_FIRST).toBe(15_000)
    const wait = Date.parse(doc.cleaning!.nextTryAt!) - before
    expect(wait).toBeGreaterThanOrEqual(BROWSER_FIRST)
    expect(wait).toBeLessThan(BROWSER_FIRST + 10_000)
    // Only once the save has been answered
    expect(make).not.toHaveBeenCalled()
    revalidateTag.mockClear()
    await runAfterResponse()
    expect(fileInUse(await read(saved.id))).toMatchObject({
      duration: MADE.duration,
      cleaned: true,
    })
    expect(revalidateTag.mock.calls).toEqual([['sermons', { expire: 0 }]])
  })

  it('shows someone signed in the copy’s name, which taking a recording down needs', async () => {
    const { id } = await upload()
    await cleanUpRecording(payload, id)
    // As /api/sermon-audio/<number> answers, though no published sermon has the recording
    const seen = await payload.findByID({
      collection: 'sermon-audio',
      id,
      depth: 0,
      overrideAccess: false,
      user: { id: 1, collection: 'users', roles: ['admin'] } as never,
    })
    expect(copies()).toEqual([seen.cleaned?.file])
  })

  it('in a script or an import leaves the work to the timer', async () => {
    const { id } = await upload()
    expect((await read(id)).cleaning).toMatchObject({ due: true, tries: 0 })
    expect(next.waiting).toHaveLength(0)
    expect(make).not.toHaveBeenCalled()
  })

  it('asks for a new one with a new trim, using the last one until then', async () => {
    const { id } = await upload()
    await cleanUpRecording(payload, id)
    const before = await read(id)
    expect(before.cleaning).toMatchObject(SETTLED)

    // Whatever became of earlier tries doesn't count against the new trim
    await set(id, {
      cleaning: { tries: 3, nextTryAt: ago(-CLAIM), error: 'It took too long.', progress: 40 },
    })
    // The picture is of the whole recording, so it stays
    const asked = { ...SETTLED, due: true, nextTryAt: expect.any(String) }
    const saved = await setTrimOnSite(id, { startAt: 5, endAt: 30 })
    expect(saved.cleaning).toMatchObject(asked)
    const doc = await read(id)
    expect(doc.cleaning).toMatchObject(asked)
    expect(doc.updatedAt).toBe(saved.updatedAt)
    expect(doc.cleaned).toEqual(before.cleaned)
    expect(fileInUse(doc).url).toBe(before.cleaned!.url)

    // Back to the trim the copy has, and there's nothing to do
    expect(next.waiting).toHaveLength(1)
    await setTrimOnSite(id, { startAt: null, endAt: null })
    expect((await read(id)).cleaning).toMatchObject({ due: false, nextTryAt: null })
    expect(next.waiting).toHaveLength(1)
    make.mockClear()
    await runAfterResponse()
    expect(make).not.toHaveBeenCalled()
  })

  it('has nothing made for “Use the original”, which works at once, or anything else', async () => {
    const { id } = await upload()
    await cleanUpRecording(payload, id)
    const doc = await setTrimOnSite(id, { useOriginal: true })
    expect((await read(id)).cleaning).toMatchObject(SETTLED)
    expect(fileInUse(doc)).toMatchObject({ url: doc.url, cleaned: false })
    await payload.update({ collection: 'sermon-audio', id, data: { notADuplicate: true } })
    expect((await read(id)).cleaning).toMatchObject(SETTLED)
    expect(next.waiting).toHaveLength(0)

    // Nor for an older recording, which the batch does
    await set(id, { cleaning: { due: null }, cleaned: { file: null, madeFrom: null } })
    await payload.update({ collection: 'sermon-audio', id, data: { notADuplicate: false } })
    expect((await read(id)).cleaning?.due).toBeNull()
  })

  it('that replaces the file clears the trim, the switch, the copy and the picture', async () => {
    const { id } = await upload()
    await setTrim(id, { startAt: 5, endAt: 30, useOriginal: true })
    await cleanUpRecording(payload, id)
    const old = (await read(id)).cleaned!.file!
    expect(stored(old)).toBe(true)

    const saved = await payload.update({
      collection: 'sermon-audio',
      id,
      data: {},
      file: fileOf('better.mp3', 50),
    })
    const cleared = {
      filename: 'better.mp3',
      duration: 50,
      sound: { startAt: null, endAt: null, useOriginal: false },
      cleaned: { file: null, url: null, filesize: null, duration: null, madeFrom: null },
      cleaning: { due: true, tries: 0, waveform: null },
    }
    expect(saved).toMatchObject(cleared)
    expect(await read(id)).toMatchObject(cleared)
    // Its old copy goes once the save has been answered, and the new one is made
    expect(stored(old)).toBe(true)
    await runAfterResponse()
    const doc = await read(id)
    expect(doc.cleaned!.madeFrom).toBe(soundKey(doc))
    expect(copies()).toEqual([doc.cleaned!.file])
    expect(copies()).not.toContain(old)
    expect(stored('better.mp3')).toBe(true)
  })

  it('that duplicates a recording leaves the first one’s copy alone', async () => {
    const { id } = await upload()
    await cleanUpRecording(payload, id)
    const first = await read(id)
    const copy = await inScript(() => payload.duplicate({ collection: 'sermon-audio', id }))
    expect(await read(copy.id)).toMatchObject({
      cleaned: { file: null },
      cleaning: { due: true, leftover: null },
    })
    expect(await read(id)).toEqual(first)
    expect(stored(first.cleaned!.file)).toBe(true)
  })

  it('from the admin can’t set what only the site does', async () => {
    const { id } = await upload()
    await cleanUpRecording(payload, id)
    const before = await read(id)
    const login = { email: 'admin@example.test', password: 'sound-test-password' }
    await payload.create({ collection: 'users', data: { ...login, name: 'Ada Admin' } })
    const { token } = await payload.login({ collection: 'users', data: login })
    const res = await handleEndpoints({
      config: payload.config,
      request: new Request(`http://localhost/api/sermon-audio/${id}`, {
        method: 'PATCH',
        headers: { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sound: { startAt: 5 },
          cleaned: { file: 'sermon.mp3', filesize: 1 },
          cleaning: { due: false, leftover: 'sermon.mp3', tries: 9, waveform: [1] },
        }),
      }),
    })
    expect(res.status).toBe(200)
    const doc = await read(id)
    expect(doc.sound?.startAt).toBe(5)
    expect(doc.cleaned).toEqual(before.cleaned)
    expect(doc.cleaning).toMatchObject({ ...SETTLED, due: true, nextTryAt: expect.any(String) })
  })
})

describe('cleaning up a recording', () => {
  it('puts the copy in use, leaving the original and its dates alone', async () => {
    const saved = await upload()
    await setTrim(saved.id, { startAt: 5, endAt: 3000 })
    const before = await read(saved.id)
    const result = await cleanUpRecording(payload, saved.id)

    const doc = await read(saved.id)
    const file = doc.cleaned!.file!
    expect(file).toMatch(/^cleaned\/[0-9a-f-]{36}\.mp3$/)
    expect(result).toEqual({
      result: 'made',
      cleaned: { ...MADE, file, madeFrom: soundKey(before) },
    })
    expect(doc).toEqual({
      ...before,
      cleaned: { ...MADE, file, madeFrom: soundKey(before), url: `/sermon-audio/${file}` },
      cleaning: SETTLED,
    })
    expect(readFileSync(path.join(dir, file), 'utf8')).toBe(COPY)
    expect(readFileSync(path.join(dir, 'sermon.mp3')).equals(silence(40))).toBe(true)
    expect(fileInUse(doc)).toMatchObject({ url: `/sermon-audio/${file}`, duration: 8 })

    // From a file of its own, with the trim that can work, and nothing left on this computer
    const [from, to, trim] = make.mock.calls[0]
    expect(path.basename(from)).toBe('original.mp3')
    expect(trim).toEqual({ start: 5 })
    expect(existsSync(path.dirname(to))).toBe(false)
  })

  it('is done by one of two who want the same one', async () => {
    const { id } = await upload()
    const slow = makeSlowly()
    const both = [cleanUpRecording(payload, id), cleanUpRecording(payload, id)]
    await slow.started
    const claimed = await read(id)
    expect(Date.parse(claimed.cleaning!.runningUntil!)).toBeGreaterThan(Date.now())
    // Noted as if it will fail, and its file named before it's written
    expect(claimed.cleaning).toMatchObject({ due: true, tries: 1, progress: null })
    expect(claimed.cleaning!.leftover).toMatch(/^cleaned\//)
    expect(await cleanUpRecording(payload, id)).toEqual({ result: 'busy' })
    slow.finish()
    const results = (await Promise.all(both)).map(({ result }) => result)
    expect(results.sort()).toEqual(['busy', 'made'])
    expect(make).toHaveBeenCalledOnce()
    expect(copies()).toEqual([(await read(id)).cleaned!.file])
  })

  it('is taken up again once a worker that was killed has had its time', async () => {
    const { id } = await upload()
    // As a deploy leaves it: claimed, and its file half written
    const half = newCleanedFile()
    const store = recordingStore(payload)
    await store.upload(path.join(dir, 'sermon.mp3'), half)
    await set(id, {
      cleaning: { runningUntil: ago(-1000), tries: 1, nextTryAt: ago(1000), leftover: half },
    })
    await cleanUpNext(payload)
    expect(make).not.toHaveBeenCalled()

    await set(id, { cleaning: { runningUntil: ago(1) } })
    await cleanUpNext(payload)
    const doc = await read(id)
    expect(doc.cleaning).toMatchObject(SETTLED)
    expect(copies()).toEqual([doc.cleaned!.file])
  })

  it('keeps its claim for as long as it takes, and saves how far it is', async () => {
    const { id } = await upload()
    // Left by a worker that was killed, and nothing to do with this one
    await set(id, { cleaning: { progress: 80 } })
    const slow = makeSlowly()
    fakeClock()
    const work = cleanUpRecording(payload, id)
    await slow.started
    const cleaning = async () => (await read(id)).cleaning!
    const until = async () => Date.parse((await cleaning()).runningUntil!)
    expect((await cleaning()).progress).toBeNull()

    // Its picture at once, as soon as there is one
    let last = await until()
    vi.advanceTimersByTime(BEAT / 2)
    slow.waveform(WAVEFORM)
    await vi.waitFor(async () => expect((await cleaning()).waveform).toEqual(WAVEFORM))
    expect(await until()).toBeGreaterThan(last)

    expect(BEAT).toBe(10_000)
    for (const percent of [5, 31, 96]) {
      last = await until()
      slow.progress(percent - 1)
      slow.progress(percent)
      await vi.advanceTimersByTimeAsync(BEAT)
      await vi.waitFor(async () => expect((await cleaning()).progress).toBe(percent))
      expect(await until()).toBeGreaterThan(last)
    }
    slow.finish()
    expect((await work).result).toBe('made')
    expect(await cleaning()).toMatchObject(SETTLED)
  })

  // Each while a worker is making a copy of the recording as it was
  const changes: [string, (id: number) => Promise<unknown>][] = [
    ['its trim changes', (id) => setTrimOnSite(id, { startAt: 5 })],
    [
      'its file is replaced',
      (id) =>
        payload.update({
          collection: 'sermon-audio',
          id,
          data: {},
          file: fileOf('better.mp3', 50),
        }),
    ],
    ['it’s deleted', (id) => payload.delete({ collection: 'sermon-audio', id })],
  ]

  it.each(changes)('stops within seconds when %s', async (_, change) => {
    const { id } = await upload()
    const slow = makeSlowly()
    fakeClock()
    const work = cleanUpRecording(payload, id)
    await slow.started
    await change(id)
    await vi.advanceTimersByTimeAsync(BEAT)
    expect(await work).toEqual({ result: 'changed' })
    expect(copies()).toEqual([])
  })

  it('begins again by itself when a save changes it meanwhile', async () => {
    const { id } = await uploadOnSite()
    const slow = makeSlowly()
    const work = runAfterResponse()
    await slow.started
    await setTrimOnSite(id, { startAt: 5 })
    expect(make).toHaveBeenCalledOnce()

    // This one stops, and what that save left for later begins the next
    await vi.advanceTimersByTimeAsync(BEAT)
    await work
    expect(make).toHaveBeenCalledTimes(2)
    const doc = await read(id)
    expect(doc.cleaned!.madeFrom).toBe(soundKey(doc))
    expect(doc.cleaning).toMatchObject(SETTLED)
    expect(copies()).toEqual([doc.cleaned!.file])
  })

  it.each(changes)(
    'never puts its copy in use when %s just before it’s done',
    async (_, change) => {
      const { id } = await upload()
      const slow = makeSlowly()
      const work = cleanUpRecording(payload, id)
      await slow.started
      await change(id)
      slow.finish()
      expect(await work).toEqual({ result: 'changed' })
      expect(copies()).toEqual([])
      // Still to be done as it now is, with no wait but a browser's
      const { docs } = await payload.find({ collection: 'sermon-audio', depth: 0 })
      for (const { cleaned, cleaning } of docs) {
        expect(cleaned?.file).toBeNull()
        expect(cleaning).toMatchObject({ due: true, tries: 0, runningUntil: null })
        const wait = Date.parse(cleaning!.nextTryAt!) - Date.now()
        expect(wait).toBeLessThanOrEqual(BROWSER_FIRST)
      }
      // Which the change itself started
      await runAfterResponse()
      const now = await payload.find({ collection: 'sermon-audio', depth: 0 })
      expect(now.docs.map(({ cleaned }) => cleaned?.madeFrom)).toEqual(docs.map(soundKey))
      expect(copies()).toEqual(now.docs.map(({ cleaned }) => cleaned?.file))
    },
  )

  it('keeps the copy when only the answer to the last write is lost', async () => {
    const { id } = await upload()
    const logged = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const updateOne = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      const doc = await updateOne(args)
      if ('cleaned' in args.data) throw new Error('Connection terminated unexpectedly')
      return doc
    })
    expect((await cleanUpRecording(payload, id)).result).toBe('changed')
    expect(logged).toHaveBeenCalled()
    const doc = await read(id)
    expect(doc.cleaning).toMatchObject(SETTLED)
    expect(stored(doc.cleaned!.file)).toBe(true)
  })

  it('has nothing to do for one that’s gone, or has no file', async () => {
    expect(await cleanUpRecording(payload, 999_999)).toEqual({ result: 'gone' })
    const { id } = await upload()
    await set(id, { filename: null })
    expect(await cleanUpRecording(payload, id)).toEqual({ result: 'gone' })
  })
})

describe('a failure', () => {
  beforeEach(() => {
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
  })

  it('is noted in plain words and tried again later, ever longer apart', async () => {
    const { id } = await upload()
    revalidateTag.mockClear()
    make.mockRejectedValueOnce(new PlainError('There’s no sound in it.'))
    const before = Date.now()
    expect(await cleanUpRecording(payload, id)).toEqual({
      result: 'failed',
      error: 'There’s no sound in it.',
    })
    const failed = await read(id)
    expect(failed.cleaning).toMatchObject({
      due: true,
      tries: 1,
      runningUntil: null,
      error: 'There’s no sound in it.',
    })
    expect(failed.cleaned?.file).toBeNull()
    const wait = Date.parse(failed.cleaning!.nextTryAt!) - before
    expect(wait).toBeGreaterThanOrEqual(retryDelay(1))
    expect(wait).toBeLessThan(retryDelay(1) + 10_000)

    // Not before its time
    await cleanUpNext(payload)
    expect(make).toHaveBeenCalledOnce()

    // Then again. What went wrong is for the log, not the editor.
    await set(id, { cleaning: { nextTryAt: ago(1) } })
    make.mockRejectedValueOnce(new Error('spawn nice ENOENT'))
    const again = Date.now()
    await cleanUpNext(payload)
    const twice = await read(id)
    expect(twice.cleaning).toMatchObject({
      tries: 2,
      error: 'Something went wrong on the website’s side.',
    })
    expect(Date.parse(twice.cleaning!.nextTryAt!) - again).toBeGreaterThanOrEqual(retryDelay(2))
    expect(payload.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.objectContaining({ message: 'spawn nice ENOENT' }) }),
    )
    expect(revalidateTag).not.toHaveBeenCalled()

    // One that works leaves nothing of it
    await set(id, { cleaning: { nextTryAt: ago(1) } })
    await cleanUpNext(payload)
    expect((await read(id)).cleaning).toMatchObject(SETTLED)
  })

  it('keeps the last copy in use', async () => {
    const { id } = await upload()
    await cleanUpRecording(payload, id)
    const { cleaned } = await read(id)
    await setTrim(id, { startAt: 5 })
    make.mockRejectedValueOnce(new Error('Out of memory'))
    expect((await cleanUpRecording(payload, id)).result).toBe('failed')
    expect((await read(id)).cleaned).toEqual(cleaned)
    expect(copies()).toEqual([cleaned!.file])
  })

  it('is what taking too long is', async () => {
    const { id } = await upload()
    const slow = makeSlowly()
    fakeClock()
    const work = cleanUpRecording(payload, id)
    await slow.started
    slow.progress(50)
    await vi.advanceTimersByTimeAsync(BEAT)
    await vi.waitFor(async () => expect((await read(id)).cleaning!.progress).toBe(50))
    await vi.advanceTimersByTimeAsync((MOST_BEATS - 1) * BEAT)
    expect(await work).toEqual({ result: 'failed', error: 'It took too long.' })
    expect((await read(id)).cleaning).toMatchObject({ due: true, progress: null })
    expect(MOST_BEATS * BEAT).toBe(90 * 60_000)
  })

  it('in the batch, or stopping it, leaves the recording as it was', async () => {
    const { id } = await upload()
    await set(id, { cleaning: { due: null, tries: null, nextTryAt: null } })
    make.mockRejectedValueOnce(new Error('The connection dropped'))
    const before = await read(id)
    expect((await cleanUpRecording(payload, id, { keepFailure: false })).result).toBe('failed')
    const asBefore = {
      due: null,
      tries: null,
      runningUntil: null,
      progress: null,
      nextTryAt: null,
      error: null,
    }
    expect((await read(id)).cleaning).toMatchObject(asBefore)
    expect((await read(id)).updatedAt).toBe(before.updatedAt)

    const asked = new AbortController()
    const slow = makeSlowly()
    const work = cleanUpRecording(payload, id, { signal: asked.signal })
    await slow.started
    asked.abort()
    expect(await work).toEqual({ result: 'stopped' })
    expect((await read(id)).cleaning).toMatchObject(asBefore)
    expect(await cleanUpRecording(payload, id, { signal: asked.signal })).toEqual({
      result: 'stopped',
    })
  })
})

describe('the files', () => {
  it('of a copy that’s replaced stays a day, for browsers sent there, then goes', async () => {
    const { id } = await upload()
    await cleanUpRecording(payload, id)
    const first = (await read(id)).cleaned!.file!
    await setTrim(id, { startAt: 5 })
    const before = Date.now()
    await cleanUpRecording(payload, id)
    const doc = await read(id)
    expect(doc.cleaned!.file).not.toBe(first)
    expect(doc.cleaning!.leftover).toBe(first)
    const kept = Date.parse(doc.cleaning!.leftoverUntil!) - before
    expect(kept).toBeGreaterThanOrEqual(LEFTOVER_KEPT)
    expect(LEFTOVER_KEPT).toBe(24 * 60 * 60_000)
    await cleanUpNext(payload)
    expect(copies().sort()).toEqual([first, doc.cleaned!.file].sort())

    await set(id, { cleaning: { leftoverUntil: ago(1) } })
    await cleanUpNext(payload)
    expect(copies()).toEqual([doc.cleaned!.file])
    expect(await read(id)).toEqual({ ...doc, cleaning: SETTLED })
  })

  it('stay named until they’re really gone', async () => {
    const { id } = await upload()
    const logged = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    // Not a copy's name, which nothing may delete
    await set(id, { cleaning: { due: false, leftover: 'sermon.mp3', leftoverUntil: ago(1) } })
    await cleanUpNext(payload)
    expect(stored('sermon.mp3')).toBe(true)
    expect((await read(id)).cleaning?.leftover).toBe('sermon.mp3')
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining('sermon.mp3') }),
    )
  })

  it('go with a deleted recording, in a script too', async () => {
    for (const inRequest of [true, false]) {
      next.inRequest = inRequest
      const { id } = await upload()
      await cleanUpRecording(payload, id)
      const leftover = newCleanedFile()
      await recordingStore(payload).upload(path.join(dir, 'sermon.mp3'), leftover)
      await set(id, { cleaning: { leftover } })
      expect(copies()).toHaveLength(2)
      await payload.delete({ collection: 'sermon-audio', id })
      // Only once the deletion is certain
      if (inRequest) expect(copies()).toHaveLength(2)
      await runAfterResponse()
      expect(copies()).toEqual([])
    }
  })

  it('that aren’t copies are never written over or deleted', async () => {
    await upload()
    const store = recordingStore(payload)
    const names = [
      'sermon.mp3',
      'cleaned/sermon.mp3',
      `cleaned/../sermon.mp3`,
      `6f1c2a40-1b2c-4d5e-8f90-123456789abc/sermon.mp3`,
      `${newCleanedFile()}/../../sermon.mp3`,
      `x/${newCleanedFile()}`,
      '',
    ]
    for (const name of names) {
      await expect(store.remove(name), name).rejects.toThrow('isn’t a cleaned-up copy’s name')
      await expect(store.upload(path.join(dir, 'sermon.mp3'), name), name).rejects.toThrow(
        'isn’t a cleaned-up copy’s name',
      )
    }
    expect(readFileSync(path.join(dir, 'sermon.mp3')).equals(silence(40))).toBe(true)
    // One that's gone already is no error
    const file = newCleanedFile()
    await expect(store.remove(file)).resolves.toBeUndefined()
    expect(await store.has(file)).toBe(false)
    expect(await store.has('sermon.mp3')).toBe(true)
  })

  it('are beside the originals, in the container on Azure', () => {
    const file = newCleanedFile()
    expect(cleanedFileURL(null)).toBeNull()
    expect(cleanedFileURL(file)).toBe(`/sermon-audio/${file}`)
    vi.stubEnv('AZURE_AUDIO_CONNECTION_STRING', 'a stand-in')
    vi.stubEnv('AZURE_AUDIO_ACCOUNT_BASEURL', 'https://devtest.blob.example.invalid/')
    try {
      expect(cleanedFileURL(file)).toBe(`https://devtest.blob.example.invalid/sermons/${file}`)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('the timer', () => {
  it('does the newest recording that’s due, one a call, and tells the pages', async () => {
    const [older, newer, done] = [
      await upload('older.mp3'),
      await upload('newer.mp3', 41),
      await upload('done.mp3', 42),
    ]
    await set(older.id, { createdAt: '2026-11-29T15:00:00.000Z' })
    await set(newer.id, { createdAt: '2026-12-06T15:00:00.000Z' })
    await set(done.id, { cleaning: { due: null } })
    revalidateTag.mockClear()

    const cleaned = async () =>
      Promise.all(
        [older, newer, done].map(async ({ id }) => Boolean((await read(id)).cleaned?.file)),
      )
    // Not while a browser may still take one
    await cleanUpNext(payload)
    expect(await cleaned()).toEqual([false, false, false])
    await lookForWork()
    expect(await cleaned()).toEqual([false, true, false])
    expect(revalidateTag.mock.calls).toEqual([['sermons', { expire: 0 }]])
    await cleanUpNext(payload)
    expect(await cleaned()).toEqual([true, true, false])
    await cleanUpNext(payload)
    expect(await cleaned()).toEqual([true, true, false])
    expect(revalidateTag).toHaveBeenCalledTimes(2)
  })

  it('is answered at once, however long the work takes', async () => {
    const task = payload.config.jobs.tasks?.find(({ slug }) => slug === 'cleanUpRecording')
    expect(task?.schedule).toEqual([
      { cron: CLEAN_UP_CRON, queue: 'default', hooks: { beforeSchedule: expect.any(Function) } },
    ])
    expect(CLEAN_UP_CRON).toBe('*/5 * * * *')

    const { id } = await upload()
    const slow = makeSlowly()
    await payload.jobs.queue({ task: 'cleanUpRecording', input: {} })
    await payload.jobs.run()
    expect(make).not.toHaveBeenCalled()
    expect(await payload.count({ collection: 'payload-jobs' })).toEqual({ totalDocs: 0 })
    expect(next.waiting).toHaveLength(1)

    const work = runAfterResponse()
    await slow.started
    // The next call, while that goes on, waits its turn
    const another = await upload('another.mp3', 41)
    const later = lookForWork()
    // Longer than it would take to begin
    for (let i = 0; i < 30; i++) await read(another.id)
    expect((await read(another.id)).cleaning).toMatchObject({ due: true, runningUntil: null })
    expect(make).toHaveBeenCalledOnce()
    slow.finish()
    await work
    expect((await read(id)).cleaned?.file).toBeTruthy()
    await later
    expect(make).toHaveBeenCalledTimes(2)
    expect((await read(another.id)).cleaned?.file).toBeTruthy()
  })

  it('logs what goes wrong looking for work, and looks again next time', async () => {
    await upload()
    const logged = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    vi.spyOn(payload, 'find').mockRejectedValueOnce(new Error('The database is busy'))
    await lookForWork()
    expect(logged).toHaveBeenCalledOnce()
    await cleanUpNext(payload)
    expect(copies()).toHaveLength(1)
  })
})
