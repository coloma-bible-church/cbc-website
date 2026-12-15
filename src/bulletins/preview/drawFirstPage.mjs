// Draws the first page of a PDF, in a process of its own: ./render.ts starts one for each preview,
// writes the PDF to its input and reads the page from its output. A PDF that takes too long or too
// much memory to draw then stops only this process (render.ts stops it after a time limit or above
// a memory limit, and Node stops it when its JavaScript runs out of room), never the site, which
// goes on answering while a page is drawn.
//
//   node drawFirstPage.mjs <width> <greatest height> <biggest picture, in pixels> < in.pdf > out
//
// pdf.js (Mozilla's PDF reader, as in Firefox) reads the page and draws it on a canvas from
// @napi-rs/canvas (Skia, with prebuilt binaries for each platform, so the server needs no system
// libraries). Both come from node_modules: on the server, the standalone build's (next.config.ts).
// The output is the page's size, as two 32-bit little-endian numbers (width, then height), then
// its pixels, 4 bytes each (red, green, blue, alpha), row by row from the top. On failure, the
// last line on standard error says why, and the exit code isn't 0.
import { Console } from 'node:console'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Should the server ever run short of memory, Linux stops this process first, not the site
try {
  writeFileSync('/proc/self/oom_score_adj', '1000')
} catch {
  // Not Linux: render.ts's own limits still apply
}

// Everything pdf.js or anything else might print goes to standard error: the output is the page
globalThis.console = new Console({ stdout: process.stderr, stderr: process.stderr })

const [width, maxHeight, maxImagePixels] = process.argv.slice(2).map(Number)

/** The whole of standard input, in one piece */
async function readInput() {
  const chunks = []
  let size = 0
  for await (const chunk of process.stdin) {
    chunks.push(chunk)
    size += chunk.length
  }
  // Exactly the PDF's size, which pdf.js then uses as it is, without a copy
  const data = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    data.set(chunk, at)
    at += chunk.length
  }
  return data
}

/**
 * pdf.js's own files: fonts a PDF may use without including them, character maps and the like.
 * In pdf.js's folder, found from legacy/build/pdf.mjs, 3 folders down (a release has no
 * package.json there to find it by).
 */
const pdfjsFolder = (name) =>
  `${path.join(fileURLToPath(import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')), '../../..', name)}/`

async function draw() {
  if (!(width > 0 && maxHeight > 0 && maxImagePixels > 0)) throw new Error('Wrong arguments')
  const data = await readInput()
  // pdf.js's "worker" (the part that reads the PDF) runs on this process's own thread
  globalThis.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
  const [{ getDocument, AnnotationMode }, { createCanvas }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('@napi-rs/canvas'),
  ])
  const task = getDocument({
    data,
    cMapUrl: pdfjsFolder('cmaps'),
    iccUrl: pdfjsFolder('iccs'),
    standardFontDataUrl: pdfjsFolder('standard_fonts'),
    wasmUrl: pdfjsFolder('wasm'),
    // A picture bigger than this is left out of the page rather than decoded
    maxImageSize: maxImagePixels,
    // Only errors, not pdf.js's notes on fonts and the like
    verbosity: 0,
  })
  const doc = await task.promise
  const page = await doc.getPage(1)
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
  // `width` wide, and as tall as the page's shape makes it, up to `maxHeight`: below that, a page
  // of an odd shape (a long, narrow one) is cut off, and the picture shows its top
  const canvas = createCanvas(
    Math.max(1, Math.round(viewport.width)),
    Math.max(1, Math.min(Math.round(viewport.height), maxHeight)),
  )
  const context = canvas.getContext('2d')
  // Paper is white; a PDF's page is see-through where nothing is drawn
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({
    canvas,
    canvasContext: context,
    viewport,
    // As printed: no form fields or comments' pop-ups
    annotationMode: AnnotationMode.ENABLE,
    intent: 'print',
  }).promise
  const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height)
  const size = Buffer.alloc(8)
  size.writeUInt32LE(canvas.width, 0)
  size.writeUInt32LE(canvas.height, 4)
  return [size, Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength)]
}

const write = (stream, data) =>
  new Promise((resolve, reject) => stream.write(data, (err) => (err ? reject(err) : resolve())))

try {
  for (const part of await draw()) await write(process.stdout, part)
  process.exit(0)
} catch (err) {
  await write(process.stderr, `\n${err instanceof Error ? err.message : String(err)}\n`).catch(
    () => undefined,
  )
  process.exit(1)
}
