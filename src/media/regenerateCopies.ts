// Makes a photo's copies exactly as Payload makes them (makeCopy), for two jobs: the sharing and
// square crops made again when a photo's focal point moves (src/media/focalPoint.ts), and the copies
// Media added after a photo was stored: the 1200- and 1600-pixel copies
// (src/collections/Media.ts), added in December 2026. Payload makes every copy of a photo
// uploaded since; scripts/regenerate-media-copies.ts runs this for the photos stored before.
//
// It doesn't upload the photos to Payload again. Payload would save the stored WebP again at
// quality 80 (src/hooks/cleanUploadedPhoto.ts), losing a little more of it each time, perhaps under
// a new name (<name>-1.webp) while pages and other sites link the old one, and would make every
// copy again. Instead, for each photo missing a copy that Payload would make of it now, it:
//
// 1. reads the photo as stored;
// 2. makes the copy as Payload's own createImageSizes makes it of a new upload, step for step
//    (makeCopy), around the item's focal point, so it's the file Payload would make of the stored
//    photo, byte for byte. A copy whose name is one of the photo's other copies already (the
//    1200-pixel copy of a photo shaped like the 1200x630 sharing crop) is that file, which Payload
//    would write over with the same picture, so it's recorded and not written again;
// 3. writes the copy to storage, beside the photo. Nothing is deleted, and no file another item
//    names is written over;
// 4. records it in the item's columns for that copy, straight in the database, as Payload's own
//    update drops `sizes` from the data it's given. The item's updatedAt stays as it was, so the
//    photo and its other copies keep their addresses and browsers keep what they have of them;
// 5. reads the item back, to check that the copy is recorded and that its photo, its other copies
//    and updatedAt are as they were, and checks that the photo is still in storage.
//
// No file passes through Payload, so no save's file can be kept for another
// (src/plugins/uploads.ts), and no hook runs: no activity log entry, and the site's caches aren't
// told (a script can't reach them), so pages offer the copies once their cached reads expire,
// within an hour. A picture narrower than a copy gets none, as from Payload: so a bulletin's
// preview (800 pixels wide) gets neither. A PDF has no copies.
import { BlobServiceClient } from '@azure/storage-blob'
import { existsSync } from 'fs'
import { mkdir, readFile, writeFile } from 'fs/promises'
import path from 'path'
import type { ImageSize, Payload } from 'payload'
import sharp from 'sharp'

import type { Media } from '@/payload-types'

/** The copies Media added after photos were first stored there */
export const NEW_COPIES = ['w1200', 'w1600'] as const

type SizeName = keyof NonNullable<Media['sizes']>
type Copy = NonNullable<NonNullable<Media['sizes']>[SizeName]>

/** Where Media's files are kept: a folder, or an Azure storage container */
export type MediaStore = {
  /** Where, for the summary */
  where: string
  /** The file at `key`, or undefined when there's none */
  read: (key: string) => Promise<Buffer | undefined>
  has: (key: string) => Promise<boolean>
  write: (key: string, data: Buffer, mimeType: string) => Promise<void>
}

/** Media's files in a folder, as on a developer's computer (Media's staticDir) */
export function folderStore(dir: string): MediaStore {
  const at = (key: string) => path.join(dir, ...key.split('/'))
  return {
    where: dir,
    read: async (key) => (existsSync(at(key)) ? readFile(at(key)) : undefined),
    has: async (key) => existsSync(at(key)),
    write: async (key, data) => {
      await mkdir(path.dirname(at(key)), { recursive: true })
      await writeFile(at(key), data)
    },
  }
}

/** Media's files in an Azure storage container, as on the site */
export function azureStore(connectionString: string, containerName: string): MediaStore {
  const container =
    BlobServiceClient.fromConnectionString(connectionString).getContainerClient(containerName)
  const blob = (key: string) => container.getBlockBlobClient(key)
  return {
    where: `the ${container.accountName} storage account's ${containerName} container`,
    read: async (key) => ((await blob(key).exists()) ? blob(key).downloadToBuffer() : undefined),
    has: (key) => blob(key).exists(),
    // With its type, as @payloadcms/storage-azure uploads a file, and nothing else
    write: async (key, data, mimeType) => {
      await blob(key).upload(data, data.length, { blobHTTPHeaders: { blobContentType: mimeType } })
    },
  }
}

