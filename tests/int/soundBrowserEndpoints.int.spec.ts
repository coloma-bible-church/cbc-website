// @vitest-environment node
// How an editor's browser takes a recording's clean-up from the server and hands it back: which
// recording it's given, that only one of them ever holds it, what its copy has to be, and that a
// file is in storage exactly when a recording uses it. The requests are made up here, and so is
// making the server's own copy (soundCleanUp tells the rest of its side).
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import os from 'os'
import path from 'path'
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SermonAudio } from '@/payload-types'
import { LEFTOVER_KEPT } from '@/sermons/sound/claim'
import { BEAT } from '@/sermons/sound/cleanUp'
import {
  BROWSER_CLAIM,
  BROWSER_FIRST,
  CHECK_IN_EVERY,
  type Claimed,
  CLEAN_UP_PATHS,
  cleanUpURL,
  type FinishSent,
  MOST_WHY,
  printOf,
} from '@/sermons/sound/handOver'
import { soundKey, type Trim } from '@/sermons/sound/inUse'
import type { makeCleanedCopy } from '@/sermons/sound/make'
import { RECIPE, waveformOf } from '@/sermons/sound/recipe'
import { newCleanedFile } from '@/sermons/sound/store'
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

// Next.js runs what `after` is given once the response has gone: `answered` does here
const waiting = vi.hoisted(() => [] as (() => Promise<unknown>)[])
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: () => Promise<unknown>) => void waiting.push(task),
}))

// The server's own copy
const make = vi.hoisted(() => vi.fn<typeof makeCleanedCopy>())
vi.mock('@/sermons/sound/make', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/sermons/sound/make')>()),
  makeCleanedCopy: make,
}))

// Lets a test hold up, or fail, the check of a browser's copy
const beforeCheck = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock('@/sermons/sound/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/sermons/sound/store')>()
  return {
    ...actual,
    recordingStore: (payload: Payload) => {
      const store = actual.recordingStore(payload)
      const about: typeof store.about = async (key) => {
        await beforeCheck()
        return store.about(key)
      }
      return { ...store, about }
    },
  }
})

// Silent MP3 frames (MPEG 1 Layer III, 128 kbps, 44.1 kHz, mono): 417 bytes, about 26 ms each.
// `filling` makes another recording of the same size.
const HEADER = [0xff, 0xfb, 0x90, 0xc0]
const framesIn = (seconds: number) => Math.round((seconds * 44100) / 1152)
const recordingOf = (seconds: number, filling = 0) => {
  const frame = Buffer.concat([Buffer.from(HEADER), Buffer.alloc(413, filling)])
  return Buffer.concat(Array<Buffer>(framesIn(seconds)).fill(frame))
}
/** An MP3 as FFmpeg writes one: the first frame says how many there are, and how many bytes */
const copyOf = (seconds: number) => {
  const info = Buffer.concat([Buffer.from(HEADER), Buffer.alloc(413)])
  const frames = recordingOf(seconds)
  // After the header and one channel's 17 bytes of side information. The 3 says it gives both.
  info.write('Info', 21)
  const numbers = [3, framesIn(seconds), info.length + frames.length]
  numbers.forEach((number, i) => info.writeUInt32BE(number, 25 + 4 * i))
  return Buffer.concat([info, frames])
}

const SERVERS = 'The server’s copy'
const MADE = {
  filesize: SERVERS.length,
  duration: 40,
  loudnessBefore: -33.2,
  loudnessAfter: -19.02,
  noiseReduced: true,
}
const makeAtOnce: typeof makeCleanedCopy = async (_from, to) => {
  writeFileSync(to, SERVERS)
  return MADE
}
const WAVEFORM = [0, 62, 70, 0]

/** A promise, and what settles it */
function signal() {
  let give = () => {}
  let fail: (reason: unknown) => void = () => {}
  const given = new Promise<void>((resolve, reject) => {
    give = resolve
    fail = reject
  })
  return { given, give, fail }
}

let payload: Payload
let stop: () => Promise<void>
let dir: string
let originalDir: string | undefined
/** Tokens of accounts with these roles; `none` has none */
const tokens = {} as Record<'sermons' | 'reviewer' | 'office' | 'none', string>
let editor: number

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('sound-browser'))
  const upload = payload.collections['sermon-audio'].config.upload
  originalDir = upload.staticDir
  dir = mkdtempSync(path.join(os.tmpdir(), 'cbc-browser-files-'))
  upload.staticDir = dir

  const password = 'sound-test-password'
  // The first account is an admin's, whatever it's given
  await payload.create({
    collection: 'users',
    data: { email: 'admin@example.test', name: 'Ada Admin', password },
  })
  for (const role of ['sermons', 'reviewer', 'office', 'none'] as const) {
    const email = `${role}@example.test`
    const roles = role === 'none' ? [] : [role]
    const user = await payload.create({
      collection: 'users',
      data: { email, name: `Someone (${role})`, password, roles },
    })
    if (role === 'sermons') editor = user.id
    const { token } = await payload.login({ collection: 'users', data: { email, password } })
    tokens[role] = token!
  }
})

afterAll(async () => {
  if (payload) payload.collections['sermon-audio'].config.upload.staticDir = originalDir
  if (dir) rmSync(dir, { recursive: true, force: true })
  await stop?.()
})

