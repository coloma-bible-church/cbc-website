// @vitest-environment node
// Giving photos stored before the 1200- and 1600-pixel copies existed those copies, as Payload
// makes them of a new upload (src/media/regenerateCopies.ts, run by
// scripts/regenerate-media-copies.ts): only new files, nothing replaced or deleted, and each item's
// updatedAt kept. Payload's own copies are what each test compares with.
import { createHash } from 'crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync } from 'fs'
import os from 'os'
import path from 'path'
import type { Payload } from 'payload'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { samplePdf } from '@/bulletins/preview/samplePdf'
import { cleanUploadedPhoto } from '@/hooks/cleanUploadedPhoto'
import { mediaSrcSet } from '@/media/publicUrl'
import {
  folderStore,
  makeCopy,
  mediaStore,
  NEW_COPIES,
  regenerateCopies,
  type MediaStore,
} from '@/media/regenerateCopies'
import type { Media } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Making and reading photos a screen's size takes a few seconds
vi.setConfig({ testTimeout: 120_000 })

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

/** The blobs of the Azure container the tests stand in for, by name */
const blobs = vi.hoisted(() => new Map<string, { data: Buffer; type?: string }>())
const connections = vi.hoisted(() => [] as { connection: string; container: string }[])
vi.mock('@azure/storage-blob', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@azure/storage-blob')>()),
  BlobServiceClient: {
    fromConnectionString: (connection: string) => ({
      getContainerClient: (container: string) => {
        connections.push({ connection, container })
        return {
          accountName: 'stexample',
          getBlockBlobClient: (name: string) => ({
            exists: async () => blobs.has(name),
            downloadToBuffer: async () => {
              const blob = blobs.get(name)
              if (!blob) throw new Error(`No blob ${name}`)
              return blob.data
            },
            upload: async (
              data: Buffer,
              length: number,
              options: { blobHTTPHeaders?: { blobContentType?: string } },
            ) => {
              expect(length).toBe(data.length)
              blobs.set(name, { data, type: options.blobHTTPHeaders?.blobContentType })
            },
          }),
        }
      },
    }),
  },
}))

let payload: Payload
let stop: () => Promise<void>
let staticDir: string | undefined
let tempDir: string
let files: string

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('media-copies'))
  // Uploads go to a folder of the test's own, not the project's public/media
  const upload = payload.collections.media.config.upload
  staticDir = upload.staticDir
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'cbc-media-copies-'))
  upload.staticDir = files = path.join(tempDir, 'media')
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
})

afterEach(() => vi.unstubAllEnvs())

/** A detailed picture, so that saving it again shows: colored blocks over a grain */
async function picture(width: number, height: number, format: 'jpeg' | 'png' | 'gif' = 'jpeg') {
  const block = (background: string, w: number, h: number) => ({
    input: { create: { width: w, height: h, channels: 3 as const, background } },
  })
  const image = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#86a3b8',
      noise: { type: 'gaussian', mean: 120, sigma: 30 },
    },
  }).composite([
    { ...block('#1a3049', Math.round(width / 3), Math.round(height / 2)), left: 0, top: 0 },
    { ...block('#ca7015', Math.round(width / 4), Math.round(height / 3)), left: 40, top: 60 },
  ])
  return image.toFormat(format, format === 'jpeg' ? { quality: 90 } : {}).toBuffer()
}