/**
 * Where the site keeps Media's files, as src/plugins/index.ts decides: the Azure container when
 * AZURE_STORAGE_CONNECTION_STRING is set, otherwise Media's folder
 */
export function mediaStore(payload: Payload): MediaStore {
  const connection = process.env.AZURE_STORAGE_CONNECTION_STRING
  if (connection) {
    return azureStore(connection, process.env.AZURE_STORAGE_CONTAINER_NAME || 'media')
  }
  const { staticDir } = payload.collections.media.config.upload
  if (!staticDir) throw new Error('Media has no folder for its files (upload.staticDir)')
  return folderStore(staticDir)
}

// What Payload makes the copies of each kind of picture as: the same kind, with the extension
// file-type gives it, and what sharp calls that format
const KINDS: Record<string, { ext: string; format: string }> = {
  'image/jpeg': { ext: 'jpg', format: 'jpeg' },
  'image/png': { ext: 'png', format: 'png' },
  'image/webp': { ext: 'webp', format: 'webp' },
  'image/gif': { ext: 'gif', format: 'gif' },
  'image/avif': { ext: 'avif', format: 'heif' },
}
// Read with every frame, as Payload reads them (its isAnimatedImage)
const ANIMATED = ['image/gif', 'image/webp']

export type MadeCopy = {
  size: SizeName
  filename: string
  width: number
  height: number
  filesize: number
  mimeType: string
}

/**
 * The copy `width` pixels wide of a picture stored as `filename`, made as Payload makes it of a new
 * upload with that focal point (in percent; Payload's default is the middle). That's
 * payload/dist/uploads/image-resizing/createImageSizes.js: given a focal point, as a new upload
 * always is, it scales the picture to the copy's width (or to its height, if that's the tighter
 * fit) and cuts the copy's size out around the focal point. A size with a width alone keeps the
 * picture's shape, so that trims a row or column of pixels at most; one with a `height` too (the
 * sharing and square crops) shows only the part around the focal point. Followed step for step, so
 * the copy is the same file, byte for byte. (For a `height` of the picture's own shape, Payload
 * resizes another way, and the focal point changes nothing: don't ask for one.)
 */
export async function makeCopy(
  original: Buffer,
  {
    filename,
    mimeType,
    size,
    width,
    height: fixedHeight,
    focalX = 50,
    focalY = 50,
  }: {
    filename: string
    mimeType: string
    size: SizeName
    width: number
    height?: number
    focalX?: number
    focalY?: number
  },
): Promise<MadeCopy & { data: Buffer }> {
  const kind = KINDS[mimeType]
  if (!kind) throw new Error(`Payload makes no copies of a ${mimeType} file`)
  const base = sharp(original, ANIMATED.includes(mimeType) ? { animated: true } : {}).rotate()
  const meta = await base.metadata()
  // The picture's size as Payload measures it (getImageSize), turned as its EXIF says
  const measured = await sharp(original).metadata()
  const [across, down] = [5, 6, 7, 8].includes(meta.orientation ?? 0)
    ? [measured.height, measured.width]
    : [measured.width, measured.height]
  // An animated picture's frames are one above the other
  const frameHeight = (height: number) => (meta.pages ? height / meta.pages : height)

  const shape = across / down
  const height = fixedHeight ?? Math.round(width / shape)
  const byHeight = width / height < shape
  let image = base.clone().resize({
    fastShrinkOnLoad: false,
    height: byHeight ? height : undefined,
    width: byHeight ? undefined : width,
  })
  const { info: scaled } = await image.toBuffer({ resolveWithObject: true })
  const scaledWidth = scaled.width
  const scaledHeight = frameHeight(scaled.height)
  const corner = (scaledSide: number, side: number, focal: number) => {
    const center = scaledSide * (focal / 100)
    const start = center + side / 2 > scaledSide ? scaledSide - side : center - side / 2
    return Math.floor(Math.max(start, 0))
  }
  image = image.extract({
    height,
    left: corner(scaledWidth, width, focalX),
    top: corner(scaledHeight, height, focalY),
    width,
  })
  const { data, info } = await image.toBuffer({ resolveWithObject: true })
  if (info.format !== kind.format) {
    throw new Error(`The copy came out as ${info.format}, not ${kind.format}`)
  }
  // Payload also passes the name through sanitize-filename, which leaves a stored name as it is
  const name = filename.substring(0, filename.lastIndexOf('.')) || filename
  return {
    size,
    filename: `${name}-${info.width}x${frameHeight(info.height)}.${kind.ext}`,
    width: info.width,
    height: ANIMATED.includes(mimeType) ? frameHeight(info.height) : info.height,
    filesize: info.size,
    mimeType,
    data,
  }
}