const realFetch = globalThis.fetch
beforeEach(async () => {
  waiting.length = 0
  looks.length = 0
  revalidateTag.mockClear()
  make.mockReset().mockImplementation(makeAtOnce)
  beforeCheck.mockReset().mockResolvedValue()
  await payload.db.deleteMany({ collection: 'sermon-audio', where: {} })
  for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { recursive: true })
  // The length check fetches the file from the site, which isn't running here
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
    handleEndpoints({ config: payload.config, request: new Request(input, init) }),
  )
  // Clearing them too: PostgreSQL's pool sets one on an idle connection, and takes it off in use
  vi.useFakeTimers({
    toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

/** What the server left itself to do once it answered: when it comes due, and that it's done */
const looks: { due: number; done: Promise<unknown> }[] = []
/** The answer has gone, so the server starts on what it left for after it, most of which waits */
const answered = () => {
  for (const task of waiting.splice(0)) {
    const sleep = vi.spyOn(globalThis, 'setTimeout')
    const done = task()
    const [, wait = 0] = sleep.mock.lastCall ?? []
    sleep.mockRestore()
    looks.push({ due: Date.now() + wait, done })
  }
}
const theOnesDue = () =>
  Promise.all(looks.filter(({ due }) => due <= Date.now()).map(({ done }) => done))
/** Moves the clock along, and lets the server finish what comes due by then */
const pass = async (ms: number) => {
  vi.advanceTimersByTime(ms)
  await theOnesDue()
}

const request = async (method: string, url: string, body: BodyInit, as?: string) => {
  const headers = as ? { Authorization: `JWT ${as}` } : undefined
  const res = await handleEndpoints({
    config: payload.config,
    request: new Request(new URL(url, 'http://localhost:3000'), { method, body, headers }),
  })
  answered()
  return res
}
/** What a browser's request is answered, or its status if it's turned down. As text, as when a page closes. */
const ask = async (
  endpoint: 'claim' | 'checkIn' | 'finish',
  body: object,
  as: keyof typeof tokens = 'sermons',
) => {
  const res = await request('POST', cleanUpURL(endpoint), JSON.stringify(body), tokens[as])
  return res.ok ? res.json() : res.status
}

/** Saves as an editor does on the site */
const save = async (data = recordingOf(40), name = 'sermon.mp3') => {
  const file = { data, mimetype: 'audio/mpeg', name, size: data.length }
  const { id } = await payload.create({ collection: 'sermon-audio', data: {}, file })
  answered()
  return id
}
const setTrim = async (id: number, sound: SermonAudio['sound']) => {
  await payload.update({ collection: 'sermon-audio', id, data: { sound } })
  answered()
}
const read = (id: number): Promise<SermonAudio> =>
  payload.findByID({ collection: 'sermon-audio', id, depth: 0 })
/** Sets what only the site sets, as if it had */
const set = (id: number, data: Partial<SermonAudio>) =>
  payload.db.updateOne({ collection: 'sermon-audio', id, data: { ...data, updatedAt: null } })

/** What a browser with this file asks for */
const wanting = async (file: Buffer = recordingOf(40), trim: Trim = {}) => ({
  recipe: RECIPE,
  size: file.length,
  print: await printOf(file.length, async (from, to) => new Uint8Array(file.subarray(from, to))),
  trim,
})
const claim = async (file?: Buffer, trim?: Trim): Promise<Claimed> =>
  ask('claim', await wanting(file, trim))
const send = async ({ uploadTo }: Claimed, copy: Buffer) =>
  (await request('PUT', uploadTo, new Uint8Array(copy), tokens.sermons)).status
const finishing = ({ id, claim }: Claimed, copy: Buffer): FinishSent => ({
  id,
  claim,
  recipe: RECIPE,
  filesize: copy.length,
  loudnessBefore: -34.1,
  loudnessAfter: -18.9,
  noiseReduced: false,
  waveform: WAVEFORM,
})
/** A saved recording that a browser holds, its copy made and sent */
const madeInBrowser = async (seconds = 40) => {
  const original = recordingOf(seconds)
  await save(original)
  const mine = await claim(original)
  const copy = copyOf(seconds)
  expect(await send(mine, copy)).toBe(201)
  return { ...mine, copy, done: finishing(mine, copy) }
}

const stored = (file: string | null | undefined) => existsSync(path.join(dir, file!))
const copies = () =>
  existsSync(path.join(dir, 'cleaned'))
    ? readdirSync(path.join(dir, 'cleaned')).map((name) => `cleaned/${name}`)
    : []
/** Every copy in storage is one a recording uses, and the other way round */
const expectOnlyThoseInUse = async () => {
  const { docs } = await payload.find({ collection: 'sermon-audio', depth: 0, pagination: false })
  const used = docs.flatMap(({ cleaned }) => cleaned?.file ?? [])
  expect(copies().sort()).toEqual(used.sort())
}
const expectServersCopy = async (id: number) => {
  const { cleaned, cleaning } = await read(id)
  expect(cleaned).toMatchObject(MADE)
  expect(readFileSync(path.join(dir, cleaned!.file!), 'utf8')).toBe(SERVERS)
  expect(cleaning).toMatchObject({ due: false, runningUntil: null })
  await expectOnlyThoseInUse()
}
const logged = (level: 'info' | 'warn' | 'error' = 'info') =>
  vi.spyOn(payload.logger, level).mockImplementation(() => undefined)

describe('the endpoints', () => {
  it('are for accounts whose roles change recordings', async () => {
    const held = { id: 1, claim: newCleanedFile() }
    const bodies = {
      claim: await wanting(),
      checkIn: { ...held, progress: 5 },
      finish: finishing({ ...held, uploadTo: '' }, copyOf(40)),
    }
    for (const endpoint of ['claim', 'checkIn', 'finish'] as const) {
      const text = JSON.stringify(bodies[endpoint])
      expect((await request('POST', cleanUpURL(endpoint), text)).status, endpoint).toBe(403)
      for (const role of ['reviewer', 'office', 'none'] as const) {
        expect(await ask(endpoint, bodies[endpoint], role), `${endpoint} ${role}`).toBe(403)
      }
    }
    expect(await ask('claim', bodies.claim)).toEqual({})
    expect(await ask('checkIn', bodies.checkIn)).toEqual({ held: false })
    expect(await ask('finish', bodies.finish)).toEqual({ used: false })

    const to = `${cleanUpURL('copy')}?name=${held.claim}`
    expect((await request('PUT', to, 'x')).status).toBe(403)
    expect((await request('PUT', to, 'x', tokens.reviewer)).status).toBe(403)
    expect(copies()).toEqual([])
  })

  it('turn down what a browser wouldn’t send', async () => {
    const asking = await wanting()
    const held = { id: 1, claim: newCleanedFile() }
    const wrong: ['claim' | 'checkIn' | 'finish', object, Record<string, unknown[]>][] = [
      [
        'claim',
        asking,
        {
          recipe: [undefined, '3', 2.5, -1],
          size: [undefined, 0, -5, 1.5, 1e300, '40'],
          print: [undefined, '', 'x'.repeat(64), asking.print.toUpperCase() + '0', 7],
          trim: [undefined, null, [], 'none', { start: '5' }, { end: -1 }, { start: null }],
        },
      ],
      [
        'claim',
        { id: 1, sound: '4|sermon.mp3|40|-' },
        { id: [null, '1', 0, -1, 1.5, 2 ** 31], sound: [undefined, null, 5, {}] },
      ],
      [
        'checkIn',
        { ...held, progress: 5, waveform: WAVEFORM },
        {
          id: [undefined, '1', 0, 1.5, 2 ** 31],
          claim: [undefined, '', 'sermon.mp3', `${held.claim}/..`, `x${held.claim}`, 5],
          progress: [undefined, null, '5', -1, 101],
          waveform: [null, 'loud', [1, 101], [1, -1], [1.5], [null], Array(601).fill(1)],
          leaving: [null, 5, 'x'.repeat(MOST_WHY + 1)],
        },
      ],
      [
        'finish',
        finishing({ ...held, uploadTo: '' }, copyOf(40)),
        {
          id: [undefined, '1', 2 ** 31],
          claim: [undefined, 'sermon.mp3', '../sermon.mp3'],
          recipe: [undefined, '3'],
          filesize: [undefined, 0, 1.5, '40'],
          loudnessBefore: [undefined, null, '-30', -1000],
          loudnessAfter: [undefined, null, 1000],
          noiseReduced: [undefined, null, 1, 'yes'],
          waveform: [undefined, null, Array(601).fill(1)],
        },
      ],
    ]
    for (const [endpoint, right, fields] of wrong) {
      expect(await ask(endpoint, right), endpoint).toEqual(expect.any(Object))
      for (const [name, values] of Object.entries(fields)) {
        for (const value of values) {
          const about = `${endpoint} ${name} ${JSON.stringify(value)}`
          expect(await ask(endpoint, { ...right, [name]: value }), about).toBe(400)
        }
      }
      for (const body of ['', 'null', '[]', '"text"', '{"id":1', '5']) {
        const res = await request('POST', cleanUpURL(endpoint), body, tokens.sermons)
        expect(res.status, `${endpoint} ${body}`).toBe(400)
      }
      const large = JSON.stringify({ ...right, more: 'x'.repeat(20_000) })
      const res = await request('POST', cleanUpURL(endpoint), large, tokens.sermons)
      expect(res.status, endpoint).toBe(413)
    }
    // Everything a browser does send fits
    const picture = waveformOf(Array(5000).fill(-1e-9))
    expect(picture).toHaveLength(600)
    expect(await ask('checkIn', { ...held, progress: 99.5, waveform: picture })).toEqual({
      held: false,
    })
    expect(await ask('checkIn', { ...held, leaving: 'x'.repeat(MOST_WHY) })).toEqual({
      held: false,
    })
  })

  it('are where a browser looks for them, and check in often enough', () => {
    expect(Object.keys(CLEAN_UP_PATHS).map((name) => cleanUpURL(name as 'claim'))).toEqual([
      '/api/sermon-audio/clean-up/claim',
      '/api/sermon-audio/clean-up/check-in',
      '/api/sermon-audio/clean-up/finish',
      '/api/sermon-audio/clean-up/copy',
    ])
    expect([BROWSER_FIRST, BROWSER_CLAIM, CHECK_IN_EVERY]).toEqual([15_000, 60_000, 10_000])
  })
})

describe('a claim', () => {
  it('is on the recording saved with the browser’s file, whatever its name', async () => {
    await save(recordingOf(40, 1), 'another.mp3')
    const id = await save(recordingOf(40, 2))
    await save(recordingOf(41), 'longer.mp3')
    const before = await read(id)
    const info = logged()
    const mine = await claim(recordingOf(40, 2))
    expect(mine).toEqual({
      id,
      claim: expect.stringMatching(/^cleaned\/[0-9a-f-]{36}\.mp3$/),
      uploadTo: `/api/sermon-audio/clean-up/copy?name=${encodeURIComponent(mine.claim)}`,
    })
    expect(await read(id)).toEqual({
      ...before,
      cleaning: {
        ...before.cleaning,
        due: true,
        tries: 0,
        // Nothing for the server to wait for once it's let go
        nextTryAt: null,
        runningUntil: new Date(Date.now() + BROWSER_CLAIM).toISOString(),
        leftover: mine.claim,
        leftoverUntil: new Date(Date.now() + LEFTOVER_KEPT).toISOString(),
      },
    })
    // By whom
    expect(info).toHaveBeenCalledWith(expect.objectContaining({ recording: id, user: editor }))
  })

  it('finds nothing in any other case', async () => {
    const file = recordingOf(40)
    // Before it's saved
    expect(await claim(file)).toEqual({})
    const id = await save(file)
    // Another file of the same size, and one of another size with the same print
    expect(await claim(recordingOf(40, 1))).toEqual({})
    expect(await ask('claim', { ...(await wanting(file)), size: file.length + 1 })).toEqual({})
    // A page from before a deploy that changed the recipe, or from after one that was rolled back
    for (const recipe of [RECIPE - 1, RECIPE + 1]) {
      expect(await ask('claim', { ...(await wanting(file)), recipe })).toEqual({})
    }
    // A trim it doesn't have
    expect(await claim(file, { start: 5 })).toEqual({})
    // No length to check the copy's against
    await set(id, { duration: null })
    expect(await claim(file)).toEqual({})
    await set(id, { duration: 40 })
    // Nothing to do
    await set(id, { cleaning: { due: false } })
    expect(await claim(file)).toEqual({})
    await set(id, { cleaning: { due: true } })
    const mine = await claim(file)
    expect(mine.id).toBe(id)
    // Someone has it already
    expect(await claim(file)).toEqual({})
  })

  it('is on a new trim too, which has to be the browser’s', async () => {
    const id = await save()
    await setTrim(id, { startAt: 5, endAt: 3000 })
    expect(await claim()).toEqual({})
    expect(await claim(undefined, { start: 5, end: 30 })).toEqual({})
    // An end past the recording's is ignored, as everywhere
    expect((await claim(undefined, { start: 5 })).id).toBe(id)
  })

  it('is by number from a page without the file, which knows the recording as it is', async () => {
    const id = await save(recordingOf(40), 'older.mp3')
    // Another that's waiting too, with the same file
    await save(recordingOf(40), 'other.mp3')
    await setTrim(id, { startAt: 5 })
    const recording = await read(id)
    const asking = { id, sound: soundKey(recording) }
    for (const role of ['reviewer', 'office', 'none'] as const) {
      expect(await ask('claim', asking, role)).toBe(403)
    }
    expect((await request('POST', cleanUpURL('claim'), JSON.stringify(asking))).status).toBe(403)

    // As it was before the save, or as another recipe, file or recording would have it
    const others: Partial<SermonAudio>[] = [
      { sound: {} },
      { sound: { startAt: 6 } },
      { filesize: recording.filesize! + 1 },
      { filename: 'other.mp3' },
    ]
    for (const other of others) {
      const sound = soundKey({ ...recording, ...other })
      expect(await ask('claim', { id, sound }), JSON.stringify(other)).toEqual({})
    }
    expect(
      await ask('claim', { id, sound: asking.sound.replace(/^\d+/, `${RECIPE + 1}`) }),
    ).toEqual({})
    expect(await ask('claim', { ...asking, id: id + 1 })).toEqual({})
    expect(await ask('claim', { ...asking, id: id + 1000 })).toEqual({})

    const mine: Claimed = await ask('claim', asking)
    expect(mine).toEqual({ id, claim: expect.any(String), uploadTo: expect.any(String) })
    expect((await read(id)).cleaning).toMatchObject({ due: true, leftover: mine.claim })
    // Held, as by any other claim
    expect(await ask('claim', asking)).toEqual({})
    const copy = copyOf(35)
    expect(await send(mine, copy)).toBe(201)
    expect(await ask('finish', finishing(mine, copy))).toEqual({ used: true })
    expect((await read(id)).cleaned).toMatchObject({ file: mine.claim, duration: 35 })
    // Nor does one that needs nothing go to anyone
    expect(await ask('claim', asking)).toEqual({})
  })

  it('is one browser’s of the many that ask at once', async () => {
    const id = await save()
    const asking = await wanting()
    const answers = await Promise.all(Array.from({ length: 12 }, () => ask('claim', asking)))
    const won = answers.filter((answer) => answer.claim)
    expect(won).toHaveLength(1)
    expect((await read(id)).cleaning!.leftover).toBe(won[0].claim)
  })

  it('takes over from a server that failed or was stopped, and deletes what it left', async () => {
    const id = await save()
    const half = newCleanedFile()
    await set(id, {
      cleaning: {
        tries: 3,
        nextTryAt: new Date(Date.now() + 3_600_000).toISOString(),
        runningUntil: new Date(Date.now() + 1).toISOString(),
        leftover: half,
      },
    })
    expect(
      await send({ id, claim: half, uploadTo: `${cleanUpURL('copy')}?name=${half}` }, copyOf(1)),
    ).toBe(201)
    // Not while it may still be at work
    expect(await claim()).toEqual({})
    await pass(1)
    const mine = await claim()
    expect(stored(half)).toBe(false)
    // The browser's part doesn't count as one of the server's tries
    expect((await read(id)).cleaning).toMatchObject({ tries: 3, nextTryAt: null })
    expect(mine.id).toBe(id)
  })

  it('isn’t on a recording that’s saved with another trim meanwhile', async () => {
    const id = await save()
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementationOnce(async (args) => {
      const found = await find(args)
      vi.advanceTimersByTime(1)
      await setTrim(id, { startAt: 5 })
      return found as never
    })
    expect(await claim()).toEqual({})
    expect((await read(id)).cleaning).toMatchObject({ due: true, runningUntil: null })
  })
})

describe('a finished copy', () => {
  it('is put in use, with what the browser says of it', async () => {
    const { id, claim: file, copy, done } = await madeInBrowser()
    const before = await read(id)
    revalidateTag.mockClear()
    const info = logged()
    expect(await ask('finish', done)).toEqual({ used: true })
    expect(await read(id)).toEqual({
      ...before,
      cleaned: {
        file,
        url: `/sermon-audio/${file}`,
        filesize: copy.length,
        // Its own, read from its start
        duration: 40,
        madeFrom: soundKey(before),
        loudnessBefore: -34.1,
        loudnessAfter: -18.9,
        noiseReduced: false,
      },
      cleaning: {
        due: false,
        tries: 0,
        runningUntil: null,
        progress: null,
        nextTryAt: null,
        error: null,
        leftover: null,
        leftoverUntil: null,
        // Sent with it, since a quick job may never have checked in
        waveform: WAVEFORM,
      },
    })
    expect(readFileSync(path.join(dir, file)).equals(copy)).toBe(true)
    expect(revalidateTag.mock.calls).toEqual([['sermons', { expire: 0 }]])
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({ recording: id, file, user: editor }),
    )

    // Asked again, as when the answer is lost
    expect(await ask('finish', done)).toEqual({ used: true })
    await expectOnlyThoseInUse()
    expect(await ask('checkIn', { id, claim: file, progress: 99 })).toEqual({ held: false })
    // The server's looks after the save and the claim find nothing to do
    await pass(BROWSER_CLAIM + 500)
    expect(make).not.toHaveBeenCalled()
  })

  it('replaces the last one, which stays a day', async () => {
    const first = await madeInBrowser()
    await ask('finish', first.done)
    await setTrim(first.id, { startAt: 10 })
    const mine = await claim(undefined, { start: 10 })
    const copy = copyOf(30)
    await send(mine, copy)
    expect(await ask('finish', finishing(mine, copy))).toEqual({ used: true })
    const doc = await read(first.id)
    expect(doc.cleaned).toMatchObject({ file: mine.claim, duration: 30, madeFrom: soundKey(doc) })
    expect(doc.cleaning!.leftover).toBe(first.claim)
    expect(stored(first.claim)).toBe(true)
    // It's the trimmed part's length that counts
    expect(copies()).toHaveLength(2)
  })

  // Asked for three times at once: each has found its claim before any goes on. `fails` is the one
  // whose check fails, from 0, and `gone` whether the copy then is.
  const overlaps: { fails?: number; inTurn: boolean; gone?: boolean }[] = [
    { inTurn: true, gone: false },
    { fails: 0, inTurn: true, gone: true },
    { fails: 1, inTurn: true, gone: false },
    { fails: 2, inTurn: true, gone: false },
    { inTurn: false, gone: false },
    { fails: 0, inTurn: false },
    { fails: 1, inTurn: false },
    { fails: 2, inTurn: false },
  ]
  it.each(overlaps)(
    'is there exactly when the recording uses it, however three calls overlap: %o',
    async ({ fails, inTurn, gone }) => {
      logged('warn')
      const { id, claim: file, done } = await madeInBrowser()
      const go = Array.from({ length: 3 }, signal)
      let calls = 0
      beforeCheck.mockImplementation(async () => {
        const call = calls++
        if (calls === 3) {
          if (inTurn) go[0].give()
          else go.forEach(({ give }) => give())
        }
        await go[call].given
        if (call === fails) throw new Error('Storage said no')
      })
      const answers = go.map(async (_, i) => {
        // One after another, so that each is given its turn in this order
        await vi.waitFor(() => expect(calls).toBe(i))
        return ask('finish', done)
      })
      // The next goes on once this one is answered
      answers.forEach((answer, i) => void answer.then(() => go[i + 1]?.give()))
      const used = (await Promise.all(answers)).map((answer) => answer.used)

      const doc = await read(id)
      const inUse = doc.cleaned?.file === file
      if (gone !== undefined) expect(inUse).toBe(!gone)
      expect(used).toEqual([inUse, inUse, inUse])
      expect(stored(file)).toBe(inUse)
      await theOnesDue()
      if (!inUse) await expectServersCopy(id)
      await expectOnlyThoseInUse()
    },
  )

  it('stays when only the answer to the write that puts it in use is lost', async () => {
    logged('warn')
    const { id, claim: file, done } = await madeInBrowser()
    const updateOne = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      const doc = await updateOne(args)
      if ('cleaned' in args.data) throw new Error('Connection terminated unexpectedly')
      return doc
    })
    revalidateTag.mockClear()
    expect(await ask('finish', done)).toEqual({ used: true })
    expect((await read(id)).cleaned!.file).toBe(file)
    expect(revalidateTag).toHaveBeenCalledOnce()
    await expectOnlyThoseInUse()
  })

  it('is asked about again when the database answers nothing at all', async () => {
    logged('warn')
    logged('error')
    const { id, claim: file, done } = await madeInBrowser()
    const updateOne = vi.spyOn(payload.db, 'updateOne').mockRejectedValue(new Error('Gone'))
    expect(await ask('finish', done)).toBe(500)
    expect(stored(file)).toBe(true)
    updateOne.mockRestore()
    expect(await ask('finish', done)).toEqual({ used: true })
    expect((await read(id)).cleaned!.file).toBe(file)
  })

  it('can’t be another recording’s, whose own stays', async () => {
    const theirs = await madeInBrowser()
    await ask('finish', theirs.done)
    const file = recordingOf(40, 1)
    await save(file, 'mine.mp3')
    const mine = await claim(file)
    // Theirs in use, and one that's still being made
    expect(await ask('finish', { ...theirs.done, id: mine.id })).toEqual({ used: false })
    expect(await ask('finish', { ...theirs.done, claim: mine.claim })).toEqual({ used: false })
    const leaving = { id: theirs.id, claim: mine.claim, leaving: 'not mine' }
    expect(await ask('checkIn', leaving)).toEqual({ held: false })
    expect(stored(theirs.claim)).toBe(true)
    expect((await read(theirs.id)).cleaned!.file).toBe(theirs.claim)
    // And its own work goes on
    const copy = copyOf(40)
    expect(await send(mine, copy)).toBe(201)
    expect(await ask('finish', { ...theirs.done, claim: mine.claim })).toEqual({ used: false })
    expect(await ask('finish', finishing(mine, copy))).toEqual({ used: true })
    await expectOnlyThoseInUse()
  })

  it('that comes too late goes', async () => {
    const { id, claim: file, copy, done } = await madeInBrowser()
    // The server took over and is done, and the copy lands after all
    await pass(BROWSER_CLAIM + 500)
    await expectServersCopy(id)
    writeFileSync(path.join(dir, file), copy)
    expect(await ask('finish', done)).toEqual({ used: false })
    await expectServersCopy(id)

    // Its recording may be gone altogether
    await payload.delete({ collection: 'sermon-audio', id })
    answered()
    await theOnesDue()
    writeFileSync(path.join(dir, file), copy)
    expect(await ask('finish', done)).toEqual({ used: false })
    expect(copies()).toEqual([])
  })

  const M4A = Buffer.concat([
    Buffer.from([0, 0, 0, 28]),
    Buffer.from('ftypM4A '),
    Buffer.alloc(9000),
  ])
  const bad: [string, (copy: Buffer) => { sent?: Buffer; done?: Partial<FinishSent> }][] = [
    ['was made with an older recipe', (copy) => ({ sent: copy, done: { recipe: RECIPE - 1 } })],
    ['was never sent', () => ({})],
    ['was cut short', (copy) => ({ sent: copy.subarray(0, copy.length / 2) })],
    ['isn’t an MP3', () => ({ sent: M4A, done: { filesize: M4A.length } })],
    ['is nothing but zeros', (copy) => ({ sent: Buffer.alloc(copy.length) })],
    ['is too long', () => ({ sent: copyOf(51), done: { filesize: copyOf(51).length } })],
    ['is too short', () => ({ sent: copyOf(29), done: { filesize: copyOf(29).length } })],
  ]
  it.each(bad)('that %s is deleted, and the server makes one at once', async (_, make) => {
    const warned = logged('warn')
    const id = await save()
    const mine = await claim()
    const copy = copyOf(40)
    const { sent, done } = make(copy)
    if (sent) expect(await send(mine, sent)).toBe(201)
    expect(await ask('finish', { ...finishing(mine, copy), ...done })).toEqual({ used: false })
    expect(warned).toHaveBeenCalledWith(expect.objectContaining({ recording: id, user: editor }))
    expect(stored(mine.claim)).toBe(false)
    // With no wait
    await theOnesDue()
    await expectServersCopy(id)
    expect((await read(id)).cleaning!.tries).toBe(0)
  })
})

