// Draws the first page of a PDF as a picture, on the server: pdf.js (Mozilla's PDF reader, as in
// Firefox) reads the page and draws it on a canvas from @napi-rs/canvas (Skia, with prebuilt
// binaries for each platform, so the server needs no system libraries), and sharp saves it as
// WebP. Both packages are loaded only when a preview is drawn, not with every page of the site.
import path from 'path'
import sharp from 'sharp'

/** How wide a preview is drawn, in pixels: twice the widest the site shows one */
export const PREVIEW_WIDTH = 800

// A page that takes longer than this is given up on, and tried again later
const RENDER_TIMEOUT_MS = 60_000

/** A page drawn as a WebP picture */
export type RenderedPage = { data: Buffer; width: number; height: number }

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs')
let pdfjs: Promise<PdfJs> | undefined

/**
 * pdf.js, with its "worker" (the part that reads the PDF) running on the server's own thread:
 * imported here, so the build's file tracing finds it, rather than started as a separate worker
 */
function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= (async () => {
    const worker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker
    return import('pdfjs-dist/legacy/build/pdf.mjs')
  })().catch((err) => {
    pdfjs = undefined
    throw err
  })
  return pdfjs
}

/**
 * pdf.js won't read a PDF while Object.prototype or Array.prototype has a property that for...in
 * would list. drizzle-kit, which Payload loads to set up a database on this computer (local
 * development and the tests, not production), adds an Array.prototype.random that does: it's made
 * unlistable here, and works as before.
 */
function hideListedPrototypeProperties() {
  for (const prototype of [Object.prototype, Array.prototype]) {
    for (const key of Object.keys(prototype)) {
      Object.defineProperty(prototype, key, { enumerable: false })
    }
  }
}

/**
 * pdf.js's own files, read as it needs them: the standard fonts a PDF may use without including
 * them, the character maps for Chinese, Japanese and Korean text, its WebAssembly decoders (JPEG
 * 2000 and JBIG2 images, color profiles) and its color profile. From node_modules, which on the
 * server is the standalone build's own (next.config.ts includes these folders in it).
 */
const pdfjsFolder = (name: string) =>
  `${path.join(process.cwd(), 'node_modules', 'pdfjs-dist', name)}/`

/**
 * The first page of `pdf`, `width` pixels wide, on white. Throws if the PDF can't be read or has
 * no pages, or drawing takes over a minute. Draws one page at a time per call and frees it after.
 */
export async function renderFirstPage(
  pdf: Uint8Array,
  { width = PREVIEW_WIDTH }: { width?: number } = {},
): Promise<RenderedPage> {
  const [{ getDocument, AnnotationMode }, { createCanvas }] = await Promise.all([
    loadPdfJs(),
    import('@napi-rs/canvas'),
  ])
  hideListedPrototypeProperties()
  const task = getDocument({
    // A copy: pdf.js takes the bytes it's given over
    data: new Uint8Array(pdf),
    cMapUrl: pdfjsFolder('cmaps'),
    iccUrl: pdfjsFolder('iccs'),
    standardFontDataUrl: pdfjsFolder('standard_fonts'),
    wasmUrl: pdfjsFolder('wasm'),
    // Only errors in the log, not pdf.js's notes on fonts and the like
    verbosity: 0,
  })

  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Drawing the page took over ${RENDER_TIMEOUT_MS / 1000} seconds`)),
      RENDER_TIMEOUT_MS,
    )
  })
  try {
    return await Promise.race([
      (async () => {
        const doc = await task.promise
        const page = await doc.getPage(1)
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
        const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height))
        const context = canvas.getContext('2d')
        // Paper is white; a PDF's page is see-through where nothing is drawn
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: context as unknown as CanvasRenderingContext2D,
          viewport,
          // As printed: no form fields or comments' pop-ups
          annotationMode: AnnotationMode.ENABLE,
          intent: 'print',
        }).promise
        page.cleanup()
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
        const webp = await sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), {
          raw: { width: canvas.width, height: canvas.height, channels: 4 },
        })
          .flatten({ background: '#ffffff' })
          .webp({ quality: 80 })
          .toBuffer()
        return { data: webp, width: canvas.width, height: canvas.height }
      })(),
      timeout,
    ])
  } finally {
    clearTimeout(timer)
    // Frees the document, its fonts and images, and stops drawing that timed out
    await task.destroy()
  }
}
