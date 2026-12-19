// Takes out of an uploaded photo what it says about where and how it was taken, before Media
// keeps it.
//
// A phone's photo carries EXIF metadata: the camera, the time and often the GPS position it was
// taken at, which for a photo taken at someone's home is their address. Payload keeps a JPEG's,
// PNG's or AVIF's original exactly as it came (only the sizes it makes from it lose the
// metadata), and anyone can download that original at /api/media/file/<name>. So, before Payload
// reads the file, a photo (JPEG, PNG, WebP or AVIF) is turned the right way up, as its EXIF says,
// loses all its metadata (EXIF, GPS, XMP, IPTC, and its color profile, its colors converted to the
// sRGB that browsers assume), is shrunk to at most MAX_SIDE pixels on its long side, and becomes
// a WebP, which the designer prefers.
//
// Payload saves every WebP and GIF again itself, as it reads them (its generateFileData reads any
// type that can be animated with sharp), at sharp's default quality, 80, and without metadata. So
// the WebP made here is at full quality, and Payload's save is the only one that loses any: saved
// at 82 here first, the site's own stock photos came out about 1.3 dB worse (PSNR). That same save
// is why a GIF needs nothing here: it keeps every frame and leaves out a GIF's comments and XMP
// (a GIF has no place for EXIF). Anything else, such as a PDF, passes on as it came, and so does a
// WebP already as this would make it, such as a bulletin's preview. All this is checked in
// tests/int/photoUploads.int.spec.ts, Payload's saves included, so an upgrade that changes them
// shows.
//
// It works on `req.file` in a beforeOperation hook, the only one Payload runs before it reads the
// file, so everything comes from the cleaned photo: the file Payload stores, its sizes, its width
// and height, and the copy the Azure storage plugin stores (which reads `req.file` too). That's
// also before Payload checks the file is a type Media takes, so sharp is only given a file whose
// first bytes are a JPEG's, PNG's, WebP's or AVIF's: Media takes no SVG so that the server never
// parses one (src/collections/Media.ts), and sharp would read an SVG, a TIFF and more.
import { open, writeFile } from 'fs/promises'
import { FileUploadError, type CollectionBeforeOperationHook, type PayloadRequest } from 'payload'
import sharp, { type Metadata } from 'sharp'

/** The longest side a photo is kept at, in pixels: enough for a photo across a large screen */
export const MAX_SIDE = 2560

type Size = { width: number; height: number }
type UploadEdits = {
  crop?: { x?: unknown; y?: unknown }
  heightInPixels?: unknown
  widthInPixels?: unknown
}

/**
 * Whether a file's first bytes (`head`, at least HEAD_BYTES of them when the file has as many) are
 * a JPEG's, PNG's, WebP's or AVIF's. AVIF's brand may follow others in its `ftyp` box.
 */
export const looksLikePhoto = (head: Buffer): boolean => {
  const text = head.toString('latin1')
  return (
    text.startsWith('\xff\xd8\xff') ||
    text.startsWith('\x89PNG\r\n\x1a\n') ||
    (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') ||
    (text.slice(4, 8) === 'ftyp' && /avi[fs]/.test(text.slice(8, head.readUInt32BE(0))))
  )
}
const HEAD_BYTES = 256

/** The file's first HEAD_BYTES bytes, from its temporary file if Payload made one */
async function headOf({ data, tempFilePath }: NonNullable<PayloadRequest['file']>) {
  if (!tempFilePath) return Buffer.from(data.subarray(0, HEAD_BYTES))
  const handle = await open(tempFilePath)
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

/** A photo made WebP: JPEG, PNG, WebP or AVIF (an iPhone's HEIC isn't one Media takes) */
const isPhoto = ({ format, compression }: Metadata) =>
  format === 'jpeg' ||
  format === 'png' ||
  format === 'webp' ||
  (format === 'heif' && compression === 'av1')

/** A WebP already as this would make it: passed on as it is */
const isClean = (meta: Metadata) =>
  meta.format === 'webp' &&
  !meta.exif &&
  !meta.xmp &&
  !meta.iptc &&
  !meta.icc &&
  Math.max(meta.width, meta.height) <= MAX_SIDE

export const cleanUploadedPhoto: CollectionBeforeOperationHook = async ({
  args,
  operation,
  overrideAccess,
  req,
}) => {
  const file = req.file
  if (!file || (operation !== 'create' && operation !== 'update')) return args
  // Only a signed-in editor's upload, or the site's own: Media turns anyone else's away just after
  // this hook, and reading a stranger's picture first would let anyone keep the server busy
  if (!req.user && !overrideAccess) return args

  // Not a photo, such as a PDF or a GIF: Payload takes it or turns it down as before
  if (!looksLikePhoto(await headOf(file))) return args
  const input = file.tempFilePath || file.data

  try {
    // One that starts as a photo but that sharp can't read is turned down, never kept as it came
    const meta = await sharp(input).metadata()
    if (!isPhoto(meta) || isClean(meta)) return args
    // An animated WebP keeps every frame. sharp can't turn those (and they never need turning).
    const animated = (meta.pages ?? 1) > 1
    const image = sharp(input, { animated })
    const { data, info } = await (animated ? image : image.autoOrient())
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 100 })
      .toBuffer({ resolveWithObject: true })
    scaleCrop(req, animated ? meta : meta.autoOrient, {
      width: info.width,
      height: info.pageHeight ?? info.height,
    })

    const name = `${file.name.replace(/\.[^.]*$/, '')}.webp`
    // With useTempFiles (not set on this site) Payload reads the file from disk, and deletes it after
    if (file.tempFilePath) await writeFile(file.tempFilePath, data)
    req.file = {
      ...file,
      data: file.tempFilePath ? file.data : data,
      mimetype: 'image/webp',
      name,
      size: data.length,
    }
    return args
  } catch (err) {
    // As Payload answers when it can't read a picture itself
    req.payload.logger.error({ err, msg: `Couldn’t clean the uploaded photo ${file.name}` })
    throw new FileUploadError(req.t)
  }
}

/**
 * The admin's Edit Image sends a crop as its corner, in percent, and its size in pixels of the
 * photo the editor saw (the right way up: browsers turn a photo as its EXIF says). In a smaller
 * photo the same part is fewer pixels, so its size is scaled to match before Payload crops. It
 * always sends the crop, the whole photo when nobody cropped, which stays the whole photo.
 */
function scaleCrop(req: PayloadRequest, seen: Size, kept: Size) {
  const edits = req.query?.uploadEdits as UploadEdits | undefined
  if (!edits?.crop || (seen.width === kept.width && seen.height === kept.height)) return
  const scale = (pixels: unknown, cornerPercent: unknown, from: number, to: number) => {
    const n = Number(pixels)
    if (!Number.isFinite(n)) return pixels
    // Inside the photo from the corner Payload works out, however the rounding falls
    const corner = Math.floor((Number(cornerPercent) / 100) * to) || 0
    return Math.max(1, Math.min(Math.round((n * to) / from), to - corner))
  }
  req.query = {
    ...req.query,
    uploadEdits: {
      ...edits,
      widthInPixels: scale(edits.widthInPixels, edits.crop.x, seen.width, kept.width),
      heightInPixels: scale(edits.heightInPixels, edits.crop.y, seen.height, kept.height),
    },
  }
}
