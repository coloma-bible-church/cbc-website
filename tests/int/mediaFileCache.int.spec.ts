// @vitest-environment node
// How long browsers may keep Media's files (src/media/fileCache.ts), through Payload's own file
// route as the site serves it, without storage (files in a folder). tests/int/storedFiles.int.spec.ts
// checks the same with the storage plugin.
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { handleEndpoints, type Payload } from 'payload'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { samplePdf } from '@/bulletins/preview/samplePdf'
import { sundayValue } from '@/bulletins/sunday'
import { carriesVersion, UNVERSIONED_CACHE, VERSIONED_CACHE } from '@/media/fileCache'
import type { Media } from '@/payload-types'
import { getMediaUrl } from '@/utilities/getMediaUrl'
import { startTestPayload } from '../helpers/testPayload'

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// A bulletin's preview is made once the save has answered: not here
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: () => {},
}))

let payload: Payload
let stop: () => Promise<void>
let webp: Buffer
const dirs: Record<'bulletins' | 'media', { original?: string; temp: string }> = {
  bulletins: { temp: '' },
  media: { temp: '' },
}

beforeAll(async () => {
  // A WebP as an upload's cleanup makes one (src/hooks/cleanUploadedPhoto.ts), which passes it on
  webp = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#c87533' } })
    .webp()
    .toBuffer()
  ;({ payload, stop } = await startTestPayload('media-file-cache'))
  // Uploads go to folders of the test's own, not the project's public/
  for (const slug of ['bulletins', 'media'] as const) {
    const upload = payload.collections[slug].config.upload
    dirs[slug].original = upload.staticDir
    dirs[slug].temp = mkdtempSync(path.join(os.tmpdir(), `cbc-file-cache-${slug}-`))
    upload.staticDir = dirs[slug].temp
  }
})

afterAll(async () => {
  for (const slug of ['bulletins', 'media'] as const) {
    if (payload) payload.collections[slug].config.upload.staticDir = dirs[slug].original
    if (dirs[slug].temp) rmSync(dirs[slug].temp, { recursive: true, force: true })
  }
  await stop?.()
})

beforeEach(async () => {
  await payload.db.deleteMany({ collection: 'bulletins', where: {} })
  await payload.db.deleteMany({ collection: 'media', where: {} })
})

/** A Media item's file as stored: Payload saves a WebP again as it reads it (cleanUploadedPhoto.ts) */
const storedFile = (doc: Media) => readFileSync(path.join(dirs.media.temp, doc.filename!))

const addPhoto = (): Promise<Media> =>
  payload.create({
    collection: 'media',
    data: { alt: 'A photo' },
    file: { data: webp, mimetype: 'image/webp', name: 'photo.webp', size: webp.length },
  })

/** An address on the site, as Payload's REST route answers it */
const get = (address: string, headers?: HeadersInit) =>
  handleEndpoints({
    config: payload.config,
    request: new Request(new URL(address, 'http://localhost'), { headers }),
  })

