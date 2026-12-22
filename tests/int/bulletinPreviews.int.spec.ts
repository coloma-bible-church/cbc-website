// @vitest-environment node
import { mkdtempSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { deflateSync } from 'zlib'
import { handleEndpoints, type Payload } from 'payload'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  backfillPreviews,
  markPreviews,
  PREVIEWS_CRON,
  PREVIEWS_PER_RUN,
} from '@/bulletins/preview/backfill'
import { makeBulletinPreview, PREVIEW_FOLDER, retryDelay } from '@/bulletins/preview/make'
import { DRAW_LIMITS, PREVIEW_WIDTH, renderFirstPage } from '@/bulletins/preview/render'
import { samplePdf } from '@/bulletins/preview/samplePdf'
import { checkPreviews } from '@/bulletins/preview/selfTest'
import { previewOf } from '@/bulletins/queries'
import { sundayValue } from '@/bulletins/sunday'
import { PHOTO_CHOICES } from '@/fields/photo'
import { HOME_DEFAULTS } from '@/HomePage/defaults'
import { MARK_BULLETIN_PREVIEWS } from '@/migrations/20261219_082723_media_bulletin_preview'
import type { Bulletin, Media } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Drawing a page and saving its picture in Media takes a second or so, several tests draw many, and
// a busy computer is several times slower at it
vi.setConfig({ testTimeout: 180_000 })

// For drawings that test something other than the time limit, so a busy computer doesn't reach it
const UNHURRIED = { timeoutMs: 120_000 }

// Outside Next.js there's no data cache to refresh
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Next.js runs what `after` is given once the response has gone. Here it waits until the test
// says so (runAfterResponse), as it would for the request to finish.
const waiting = vi.hoisted(() => [] as (() => unknown)[])
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: () => unknown) => {
    waiting.push(task)
  },
}))
const runAfterResponse = async () => {
  while (waiting.length) await waiting.shift()!()
}

// A made-up bulletin, with a picture in it: never a real one
let pdf: Uint8Array
// A PDF with no pages, which can't be drawn
const BROKEN = Buffer.from(
  [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj',
    'xref',
    '0 3',
    '0000000000 65535 f ',
    '0000000009 00000 n ',
    '0000000058 00000 n ',
    'trailer << /Size 3 /Root 1 0 R >>',
    'startxref',
    '109',
    '%%EOF',
    '',
  ].join('\n'),
)

/**
 * A one-page PDF of `width` by `height` points whose page is `content` (PDF drawing operators),
 * compressed as PDFs usually are
 */
