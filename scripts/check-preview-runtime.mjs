// Checks that a standalone release folder (the deploy's "Assemble standalone package" step) can
// draw a bulletin's preview: the script that draws (src/bulletins/preview/drawFirstPage.mjs), with
// pdf.js, its worker and data (standard fonts, character maps, WebAssembly decoders, color
// profile), and the canvas with its native binary for this computer, all there and working. Next.js
// puts them in the release (next.config.ts); this fails the build if one went missing, before
// anything is deployed. The deploy's preflight then has the build itself draw a page, in App
// Service's own Node image (scripts/preflight.sh, /api/health/previews).
//   node scripts/check-preview-runtime.mjs <release folder>
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

const release = path.resolve(process.argv[2] ?? '.')
const fail = (message) => {
  console.error(`::error::${message} Bulletin previews couldn't be drawn, so it isn't deployed.`)
  process.exit(1)
}

const script = 'src/bulletins/preview/drawFirstPage.mjs'
const needed = [
  script,
  ...[
    'legacy/build/pdf.mjs',
    'legacy/build/pdf.worker.mjs',
    'standard_fonts/LiberationSans-Regular.ttf',
    'standard_fonts/FoxitSerif.pfb',
    'cmaps/UniJIS-UTF16-H.bcmap',
    'wasm/openjpeg.wasm',
    'wasm/qcms_bg.wasm',
    'iccs/CGATS001Compat-v2-micro.icc',
  ].map((file) => `node_modules/pdfjs-dist/${file}`),
  'node_modules/@napi-rs/canvas/index.js',
]
const missing = needed.filter((file) => !existsSync(path.join(release, file)))
if (missing.length) fail(`The release has no ${missing.join(', ')}.`)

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

// As the site runs it (src/bulletins/preview/render.ts): from the release's folder, 200 pixels
// wide, answering with the page's size and then its pixels
const drawn = spawnSync(process.execPath, [script, '200', '400', '25000000'], {
  cwd: release,
  input: new TextEncoder().encode(text),
  timeout: 60_000,
  maxBuffer: 1024 * 1024,
})
if (drawn.error || drawn.status !== 0) {
  const said = drawn.stderr?.toString().trim().split('\n').at(-1)
  fail(`Drawing a page failed: ${drawn.error?.message ?? said ?? `exit code ${drawn.status}`}.`)
}
const answer = drawn.stdout
const [width, height] = [answer.readUInt32LE(0), answer.readUInt32LE(4)]
if (width !== 200 || height !== 100 || answer.length !== 8 + width * height * 4) {
  fail(`The page came out ${width} by ${height}, in ${answer.length} bytes.`)
}
let dark = 0
for (let i = 8; i < answer.length; i += 4) if (answer[i] < 128) dark++
if (dark < 100) fail('A page was drawn without its text: are the standard fonts missing?')
console.log('The release can draw bulletin previews.')
