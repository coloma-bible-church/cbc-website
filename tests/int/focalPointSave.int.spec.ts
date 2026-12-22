// @vitest-environment node
// Moving a photo's focal point in Edit Image doesn't process the photo: only the sharing and square
// crops are made again, after the save has answered (src/media/focalPoint.ts).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync } from 'fs'
import os from 'os'
import path from 'path'
import { handleEndpoints, type Payload } from 'payload'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { PENDING_CACHE, VERSIONED_CACHE } from '@/media/fileCache'
import { cropsNothing } from '@/media/focalPoint'
import type { Media } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

vi.setConfig({ testTimeout: 120_000 })

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

/** What the saves left to run after answering */
const later = vi.hoisted(() => [] as (() => Promise<unknown>)[])
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: () => Promise<unknown>) => later.push(task),
}))

let payload: Payload
let stop: () => Promise<void>
let staticDir: string | undefined
let tempDir: string
let files: string
let token = ''

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('focal-point'))
  const upload = payload.collections.media.config.upload
  staticDir = upload.staticDir
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'cbc-focal-'))
  upload.staticDir = files = path.join(tempDir, 'media')
  const account = { email: 'editor@example.test', name: 'Ed Editor', password: 'focal-test' }
  await payload.create({ collection: 'users', data: account })
  token = (await payload.login({ collection: 'users', data: account })).token!
})

afterAll(async () => {
  if (payload) payload.collections.media.config.upload.staticDir = staticDir
  await stop?.()
  if (tempDir) rmSync(tempDir, { recursive: true, force: true })
})

beforeEach(async () => {
  await payload.db.deleteMany({ collection: 'media', where: {} })
  rmSync(files, { recursive: true, force: true })
  mkdirSync(files, { recursive: true })
  later.length = 0
})

const PLAIN = ['thumbnail', 'small', 'medium', 'w1200', 'large', 'w1600', 'xlarge'] as const
const CROPS = ['square', 'og'] as const

/** A picture whose every part differs, so each focal point gives different crops */
async function picture(width = 2400, height = 1800) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#86a3b8',
      noise: { type: 'gaussian', mean: 120, sigma: 40 },
    },
  })
    .jpeg()
    .toBuffer()
}

const add = (data: Buffer, mimetype: string, name: string, fields: Partial<Media> = {}) =>
  payload.create({
    collection: 'media',
    data: { alt: 'A photo', ...fields },
    file: { data, mimetype, name, size: data.length },
  })

const find = (id: number) => payload.findByID({ collection: 'media', id, depth: 0 })
const stored = (filename?: string | null) => readFileSync(path.join(files, filename!))

const OLD = new Date('2020-01-01T00:00:00Z')
/** Dates every file of the item long ago, so that writing one shows */
function age(item: Media) {
  for (const name of [item, ...Object.values(item.sizes ?? {})]) {
    if (name?.filename) utimesSync(path.join(files, name.filename), OLD, OLD)
  }
}
const untouched = (filename?: string | null) =>
  statSync(path.join(files, filename!)).mtimeMs === OLD.getTime()

/** A save from Edit Image, as the admin sends it */
async function editImage(item: Media, focal: { x: number; y: number }, width = 100) {
  const query = new URLSearchParams({
    'uploadEdits[crop][x]': '0',
    'uploadEdits[crop][y]': '0',
    'uploadEdits[crop][width]': String(width),
    'uploadEdits[crop][height]': '100',
    'uploadEdits[crop][unit]': '%',
    'uploadEdits[focalPoint][x]': String(focal.x),
    'uploadEdits[focalPoint][y]': String(focal.y),
    'uploadEdits[widthInPixels]': String(Math.round((item.width! * width) / 100)),
    'uploadEdits[heightInPixels]': String(item.height),
  })
  const form = new FormData()
  form.append('_payload', JSON.stringify({ alt: item.alt, focalX: 50, focalY: 50 }))
  const res = await handleEndpoints({
    config: payload.config,
    request: new Request(`http://localhost/api/media/${item.id}?${query}`, {
      method: 'PATCH',
      body: form,
      headers: { Authorization: `JWT ${token}` },
    }),
  })
  expect(res.status).toBe(200)
  return ((await res.json()) as { doc: Media }).doc
}

/** The crops Payload makes of the stored photo, uploaded again with that focal point */
async function payloadsCrops(item: Media, focal: { x: number; y: number }) {
  const again = await add(stored(item.filename), 'image/webp', 'again.webp', {
    focalX: focal.x,
    focalY: focal.y,
  })
  return Object.fromEntries(CROPS.map((name) => [name, stored(again.sizes![name]!.filename)]))
}

const runLater = async () => {
  for (const task of later.splice(0)) await task()
}

/** How long a browser may keep the file at its versioned address */
async function cacheOf(item: Media, filename?: string | null) {
  const res = await handleEndpoints({
    config: payload.config,
    request: new Request(
      `http://localhost/api/media/file/${filename}?${encodeURIComponent(item.updatedAt)}`,
    ),
  })
  expect(res.status).toBe(200)
  await res.arrayBuffer()
  return res.headers.get('Cache-Control')
}

