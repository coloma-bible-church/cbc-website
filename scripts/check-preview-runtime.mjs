// Checks that a standalone release folder (the deploy's "Assemble standalone package" step) can
// draw a bulletin's preview: pdf.js with its worker and data (standard fonts, character maps,
// WebAssembly decoders, color profile), and the canvas with its native binary for this computer,
// all there and working. Next.js puts them in the release (next.config.ts); this fails the build if
// one went missing, before anything is deployed. The deploy's preflight then has the build itself
// draw a page, in App Service's own Node image (scripts/preflight.sh, /api/health/previews).
//   node scripts/check-preview-runtime.mjs <release folder>
import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const release = path.resolve(process.argv[2] ?? '.')
const modules = path.join(release, 'node_modules')
const fail = (message) => {
  console.error(`::error::${message} Bulletin previews couldn't be drawn, so it isn't deployed.`)
  process.exit(1)
}

const pdfjs = path.join(modules, 'pdfjs-dist')
const needed = [
  'legacy/build/pdf.mjs',
  'legacy/build/pdf.worker.mjs',
  'standard_fonts/LiberationSans-Regular.ttf',
  'standard_fonts/FoxitSerif.pfb',
  'cmaps/UniJIS-UTF16-H.bcmap',
  'wasm/openjpeg.wasm',
  'wasm/qcms_bg.wasm',
  'iccs/CGATS001Compat-v2-micro.icc',
]
const missing = needed.filter((file) => !existsSync(path.join(pdfjs, file)))
if (missing.length) fail(`The release has no pdfjs-dist/${missing.join(', pdfjs-dist/')}.`)

const load = (file) => import(pathToFileURL(path.join(modules, file)).href)
let createCanvas, getDocument
try {
  ;({ createCanvas } = await load('@napi-rs/canvas/index.js'))
  globalThis.pdfjsWorker = await load('pdfjs-dist/legacy/build/pdf.worker.mjs')
  ;({ getDocument } = await load('pdfjs-dist/legacy/build/pdf.mjs'))
} catch (err) {
  fail(`Loading pdf.js or the canvas failed: ${err.message}.`)
}

// A one-page PDF with a word in Helvetica, one of the standard fonts pdf.js reads from its folder
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R ' +
    '/Resources << /Font << /F1 5 0 R >> >> >>',
  '<< /Length 39 >>\nstream\nBT /F1 48 Tf 10 30 Td (Check) Tj ET\nendstream',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
]
let text = '%PDF-1.7\n'
const offsets = objects.map((body, i) => {
  const offset = text.length
  text += `${i + 1} 0 obj\n${body}\nendobj\n`
  return offset
})
const xref = text.length
text +=
  `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
  offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('') +
  `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`

try {
  const task = getDocument({
    data: new TextEncoder().encode(text),
    standardFontDataUrl: `${path.join(pdfjs, 'standard_fonts')}/`,
    cMapUrl: `${path.join(pdfjs, 'cmaps')}/`,
    wasmUrl: `${path.join(pdfjs, 'wasm')}/`,
    iccUrl: `${path.join(pdfjs, 'iccs')}/`,
    verbosity: 0,
  })
  const page = await (await task.promise).getPage(1)
  const viewport = page.getViewport({ scale: 1 })
  const canvas = createCanvas(viewport.width, viewport.height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, canvasContext: context, viewport }).promise
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  let dark = 0
  for (let i = 0; i < data.length; i += 4) if (data[i] < 128) dark++
  await task.destroy()
  if (dark < 100) fail('A page was drawn without its text: are the standard fonts missing?')
} catch (err) {
  fail(`Drawing a page failed: ${err.message}.`)
}
console.log('The release can draw bulletin previews.')
