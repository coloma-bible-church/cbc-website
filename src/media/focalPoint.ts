// Makes moving a photo's focal point quick.
//
// The admin's Edit Image sends every save as an image edit (?uploadEdits[crop]…[focalPoint]…), the
// crop being the whole photo when nobody cropped. Payload then downloads the photo, saves it again
// and remakes and uploads all of its copies (payload/dist/uploads/generateFileData.js,
// shouldReupload): about 29 seconds on the site. Only the copies with a fixed width and height (the
// sharing and square crops) depend on the focal point; pages position the others around it
// themselves (CSS object-position).
//
// So a save that crops nothing and brings no file has its uploadEdits taken off before Payload
// reads them, and saves the focal point as focalX and focalY, which Payload just stores. The two
// crops are then made again after the save has answered.
import type {
  CollectionAfterChangeHook,
  CollectionBeforeOperationHook,
  Payload,
  PayloadRequest,
} from 'payload'

import type { Media } from '@/payload-types'
import { afterResponse } from '@/utilities/afterResponse'

import { holdCaching } from './fileCache'
import { makeCopy, mediaStore } from './regenerateCopies'

type UploadEdits = {
  crop?: { x?: unknown; y?: unknown; width?: unknown; height?: unknown; unit?: unknown }
  focalPoint?: { x?: unknown; y?: unknown }
  widthInPixels?: unknown
  heightInPixels?: unknown
}

type Size = { width?: number | null; height?: number | null }

/** Whether these edits leave the whole photo, `photo` pixels in size: nothing is cut off */
export function cropsNothing({ crop, widthInPixels, heightInPixels }: UploadEdits, photo: Size) {
  // Without a crop, Payload reads the pixel sizes for nothing
  if (!crop) return true
  // Edit Image gives the crop's corner and size in percent
  if (crop.unit !== undefined && crop.unit !== '%') return false
  if (Number(crop.x) !== 0 || Number(crop.y) !== 0) return false
  if (!(Number(crop.width) >= 100 && Number(crop.height) >= 100)) return false
  // Payload cuts by the sizes in pixels, so they must be the whole photo's too
  const whole = (pixels: unknown, side?: number | null) =>
    pixels === undefined || (typeof side === 'number' && Number(pixels) >= side)
  return whole(widthInPixels, photo.width) && whole(heightInPixels, photo.height)
}

// As Payload reads a focal point (generateFileData): whole percents, the middle for no number
const percent = (value: unknown) => {
  const n = Number.parseFloat(String(value))
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 50
}

/**
 * Before Payload processes an update's image: when its uploadEdits crop nothing and it has no new
 * file, takes them off the request and saves the focal point as focalX and focalY. A real crop or
 * a new file goes through Payload's own processing as it came.
 */
export const saveFocalPointAlone: CollectionBeforeOperationHook = async ({
  args,
  operation,
  req,
}) => {
  const edits = req.query?.uploadEdits as UploadEdits | undefined
  // One item's save, as Edit Image sends it
  const id = (args as { id?: number | string }).id
  if (operation !== 'update' || id === undefined || req.file || !edits) return args

  const item = (await req.payload.db.findOne({
    collection: 'media',
    where: { id: { equals: id } },
    req,
  })) as Media | null
  if (!item?.mimeType?.startsWith('image/') || !cropsNothing(edits, item)) return args

  const { uploadEdits: _uploadEdits, ...query } = req.query
  req.query = query
  if (!edits.focalPoint) return args
  return {
    ...args,
    data: {
      ...(args as { data?: object }).data,
      focalX: percent(edits.focalPoint.x),
      focalY: percent(edits.focalPoint.y),
    },
  }
}

