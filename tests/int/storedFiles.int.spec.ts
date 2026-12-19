// @vitest-environment node
// Saves with Azure storage on, as on the site: the real cloud storage plugin that
// @payloadcms/storage-azure is built on, with an adapter that keeps the files in memory. The other
// tests run without storage, where files go to folders and the plugin isn't there at all.
//
// The plugin keeps a save's file in the request's `context` and never clears it, and a Local API
// call given no `req` uses the `context` object it's passed as its own. One object passed to two
// saves once carried a preview's picture into its bulletin's save, which stored the picture as the
// bulletin's PDF (December 2026).
import path from 'path'
import { handleEndpoints, type Payload, type Plugin } from 'payload'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { bulletinFileResponse } from '@/bulletins/file'
import { makeBulletinPreview } from '@/bulletins/preview/make'
import { samplePdf } from '@/bulletins/preview/samplePdf'
import { sundayValue } from '@/bulletins/sunday'
import { UNVERSIONED_CACHE, VERSIONED_CACHE } from '@/media/fileCache'
import { STORAGE_CONTEXT_KEY } from '@/plugins/uploads'
import { getMediaUrl } from '@/utilities/getMediaUrl'
import { startTestPayload } from '../helpers/testPayload'

// Drawing a page takes a second or so
vi.setConfig({ testTimeout: 60_000 })

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// The previews a save schedules are made by the tests themselves, when they say
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: () => {},
}))

/** The stored files, by their path in the container, as Azure would keep them */
const stored = vi.hoisted(() => new Map<string, { data: Buffer; type: string }>())

// The site's two azureStorage() calls become the cloud storage plugin with the in-memory adapter,
// for the same collections, with the same options
vi.mock('@payloadcms/storage-azure', async () => {
  const { createRequire } = await import('module')
  const { pathToFileURL } = await import('url')
  // Not a dependency of the site's own, so found from @payloadcms/storage-azure, which uses it
  const azure = createRequire(import.meta.url).resolve('@payloadcms/storage-azure')
  const pluginPath = createRequire(azure).resolve('@payloadcms/plugin-cloud-storage')
  const { cloudStoragePlugin } = (await import(pathToFileURL(pluginPath).href)) as {
    cloudStoragePlugin: (options: { collections: Record<string, unknown> }) => Plugin
  }

  type Options = { collections: Record<string, true | Record<string, unknown>> }
  const keyOf = (prefix: string | undefined, filename: string) =>
    prefix ? path.posix.join(prefix, filename) : filename

  const adapter = ({ prefix }: { prefix?: string }) => ({
    name: 'memory',
    handleUpload: ({
      file,
      storageFilePath,
    }: {
      file: { buffer: Buffer; mimeType: string }
      storageFilePath: string
    }) => {
      stored.set(storageFilePath, { data: Buffer.from(file.buffer), type: file.mimeType })
    },
    handleDelete: ({ storageFilePath }: { storageFilePath: string }) => {
      stored.delete(storageFilePath)
    },
    staticHandler: (_req: unknown, { params }: { params: { filename: string } }) => {
      const file = stored.get(keyOf(prefix, params.filename))
      if (!file) return new Response(null, { status: 404 })
      return new Response(new Uint8Array(file.data), {
        headers: { 'Content-Type': file.type, 'Content-Length': String(file.data.length) },
      })
    },
  })

  return {
    azureStorage: ({ collections }: Options) =>
      cloudStoragePlugin({
        collections: Object.fromEntries(
          Object.entries(collections).map(([slug, options]) => [
            slug,
            { ...(options === true ? {} : options), adapter },
          ]),
        ),
      }),
  }
})

let payload: Payload
let stop: () => Promise<void>
let pdf: Uint8Array
let otherPdf: Uint8Array
let png: Buffer

beforeAll(async () => {
  pdf = samplePdf({ heading: 'Sunday, December 13, 2026' })
  otherPdf = samplePdf({ heading: 'Sunday, December 13, 2026, corrected' })
  png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#c87533' } })
    .png()
    .toBuffer()
  ;({ payload, stop } = await startTestPayload('stored-files'))
})

afterAll(async () => {
  await stop?.()
})

beforeEach(async () => {
  stored.clear()
  await payload.db.deleteMany({ collection: 'bulletins', where: {} })
  await payload.db.deleteMany({ collection: 'media', where: {} })
})

const pdfFile = (data: Uint8Array) => ({
  data: Buffer.from(data),
  mimetype: 'application/pdf',
  name: 'bulletin.pdf',
  size: data.length,
})

const addBulletin = (day = '2026-12-13') =>
  payload.create({
    collection: 'bulletins',
    data: { sunday: sundayValue(day), source: 'uploaded' },
    file: pdfFile(pdf),
  })

/** A bulletin's PDF, as the site serves it */
async function pdfOf(filename: string): Promise<Buffer> {
  const response = await bulletinFileResponse({ config: payload.config, filename })
  expect(response.status).toBe(200)
  return Buffer.from(await response.arrayBuffer())
}