function pagePdf(content: string, { width = 612, height = 792 } = {}): Uint8Array {
  const stream = deflateSync(content)
  const head = (n: number, body: string) => `${n} 0 obj\n${body}\nendobj\n`
  const parts = [
    Buffer.from('%PDF-1.7\n'),
    Buffer.from(head(1, '<< /Type /Catalog /Pages 2 0 R >>')),
    Buffer.from(head(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')),
    Buffer.from(
      head(
        3,
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R ` +
          '/Resources << >> >>',
      ),
    ),
    Buffer.from(`4 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`),
    stream,
    Buffer.from('\nendstream\nendobj\n'),
  ]
  const offsets: number[] = []
  let length = 0
  parts.forEach((part, i) => {
    if (i >= 1 && i <= 4) offsets.push(length)
    length += part.length
  })
  const xref = [
    'xref',
    '0 5',
    '0000000000 65535 f ',
    ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
    'trailer',
    '<< /Size 5 /Root 1 0 R >>',
    'startxref',
    String(length),
    '%%EOF',
    '',
  ].join('\n')
  return new Uint8Array(Buffer.concat([...parts, Buffer.from(xref)]))
}

/**
 * A page of `count` small squares: far more than a bulletin has, so slow to draw (a second or two)
 * and needing a lot of memory
 */
const busyPdf = (count: number) =>
  pagePdf(
    Array.from({ length: count }, (_, i) => `${(i * 7) % 600} ${(i * 13) % 780} 3 3 re f`).join(
      '\n',
    ),
  )

const pdfFile = (data: Uint8Array = pdf, name = 'bulletin.pdf') => ({
  data: Buffer.from(data),
  mimetype: 'application/pdf',
  name,
  size: data.length,
})

// The made-up bulletin's colors: the navy band at the top, and the orange picture
const NAVY = [26, 48, 73]
const ORANGE = [200, 117, 51]

/** The color of a page's pixel, at (x, y) in the PDF's points (612 by 792), as RGB */
async function colorAt(image: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true })
  const scale = info.width / 612
  const offset = (Math.round(y * scale) * info.width + Math.round(x * scale)) * info.channels
  return [...data.subarray(offset, offset + 3)]
}

const near = (color: number[], expected: number[]) =>
  color.every((value, i) => Math.abs(value - expected[i]) <= 12)

let payload: Payload
let stop: () => Promise<void>
const dirs: Record<'bulletins' | 'media', { original?: string; temp: string }> = {
  bulletins: { temp: '' },
  media: { temp: '' },
}

beforeAll(async () => {
  const jpeg = await sharp({
    create: { width: 300, height: 200, channels: 3, background: '#c87533' },
  })
    .jpeg()
    .toBuffer()
  pdf = samplePdf({
    heading: 'Sunday, December 13, 2026',
    image: { data: jpeg, width: 300, height: 200 },
  })

  ;({ payload, stop } = await startTestPayload('bulletin-previews'))
  // Uploads go to folders of the test's own, not the project's public/
  for (const slug of ['bulletins', 'media'] as const) {
    const upload = payload.collections[slug].config.upload
    dirs[slug].original = upload.staticDir
    dirs[slug].temp = mkdtempSync(path.join(os.tmpdir(), `cbc-previews-${slug}-`))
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
  waiting.length = 0
  await payload.db.deleteMany({ collection: 'bulletins', where: {} })
  await payload.db.deleteMany({ collection: 'media', where: {} })
  await payload.db.deleteMany({ collection: 'activity', where: {} })
})

afterEach(() => {
  vi.restoreAllMocks()
})

const addBulletin = (day: string, data: Uint8Array = pdf) =>
  payload.create({
    collection: 'bulletins',
    data: { sunday: sundayValue(day), source: 'uploaded' },
    file: pdfFile(data),
  })

const read = (id: number) =>
  payload.findByID({ collection: 'bulletins', id, depth: 1 }) as Promise<Bulletin>

const mediaOf = (doc: Bulletin) => doc.preview as Media

describe('drawing a PDF’s first page', () => {
  it('draws the page, text and pictures, as a WebP 800 pixels wide', async () => {
    const page = await renderFirstPage(pdf)
    expect(page).toMatchObject({ width: PREVIEW_WIDTH, height: 1035 })
    const meta = await sharp(page.data).metadata()
    expect(meta).toMatchObject({ format: 'webp', width: 800, height: 1035 })
    // Small enough to send as it is
    expect(page.data.length).toBeLessThan(150_000)
    // The navy band, the orange picture in the right-hand column, and white paper below
    expect(near(await colorAt(page.data, 20, 20), NAVY)).toBe(true)
    expect(near(await colorAt(page.data, 444, 330), ORANGE)).toBe(true)
    expect(await colorAt(page.data, 300, 760)).toEqual([255, 255, 255])
  })

  it('draws it at the width asked for', async () => {
    const page = await renderFirstPage(pdf, { width: 200 })
    expect(page).toMatchObject({ width: 200, height: 259 })
  })

  it('fails on a file that isn’t a PDF, or has no pages', async () => {
    await expect(renderFirstPage(new TextEncoder().encode('not a PDF'))).rejects.toThrow()
    await expect(renderFirstPage(BROKEN)).rejects.toThrow()
  })

  it('draws a long page’s top, at most twice as tall as it’s wide', async () => {
    const page = await renderFirstPage(
      pagePdf('0 0 0 rg 0 9900 100 100 re f', { width: 100, height: 10_000 }),
    )
    expect(page).toMatchObject({ width: 800, height: 1600 })
    // The black square at the top of the page
    const { data } = await sharp(page.data).raw().toBuffer({ resolveWithObject: true })
    expect([...data.subarray(0, 3)]).toEqual([0, 0, 0])
  })

  it('leaves out a picture bigger than the limit, rather than decoding it', async () => {
    const page = await renderFirstPage(pdf, { limits: { imagePixels: 1000 } })
    expect(near(await colorAt(page.data, 20, 20), NAVY)).toBe(true)
    expect(await colorAt(page.data, 444, 330)).toEqual([255, 255, 255])
  })

  it('won’t draw a PDF bigger than the limit', async () => {
    await expect(renderFirstPage(pdf, { limits: { pdfBytes: 1000 } })).rejects.toThrow(
      /^The PDF is \d+ MB, over the 0 MB a preview is drawn from$/,
    )
    expect(DRAW_LIMITS.pdfBytes).toBe(50 * 1024 * 1024)
  })

  it('draws in a process of its own, so the site goes on answering meanwhile', async () => {
    let last = performance.now()
    let longest = 0
    const ticks = setInterval(() => {
      const now = performance.now()
      longest = Math.max(longest, now - last)
      last = now
    }, 10)
    try {
      const started = performance.now()
      await renderFirstPage(busyPdf(100_000), { limits: UNHURRIED })
      const ended = performance.now()
      const took = ended - started
      // Long enough that drawing on the site's own thread would have held it up throughout
      expect(took).toBeGreaterThan(500)
      // The wait since the last tick counts too
      longest = Math.max(longest, ended - last)
      // Compared with the drawing's own time, as a busy computer slows both
      expect(longest).toBeLessThan(took / 2)
    } finally {
      clearInterval(ticks)
    }
  })

  it('stops drawing that takes too long, and draws the next PDF as usual', async () => {
    const started = Date.now()
    await expect(renderFirstPage(busyPdf(100_000), { limits: { timeoutMs: 300 } })).rejects.toThrow(
      'Drawing the page took over 0.3 seconds',
    )
    expect(Date.now() - started).toBeLessThan(20_000)
    expect(await renderFirstPage(pdf, { width: 200 })).toMatchObject({ width: 200 })
  })

  it('stops drawing that needs too much memory for JavaScript', async () => {
    await expect(
      renderFirstPage(busyPdf(100_000), { limits: { ...UNHURRIED, heapMb: 64 } }),
    ).rejects.toThrow('Drawing the page needed over 64 MB for JavaScript')
    expect(await renderFirstPage(pdf, { width: 200, limits: { heapMb: 64 } })).toMatchObject({
      width: 200,
    })
  })

  // The server's Linux, where the process's memory in all can be seen
  it.runIf(process.platform === 'linux')(
    'stops drawing that needs too much memory in all',
    async () => {
      await expect(
        renderFirstPage(busyPdf(100_000), { limits: { ...UNHURRIED, memoryMb: 200 } }),
      ).rejects.toThrow('Drawing the page needed over 200 MB of memory')
    },
  )

  it('draws one page at a time', async () => {
    const finished: string[] = []
    await Promise.all([
      renderFirstPage(busyPdf(100_000), { limits: UNHURRIED }).then(() => finished.push('busy')),
      renderFirstPage(pdf, { width: 100 }).then(() => finished.push('quick')),
    ])
    // The quick one waited for the busy one, asked for first
    expect(finished).toEqual(['busy', 'quick'])
  })

  it('passes the check the deploy asks for, which needs the fonts', async () => {
    expect(await checkPreviews()).toEqual({ width: 300, height: 388 })
    const { GET } = await import('@/app/(payload)/api/health/previews/route')
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ status: 'ok', page: { width: 300, height: 388 } })
  })
})

describe('a bulletin’s preview', () => {
  it('is made once the save has answered, kept in Media and shown in place of the icon', async () => {
    const doc = await addBulletin('2026-12-13')
    // Not part of the save, which needs none yet
    expect(doc).toMatchObject({ previewDue: true, previewTries: 0 })
    expect(doc.preview ?? null).toBeNull()
    expect(previewOf(doc)).toBeNull()
    expect(waiting).toHaveLength(1)

    await runAfterResponse()
    const saved = await read(doc.id)
    expect(saved).toMatchObject({ previewDue: false, previewTries: 0, previewRetryAt: null })
    const media = mediaOf(saved)
    expect(media).toMatchObject({
      mimeType: 'image/webp',
      width: 800,
      height: 1035,
      filename: '2026-12-13-bulletin-preview.webp',
      alt: 'The first page of the bulletin for Sunday, December 13, 2026',
      // Which keeps it out of the photo fields' choices
      bulletinPreview: true,
    })
    // In a Media folder of their own
    const folder = await payload.findByID({
      collection: 'payload-folders',
      id: (typeof media.folder === 'object' ? media.folder?.id : media.folder) as number,
    })
    expect(folder.name).toBe(PREVIEW_FOLDER)
    // What pages make its addresses from, as they're made (src/media/publicUrl.ts)
    expect(previewOf(saved)).toEqual({
      url: media.url,
      updatedAt: media.updatedAt,
      width: 800,
      height: 1035,
      sizes: media.sizes,
    })
    // With the copies Media makes of every picture that aren't wider than it: 300 and 600
    expect(media.sizes?.thumbnail).toMatchObject({ width: 300, mimeType: 'image/webp' })
    expect(media.sizes?.small).toMatchObject({ width: 600, mimeType: 'image/webp' })
    expect(media.sizes?.medium?.url ?? null).toBeNull()
    // The site's own work, not a change anyone made: the log has the bulletin's creation alone
    const { docs: entries } = await payload.find({
      collection: 'activity',
      where: { itemType: { in: ['bulletins', 'media', 'payload-folders'] } },
      depth: 0,
    })
    expect(entries.map(({ action, itemType }) => [action, itemType])).toEqual([
      ['created', 'bulletins'],
    ])
  })

  it('doesn’t stop a save when the PDF can’t be drawn, and is tried again later', async () => {
    const logged = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const doc = await addBulletin('2026-12-13', BROKEN)
    expect(doc.id).toBeTruthy()

    const before = Date.now()
    await runAfterResponse()
    const saved = await read(doc.id)
    expect(saved).toMatchObject({ previewDue: true, previewTries: 1 })
    expect(saved.preview ?? null).toBeNull()
    const retryAt = Date.parse(saved.previewRetryAt!)
    expect(retryAt).toBeGreaterThanOrEqual(before + retryDelay(1))
    expect(retryAt).toBeLessThan(Date.now() + retryDelay(1) + 1000)
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: expect.stringContaining(
          'Couldn’t make the preview of the bulletin for Sunday, December 13, 2026 (try 1)',
        ),
      }),
    )
    expect(previewOf(saved)).toBeNull()
  })

  it('notes each try before drawing, so a site stopped meanwhile doesn’t try again at once', async () => {
    const doc = await addBulletin('2026-12-13')
    // What the bulletin says while its page is drawn
    let during: Promise<Bulletin> | undefined
    const info = payload.logger.info.bind(payload.logger)
    vi.spyOn(payload.logger, 'info').mockImplementation(((entry: { msg?: string }) => {
      if (entry?.msg?.startsWith('Making the preview')) during = read(doc.id)
      return info(entry as never)
    }) as never)
    const before = Date.now()
    await runAfterResponse()

    const drawing = await during!
    expect(drawing).toMatchObject({ previewDue: true, previewTries: 1 })
    expect(Date.parse(drawing.previewRetryAt!)).toBeGreaterThanOrEqual(before + retryDelay(1))
    // Once made, nothing's left to try
    expect(await read(doc.id)).toMatchObject({
      previewDue: false,
      previewTries: 0,
      previewRetryAt: null,
    })
  })

  it('isn’t drawn from a PDF bigger than the limit', async () => {
    const logged = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const doc = await addBulletin('2026-12-13')
    waiting.length = 0
    await payload.db.updateOne({
      collection: 'bulletins',
      id: doc.id,
      data: { filesize: 60 * 1024 * 1024 },
    })
    expect(await makeBulletinPreview(payload, doc.id)).toBe('failed')
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: expect.stringContaining('(try 1)'),
        err: expect.objectContaining({
          message: 'The PDF is 60 MB, over the 50 MB a preview is drawn from',
        }),
      }),
    )
    expect(await read(doc.id)).toMatchObject({ previewDue: true, previewTries: 1 })
  })

  it('waits longer after each failure, up to a day', () => {
    expect([1, 2, 3, 4, 8, 9, 20].map((tries) => retryDelay(tries) / 60_000)).toEqual([
      10, 20, 40, 80, 1280, 1440, 1440,
    ])
  })

  it('is made again, in place of the old one, when an editor chooses a new PDF', async () => {
    const doc = await addBulletin('2026-12-13')
    await runAfterResponse()
    const first = mediaOf(await read(doc.id))

    const replaced = await payload.update({
      collection: 'bulletins',
      id: doc.id,
      data: {},
      file: pdfFile(samplePdf({ heading: 'Corrected' }), 'fixed.pdf'),
    })
    // The old PDF's picture isn't shown meanwhile
    expect(replaced.previewDue).toBe(true)
    expect(previewOf(await read(doc.id))).toBeNull()

    await runAfterResponse()
    const saved = await read(doc.id)
    expect(saved.previewDue).toBe(false)
    // The same Media item, with the new picture (under a new name, so no cache keeps the old)
    expect(mediaOf(saved).id).toBe(first.id)
    expect(mediaOf(saved).filename).not.toBe(first.filename)
    expect(mediaOf(saved).bulletinPreview).toBe(true)
    expect(await payload.count({ collection: 'media' })).toEqual({ totalDocs: 1 })
  })

  it('ignores preview fields sent through the REST API', async () => {
    const doc = await addBulletin('2026-12-13')
    await runAfterResponse()
    const media = mediaOf(await read(doc.id))
    // As an admin, who may do the most
    await payload.create({
      collection: 'users',
      data: { email: 'admin@example.test', password: 'previews-test-password', name: 'Ada Admin' },
    })
    const { token } = await payload.login({
      collection: 'users',
      data: { email: 'admin@example.test', password: 'previews-test-password' },
    })
    const res = await handleEndpoints({
      config: payload.config,
      request: new Request(`http://localhost/api/bulletins/${doc.id}`, {
        method: 'PATCH',
        headers: { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ preview: null, previewDue: true, previewTries: 9 }),
      }),
    })
    expect(res.status).toBe(200)
    const saved = await read(doc.id)
    expect(saved).toMatchObject({ previewDue: false, previewTries: 0 })
    expect(mediaOf(saved).id).toBe(media.id)
    await payload.db.deleteMany({ collection: 'users', where: {} })
  })

  it('is never among a photo field’s choices', async () => {
    const doc = await addBulletin('2026-12-13')
    await runAfterResponse()
    const preview = mediaOf(await read(doc.id))
    const png = await sharp({
      create: { width: 40, height: 30, channels: 3, background: '#1a3049' },
    })
      .png()
      .toBuffer()
    const photo = await payload.create({
      collection: 'media',
      data: { alt: 'The church' },
      file: { data: png, mimetype: 'image/png', name: 'church.png', size: png.length },
    })

    // What a photo field's picker lists
    const { docs } = await payload.find({ collection: 'media', where: PHOTO_CHOICES, depth: 0 })
    expect(docs.map(({ id }) => id)).toEqual([photo.id])

    // And what a save accepts
    const publish = (id: number) =>
      payload.updateGlobal({
        slug: 'home-page',
        data: { _status: 'published', hero: { ...HOME_DEFAULTS.hero, photo: id } },
        context: { disableRevalidate: true },
        depth: 0,
      })
    await expect(publish(preview.id)).rejects.toThrow(
      'The following field is invalid: Top of the page > Photo',
    )
    expect((await publish(photo.id)).hero?.photo).toBe(photo.id)
    await publish(null as unknown as number)
  })

  it('is marked by the migration if it was made before previews were', async () => {
    const run = async (text: string) => {
      if (payload.db.name === 'postgres') {
        const { sql } = await import('@payloadcms/db-postgres')
        await (
          payload.db.drizzle as unknown as { execute: (q: unknown) => Promise<unknown> }
        ).execute(sql.raw(text))
      } else {
        const { sql } = await import('@payloadcms/db-sqlite')
        await (payload.db.drizzle as unknown as { run: (q: unknown) => Promise<unknown> }).run(
          sql.raw(text),
        )
      }
    }
    const doc = await addBulletin('2026-12-13')
    await runAfterResponse()
    const preview = mediaOf(await read(doc.id))
    // As the column is when the migration adds it
    await payload.db.updateOne({
      collection: 'media',
      id: preview.id,
      data: { bulletinPreview: null },
    })
    const now = new Date().toISOString()
    const photo = await payload.db.create({
      collection: 'media',
      data: {
        alt: 'The church',
        filename: 'church.webp',
        mimeType: 'image/webp',
        createdAt: now,
        updatedAt: now,
      },
    })
    const marked = async () =>
      Object.fromEntries(
        (await payload.find({ collection: 'media', depth: 0 })).docs.map(
          ({ id, bulletinPreview }) => [id, bulletinPreview ?? null],
        ),
      )
    expect(await marked()).toEqual({ [preview.id]: null, [photo.id]: null })
    await run(MARK_BULLETIN_PREVIEWS)
    expect(await marked()).toEqual({ [preview.id]: true, [photo.id]: null })
  })

  it('goes from Media when its bulletin is deleted', async () => {
    const doc = await addBulletin('2026-12-13')
    await runAfterResponse()
    expect(await payload.count({ collection: 'media' })).toEqual({ totalDocs: 1 })
    await payload.delete({ collection: 'bulletins', id: doc.id })
    await runAfterResponse()
    expect(await payload.count({ collection: 'media' })).toEqual({ totalDocs: 0 })
  })

  it('isn’t made twice when two tries overlap', async () => {
    const doc = await addBulletin('2026-12-13')
    waiting.length = 0
    expect(
      await Promise.all([
        makeBulletinPreview(payload, doc.id),
        makeBulletinPreview(payload, doc.id),
      ]),
    ).toEqual(['made', 'not-needed'])
    expect(await payload.count({ collection: 'media' })).toEqual({ totalDocs: 1 })
    expect(await makeBulletinPreview(payload, 999_999)).toBe('gone')
  })
})