/** Makes a photo's fixed-size copies (the sharing and square crops) again around its focal point */
async function remakeCrops(payload: Payload, id: number, req?: PayloadRequest) {
  const read = async () =>
    (await payload.db.findOne({
      collection: 'media',
      where: { id: { equals: id } },
      req,
    })) as (Media & { prefix?: string | null }) | null
  const store = mediaStore(payload)

  // Again from the start if the item is saved while its copies are being made
  for (let attempt = 0; attempt < 3; attempt++) {
    const item = await read()
    const { filename, mimeType, width, height } = item ?? {}
    if (!item || !filename || !mimeType?.startsWith('image/') || !width || !height) return

    // Those Payload made of this photo, and whose shape isn't the photo's own
    const sizes = (payload.collections.media.config.upload.imageSizes ?? []).flatMap((size) => {
      const name = size.name as keyof NonNullable<Media['sizes']>
      const recorded = item.sizes?.[name]?.filename
      return size.width && size.height && recorded && size.width * height !== size.height * width
        ? [{ name, width: size.width, height: size.height, recorded }]
        : []
    })
    if (!sizes.length) return

    const keyOf = (name: string) => (item.prefix ? `${item.prefix}/${name}` : name)
    const original = await store.read(keyOf(filename))
    if (!original) throw new Error(`Its file ${filename} isn’t in ${store.where}`)
    const copies = []
    for (const size of sizes) {
      const copy = await makeCopy(original, {
        filename,
        mimeType,
        size: size.name,
        width: size.width,
        height: size.height,
        focalX: item.focalX ?? undefined,
        focalY: item.focalY ?? undefined,
      })
      if (copy.filename !== size.recorded) {
        throw new Error(`Its copy ${size.recorded} would be named ${copy.filename}`)
      }
      copies.push(copy)
    }

    if ((await read())?.updatedAt !== item.updatedAt) continue
    for (const copy of copies) await store.write(keyOf(copy.filename), copy.data, copy.mimeType)
    // Every size naming a file written: a photo shaped nearly like the sharing crop has one file
    // for it and the 1200-pixel copy
    const written = new Map(copies.map((copy) => [copy.filename, copy.filesize]))
    const filesizes = Object.entries(item.sizes ?? {}).flatMap(([name, size]) =>
      size?.filename && written.has(size.filename)
        ? [[name, { filesize: written.get(size.filename) }]]
        : [],
    )
    await payload.db.updateOne({
      collection: 'media',
      id,
      data: {
        sizes: Object.fromEntries(filesizes),
        // Kept as the save left it (the database adapter would set it to now)
        updatedAt: null,
      },
      req,
    })
    return
  }
  throw new Error('It kept changing while its copies were made')
}

// One photo's copies are made one save at a time, each reading the focal point as it starts, so
// quick saves end with the last one's
const queue = new Map<number, Promise<void>>()

function remakeInTurn(payload: Payload, id: number, req?: PayloadRequest): Promise<void> {
  const next = (queue.get(id) ?? Promise.resolve())
    .then(() => remakeCrops(payload, id, req))
    .catch((err) =>
      payload.logger.error({
        err,
        msg: `Couldn’t remake the cropped copies of media item ${id}; the old ones stay`,
      }),
    )
    .finally(() => {
      if (queue.get(id) === next) queue.delete(id)
    })
  queue.set(id, next)
  return next
}

/**
 * Remakes the cropped copies when a save moves the focal point without Payload processing the
 * image (which makes every copy itself, and leaves its file on the request). Hands back the
 * document at once for any other save.
 */
export const remakeCropsAfterFocalChange: CollectionAfterChangeHook<Media> = ({
  doc,
  operation,
  previousDoc,
  req,
}) => {
  if (operation !== 'update' || req.file) return doc
  if (doc.focalX === previousDoc?.focalX && doc.focalY === previousDoc?.focalY) return doc
  const { payload } = req
  // The save has given the files a new version already, so an address with it mustn't be kept
  // before they're written
  const release = holdCaching(
    (payload.collections.media.config.upload.imageSizes ?? []).flatMap((size) => {
      const name = doc.sizes?.[size.name as keyof NonNullable<Media['sizes']>]?.filename
      return size.width && size.height && name ? [name] : []
    }),
  )
  const remake = (during?: PayloadRequest) => remakeInTurn(payload, doc.id, during).finally(release)
  // After the response in a request
  if (afterResponse(() => remake())) return doc
  // Outside one (a script, the tests), now, and reading what this save's transaction holds
  return remake(req).then(() => doc)
}
