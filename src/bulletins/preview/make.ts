// Makes a bulletin's preview: a picture of its PDF's first page, kept in Media and linked from the
// bulletin's `preview` field, which pages show in place of the PDF icon. Made after a PDF is saved
// (./hooks), and by the job that fills in any still missing (./backfill).
import type { Payload, RequestContext } from 'payload'

import { SKIP_ACTIVITY } from '@/activity/context'
import type { Bulletin } from '@/payload-types'

import { bulletinFileResponse } from '../file'
import { bulletinTitle, sundayDay } from '../sunday'
import { DRAW_LIMITS, renderFirstPage, type RenderedPage } from './render'

/** What one try at a bulletin's preview did */
export type PreviewResult = 'made' | 'not-needed' | 'failed' | 'gone'

/**
 * In a Local API call's `context`: the site saving a bulletin's preview, which isn't a change
 * anyone made (so it's left out of the activity log) and needs no new preview
 */
export const PREVIEW_SAVE = 'bulletinPreviewSave'

const siteSave = { [SKIP_ACTIVITY]: true, [PREVIEW_SAVE]: true }

/**
 * A new context for each save: Payload uses the object it's given as the save's own, and the
 * storage plugin leaves the save's file in it, which a later save given the same object would store
 * as its own file (src/plugins/uploads)
 */
type SaveContext = () => RequestContext

/** The Media folder previews are kept in, so they stay out of the way of the photos */
export const PREVIEW_FOLDER = 'Bulletin previews'

/**
 * Whether a bulletin's PDF needs a preview made: it has none, or the PDF changed since (an
 * editor chose a new file). Pages show the icon meanwhile.
 */
export const needsPreview = (doc: Pick<Bulletin, 'filename' | 'preview' | 'previewDue'>) =>
  Boolean(doc.filename) && (doc.previewDue !== false || !doc.preview)

/**
 * After a failed try, how long until the next: 10 minutes, then twice as long each time, up to a
 * day. A PDF that can't be drawn doesn't fill the log; one that failed for a moment soon works.
 */
export const retryDelay = (tries: number) =>
  Math.min(10 * 60_000 * 2 ** Math.max(tries - 1, 0), 24 * 60 * 60_000)

// One bulletin at a time, so two tries at the same one never overlap
let queue: Promise<unknown> = Promise.resolve()
function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task)
  queue = run.catch(() => undefined)
  return run
}

const idOf = (value: Bulletin['preview']) =>
  value && typeof value === 'object' ? value.id : (value ?? undefined)

const tooBig = (bytes: number) =>
  new Error(
    `The PDF is ${Math.round(bytes / 2 ** 20)} MB, over the ` +
      `${Math.round(DRAW_LIMITS.pdfBytes / 2 ** 20)} MB a preview is drawn from`,
  )

/** The PDF's bytes, read as the site serves them, stopping at the most a preview is drawn from */
async function readPdf(payload: Payload, filename: string): Promise<Uint8Array> {
  const response = await bulletinFileResponse({ config: payload.config, filename })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error(`Reading the PDF ${filename} failed (HTTP ${response.status})`)
  }
  const length = Number(response.headers.get('content-length'))
  if (length > DRAW_LIMITS.pdfBytes) {
    await response.body.cancel()
    throw tooBig(length)
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > DRAW_LIMITS.pdfBytes) {
      await reader.cancel()
      throw tooBig(size)
    }
    chunks.push(value)
  }
  const pdf = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    pdf.set(chunk, at)
    at += chunk.length
  }
  return pdf
}

/** The Media folder for previews, made the first time; none if folders can't be used */
async function previewFolder(payload: Payload, save: SaveContext): Promise<number | undefined> {
  try {
    const { docs } = await payload.find({
      collection: 'payload-folders',
      where: { name: { equals: PREVIEW_FOLDER }, folder: { exists: false } },
      depth: 0,
      limit: 1,
      pagination: false,
    })
    if (docs[0]) return docs[0].id
    const folder = await payload.create({
      collection: 'payload-folders',
      data: { name: PREVIEW_FOLDER, folderType: ['media'] },
      context: save(),
      depth: 0,
    })
    return folder.id
  } catch (err) {
    payload.logger.warn({ err, msg: `Couldn’t find or make the “${PREVIEW_FOLDER}” Media folder` })
    return undefined
  }
}