describe('the previews job', () => {
  // Saved outside a request, as a script would: nothing makes their previews but the job
  const addSundays = async (count: number) => {
    const ids: number[] = []
    for (let i = 0; i < count; i++) {
      const day = new Date(Date.UTC(2026, 11, 13 - 7 * i)).toISOString().slice(0, 10)
      ids.push((await addBulletin(day)).id)
    }
    waiting.length = 0
    return ids
  }

  it('makes the missing previews a few at a time, newest first, then has nothing to do', async () => {
    const ids = await addSundays(PREVIEWS_PER_RUN + 2)
    expect(await backfillPreviews(payload)).toEqual({ made: PREVIEWS_PER_RUN, failed: 0 })
    const done = await Promise.all(ids.map(async (id) => Boolean((await read(id)).preview)))
    expect(done).toEqual([true, true, true, true, true, false, false])

    expect(await backfillPreviews(payload)).toEqual({ made: 2, failed: 0 })
    // With every preview made (and marked), a run is two queries and draws nothing
    const find = vi.spyOn(payload, 'find')
    const update = vi.spyOn(payload, 'update')
    expect(await backfillPreviews(payload)).toEqual({ made: 0, failed: 0 })
    expect(find).toHaveBeenCalledTimes(2)
    expect(update).not.toHaveBeenCalled()
  })

  it('marks a preview the build before made during a deploy, after the migration', async () => {
    const [id, other] = await addSundays(2)
    await backfillPreviews(payload)
    await payload.db.deleteMany({ collection: 'activity', where: {} })
    const preview = mediaOf(await read(id))
    // As the build before saves one: without the mark, which it doesn't know
    await payload.db.updateOne({
      collection: 'media',
      id: preview.id,
      data: { bulletinPreview: null },
    })
    const now = new Date().toISOString()
    const photo = await payload.db.create({
      collection: 'media',
      data: {
        alt: 'The church',
        filename: 'church.webp',
        mimeType: 'image/webp',
        createdAt: now,
        updatedAt: now,
      },
    })
    const choices = async () =>
      (await payload.find({ collection: 'media', where: PHOTO_CHOICES, depth: 0 })).docs
        .map(({ id }) => id)
        .sort((a, b) => a - b)
    expect(await choices()).toEqual([preview.id, photo.id].sort((a, b) => a - b))

    // The next run marks it, and nothing else
    vi.spyOn(payload.logger, 'info').mockImplementation(() => undefined)
    expect(await backfillPreviews(payload)).toEqual({ made: 0, failed: 0 })
    expect(await choices()).toEqual([photo.id])
    expect(mediaOf(await read(id))).toMatchObject({
      id: preview.id,
      bulletinPreview: true,
      alt: preview.alt,
      filename: preview.filename,
    })
    expect(mediaOf(await read(other)).bulletinPreview).toBe(true)
    // The site's own work, not a change anyone made
    expect(await payload.count({ collection: 'activity' })).toEqual({ totalDocs: 0 })

    // Then a run has nothing to mark
    const update = vi.spyOn(payload, 'update')
    await backfillPreviews(payload)
    expect(update).not.toHaveBeenCalled()
  })

  it('makes the missing previews even when marking them fails', async () => {
    const [id] = await addSundays(1)
    const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      if (JSON.stringify(args.where).includes('preview.bulletinPreview')) {
        throw new Error('The database is busy')
      }
      return find(args)
    }) as typeof payload.find)
    expect(await markPreviews(payload)).toBe(0)
    expect(await backfillPreviews(payload)).toEqual({ made: 1, failed: 0 })
    expect(mediaOf(await read(id)).bulletinPreview).toBe(true)
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'Couldn’t check that bulletins’ previews are marked' }),
    )
  })

  it('leaves a PDF that failed until its time to try again', async () => {
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const [broken] = [(await addBulletin('2026-12-13', BROKEN)).id]
    waiting.length = 0
    expect(await backfillPreviews(payload)).toEqual({ made: 0, failed: 1 })
    expect(await backfillPreviews(payload)).toEqual({ made: 0, failed: 0 })
    const { previewRetryAt } = await read(broken)
    const later = new Date(Date.parse(previewRetryAt!) + 1000)
    expect(await backfillPreviews(payload, later)).toEqual({ made: 0, failed: 1 })
    expect((await read(broken)).previewTries).toBe(2)
  })

  it('makes a new preview for one deleted from Media', async () => {
    const [id] = await addSundays(1)
    await backfillPreviews(payload)
    await payload.delete({ collection: 'media', id: mediaOf(await read(id)).id })
    const orphaned = await read(id)
    expect(orphaned.preview ?? null).toBeNull()
    expect(previewOf(orphaned)).toBeNull()
    expect(await backfillPreviews(payload)).toEqual({ made: 1, failed: 0 })
    expect(mediaOf(await read(id)).mimeType).toBe('image/webp')
  })

  it('is a Payload job that each call to the jobs endpoint queues', async () => {
    const task = payload.config.jobs.tasks?.find(({ slug }) => slug === 'bulletinPreviews')
    expect(task?.schedule).toEqual([
      { cron: PREVIEWS_CRON, queue: 'default', hooks: { beforeSchedule: expect.any(Function) } },
    ])
    expect(PREVIEWS_CRON).toBe('*/5 * * * *')

    await addSundays(2)
    await payload.jobs.queue({ task: 'bulletinPreviews', input: {} })
    await payload.jobs.run()
    expect(await payload.count({ collection: 'media' })).toEqual({ totalDocs: 2 })
  })
})

