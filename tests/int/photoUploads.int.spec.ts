// @vitest-environment node
// What Media keeps of an uploaded photo: no location or camera data, the right way up, as WebP and
// at most MAX_SIDE pixels on its long side (src/hooks/cleanUploadedPhoto.ts). GIFs and PDFs keep
// their own format. tests/int/storedFiles.int.spec.ts checks the copy Azure storage keeps.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { handleEndpoints, type Payload } from 'payload'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { samplePdf } from '@/bulletins/preview/samplePdf'
import { Media as MediaCollection } from '@/collections/Media'
import { looksLikePhoto, MAX_SIDE } from '@/hooks/cleanUploadedPhoto'
import type { Media } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Making and reading photos a phone's size takes a few seconds
vi.setConfig({ testTimeout: 60_000 })

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

let payload: Payload
let stop: () => Promise<void>
let staticDir: string | undefined
let tempDir: string
let token = ''

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('photo-uploads'))
  // Uploads go to a folder of the test's own, not the project's public/media
  const upload = payload.collections.media.config.upload
  staticDir = upload.staticDir
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'cbc-photos-'))
  upload.staticDir = tempDir

  const account = { email: 'editor@example.test', name: 'Ed Editor', password: 'photos-test' }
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
})

const XMP =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="10,20.5N"/>' +
  '</rdf:RDF></x:xmpmeta>'

/**
 * A photo as a phone saves it: on its side with EXIF saying to turn it (orientation 6, a quarter
 * turn clockwise), where it was taken (GPS) and the camera, XMP, and a Display P3 color profile.
 * Its left quarter is blue and the rest red, so turned the right way up, the blue is at the top.
 */
async function phonePhoto(width = 3000, height = 2000): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#ff0000' } })
    .composite([
      {
        input: { create: { width: width / 4, height, channels: 3, background: '#0000ff' } },
        left: 0,
        top: 0,
      },
    ])
    .withExif({
      IFD0: { Make: 'TestPhone', Model: 'Test 1' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '10/1 20/1 30/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '40/1 50/1 0/1',
      },
    })
    .withMetadata({ orientation: 6 })
    .withXmp(XMP)
    .withIccProfile('p3')
    .jpeg({ quality: 90 })
    .toBuffer()
}

/** Whether EXIF holds a GPS position: its pointer to the GPS fields (tag 0x8825), either byte order */
const hasGps = (exif?: Buffer) =>
  Boolean(exif?.includes(Buffer.from([0x88, 0x25])) || exif?.includes(Buffer.from([0x25, 0x88])))

const fileOf = (data: Buffer, mimetype: string, name: string) => ({
  data,
  mimetype,
  name,
  size: data.length,
})

const add = (file: ReturnType<typeof fileOf>, data: Partial<Media> = { alt: 'A photo' }) =>
  payload.create({ collection: 'media', data, file })

/** The file Media stored under `filename` */
const storedFile = (filename?: string | null) => readFileSync(path.join(tempDir, filename!))

/** Everything sharp finds in a file that isn't its pixels */
async function metadataOf(data: Buffer) {
  const { exif, xmp, iptc, icc, orientation, comments } = await sharp(data).metadata()
  return { exif, xmp, iptc, icc, orientation, comments }
}
const NONE = {
  exif: undefined,
  xmp: undefined,
  iptc: undefined,
  icc: undefined,
  orientation: undefined,
  comments: undefined,
}

/** The color of the pixel at x, y, as [red, green, blue, alpha] */
async function pixel(data: Buffer, x: number, y: number) {
  const { data: raw, info } = await sharp(data)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const at = (y * info.width + x) * 4
  return [...raw.subarray(at, at + 4)]
}