/**
 * Keeps the picture in Media: in place of the bulletin's last preview when there was one (so a
 * replaced PDF doesn't leave its old picture behind), else as a new item. Returns its id. It's
 * marked as a bulletin's preview, which keeps it out of the photo fields' choices
 * (src/fields/photo.ts).
 */
async function storePreview(
  payload: Payload,
  doc: Bulletin,
  title: string,
  page: RenderedPage,
  save: SaveContext,
): Promise<number> {
  const day = sundayDay(doc.sunday)
  const file = {
    data: page.data,
    mimetype: 'image/webp',
    name: `${day}-bulletin-preview.webp`,
    size: page.data.length,
  }
  const data = { alt: `The first page of the bulletin for ${title}`, bulletinPreview: true }
  const existing = idOf(doc.preview)
  if (existing) {
    const updated = await payload
      .update({ collection: 'media', id: existing, data, file, context: save(), depth: 0 })
      // Deleted from Media meanwhile: a new one, below
      .catch(() => undefined)
    if (updated) return updated.id
  }
  const folder = await previewFolder(payload, save)
  const created = await payload.create({
    collection: 'media',
    data: { ...data, ...(folder ? { folder } : {}) },
    file,
    context: save(),
    depth: 0,
  })
  return created.id
}

/**
 * Makes the preview of bulletin `id`'s PDF, if it needs one, one at a time. Never throws: a
 * failure is logged, and the backfill job tries again later (retryDelay). A PDF replaced while its
 * page was drawn keeps needing a preview. `context` is added to its saves': a script run outside
 * the site passes `{ disableRevalidate: true }`.
 */
export function makeBulletinPreview(
  payload: Payload,
  id: number,
  { context }: { context?: RequestContext } = {},
): Promise<PreviewResult> {
  const save: SaveContext = () => ({ ...context, ...siteSave })
  return oneAtATime(async () => {
    let doc: Bulletin
    let title: string
    let tries: number
    let retryAt: Date
    try {
      const found = await payload.findByID({
        collection: 'bulletins',
        id,
        depth: 0,
        disableErrors: true,
      })
      if (!found) return 'gone'
      doc = found
      if (!needsPreview(doc) || !doc.filename) return 'not-needed'
      title = doc.title || bulletinTitle(sundayDay(doc.sunday))

      // The try is noted before the page is drawn, as if it would fail: should the site stop
      // meanwhile (restarted, or out of memory), this bulletin waits its turn like any failure,
      // rather than being tried again, and again, as soon as the site is back
      tries = (doc.previewTries ?? 0) + 1
      retryAt = new Date(Date.now() + retryDelay(tries))
      await payload.update({
        collection: 'bulletins',
        id,
        data: { previewTries: tries, previewRetryAt: retryAt.toISOString() },
        // Nothing the pages show has changed
        context: { ...save(), disableRevalidate: true },
        depth: 0,
      })
    } catch (err) {
      payload.logger.error({
        err,
        msg: `Couldn’t make the preview of the bulletin with id ${id}: reading or updating it failed`,
      })
      return 'failed'
    }

    try {
      payload.logger.info({
        msg: `Making the preview of the bulletin for ${title} (try ${tries})`,
        bulletin: id,
      })
      if (doc.filesize && doc.filesize > DRAW_LIMITS.pdfBytes) throw tooBig(doc.filesize)
      const page = await renderFirstPage(await readPdf(payload, doc.filename))
      const preview = await storePreview(payload, doc, title, page, save)

      // Still the PDF that was drawn? An editor may have chosen another meanwhile.
      const now = await payload.findByID({
        collection: 'bulletins',
        id,
        depth: 0,
        disableErrors: true,
      })
      if (!now) {
        await payload
          .delete({ collection: 'media', id: preview, context: save() })
          .catch(() => undefined)
        return 'gone'
      }
      await payload.update({
        collection: 'bulletins',
        id,
        data: {
          preview,
          previewDue: now.filename !== doc.filename,
          previewTries: 0,
          previewRetryAt: null,
        },
        context: save(),
        depth: 0,
      })
      payload.logger.info({ msg: `Made the preview of the bulletin for ${title}`, bulletin: id })
      return 'made'
    } catch (err) {
      payload.logger.error({
        err,
        msg:
          `Couldn’t make the preview of the bulletin for ${title} (try ${tries}). The site ` +
          `shows the PDF icon instead, and tries again after ${retryAt.toISOString()}.`,
        bulletin: id,
      })
      return 'failed'
    }
  })
}
