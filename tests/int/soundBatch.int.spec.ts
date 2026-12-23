// @vitest-environment node
// The one-time batch that cleans up the recordings from an admin's computer: which it takes, that
// it can be stopped and run again, and that it can't mix two sites. FFmpeg doesn't run here:
// listening and making the copy are made up.
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import os from 'os'
import path from 'path'
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SermonAudio } from '@/payload-types'
import { cleanUpBatch, siteMismatch, siteNames } from '@/sermons/sound/batch'
import { soundKey } from '@/sermons/sound/inUse'
import { listenTo, makeCleanedCopy, PlainError } from '@/sermons/sound/make'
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

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

vi.mock('@/sermons/sound/make', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/sermons/sound/make')>()),
  listenTo: vi.fn(),
  makeCleanedCopy: vi.fn(),
}))
const listen = vi.mocked(listenTo)
const make = vi.mocked(makeCleanedCopy)

const MADE = {
  filesize: 4,
  duration: 8,
  loudnessBefore: -33.2,
  loudnessAfter: -19.02,
  noiseReduced: true,
}
const makeAtOnce: typeof makeCleanedCopy = async (_from, to) => {
  writeFileSync(to, 'copy')
  return MADE
}

// Silent MP3 frames (MPEG 1 Layer III, 128 kbps, 44.1 kHz, mono): 417 bytes, about 26 ms each
const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc0]), Buffer.alloc(413)])
const data = Buffer.concat(Array<Buffer>(Math.round((40 * 44100) / 1152)).fill(frame))

let payload: Payload
let stop: () => Promise<void>
let dir: string
let originalDir: string | undefined

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('sound-batch'))
  const upload = payload.collections['sermon-audio'].config.upload
  originalDir = upload.staticDir
  dir = mkdtempSync(path.join(os.tmpdir(), 'cbc-batch-files-'))
  upload.staticDir = dir
})

afterAll(async () => {
  if (payload) payload.collections['sermon-audio'].config.upload.staticDir = originalDir
  if (dir) rmSync(dir, { recursive: true, force: true })
  await stop?.()
})