describe('from the browser to the server', () => {
  it('when the browser has gone quiet for a minute, and not before', async () => {
    const id = await save()
    const mine = await claim()
    // What the save left the server finds it taken
    await pass(BROWSER_FIRST + 500)
    expect(make).not.toHaveBeenCalled()
    for (const progress of [12, 40]) {
      await pass(CHECK_IN_EVERY)
      const waveform = progress === 12 ? WAVEFORM : undefined
      expect(await ask('checkIn', { ...mine, progress, waveform })).toEqual({ held: true })
      const { cleaning } = await read(id)
      expect(cleaning).toMatchObject({ progress, waveform: WAVEFORM, leftover: mine.claim })
      expect(Date.parse(cleaning!.runningUntil!)).toBe(Date.now() + BROWSER_CLAIM)
    }
    // What the claim and the first check-in left it find a later check-in, and so does the timer
    const { cleanUpNext } = await import('@/sermons/sound/cleanUp')
    await pass(BROWSER_CLAIM - 1)
    await cleanUpNext(payload)
    expect(make).not.toHaveBeenCalled()
    await pass(501)
    expect(make).toHaveBeenCalledOnce()
    await expectServersCopy(id)
    expect(await ask('checkIn', { ...mine, progress: 80 })).toEqual({ held: false })
  })

  it('at once when the browser is leaving', async () => {
    const id = await save()
    const mine = await claim()
    await ask('checkIn', { ...mine, progress: 30 })
    const info = logged()
    expect(await ask('checkIn', { ...mine, leaving: 'the page was closed' })).toEqual({
      held: false,
    })
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'A browser let go of a recording: the page was closed',
        recording: id,
        user: editor,
      }),
    )
    await theOnesDue()
    await expectServersCopy(id)
    // Said again, it does nothing more
    await ask('checkIn', { ...mine, leaving: 'the page was closed' })
    await theOnesDue()
    expect(make).toHaveBeenCalledOnce()
  })

  it('but not while a browser that slept past its minute goes on, if nobody took over', async () => {
    const id = await save()
    const mine = await claim()
    // Not yet the server's turn when it looks
    const later = new Date(Date.now() + BROWSER_CLAIM * 4).toISOString()
    await set(id, { cleaning: { nextTryAt: later } })
    await pass(BROWSER_CLAIM * 3)
    expect(await ask('checkIn', { ...mine, progress: 50 })).toEqual({ held: true })
  })
})