describe('a photo uploaded to Media', () => {
  it('loses its location and camera data, and is kept the right way up, as WebP, smaller', async () => {
    const photo = await phonePhoto()
    // What the phone left in it, so the test shows it going
    const before = await sharp(photo).metadata()
    expect(hasGps(before.exif)).toBe(true)
    expect(before).toMatchObject({ orientation: 6, width: 3000, height: 2000 })
    expect(before.xmp).toBeDefined()
    expect(before.icc).toBeDefined()

    const doc = await add(fileOf(photo, 'image/jpeg', 'IMG_0412.JPG'), {
      alt: 'The church at sunset',
      focalX: 30,
      focalY: 70,
    })

    // Turned upright (2000 × 3000), then shrunk to MAX_SIDE tall
    expect(doc).toMatchObject({
      alt: 'The church at sunset',
      filename: 'IMG_0412.webp',
      mimeType: 'image/webp',
      width: Math.round((2000 * MAX_SIDE) / 3000),
      height: MAX_SIDE,
      focalX: 30,
      focalY: 70,
    })
    const stored = storedFile(doc.filename)
    expect(doc.filesize).toBe(stored.length)
    expect(await metadataOf(stored)).toEqual(NONE)
    const info = await sharp(stored).metadata()
    expect(info).toMatchObject({ format: 'webp', width: doc.width, height: MAX_SIDE })
    // Blue at the top, red at the bottom: turned as the EXIF said
    const [r1, , b1] = await pixel(stored, 20, 20)
    const [r2, , b2] = await pixel(stored, 20, MAX_SIDE - 20)
    expect([r1 < 50, b1 > 200, r2 > 200, b2 < 50]).toEqual([true, true, true, true])

    // The sizes Payload makes come from the cleaned photo: WebP too, with nothing in them either
    for (const name of ['thumbnail', 'square', 'og'] as const) {
      const size = doc.sizes?.[name]
      expect(size?.mimeType).toBe('image/webp')
      expect(size?.filename).toMatch(/^IMG_0412-\d+x\d+\.webp$/)
      expect(await metadataOf(storedFile(size?.filename))).toEqual(NONE)
    }
    expect(doc.sizes?.thumbnail).toMatchObject({ width: 300, height: 450 })
    expect(existsSync(path.join(tempDir, 'IMG_0412.JPG'))).toBe(false)
  })

  it('keeps a PNG’s transparency, and doesn’t enlarge a small picture', async () => {
    // Opaque orange on the left, see-through on the right
    const png = await sharp({
      create: { width: 40, height: 30, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: { create: { width: 20, height: 30, channels: 4, background: '#ca7015' } },
          left: 0,
          top: 0,
        },
      ])
      .png()
      .toBuffer()
    const doc = await add(fileOf(png, 'image/png', 'logo.png'))

    expect(doc).toMatchObject({
      filename: 'logo.webp',
      mimeType: 'image/webp',
      width: 40,
      height: 30,
    })
    const stored = storedFile(doc.filename)
    expect(await sharp(stored).metadata()).toMatchObject({ format: 'webp', hasAlpha: true })
    expect((await pixel(stored, 5, 15))[3]).toBe(255)
    expect((await pixel(stored, 35, 15))[3]).toBe(0)
  })

  it('makes AVIF and WebP photos with metadata clean WebPs too, an animation keeping its frames', async () => {
    const small = (format: 'avif' | 'webp') =>
      sharp({ create: { width: 64, height: 48, channels: 3, background: '#1a3049' } })
        .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '10/1 20/1 30/1' } })
        .toFormat(format)
        .toBuffer()
    const avif = await add(fileOf(await small('avif'), 'image/avif', 'harbor.avif'))
    const webp = await add(fileOf(await small('webp'), 'image/webp', 'harbor.webp'))
    for (const doc of [avif, webp]) {
      expect(doc).toMatchObject({ mimeType: 'image/webp', width: 64, height: 48 })
      expect(await metadataOf(storedFile(doc.filename))).toEqual(NONE)
    }
    expect(avif.filename).toBe('harbor.webp')

    const frames = await Promise.all(
      ['#ff0000', '#00ff00', '#0000ff'].map((background) =>
        sharp({ create: { width: 12, height: 8, channels: 3, background } })
          .png()
          .toBuffer(),
      ),
    )
    const animation = await sharp(frames, { join: { animated: true } })
      .webp({ delay: [100, 200, 300], loop: 0 })
      .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '10/1 20/1 30/1' } })
      .toBuffer()
    const animated = await add(fileOf(animation, 'image/webp', 'lights.webp'))
    const stored = storedFile(animated.filename)
    expect(await metadataOf(stored)).toEqual(NONE)
    expect(await sharp(stored).metadata()).toMatchObject({ pages: 3, delay: [100, 200, 300] })
  })

  it('passes the site’s own clean WebP, a bulletin’s preview, to Payload as it came', async () => {
    // Detailed, as a page of text is, so any saving again changes it
    const preview = await sharp({
      create: {
        width: 900,
        height: 1200,
        channels: 3,
        background: '#fff',
        noise: { type: 'gaussian', mean: 128, sigma: 60 },
      },
    })
      .webp({ quality: 80 })
      .toBuffer()
    const doc = await add(fileOf(preview, 'image/webp', '2026-12-13-bulletin-preview.webp'))
    expect(doc.filename).toBe('2026-12-13-bulletin-preview.webp')

    // Saved again by Payload alone, as it saves every WebP (generateFileData), at quality 80. The
    // hook passes Payload a photo's WebP at full quality because of this: if Payload stops saving
    // WebPs again, that would be what's kept, and the hook should then save at about 82 itself.
    const stored = storedFile(doc.filename)
    const payloadsOwnSave = await sharp(preview, { animated: true }).rotate().toBuffer()
    expect(stored.equals(payloadsOwnSave)).toBe(true)
    expect(stored.equals(preview)).toBe(false)
  })

  it('leaves a GIF a GIF, every frame kept, without its comments and XMP', async () => {
    // Payload's own save of every GIF leaves those out: the hook doesn't touch a GIF
    const frames = await Promise.all(
      ['#ff0000', '#00ff00', '#0000ff'].map((background) =>
        sharp({ create: { width: 20, height: 10, channels: 3, background } })
          .png()
          .toBuffer(),
      ),
    )
    const made = await sharp(frames, { join: { animated: true } })
      .gif({ delay: [100, 200, 300], loop: 3 })
      .toBuffer()
    // A comment and an XMP block, as other programs write them, after the global color table
    const flags = made[10]
    const end = 13 + (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0)
    const block = (text: string) =>
      Buffer.concat([Buffer.from([text.length]), Buffer.from(text), Buffer.from([0])])
    const gif = Buffer.concat([
      made.subarray(0, end),
      Buffer.from([0x21, 0xfe]),
      block('Taken at 10.34N 40.83E'),
      Buffer.from([0x21, 0xff, 0x0b]),
      Buffer.from('XMP DataXMP'),
      block('<x:xmpmeta>GPSLatitude 10,20.5N</x:xmpmeta>'),
      made.subarray(end),
    ])

    const doc = await add(fileOf(gif, 'image/gif', 'welcome.gif'))
    expect(doc).toMatchObject({
      filename: 'welcome.gif',
      mimeType: 'image/gif',
      width: 20,
      height: 10,
    })
    const stored = storedFile(doc.filename)
    expect(stored.includes('Taken at')).toBe(false)
    expect(stored.includes('XMP DataXMP')).toBe(false)
    expect(await sharp(stored, { animated: true }).metadata()).toMatchObject({
      format: 'gif',
      pages: 3,
      delay: [100, 200, 300],
      loop: 3,
    })
  })

  it('leaves a PDF as it came', async () => {
    const pdf = Buffer.from(samplePdf({ heading: 'Church directory' }))
    const doc = await add(fileOf(pdf, 'application/pdf', 'directory.pdf'))
    expect(doc).toMatchObject({ filename: 'directory.pdf', mimeType: 'application/pdf' })
    expect(storedFile(doc.filename)).toEqual(pdf)
  })

  it('gives sharp only what starts as a JPEG, PNG, WebP or AVIF, never an SVG', async () => {
    const square = sharp({ create: { width: 8, height: 8, channels: 3, background: '#1a3049' } })
    for (const format of ['jpeg', 'png', 'webp', 'avif'] as const) {
      expect(looksLikePhoto(await square.clone().toFormat(format).toBuffer())).toBe(true)
    }
    // An AVIF whose brand follows another's in its `ftyp` box, as some programs write it
    const ftyp = (...brands: string[]) =>
      Buffer.concat([
        Buffer.from([0, 0, 0, 8 + 4 * brands.length]),
        Buffer.from('ftyp' + brands.join('')),
      ])
    expect(looksLikePhoto(ftyp('mif1', '\0\0\0\0', 'mif1', 'avif'))).toBe(true)
    expect(looksLikePhoto(ftyp('heic', '\0\0\0\0', 'mif1', 'heic'))).toBe(false)
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>',
    )
    for (const other of [
      svg,
      await square.clone().gif().toBuffer(),
      await square.clone().tiff().toBuffer(),
      Buffer.from(samplePdf({ heading: 'Church directory' })),
      Buffer.alloc(0),
    ]) {
      expect(looksLikePhoto(other)).toBe(false)
    }

    // An SVG said to be a JPEG is still turned away, as Payload turns it away
    await expect(add(fileOf(svg, 'image/jpeg', 'logo.jpg'))).rejects.toThrow()
    // And so is a JPEG sharp can't read, its location never kept: here, only its header
    const photo = await phonePhoto(400, 300)
    const header = photo.subarray(0, photo.indexOf(Buffer.from([0xff, 0xda])))
    expect(hasGps(header)).toBe(true)
    await expect(add(fileOf(header, 'image/jpeg', 'IMG_0415.JPG'))).rejects.toThrow(
      'problem while uploading',
    )
    expect((await payload.find({ collection: 'media' })).totalDocs).toBe(0)
  })

  it('needs alt text if it’s a photo, but not if it’s a PDF', async () => {
    const reasonOf = async (saving: Promise<unknown>) => {
      const error = (await saving.then(
        () => null,
        (err: unknown) => err,
      )) as { message?: string; data?: { errors?: { message: string; path: string }[] } } | null
      expect(error, 'the save should have been turned down').not.toBeNull()
      return { message: error?.message, errors: error?.data?.errors }
    }
    const turnedDown = {
      message: 'The following field is invalid: Alt text',
      errors: [
        {
          path: 'alt',
          label: 'Alt text',
          message: 'Describe the photo for people who can’t see it.',
        },
      ],
    }
    const photo = await phonePhoto(400, 300)
    expect(await reasonOf(add(fileOf(photo, 'image/jpeg', 'IMG_0420.JPG'), {}))).toEqual(turnedDown)
    expect(await reasonOf(add(fileOf(photo, 'image/jpeg', 'IMG_0420.JPG'), { alt: '  ' }))).toEqual(
      turnedDown,
    )
    expect((await payload.find({ collection: 'media' })).totalDocs).toBe(0)

    const pdf = Buffer.from(samplePdf({ heading: 'Church directory' }))
    expect(await add(fileOf(pdf, 'application/pdf', 'directory.pdf'), {})).toMatchObject({
      mimeType: 'application/pdf',
    })

    // Nor can a photo's be taken away later
    const doc = await add(fileOf(photo, 'image/jpeg', 'IMG_0421.JPG'))
    expect(
      await reasonOf(payload.update({ collection: 'media', id: doc.id, data: { alt: '' } })),
    ).toEqual(turnedDown)
    expect((await payload.findByID({ collection: 'media', id: doc.id })).alt).toBe('A photo')
  })

  it('cleans a photo that replaces another', async () => {
    const doc = await add(fileOf(await phonePhoto(400, 300), 'image/jpeg', 'first.jpg'))
    const replaced = await payload.update({
      collection: 'media',
      id: doc.id,
      data: {},
      file: fileOf(await phonePhoto(600, 400), 'image/jpeg', 'second.jpeg'),
    })
    expect(replaced).toMatchObject({
      alt: 'A photo',
      filename: 'second.webp',
      mimeType: 'image/webp',
      width: 400,
      height: 600,
    })
    expect(await metadataOf(storedFile(replaced.filename))).toEqual(NONE)
  })
})