const MIME = { jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' }

const add = (data: Buffer, mimetype: string, name: string, fields: Partial<Media> = {}) =>
  payload.create({
    collection: 'media',
    data: { alt: 'A photo', ...fields },
    file: { data, mimetype, name, size: data.length },
  })

const stored = (filename?: string | null) => readFileSync(path.join(files, filename!))

const find = (id: number) => payload.findByID({ collection: 'media', id, depth: 0 })

/** The item as the database has it, without what reading it adds */
const raw = async (id: number) =>
  (await payload.db.findOne({ collection: 'media', where: { id: { equals: id } } })) as Media

/** Every file in Media's folder, with a hash of what's in it */
const folder = () =>
  Object.fromEntries(
    readdirSync(files).map((name) => [
      name,
      createHash('sha256').update(stored(name)).digest('hex'),
    ]),
  )

const EMPTY = {
  url: null,
  width: null,
  height: null,
  mimeType: null,
  filesize: null,
  filename: null,
}

/**
 * Makes an item as a photo stored before the new copies is: their files gone (unless another of
 * its copies names the same file) and their columns empty, its updatedAt as it was
 */
async function asBefore(id: number) {
  const item = await find(id)
  const others = Object.entries(item.sizes ?? {})
    .filter(([name]) => !(NEW_COPIES as readonly string[]).includes(name))
    .map(([, copy]) => copy?.filename)
  for (const name of NEW_COPIES) {
    const filename = item.sizes?.[name]?.filename
    if (filename && !others.includes(filename)) unlinkSync(path.join(files, filename))
  }
  await payload.db.updateOne({
    collection: 'media',
    id,
    data: { sizes: { w1200: EMPTY, w1600: EMPTY }, updatedAt: null },
  })
  const before = await find(id)
  expect(before.sizes?.w1200?.filename ?? null).toBeNull()
  expect(before.updatedAt).toBe(item.updatedAt)
  return before
}

const run = (options: Partial<Parameters<typeof regenerateCopies>[1]> = {}) =>
  regenerateCopies(payload, { store: folderStore(files), ...options })

describe('a photo stored before the 1200 and 1600 copies', () => {
  it('gets the copies Payload makes of the same file, recorded as Payload records them', async () => {
    const photo = await add(await picture(2400, 1600), MIME.jpeg, 'church.jpg')
    expect(photo.filename).toBe('church.webp')
    // Payload's copies of the very file the photo is stored as: the same picture uploaded again
    // (a clean WebP, which Media passes to Payload as it is, src/hooks/cleanUploadedPhoto.ts)
    const again = await add(stored(photo.filename), MIME.webp, 'again.webp')
    expect(again.sizes?.w1200).toMatchObject({ filename: 'again-1200x800.webp', width: 1200 })
    expect(again.sizes?.w1600).toMatchObject({ filename: 'again-1600x1067.webp', width: 1600 })

    const before = await asBefore(photo.id)
    const filesBefore = folder()
    const rawBefore = await raw(photo.id)
    expect(mediaSrcSet(before)).not.toMatch(/ 1[26]00w/)

    const result = await run()
    expect(result).toMatchObject({ upToDate: 1, tooNarrow: 0, notPictures: 0, failed: [] })
    expect(result.made).toEqual([
      {
        id: photo.id,
        filename: 'church.webp',
        copies: [
          expect.objectContaining({ size: 'w1200', filename: 'church-1200x800.webp' }),
          expect.objectContaining({ size: 'w1600', filename: 'church-1600x1067.webp' }),
        ],
      },
    ])

    // The same files Payload made, byte for byte, and recorded the same way
    const rawAfter = await raw(photo.id)
    const rawAgain = await raw(again.id)
    for (const name of NEW_COPIES) {
      const made = rawAfter.sizes![name]!
      const payloads = rawAgain.sizes![name]!
      expect(made.filename).toBe(payloads.filename!.replace(/^again-/, 'church-'))
      expect(made).toEqual({
        ...payloads,
        filename: made.filename,
        url: payloads.url?.replace('again-', 'church-') ?? null,
      })
      expect(stored(made.filename).equals(stored(payloads.filename))).toBe(true)
    }

    // Nothing else changed: its photo, its other copies, its updatedAt, and every other file
    const { sizes: sizesBefore, ...restBefore } = rawBefore
    const { sizes: sizesAfter, ...restAfter } = rawAfter
    expect(restAfter).toEqual(restBefore)
    expect({ ...sizesAfter, w1200: EMPTY, w1600: EMPTY }).toEqual(sizesBefore)
    expect(folder()).toEqual({
      ...filesBefore,
      'church-1200x800.webp': expect.any(String),
      'church-1600x1067.webp': expect.any(String),
    })

    // And pages offer them, at the site's own addresses with the photo's version
    const after = await find(photo.id)
    expect(after.sizes?.w1200?.url).toBe('/api/media/file/church-1200x800.webp')
    const version = `?${encodeURIComponent(before.updatedAt)}`
    expect(mediaSrcSet(after)).toContain(`/api/media/file/church-1200x800.webp${version} 1200w`)
    expect(mediaSrcSet(after)).toContain(`/api/media/file/church-1600x1067.webp${version} 1600w`)
  })

  it('cuts each copy around the photo’s focal point where Payload’s rounding trims it', async () => {
    // Like the home page's photo, 2560 × 1828, whose 1200 copy is 856.9 pixels high: Payload
    // scales it to 857 high and cuts the copy out of that. And one whose scaled width comes out a
    // pixel over, so where the focal point is decides which column goes.
    for (const [width, height] of [
      [2560, 1828],
      [2401, 1000],
    ]) {
      const focus = { focalX: 90, focalY: 10 }
      const photo = await add(await picture(width, height), MIME.jpeg, 'hero.jpg', focus)
      const again = await add(stored(photo.filename), MIME.webp, 'again.webp', focus)
      expect(photo).toMatchObject({ width, height, ...focus })
      await asBefore(photo.id)
      expect((await run()).failed).toEqual([])
      const after = await find(photo.id)
      for (const name of NEW_COPIES) {
        const ours = after.sizes?.[name]
        const theirs = again.sizes?.[name]
        expect(ours?.filename).toBe(theirs?.filename?.replace(/^again-/, 'hero-'))
        expect(ours).toMatchObject({ width: theirs?.width, height: theirs?.height })
        expect(stored(ours?.filename).equals(stored(theirs?.filename)), name).toBe(true)
      }
      await payload.db.deleteMany({ collection: 'media', where: {} })
    }
  })

  it('has nothing to do the second time', async () => {
    const photo = await add(await picture(2000, 1500), MIME.jpeg, 'hall.jpg')
    await asBefore(photo.id)
    expect((await run()).made).toHaveLength(1)
    const filesBefore = folder()
    const rawBefore = await raw(photo.id)

    expect(await run()).toEqual({
      made: [],
      upToDate: 1,
      tooNarrow: 0,
      notPictures: 0,
      failed: [],
      stoppedAtLimit: false,
    })
    expect(folder()).toEqual(filesBefore)
    expect(await raw(photo.id)).toEqual(rawBefore)
  })

  it('says what it would make on a dry run, writing nothing', async () => {
    const photo = await add(await picture(2000, 1500), MIME.jpeg, 'hall.jpg')
    await asBefore(photo.id)
    const filesBefore = folder()
    const rawBefore = await raw(photo.id)
    const lines: string[] = []

    const dry = await run({ dryRun: true, log: (line) => lines.push(line) })
    expect(folder()).toEqual(filesBefore)
    expect(await raw(photo.id)).toEqual(rawBefore)
    expect(lines).toEqual([
      expect.stringMatching(
        /^Would give hall\.webp \(item \d+\): hall-1200x900\.webp \(\d+ KB\), hall-1600x1200\.webp \(\d+ KB\)$/,
      ),
    ])

    // What the real run then makes
    const real = await run()
    expect(real.made).toEqual(dry.made)
  })

  it('makes only the copies a picture is wide enough for, and none of a PDF', async () => {
    const between = await add(await picture(1400, 1000), MIME.jpeg, 'between.jpg')
    const narrow = await add(await picture(1000, 700), MIME.jpeg, 'narrow.jpg')
    // As wide as a bulletin's preview
    const preview = await add(await picture(800, 1035), MIME.jpeg, 'preview.jpg')
    const pdf = samplePdf({ heading: 'Sunday, December 13, 2026' })
    await add(Buffer.from(pdf), 'application/pdf', 'bulletin.pdf')
    expect(between.sizes?.w1600?.filename).toBeNull()
    expect(narrow.sizes?.w1200?.filename).toBeNull()
    for (const item of [between, narrow, preview]) await asBefore(item.id)

    const result = await run()
    expect(result).toMatchObject({ upToDate: 0, tooNarrow: 2, notPictures: 1, failed: [] })
    expect(result.made).toEqual([
      {
        id: between.id,
        filename: 'between.webp',
        copies: [expect.objectContaining({ size: 'w1200', filename: 'between-1200x857.webp' })],
      },
    ])
    expect((await find(between.id)).sizes?.w1600?.filename).toBeNull()
  })

  it('makes a JPEG’s, PNG’s and GIF’s copies as their own kind, as Payload does', async () => {
    // Stored as they came, as Media kept photos before it cleaned them (and keeps a GIF still),
    // each uploaded again for Payload's copies of the file as it's stored
    const hooks = payload.collections.media.config.hooks
    const cleaning = hooks.beforeOperation
    hooks.beforeOperation = cleaning.filter((hook) => hook !== cleanUploadedPhoto)
    const items: Media[] = []
    const payloads = new Map<string, Buffer>()
    try {
      for (const [format, width, height] of [
        ['jpeg', 1700, 1100],
        ['png', 1300, 800],
        ['gif', 1300, 300],
      ] as const) {
        const ext = format === 'jpeg' ? 'jpg' : format
        const item = await add(await picture(width, height, format), MIME[format], `old.${ext}`)
        const again = await add(stored(item.filename), MIME[format], `again.${ext}`)
        for (const name of NEW_COPIES) {
          const filename = again.sizes?.[name]?.filename
          if (filename) payloads.set(filename.replace(/^again-/, 'old-'), stored(filename))
        }
        items.push(item)
      }
    } finally {
      hooks.beforeOperation = cleaning
    }
    for (const item of items) await asBefore(item.id)
    expect([...payloads.keys()]).toEqual([
      'old-1200x776.jpg',
      'old-1600x1035.jpg',
      'old-1200x738.png',
      'old-1200x277.gif',
    ])

    const result = await run()
    expect(result.failed).toEqual([])
    const made = result.made.flatMap(({ copies }) => copies)
    expect(made.map(({ filename, mimeType }) => [filename, mimeType])).toEqual([
      ['old-1200x776.jpg', 'image/jpeg'],
      ['old-1600x1035.jpg', 'image/jpeg'],
      ['old-1200x738.png', 'image/png'],
      ['old-1200x277.gif', 'image/gif'],
    ])
    for (const [filename, data] of payloads)
      expect(stored(filename).equals(data), filename).toBe(true)
  })

  it('records the sharing crop’s file as its 1200 copy when they’d share a name', async () => {
    // Shaped like the sharing crop: Payload's 1200 copy and the crop are both 1200x630
    const photo = await add(await picture(2400, 1260), MIME.jpeg, 'wide.jpg')
    expect(photo.sizes?.og?.filename).toBe('wide-1200x630.webp')
    expect(photo.sizes?.w1200?.filename).toBe('wide-1200x630.webp')
    await asBefore(photo.id)
    const crop = folder()['wide-1200x630.webp']
    expect(crop).toBeDefined()

    const result = await run()
    expect(result.made[0].copies).toEqual([
      expect.objectContaining({ filename: 'wide-1200x630.webp', existing: true }),
      expect.objectContaining({ filename: 'wide-1600x840.webp', existing: false }),
    ])
    // Written over by nothing
    expect(folder()['wide-1200x630.webp']).toBe(crop)
    expect((await find(photo.id)).sizes?.w1200).toMatchObject({
      filename: 'wide-1200x630.webp',
      width: 1200,
      height: 630,
      filesize: photo.sizes?.og?.filesize,
    })
  })
})

describe('what it leaves alone', () => {
  it('a photo whose copy would write over another item’s file', async () => {
    const photo = await add(await picture(2400, 1600), MIME.jpeg, 'church.jpg')
    await asBefore(photo.id)
    // Another item whose own file has that name
    const other = await add(await picture(300, 200), MIME.jpeg, 'church-1200x800.jpg')
    expect(other.filename).toBe('church-1200x800.webp')
    const theirs = folder()['church-1200x800.webp']

    const result = await run()
    expect(result.made).toEqual([])
    expect(result.failed).toEqual([
      {
        id: photo.id,
        filename: 'church.webp',
        error: `its copy church-1200x800.webp would write over item ${other.id}'s file`,
      },
    ])
    expect(folder()['church-1200x800.webp']).toBe(theirs)
    expect((await find(photo.id)).sizes?.w1200?.filename).toBeNull()
  })

  it('a photo whose file is missing, going on with the others', async () => {
    const lost = await add(await picture(2000, 1500), MIME.jpeg, 'lost.jpg')
    const kept = await add(await picture(2000, 1500), MIME.jpeg, 'kept.jpg')
    for (const item of [lost, kept]) await asBefore(item.id)
    unlinkSync(path.join(files, lost.filename!))

    const result = await run()
    expect(result.failed).toEqual([
      { id: lost.id, filename: 'lost.webp', error: `its file isn't in ${files}` },
    ])
    expect(result.made.map(({ id }) => id)).toEqual([kept.id])
    expect(folder()).not.toHaveProperty(['lost-1200x900.webp'])
    expect(folder()).not.toHaveProperty(['lost-1600x1200.webp'])
    expect((await find(lost.id)).sizes?.w1200?.filename).toBeNull()
  })

  it('a photo changed while it ran, which the next run gives its copies', async () => {
    const photo = await add(await picture(2000, 1500), MIME.jpeg, 'hall.jpg')
    await asBefore(photo.id)
    const local = folderStore(files)
    // An editor saves it while its copies are made
    const store: MediaStore = {
      ...local,
      read: async (key) => {
        await payload.update({ collection: 'media', id: photo.id, data: { alt: 'The hall' } })
        return local.read(key)
      },
    }

    const result = await run({ store })
    expect(result.failed).toEqual([
      { id: photo.id, filename: 'hall.webp', error: 'it changed while this ran: run it again' },
    ])
    expect((await find(photo.id)).sizes?.w1200?.filename).toBeNull()
    expect((await run()).made.map(({ id }) => id)).toEqual([photo.id])
  })

  it('the photos after the first --limit that need copies', async () => {
    const first = await add(await picture(2000, 1500), MIME.jpeg, 'first.jpg')
    const second = await add(await picture(2000, 1500), MIME.jpeg, 'second.jpg')
    for (const item of [first, second]) await asBefore(item.id)

    const once = await run({ limit: 1 })
    expect(once).toMatchObject({ made: [{ id: first.id }], stoppedAtLimit: true })
    const twice = await run({ limit: 1 })
    expect(twice).toMatchObject({ made: [{ id: second.id }], upToDate: 1, stoppedAtLimit: false })
  })
})

describe('with Azure storage', () => {
  it('reads and writes the site’s container, each copy with its type', async () => {
    const photo = await add(await picture(2000, 1500), MIME.jpeg, 'hall.jpg')
    await asBefore(photo.id)
    blobs.clear()
    blobs.set('hall.webp', { data: stored('hall.webp'), type: 'image/webp' })
    vi.stubEnv('AZURE_STORAGE_CONNECTION_STRING', 'UseDevelopmentStorage=true')
    vi.stubEnv('AZURE_STORAGE_CONTAINER_NAME', '')

    const store = mediaStore(payload)
    expect(store.where).toBe("the stexample storage account's media container")
    expect(connections.at(-1)).toEqual({
      connection: 'UseDevelopmentStorage=true',
      container: 'media',
    })
    const result = await run({ store })
    expect(result.failed).toEqual([])
    expect([...blobs.keys()]).toEqual(['hall.webp', 'hall-1200x900.webp', 'hall-1600x1200.webp'])
    for (const size of NEW_COPIES) {
      const copy = await makeCopy(stored('hall.webp'), {
        filename: 'hall.webp',
        mimeType: 'image/webp',
        size,
        width: size === 'w1200' ? 1200 : 1600,
      })
      expect(blobs.get(copy.filename)).toEqual({ data: copy.data, type: 'image/webp' })
    }

    vi.stubEnv('AZURE_STORAGE_CONTAINER_NAME', 'other')
    mediaStore(payload)
    expect(connections.at(-1)?.container).toBe('other')
  })

  it('uses Media’s folder without a connection string, as the site does', () => {
    vi.stubEnv('AZURE_STORAGE_CONNECTION_STRING', '')
    expect(mediaStore(payload).where).toBe(files)
  })
})