describe('from the server to a browser', () => {
  /** Makes the server's copy only once `finish` is called; stops when told to, as FFmpeg does */
  const makeSlowly = () => {
    const [started, finished] = [signal(), signal()]
    make.mockImplementationOnce(async (from, to, trim, options) => {
      started.give()
      const stop = options!.signal!
      stop.addEventListener('abort', () => finished.fail(stop.reason))
      await finished.given
      return makeAtOnce(from, to, trim)
    })
    return { started: started.given, finish: finished.give }
  }

  it('never while the server has it, 15 seconds after a save', async () => {
    const id = await save()
    const slow = makeSlowly()
    vi.advanceTimersByTime(BROWSER_FIRST + 500)
    await slow.started
    expect(await claim()).toEqual({})
    slow.finish()
    await theOnesDue()
    await expectServersCopy(id)
    expect(await claim()).toEqual({})
  })

  it('when a new trim is saved, which stops the server', async () => {
    const id = await save()
    const slow = makeSlowly()
    vi.advanceTimersByTime(BROWSER_FIRST + 500)
    await slow.started
    await setTrim(id, { startAt: 10 })
    const mine = await claim(undefined, { start: 10 })
    expect(mine.id).toBe(id)
    // The server's next beat tells it. What the save left it finds the recording taken.
    await vi.advanceTimersByTimeAsync(BEAT)
    await theOnesDue()
    await pass(BROWSER_FIRST + 500 - BEAT)
    expect(make).toHaveBeenCalledOnce()
    const copy = copyOf(30)
    await send(mine, copy)
    expect(await ask('finish', finishing(mine, copy))).toEqual({ used: true })
    expect((await read(id)).cleaned).toMatchObject({ file: mine.claim, duration: 30 })
    await expectOnlyThoseInUse()
  })

  it('and from one browser’s work to another’s, when a trim is saved', async () => {
    const { id, claim: file, copy, done } = await madeInBrowser()
    await setTrim(id, { startAt: 10 })
    expect(await ask('checkIn', { id, claim: file, progress: 90 })).toEqual({ held: false })
    expect(await ask('finish', done)).toEqual({ used: false })
    expect((await read(id)).cleaned!.file).toBeNull()
    // The next to claim it deletes the first one's file, which the recording still names
    const mine = await claim(undefined, { start: 10 })
    expect(stored(file)).toBe(false)
    // Even if it's sent after all
    writeFileSync(path.join(dir, file), copy)
    expect(await ask('finish', done)).toEqual({ used: false })
    await send(mine, copyOf(30))
    expect(await ask('finish', finishing(mine, copyOf(30)))).toEqual({ used: true })
    await expectOnlyThoseInUse()
  })
})