type Item = Pick<
  Media,
  'id' | 'filename' | 'mimeType' | 'width' | 'sizes' | 'updatedAt' | 'focalX' | 'focalY'
> & {
  prefix?: string | null
}

export type RegenerateResult = {
  /** Each photo given copies, or that would be on a dry run, with them */
  made: { id: number; filename: string; copies: (MadeCopy & { existing: boolean })[] }[]
  /** Photos that have every copy already */
  upToDate: number
  /** Pictures narrower than every new copy, of which Payload makes none */
  tooNarrow: number
  /** PDFs and other files that aren't pictures */
  notPictures: number
  failed: { id: number; filename: string; error: string }[]
  /** Whether it stopped at `limit` with photos left to do (the counts above then stop there too) */
  stoppedAtLimit: boolean
}

type Options = {
  store: MediaStore
  /** Say what it would do, writing nothing */
  dryRun?: boolean
  /** Pause between photos, in milliseconds */
  delay?: number
  /** Only the first `limit` photos that need copies */
  limit?: number
  sizes?: readonly SizeName[]
  log?: (line: string) => void
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Where an item's file is in storage, as the cloud storage plugin puts it */
const keyOf = (item: Pick<Item, 'prefix'>, filename: string) =>
  item.prefix ? path.posix.join(item.prefix, filename) : filename

/** The files an item names: its own and its copies' */
const filesOf = (item: Item) =>
  [item.filename, ...Object.values(item.sizes ?? {}).map((copy) => copy?.filename)].filter(
    (name): name is string => Boolean(name),
  )

/** What of an item a run must leave as it was */
const unchanged = (item: Item, sizes: readonly SizeName[]) =>
  JSON.stringify({
    filename: item.filename,
    updatedAt: item.updatedAt,
    sizes: Object.entries(item.sizes ?? {})
      .filter(([name]) => !sizes.includes(name as SizeName))
      .map(([name, copy]) => [name, copy?.filename ?? null, copy?.filesize ?? null]),
  })

/** Makes the copies in `sizes` (the new copies by default) that Payload would make of each photo */
export async function regenerateCopies(
  payload: Payload,
  {
    store,
    dryRun = false,
    delay = 0,
    limit = Infinity,
    sizes = NEW_COPIES,
    log = () => {},
  }: Options,
): Promise<RegenerateResult> {
  const config = payload.collections.media.config
  const widths = new Map<SizeName, number>()
  for (const name of sizes) {
    const size = config.upload.imageSizes?.find((each: ImageSize) => each.name === name)
    // Only a copy with a width alone, which keeps the picture's shape
    if (!size?.width || size.height)
      throw new Error(`Media makes no copy ${name} with a width alone`)
    widths.set(name, size.width)
  }
  const fileRoute = (filename: string) =>
    `${payload.config.routes.api}/${config.slug}/file/${encodeURIComponent(filename)}`

  const result: RegenerateResult = {
    made: [],
    upToDate: 0,
    tooNarrow: 0,
    notPictures: 0,
    failed: [],
    stoppedAtLimit: false,
  }
  const { docs } = (await payload.find({
    collection: 'media',
    depth: 0,
    pagination: false,
    overrideAccess: true,
    sort: 'id',
  })) as unknown as { docs: Item[] }
  // Which item names each file, so that no copy is written over another item's
  const namedBy = new Map<string, number>()
  for (const item of docs) for (const name of filesOf(item)) namedBy.set(keyOf(item, name), item.id)

  let photos = 0
  for (const item of docs) {
    if (!item.filename || !item.mimeType?.startsWith('image/')) {
      result.notPictures++
      continue
    }
    const wanted = sizes.filter((name) => (item.width ?? 0) >= widths.get(name)!)
    const missing = wanted.filter((name) => !item.sizes?.[name]?.filename)
    if (!wanted.length) result.tooNarrow++
    else if (!missing.length) result.upToDate++
    if (!missing.length) continue
    if (photos++ >= limit) {
      result.stoppedAtLimit = true
      break
    }
    if (photos > 1 && delay && !dryRun) await sleep(delay)

    const filename = item.filename
    try {
      const original = await store.read(keyOf(item, filename))
      if (!original) throw new Error(`its file isn't in ${store.where}`)
      const copies: (MadeCopy & { existing: boolean; data: Buffer })[] = []
      for (const size of missing) {
        const copy = await makeCopy(original, {
          filename,
          mimeType: item.mimeType,
          size,
          width: widths.get(size)!,
          focalX: item.focalX ?? undefined,
          focalY: item.focalY ?? undefined,
        })
        const key = keyOf(item, copy.filename)
        const owner = namedBy.get(key)
        if (owner !== undefined && owner !== item.id) {
          throw new Error(`its copy ${copy.filename} would write over item ${owner}'s file`)
        }
        // The photo's own copy of that name already, which is the same picture: recorded as it is
        const same = Object.values(item.sizes ?? {}).find(
          (other) => other?.filename === copy.filename,
        )
        if (same && (same.width !== copy.width || same.height !== copy.height)) {
          throw new Error(`its copy ${copy.filename} is named like another of a different size`)
        }
        copies.push(
          same
            ? { ...copy, filesize: same.filesize ?? copy.filesize, existing: true }
            : { ...copy, existing: false },
        )
      }
      const report = copies.map(({ data: _data, ...copy }) => copy)
      const sizesText = report
        .map(({ filename, filesize, existing }) => {
          const kb = `${Math.round(filesize / 1024)} KB`
          return `${filename} (${existing ? `${kb}, its file already` : kb})`
        })
        .join(', ')
      if (dryRun) {
        log(`Would give ${filename} (item ${item.id}): ${sizesText}`)
        result.made.push({ id: item.id, filename, copies: report })
        continue
      }

      // Written first, and nothing deleted: a run stopped here leaves only a file nothing names,
      // which the next run writes again
      for (const copy of copies) {
        if (copy.existing) continue
        const key = keyOf(item, copy.filename)
        await store.write(key, copy.data, copy.mimeType)
        if (!(await store.has(key)))
          throw new Error(`${copy.filename} isn't in storage after writing it`)
        namedBy.set(key, item.id)
      }
      // Not if an editor changed the item meanwhile: the copies would be of its old photo
      const now = (await payload.findByID({
        collection: 'media',
        id: item.id,
        depth: 0,
        overrideAccess: true,
      })) as unknown as Item
      if (unchanged(now, sizes) !== unchanged(item, sizes)) {
        throw new Error('it changed while this ran: run it again')
      }
      await payload.db.updateOne({
        collection: 'media',
        id: item.id,
        data: {
          sizes: Object.fromEntries(
            copies.map((copy) => [
              copy.size,
              {
                filename: copy.filename,
                width: copy.width,
                height: copy.height,
                filesize: copy.filesize,
                mimeType: copy.mimeType,
                // As Payload records a copy's address
                url: fileRoute(copy.filename),
              } satisfies Copy,
            ]),
          ),
          // Kept as it was (the database adapter would set it to now)
          updatedAt: null,
        },
      })
      const after = (await payload.findByID({
        collection: 'media',
        id: item.id,
        depth: 0,
        overrideAccess: true,
      })) as unknown as Item
      if (unchanged(after, sizes) !== unchanged(item, sizes)) {
        throw new Error('its photo, other copies or updatedAt changed: check it')
      }
      for (const copy of copies) {
        if (after.sizes?.[copy.size]?.filename !== copy.filename) {
          throw new Error(`${copy.filename} isn't recorded: check it`)
        }
      }
      if (!(await store.has(keyOf(item, filename)))) {
        throw new Error(`its file isn't in ${store.where} any more: check it`)
      }
      log(`Gave ${filename} (item ${item.id}): ${sizesText}`)
      result.made.push({ id: item.id, filename, copies: report })
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      log(`${filename} (item ${item.id}) failed: ${error}`)
      result.failed.push({ id: item.id, filename, error })
    }
  }
  return result
}