describe('a bulletin’s own address', () => {
  const request = (file: string, init: RequestInit = {}) =>
    [
      new Request(`http://localhost/bulletins/${file}`, init),
      { params: Promise.resolve({ file }) },
    ] as const

  it('serves the PDF inline, named for the church and the day', async () => {
    const doc = await addBulletin('2026-12-13')
    const { GET } = await import('@/app/(frontend)/bulletins/[file]/route')
    const res = await GET(...request('2026-12-13.pdf'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toBe(
      'inline; filename="Coloma Bible Church bulletin 2026-12-13.pdf"',
    )
    expect(res.headers.get('cache-control')).toBe('public, max-age=300')
    expect(res.headers.get('content-length')).toBe(String(pdf.length))
    expect(res.headers.get('accept-ranges')).toBe('bytes')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(pdf)

    // Payload's own address still works, with or without the storage folder
    for (const query of ['', '?prefix=bulletins']) {
      const old = await handleEndpoints({
        config: payload.config,
        request: new Request(`http://localhost/api/bulletins/file/${doc.filename}${query}`),
      })
      expect(old.status).toBe(200)
      expect(new Uint8Array(await old.arrayBuffer())).toEqual(pdf)
    }
  })

  it('serves part of it, for a PDF viewer that asks for a range', async () => {
    await addBulletin('2026-12-13')
    const { GET } = await import('@/app/(frontend)/bulletins/[file]/route')
    const res = await GET(...request('2026-12-13.pdf', { headers: { Range: 'bytes=0-7' } }))
    expect(res.status).toBe(206)
    expect(res.headers.get('content-range')).toBe(`bytes 0-7/${pdf.length}`)
    expect(new TextDecoder().decode(await res.arrayBuffer())).toBe('%PDF-1.7')
  })

  it('answers HEAD with the headers alone', async () => {
    await addBulletin('2026-12-13')
    const { HEAD } = await import('@/app/(frontend)/bulletins/[file]/route')
    const res = await HEAD(...request('2026-12-13.pdf', { method: 'HEAD' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.body).toBeNull()
  })

  it('is not found for a Sunday without a bulletin, or a name that isn’t a date', async () => {
    await addBulletin('2026-12-13')
    const { GET } = await import('@/app/(frontend)/bulletins/[file]/route')
    for (const file of [
      '2026-12-06.pdf',
      '2026-12-13-bulletin.pdf',
      '2026-12-13',
      'latest.pdf',
      '../2026-12-13.pdf',
    ]) {
      const res = await GET(...request(file))
      expect(res.status, file).toBe(404)
    }
  })

  it('is where the site links each bulletin', async () => {
    const doc = await addBulletin('2026-12-13')
    await runAfterResponse()
    const { getBulletins } = await import('@/bulletins/queries')
    const { docs } = await getBulletins()
    expect(docs).toEqual([
      expect.objectContaining({
        id: doc.id,
        sunday: '2026-12-13',
        url: '/bulletins/2026-12-13.pdf',
        preview: expect.objectContaining({ width: 800, height: 1035 }),
      }),
    ])
    expect(docs[0].url).not.toContain('prefix=')
  })
})