describe('a restart of the site', () => {
  let before: Payload['collections']['sermon-audio']['config']['endpoints']
  beforeEach(() => {
    before = payload.collections['sermon-audio'].config.endpoints
  })
  afterEach(() => {
    payload.collections['sermon-audio'].config.endpoints = before
  })

  /** Loads the worker and the endpoints afresh, and forgets whatever the old ones left for later */
  const restart = async () => {
    vi.clearAllTimers()
    looks.length = 0
    vi.resetModules()
    const { browserEndpoints } = await import('@/sermons/sound/browserEndpoints')
    const ours = browserEndpoints.map(({ path }) => path)
    payload.collections['sermon-audio'].config.endpoints = [
      ...browserEndpoints,
      ...(before || []).filter((endpoint) => !ours.includes(endpoint.path)),
    ]
    return import('@/sermons/sound/cleanUp')
  }

  it('leaves a browser its claim, and is told when it goes quiet again', async () => {
    const id = await save()
    const mine = await claim()
    await restart()
    // More than a minute, and nobody took over
    await pass(BROWSER_CLAIM + 10_000)
    expect(await ask('checkIn', { ...mine, progress: 50 })).toEqual({ held: true })
    await pass(BROWSER_CLAIM - 1000)
    expect(make).not.toHaveBeenCalled()
    await pass(1500)
    await expectServersCopy(id)
  })

  it('has its timer take up what a browser left', async () => {
    const id = await save()
    await claim()
    const { cleanUpNext } = await restart()
    await pass(BROWSER_CLAIM - 1)
    await cleanUpNext(payload)
    expect(make).not.toHaveBeenCalled()
    await pass(1)
    await cleanUpNext(payload)
    await expectServersCopy(id)
  })
})