describe('a save from Edit Image that only moves the focal point', () => {
  it('saves it without processing the photo, then remakes the two crops', async () => {
    const item = await add(await picture(), 'image/jpeg', 'hall.jpg')
    const expected = await payloadsCrops(item, { x: 90, y: 10 })
    const before = Object.fromEntries(CROPS.map((n) => [n, stored(item.sizes![n]!.filename)]))
    age(item)

    const saved = await editImage(item, { x: 90.4, y: 9.6 })
    expect(saved).toMatchObject({ focalX: 90, focalY: 10, filename: item.filename })
    expect(saved.updatedAt).not.toBe(item.updatedAt)
    // The save has answered, and nothing is written yet
    expect(later).toHaveLength(1)
    for (const name of [...PLAIN, ...CROPS]) {
      expect(untouched(saved.sizes![name]!.filename), name).toBe(true)
    }

    await runLater()
    expect(untouched(item.filename)).toBe(true)
    for (const name of PLAIN) expect(untouched(item.sizes![name]!.filename), name).toBe(true)
    for (const name of CROPS) {
      const { filename } = item.sizes![name]!
      expect(stored(filename).equals(before[name]), name).toBe(false)
      expect(stored(filename).equals(expected[name]), name).toBe(true)
    }
    const after = await find(item.id)
    expect(after.updatedAt).toBe(saved.updatedAt)
    expect(after.sizes?.og).toMatchObject({
      filename: item.sizes!.og!.filename,
      filesize: expected.og.length,
    })
  })

  it('has browsers check back for the crops until they’re written', async () => {
    const item = await add(await picture(), 'image/jpeg', 'hall.jpg')
    await editImage(item, { x: 90, y: 10 })
    const saved = await editImage(item, { x: 5, y: 95 })
    for (const name of CROPS) {
      expect(await cacheOf(saved, saved.sizes![name]!.filename), name).toBe(PENDING_CACHE)
    }
    expect(await cacheOf(saved, saved.sizes!.small!.filename)).toBe(VERSIONED_CACHE)

    const [first, second] = later.splice(0)
    await first()
    // The second save's crops are still to come
    expect(await cacheOf(saved, saved.sizes!.og!.filename)).toBe(PENDING_CACHE)
    await second()
    for (const name of CROPS) {
      expect(await cacheOf(saved, saved.sizes![name]!.filename), name).toBe(VERSIONED_CACHE)
    }
  })

  it('records the new size of the 1200 copy when it is the sharing crop’s file', async () => {
    const item = await add(await picture(2401, 1260), 'image/jpeg', 'wide.jpg')
    const { filename } = item.sizes!.og!
    expect(item.sizes!.w1200!.filename).toBe(filename)
    await editImage(item, { x: 100, y: 10 })
    await runLater()
    const after = await find(item.id)
    const { length } = stored(filename)
    expect(after.sizes!.og!.filesize).toBe(length)
    expect(after.sizes!.w1200!.filesize).toBe(length)
  })

  it('ends with the crops for the last of two quick saves', async () => {
    const item = await add(await picture(), 'image/jpeg', 'hall.jpg')
    const expected = await payloadsCrops(item, { x: 5, y: 95 })
    await editImage(item, { x: 90, y: 10 })
    await editImage(item, { x: 5, y: 95 })
    expect(later).toHaveLength(2)
    await Promise.all(later.splice(0).map((task) => task()))
    for (const name of CROPS) {
      expect(stored(item.sizes![name]!.filename).equals(expected[name]), name).toBe(true)
    }
  })

  it('remakes the crops for a plain focalX and focalY too', async () => {
    const item = await add(await picture(), 'image/jpeg', 'hall.jpg')
    const expected = await payloadsCrops(item, { x: 80, y: 20 })
    await payload.update({ collection: 'media', id: item.id, data: { focalX: 80, focalY: 20 } })
    await runLater()
    for (const name of CROPS) {
      expect(stored(item.sizes![name]!.filename).equals(expected[name]), name).toBe(true)
    }
  })

  it('keeps the old crops, without failing the save, when they can’t be remade', async () => {
    const item = await add(await picture(), 'image/jpeg', 'hall.jpg')
    const og = stored(item.sizes!.og!.filename)
    const logged = vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
    await editImage(item, { x: 90, y: 10 })
    rmSync(path.join(files, item.filename!))
    await runLater()
    expect(logged).toHaveBeenCalledOnce()
    expect(stored(item.sizes!.og!.filename).equals(og)).toBe(true)
    logged.mockRestore()
  })
})

describe('a real crop', () => {
  it('is Payload’s to make, every copy', async () => {
    const item = await add(await picture(), 'image/jpeg', 'hall.jpg')
    age(item)
    const saved = await editImage(item, { x: 50, y: 50 }, 75)
    expect(saved).toMatchObject({ width: 1800, height: 1800 })
    expect(later).toHaveLength(0)
    for (const name of [...PLAIN.slice(0, -1), ...CROPS]) {
      expect(untouched(saved.sizes![name]!.filename), name).toBe(false)
    }
  })

  it('is told from the whole photo', () => {
    const photo = { width: 2000, height: 1000 }
    const whole = { x: '0', y: '0', width: '100', height: '100', unit: '%' }
    const pixels = { widthInPixels: '2000', heightInPixels: '1000' }
    expect(cropsNothing({ crop: whole, ...pixels }, photo)).toBe(true)
    expect(cropsNothing({}, photo)).toBe(true)
    expect(cropsNothing({ crop: { ...whole, x: '1' }, ...pixels }, photo)).toBe(false)
    expect(cropsNothing({ crop: { ...whole, height: '50' }, ...pixels }, photo)).toBe(false)
    expect(cropsNothing({ crop: whole, ...pixels, widthInPixels: '500' }, photo)).toBe(false)
    expect(cropsNothing({ crop: { ...whole, unit: 'px' } }, photo)).toBe(false)
  })
})