describe('a photo uploaded from the admin', () => {
  // As the admin's form sends it: the file, with the other fields as JSON beside it, and the
  // focal point and crop chosen in Edit Image in the address
  const upload = (
    photo: Buffer,
    edits?: Record<string, number>,
    as: string | null = token,
    fields: Record<string, unknown> = { alt: 'The choir' },
  ) => {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }), 'IMG_0413.JPG')
    form.append('_payload', JSON.stringify(fields))
    const query = new URLSearchParams(
      Object.entries(edits ?? {}).map(([key, value]) => [`uploadEdits${key}`, String(value)]),
    )
    return handleEndpoints({
      config: payload.config,
      request: new Request(`http://localhost/api/media?${query}`, {
        method: 'POST',
        body: form,
        headers: as ? { Authorization: `JWT ${as}` } : {},
      }),
    })
  }
  const docOf = async (res: Response) => ((await res.json()) as { doc: Media }).doc

  // Edit Image's sizes are of the photo as the browser shows it: upright, 2000 × 3000
  const edits = (crop: { x: number; width: number }) => ({
    '[crop][x]': crop.x,
    '[crop][y]': 0,
    '[crop][width]': (crop.width / 2000) * 100,
    '[crop][height]': 100,
    '[focalPoint][x]': 25,
    '[focalPoint][y]': 75,
    '[widthInPixels]': crop.width,
    '[heightInPixels]': 3000,
  })

  it('is cleaned, and keeps the focal point and crop chosen in Edit Image', async () => {
    const photo = await phonePhoto()
    const width = Math.round((2000 * MAX_SIDE) / 3000)

    // Edit Image always sends a crop: the whole photo when nobody cropped
    const whole = await upload(photo, edits({ x: 0, width: 2000 }))
    expect(whole.status).toBe(201)
    const doc = await docOf(whole)
    expect(doc).toMatchObject({
      filename: 'IMG_0413.webp',
      mimeType: 'image/webp',
      width,
      height: MAX_SIDE,
      focalX: 25,
      focalY: 75,
    })
    expect(await metadataOf(storedFile(doc.filename))).toEqual(NONE)

    // The right half, cropped, is the right half of the smaller photo
    const half = await docOf(await upload(photo, edits({ x: 50, width: 1000 })))
    expect(half).toMatchObject({ mimeType: 'image/webp', height: MAX_SIDE })
    expect(Math.abs(half.width! - width / 2)).toBeLessThanOrEqual(1)
    expect(await metadataOf(storedFile(half.filename))).toEqual(NONE)
  })

  it('takes the file itself, not an address for the server to fetch it from', async () => {
    const res = await handleEndpoints({
      config: payload.config,
      request: new Request('http://localhost/api/media', {
        method: 'POST',
        headers: { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alt: 'The choir',
          url: 'https://photos.example.test/IMG_0414.JPG',
          filename: 'IMG_0414.JPG',
        }),
      }),
    })
    // Turned down by Media's empty allow list (pasteURL), before anything is fetched
    expect(res.status).toBe(400)
    expect(JSON.stringify(await res.json())).toContain('URL is not allowed')
    expect((await payload.find({ collection: 'media' })).totalDocs).toBe(0)

    // Duplicate, in the admin, copies an item's file, which was cleaned when it was uploaded
    const doc = await docOf(await upload(await phonePhoto(400, 300)))
    const copy = await handleEndpoints({
      config: payload.config,
      request: new Request(`http://localhost/api/media/${doc.id}/duplicate`, {
        method: 'POST',
        headers: { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' },
        body: '{}',
      }),
    })
    expect(copy.status).toBe(200)
    const copied = await docOf(copy)
    expect(copied).toMatchObject({ mimeType: 'image/webp', width: 300, height: 400 })
    expect(await metadataOf(storedFile(copied.filename))).toEqual(NONE)
  })

  it('is turned away without alt text, from Media or a photo field’s upload drawer alike', async () => {
    // Both send the form as above; the file's type is known only once the server has it, before
    // the fields are checked
    const res = await upload(await phonePhoto(400, 300), undefined, token, {})
    expect(res.status).toBe(400)
    const { errors } = (await res.json()) as {
      errors: { data?: { errors?: { path: string; message: string }[] } }[]
    }
    expect(errors[0].data?.errors).toEqual([
      expect.objectContaining({
        path: 'alt',
        message: 'Describe the photo for people who can’t see it.',
      }),
    ])
    expect((await payload.find({ collection: 'media' })).totalDocs).toBe(0)
  })

  it('can’t be marked as a bulletin’s preview, which only the website does', async () => {
    const res = await upload(await phonePhoto(400, 300), undefined, token, {
      alt: 'The choir',
      bulletinPreview: true,
    })
    expect(res.status).toBe(201)
    expect((await docOf(res)).bulletinPreview ?? null).toBeNull()
  })

  it('is still turned away from someone not signed in', async () => {
    const res = await upload(await phonePhoto(400, 300), undefined, null)
    expect(res.status).toBe(403)
    expect((await payload.find({ collection: 'media' })).totalDocs).toBe(0)
  })
})

describe('Media in the admin', () => {
  const { admin = {}, fields } = MediaCollection

  it('says everything in it is public, and lists files by name, alt text and folder', () => {
    expect(admin.description).toContain('Everything here is public')
    expect(admin.defaultColumns).toEqual(['filename', 'alt', 'folder', 'updatedAt'])
  })

  it('labels and explains Alt text, and hides the caption nothing shows', () => {
    const alt = fields.find((field) => 'name' in field && field.name === 'alt')
    expect(alt).toMatchObject({
      label: 'Alt text',
      admin: {
        // Said first, and marked as other required fields are, so nobody learns it from a failed save
        description: expect.stringMatching(
          /^Needed for a photo; a PDF can leave it empty\. What the photo shows, for people who can’t see it: /,
        ),
        components: { Label: '@/media/AltLabel#AltLabel' },
      },
    })
    const caption = fields.find((field) => 'name' in field && field.name === 'caption')
    expect(caption?.admin).toMatchObject({ hidden: true, disableListColumn: true })
  })
})