describe('sending a copy', () => {
  it('without Azure is to the site, only as one that a recording is waiting for', async () => {
    const put = (name: string) =>
      request('PUT', `${cleanUpURL('copy')}?name=${encodeURIComponent(name)}`, 'x', tokens.sermons)
    await save()
    for (const name of ['', 'sermon.mp3', 'cleaned/../sermon.mp3']) {
      expect((await put(name)).status, name).toBe(400)
    }
    expect((await put(newCleanedFile())).status).toBe(403)
    expect(copies()).toEqual([])
    const { id, claim: file, done } = await madeInBrowser(41)
    await ask('finish', done)
    // Nor over one in use
    expect((await put(file)).status).toBe(403)
    expect((await read(id)).cleaned!.filesize).toBe(readFileSync(path.join(dir, file)).length)
  })

  it('with Azure is straight to storage, which the server then asks about it', async () => {
    logged('warn')
    // As much of Azure as this needs, on this computer
    const blobs = new Map<string, { data: Buffer; type?: string }>()
    const requests: string[] = []
    const server: Server = createServer(async (req, res) => {
      const url = new URL(req.url!, 'http://localhost')
      const name = decodeURIComponent(url.pathname).replace('/devtest/sermons/', '')
      const range = req.headers['x-ms-range'] ?? req.headers.range
      requests.push([req.method, name, range].filter(Boolean).join(' '))
      const blob = blobs.get(name)
      if (req.method === 'PUT') {
        const sent: Buffer[] = []
        for await (const part of req) sent.push(part)
        const data = Buffer.concat(sent)
        // The site may write what it likes, and a browser's address only make a file
        const { sp, sig } = Object.fromEntries(url.searchParams)
        const allowed = req.headers.authorization || (sp === 'c' && sig && !blob)
        if (allowed) blobs.set(name, { data, type: req.headers['content-type'] })
        res.writeHead(allowed ? 201 : 403).end()
      } else if (!blob) {
        res.writeHead(404, { 'x-ms-error-code': 'BlobNotFound' }).end()
      } else if (req.method === 'DELETE') {
        blobs.delete(name)
        res.writeHead(202).end()
      } else {
        const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(String(range)) ?? []
        const data = from ? blob.data.subarray(Number(from), Number(to) + 1) : blob.data
        res.writeHead(from ? 206 : 200, {
          etag: '"1"',
          'content-length': data.length,
          'content-type': blob.type,
        })
        res.end(req.method === 'HEAD' ? undefined : data)
      }
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const account = `http://127.0.0.1:${(server.address() as AddressInfo).port}/devtest`
    try {
      const original = recordingOf(200)
      const id = await save(original)
      blobs.set('sermon.mp3', { data: original, type: 'audio/mpeg' })
      vi.stubEnv('AZURE_AUDIO_ACCOUNT_BASEURL', account)
      vi.stubEnv(
        'AZURE_AUDIO_CONNECTION_STRING',
        `DefaultEndpointsProtocol=http;AccountName=devtest;BlobEndpoint=${account};` +
          `AccountKey=${Buffer.alloc(64, 7).toString('base64')}`,
      )
      const mine = await claim(original)
      expect(mine.id).toBe(id)
      // Three small pieces of the original
      expect(requests).toHaveLength(3)
      for (const asked of requests) expect(asked).toMatch(/^GET sermon\.mp3 bytes=\d+-\d+$/)

      const to = new URL(mine.uploadTo)
      expect(`${to.origin}${to.pathname}`).toBe(`${account}/sermons/${mine.claim}`)
      expect(Object.fromEntries(to.searchParams)).toMatchObject({ sp: 'c', sr: 'b', spr: 'https' })
      const lasts = Date.parse(to.searchParams.get('se')!) - Date.now()
      expect(lasts).toBeGreaterThan(119 * 60_000)
      expect(lasts).toBeLessThanOrEqual(120 * 60_000)

      const copy = copyOf(200)
      const sending = {
        method: 'PUT',
        headers: { 'content-type': 'audio/mpeg', 'x-ms-blob-type': 'BlockBlob' },
        body: new Uint8Array(copy),
      }
      expect((await realFetch(mine.uploadTo, sending)).status).toBe(201)
      expect((await realFetch(mine.uploadTo, sending)).status).toBe(403)
      requests.length = 0
      expect(await ask('finish', finishing(mine, copy))).toEqual({ used: true })
      // Only its start is read back
      expect(requests).toEqual([`HEAD ${mine.claim}`, `GET ${mine.claim} bytes=0-65535`])
      expect((await read(id)).cleaned).toMatchObject({
        url: `${account}/sermons/${mine.claim}`,
        filesize: copy.length,
        duration: 200,
      })

      // One of another type, which is deleted
      await setTrim(id, { startAt: 5 })
      const again = await claim(original, { start: 5 })
      blobs.set(again.claim, { data: copyOf(195), type: 'text/html' })
      expect(await ask('finish', finishing(again, copyOf(195)))).toEqual({ used: false })
      expect(blobs.has(again.claim)).toBe(false)
      // The server makes one, from storage and to it
      await theOnesDue()
      const { cleaned } = await read(id)
      expect(blobs.get(cleaned!.file!)?.data.toString()).toBe(SERVERS)
      expect([...blobs.keys()].sort()).toEqual([mine.claim, cleaned!.file, 'sermon.mp3'].sort())

      // The site itself takes none
      const put = `${cleanUpURL('copy')}?name=${again.claim}`
      expect((await request('PUT', put, 'x', tokens.sermons)).status).toBe(404)
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })
})
