// Puts FFmpeg's browser build (the npm package @ffmpeg/core) in public/ffmpeg/<its version>/, where
// the site serves it to an editor's browser, with its license and where its source is beside it.
// The wasm is stored gzipped under its own name, and next.config.ts sends it as such, so the server
// doesn't compress 35 MB for every download. `pnpm dev`, `build` and `build:ci` run this first. It
// does nothing when the files are all there.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const root = fileURLToPath(new URL('..', import.meta.url))

/** Returns the folder the files are in */
export function copyBrowserFfmpeg(publicFolder = path.join(root, 'public')) {
  const core = path.join(root, 'node_modules/@ffmpeg/core')
  const texts = path.join(root, 'scripts/browser-ffmpeg')
  const { version } = JSON.parse(readFileSync(path.join(core, 'package.json'), 'utf8'))
  const folder = path.join(publicFolder, 'ffmpeg', version)
  const files = [
    { from: path.join(core, 'dist/esm/ffmpeg-core.js') },
    { from: path.join(core, 'dist/esm/ffmpeg-core.wasm'), gzip: true },
    { from: path.join(texts, 'README.txt') },
    { from: path.join(texts, 'COPYING.txt') },
  ].map((file) => ({ ...file, to: path.join(folder, path.basename(file.from)) }))
  if (files.every(({ to }) => existsSync(to))) return folder

  mkdirSync(folder, { recursive: true })
  for (const { from, to, gzip } of files) {
    const bytes = readFileSync(from) // throws, naming the file, when it's missing
    // Under another name until it's whole, so a run that's stopped leaves no half a file
    writeFileSync(`${to}.tmp`, gzip ? gzipSync(bytes, { level: 9 }) : bytes)
    renameSync(`${to}.tmp`, to)
  }
  return folder
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  copyBrowserFfmpeg()
}