beforeEach(async () => {
  await payload.db.deleteMany({ collection: 'sermon-audio', where: {} })
  for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { recursive: true })
  make.mockReset().mockImplementation(makeAtOnce)
  listen.mockReset().mockResolvedValue({
    seconds: 40,
    loudness: -33.2,
    noiseFloor: -50,
    waveform: [0, 50],
    steps: { reduceNoise: true },
    settings: { channels: 1, rate: 44100, kbps: 128 },
  })
  // The length check fetches the file from the site, which isn't running here
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
    handleEndpoints({ config: payload.config, request: new Request(input, init) }),
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Uploads as the import does, outside a request, so no work starts by itself */
let uploads = 0
const upload = (): Promise<SermonAudio> =>
  payload.create({
    collection: 'sermon-audio',
    data: {},
    file: { data, mimetype: 'audio/mpeg', name: `sermon-${++uploads}.mp3`, size: data.length },
  })

const read = (id: number) =>
  payload.db.findOne<SermonAudio>({ collection: 'sermon-audio', where: { id: { equals: id } } })

const copies = () =>
  existsSync(path.join(dir, 'cleaned')) ? readdirSync(path.join(dir, 'cleaned')) : []

const run = async (options: Parameters<typeof cleanUpBatch>[1] = {}) =>
  (await cleanUpBatch(payload, options)).map(({ result, recording }) => [result, recording.id])

describe('the batch', () => {
  it('cleans up what has no copy, newest first, and only what’s new when run again', async () => {
    const first = await upload()
    const second = await upload()
    const before = await read(first.id)

    expect(await run()).toEqual([
      ['made', second.id],
      ['made', first.id],
    ])
    const done = await read(first.id)
    expect(done?.cleaned?.madeFrom).toBe(soundKey(done!))
    expect(done?.cleaning?.due).toBeFalsy()
    expect(done?.updatedAt).toBe(before?.updatedAt)

    expect(await run()).toEqual([])
    const third = await upload()
    expect(await run()).toEqual([['made', third.id]])
  })

  it('makes again a copy that’s out of date, or gone from storage', async () => {
    const outOfDate = await upload()
    const missing = await upload()
    await run()

    const before = await read(outOfDate.id)
    await payload.db.updateOne({
      collection: 'sermon-audio',
      id: outOfDate.id,
      data: { cleaned: { ...before!.cleaned, madeFrom: 'an older recipe' } },
    })
    rmSync(path.join(dir, ...(await read(missing.id))!.cleaned!.file!.split('/')))

    expect(await run()).toEqual([
      ['made', missing.id],
      ['made', outOfDate.id],
    ])
  })

  it('gives the outcome the new copy, for what’s printed about it', async () => {
    await upload()
    const [outcome] = await cleanUpBatch(payload)

    expect(outcome.recording.cleaned).toMatchObject(MADE)
  })

  it('writes nothing on a dry run, having listened to each', async () => {
    const recording = await upload()
    const before = await read(recording.id)

    const [outcome] = await cleanUpBatch(payload, { dryRun: true })

    expect(outcome).toMatchObject({ result: 'heard', heard: { loudness: -33.2 } })
    expect(listen).toHaveBeenCalledOnce()
    expect(make).not.toHaveBeenCalled()
    expect(await read(recording.id)).toEqual(before)
    expect(copies()).toEqual([])
  })

  it('takes only the first of those that need it, up to the limit', async () => {
    const oldest = await upload()
    const middle = await upload()
    const newest = await upload()

    expect(await run({ limit: 2 })).toEqual([
      ['made', newest.id],
      ['made', middle.id],
    ])
    expect(await run({ limit: 2 })).toEqual([['made', oldest.id]])
  })

  it('does the one asked for, even if it’s done, and says so if there’s none', async () => {
    const recording = await upload()
    await upload()
    await run()

    expect(await run({ recording: recording.id })).toEqual([['made', recording.id]])
    // Its copy before is kept a day
    expect(copies()).toHaveLength(3)
    await expect(run({ recording: 999_999 })).rejects.toThrow('There’s no recording 999999')
  })

  it('leaves a failure for the next run, noting nothing on the recording', async () => {
    const recording = await upload()
    const before = await read(recording.id)
    make.mockRejectedValueOnce(new PlainError('There’s no sound in it.'))
    vi.spyOn(payload.logger, 'error').mockImplementation(() => {})

    const [outcome] = await cleanUpBatch(payload)

    expect(outcome).toMatchObject({ result: 'failed', error: 'There’s no sound in it.' })
    const { cleaning } = (await read(recording.id))!
    expect(cleaning?.error).toBeFalsy()
    expect(cleaning?.tries).toBe(before?.cleaning?.tries)
    expect(cleaning?.runningUntil).toBeFalsy()
    expect(await run()).toEqual([['made', recording.id]])
  })

  it('works on several at once', async () => {
    await upload()
    await upload()
    await upload()
    let running = 0
    let most = 0
    make.mockImplementation(async (...args) => {
      most = Math.max(most, ++running)
      await new Promise((resolve) => setTimeout(resolve, 200))
      running--
      return makeAtOnce(...args)
    })

    expect(await run({ jobs: 2 })).toHaveLength(3)
    expect(most).toBe(2)
  })

  it('releases what it was working on when stopped, and takes no more', async () => {
    await upload()
    const newest = await upload()
    const controller = new AbortController()
    make.mockImplementationOnce(
      (_from, _to, _trim, { signal } = {}) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason))
          controller.abort()
        }),
    )

    expect(await run({ signal: controller.signal })).toEqual([])
    expect(make).toHaveBeenCalledOnce()
    const { cleaned, cleaning } = (await read(newest.id))!
    expect(cleaned?.file).toBeFalsy()
    expect(cleaning?.runningUntil).toBeFalsy()
    expect(cleaning?.error).toBeFalsy()
  })
})

describe('the database and the storage', () => {
  const database = (server: string) =>
    `postgres://admin:secret@${server}.postgres.database.azure.com:5432/cbc?sslmode=verify-full`
  const storage = (account: string) =>
    `DefaultEndpointsProtocol=https;AccountName=${account};AccountKey=c2VjcmV0;EndpointSuffix=core.windows.net`

  it('may be one site’s, or a developer’s own', () => {
    expect(siteMismatch(database('pg-abc123'), storage('staudabc123'))).toBeUndefined()
    expect(siteMismatch(database('pg-staging-xyz789'), storage('staudxyz789'))).toBeUndefined()
    expect(siteMismatch('file:./db.db', undefined)).toBeUndefined()
    expect(siteMismatch('postgres://postgres:dev@127.0.0.1:5432/cbc', '')).toBeUndefined()
  })

  it.each([
    ['another site’s storage', database('pg-abc123'), storage('staudxyz789')],
    ['staging’s database, live’s storage', database('pg-staging-xyz789'), storage('staudabc123')],
    ['the site’s database, no storage', database('pg-abc123'), undefined],
    ['a local database, a site’s storage', 'file:./db.db', storage('staudabc123')],
  ])('are refused: %s', (_name, databaseUrl, connectionString) => {
    const refusal = siteMismatch(databaseUrl, connectionString)

    expect(refusal).toContain('aren’t the same site’s')
    expect(refusal).not.toMatch(/secret|c2VjcmV0|postgres:\/\//)
  })

  it('are named without their passwords or keys', () => {
    expect(siteNames(database('pg-abc123'), storage('staudabc123'))).toEqual({
      database: 'pg-abc123.postgres.database.azure.com',
      storage: 'staudabc123',
    })
  })
})