describe('with Azure storage', () => {
  it('stores a bulletin’s PDF in the bulletins folder', async () => {
    const doc = await addBulletin()
    expect(stored.get(`bulletins/${doc.filename}`)?.type).toBe('application/pdf')
    expect(await pdfOf(doc.filename!)).toEqual(Buffer.from(pdf))
  })

  it('keeps the bulletin’s PDF as it was when its preview is made', async () => {
    const doc = await addBulletin()
    expect(await makeBulletinPreview(payload, doc.id)).toBe('made')

    expect(await pdfOf(doc.filename!)).toEqual(Buffer.from(pdf))
    const now = await payload.findByID({ collection: 'bulletins', id: doc.id, depth: 1 })
    const preview = now.preview as { filename: string }
    expect(stored.get(preview.filename)?.type).toBe('image/webp')
  })

  it('keeps a replaced PDF as chosen when its new preview takes the old one’s place', async () => {
    const doc = await addBulletin()
    expect(await makeBulletinPreview(payload, doc.id)).toBe('made')
    const replaced = await payload.update({
      collection: 'bulletins',
      id: doc.id,
      data: {},
      file: pdfFile(otherPdf),
    })
    expect(await makeBulletinPreview(payload, doc.id)).toBe('made')

    expect(await pdfOf(replaced.filename!)).toEqual(Buffer.from(otherPdf))
  })

  it('serves a Media file from storage with how long browsers may keep it', async () => {
    const photo = await payload.create({
      collection: 'media',
      data: { alt: 'A photo' },
      file: { data: png, mimetype: 'image/png', name: 'photo.png', size: png.length },
    })
    const get = (address: string) =>
      handleEndpoints({
        config: payload.config,
        request: new Request(new URL(address, 'http://localhost')),
      })
    const versioned = await get(getMediaUrl(photo.url, photo.updatedAt))
    expect(versioned.status).toBe(200)
    expect(versioned.headers.get('cache-control')).toBe(VERSIONED_CACHE)
    // As stored: the upload's cleanup (src/hooks/cleanUploadedPhoto.ts) made it WebP
    expect(Buffer.from(await versioned.arrayBuffer())).toEqual(stored.get(photo.filename!)!.data)
    const plain = await get(photo.url!)
    expect(plain.headers.get('cache-control')).toBe(UNVERSIONED_CACHE)
    // Not in storage: answered as the storage plugin does, and not kept
    const gone = await get('/api/media/file/gone.png?2026-12-15T02%3A29%3A50.884Z')
    expect(gone.status).toBe(404)
    expect(gone.headers.get('cache-control')).toBeNull()
  })

  it('stores a photo and its sizes cleaned: WebP, the right way up, with no location data', async () => {
    // On its side, as a phone saves it, with where it was taken
    const photo = await sharp({
      create: { width: 3000, height: 2000, channels: 3, background: '#1a3049' },
    })
      .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '10/1 20/1 30/1' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer()
    const doc = await payload.create({
      collection: 'media',
      data: { alt: 'A photo' },
      file: { data: photo, mimetype: 'image/jpeg', name: 'IMG_0412.JPG', size: photo.length },
    })

    expect(doc.filename).toBe('IMG_0412.webp')
    const sizes = Object.values(doc.sizes ?? {}).flatMap((size) => size?.filename ?? [])
    expect(sizes.length).toBeGreaterThan(0)
    for (const filename of [doc.filename!, ...sizes]) {
      const file = stored.get(filename)
      expect(file?.type).toBe('image/webp')
      const { exif, xmp, icc, orientation } = await sharp(file!.data).metadata()
      expect({ exif, xmp, icc, orientation }).toEqual({})
    }
    expect(await sharp(stored.get(doc.filename!)!.data).metadata()).toMatchObject({
      format: 'webp',
      width: 1707,
      height: 2560,
    })
    expect(stored.has('IMG_0412.JPG')).toBe(false)

    // Its file replaced by another of the same name: cleaned too, and the old one's files gone
    const replaced = await payload.update({
      collection: 'media',
      id: doc.id,
      data: {},
      file: { data: photo, mimetype: 'image/jpeg', name: 'IMG_0412.JPG', size: photo.length },
    })
    const replacedSizes = Object.values(replaced.sizes ?? {}).flatMap(
      (size) => size?.filename ?? [],
    )
    expect(replaced.filename).toMatch(/^IMG_0412-\d+\.webp$/)
    expect([...stored.keys()].sort()).toEqual([replaced.filename!, ...replacedSizes].sort())
    const { format, exif } = await sharp(stored.get(replaced.filename!)!.data).metadata()
    expect({ format, exif }).toEqual({ format: 'webp' })
  })

  it('stores nothing of one save’s file for another save given the same context', async () => {
    const shared = {}
    await payload.create({
      collection: 'media',
      data: { alt: 'A photo' },
      file: { data: png, mimetype: 'image/png', name: 'photo.png', size: png.length },
      context: shared,
    })
    // The plugin keeps the photo in the context it was given
    expect(shared).toHaveProperty(STORAGE_CONTEXT_KEY)

    const doc = await addBulletin()
    await payload.update({
      collection: 'bulletins',
      id: doc.id,
      data: { title: 'Sunday, December 13, 2026' },
      context: shared,
    })
    expect(await pdfOf(doc.filename!)).toEqual(Buffer.from(pdf))
  })
})