describe('a Media file', () => {
  it('may be kept a year at the address pages give it, which changes with the file', async () => {
    const photo = await addPhoto()
    // As every page writes it: its last change after the name
    const address = getMediaUrl(photo.url, photo.updatedAt)
    expect(address).toMatch(/^\/api\/media\/file\/photo\.webp\?\d{4}-/)
    const res = await get(address)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe(VERSIONED_CACHE)
    expect(VERSIONED_CACHE).toBe('public, max-age=31536000, immutable')
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(storedFile(photo))
  })

  it('gets a new address when an editor replaces it, so no browser goes on showing the old one', async () => {
    const photo = await addPhoto()
    const other = await sharp({
      create: { width: 40, height: 30, channels: 3, background: '#1a3049' },
    })
      .webp()
      .toBuffer()
    // A new file of the same name, as an editor would choose
    const replaced = await payload.update({
      collection: 'media',
      id: photo.id,
      data: {},
      file: { data: other, mimetype: 'image/webp', name: 'photo.webp', size: other.length },
    })
    const address = getMediaUrl(replaced.url, replaced.updatedAt)
    expect(address).not.toBe(getMediaUrl(photo.url, photo.updatedAt))
    const res = await get(address)
    expect(res.headers.get('cache-control')).toBe(VERSIONED_CACHE)
    expect(Buffer.from(await res.arrayBuffer())).toEqual(storedFile(replaced))
  })

  it('is checked again after 5 minutes at an address without its version', async () => {
    const photo = await addPhoto()
    for (const query of ['', '?', '?download', '?2026-12-13', '?v=2026-12-15T02%3A29%3A50.884Z']) {
      const res = await get(`${photo.url}${query}`)
      expect(res.status, query).toBe(200)
      expect(res.headers.get('cache-control'), query).toBe(UNVERSIONED_CACHE)
    }
    expect(UNVERSIONED_CACHE).toBe('public, max-age=300')
  })

  it('keeps the year when Next.js hands the version on as a name with an empty value', async () => {
    const photo = await addPhoto()
    const res = await get(`${getMediaUrl(photo.url, photo.updatedAt)}=`)
    expect(res.headers.get('cache-control')).toBe(VERSIONED_CACHE)
  })

  it('keeps the year for part of the file, as a browser may ask for', async () => {
    const photo = await addPhoto()
    const res = await get(getMediaUrl(photo.url, photo.updatedAt), { Range: 'bytes=0-7' })
    expect(res.status).toBe(206)
    expect(res.headers.get('cache-control')).toBe(VERSIONED_CACHE)
    expect(res.headers.get('content-range')).toBe(`bytes 0-7/${storedFile(photo).length}`)
  })

  it('isn’t kept when it’s missing, so a browser asks again', async () => {
    const res = await get('/api/media/file/gone.png?2026-12-15T02%3A29%3A50.884Z')
    expect(res.ok).toBe(false)
    expect(res.headers.get('cache-control')).toBeNull()
  })

  it('is still sent only as Media’s read access allows, and one it refuses isn’t kept', async () => {
    // Anyone may read Media today, so every file is public. Were some items kept from visitors,
    // Payload's own access check still runs first, and its refusal is answered as Payload answers.
    const shown = await addPhoto()
    const kept = await payload.create({
      collection: 'media',
      data: { alt: 'Not for visitors' },
      file: { data: webp, mimetype: 'image/webp', name: 'kept.webp', size: webp.length },
    })
    const access = payload.collections.media.config.access
    const read = access.read
    access.read = () => ({ alt: { equals: 'A photo' } })
    try {
      const refused = await get(getMediaUrl(kept.url, kept.updatedAt))
      expect(refused.status).toBe(403)
      expect(refused.headers.get('cache-control')).toBeNull()
      const allowed = await get(getMediaUrl(shown.url, shown.updatedAt))
      expect(allowed.status).toBe(200)
      expect(allowed.headers.get('cache-control')).toBe(VERSIONED_CACHE)
    } finally {
      access.read = read
    }
  })
})

describe('a bulletin’s PDF', () => {
  it('keeps its own caching: Payload’s file route sets none, the PDF’s own address 5 minutes', async () => {
    const pdf = Buffer.from(samplePdf())
    const doc = await payload.create({
      collection: 'bulletins',
      data: { sunday: sundayValue('2026-12-13'), source: 'uploaded' },
      file: { data: pdf, mimetype: 'application/pdf', name: 'bulletin.pdf', size: pdf.length },
    })
    // Even with what looks like a version, it's no Media file
    const own = await get(`/api/bulletins/file/${doc.filename}?2026-12-15T02%3A29%3A50.884Z`)
    expect(own.status).toBe(200)
    expect(own.headers.get('cache-control')).toBeNull()

    const { GET } = await import('@/app/(frontend)/bulletins/[file]/route')
    const res = await GET(new Request('http://localhost/bulletins/2026-12-13.pdf'), {
      params: Promise.resolve({ file: '2026-12-13.pdf' }),
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('public, max-age=300')
  })
})

describe('carriesVersion', () => {
  it('is a query of one time, as Payload stores updatedAt and getMediaUrl adds it', () => {
    expect(carriesVersion('?2026-12-15T02%3A29%3A50.884Z')).toBe(true)
    expect(carriesVersion('?2026-12-15T02:29:50.884Z')).toBe(true)
    expect(carriesVersion('2026-12-15T02:29:50Z')).toBe(true)
    // As Next.js hands it on: the query's one name, with an empty value
    expect(carriesVersion('?2026-12-15T02%3A29%3A50.884Z=')).toBe(true)
    for (const search of [
      '',
      '?',
      '?2026-12-15',
      '?2026-12-15T02%3A29%3A50.884Z&prefix=x',
      '?prefix=x',
      '?v=2026-12-15T02%3A29%3A50.884Z',
      '?2026-12-15T02%3A29%3A50.884',
      '?2026-12-15T02%3A29%3A50.884Z=1',
      '?2026-12-15T02%3A29%3A50.884Z&2026-12-15T02%3A29%3A50.884Z',
      // Not valid percent-encoding
      '?%E0%A4%A',
    ]) {
      expect(carriesVersion(search), search).toBe(false)
    }
  })
})
