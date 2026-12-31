// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'

import nextConfig from '../../next.config'
import packageJson from '../../package.json'
import { copyBrowserFfmpeg } from '../../scripts/copy-browser-ffmpeg.mjs'
import { FFMPEG_CORE } from '../../src/sermons/sound/browser/core'

const version = packageJson.devDependencies['@ffmpeg/core']
const fromPackage = (name: string) => readFileSync(`node_modules/@ffmpeg/core/dist/esm/${name}`)

describe("FFmpeg's browser build", () => {
  const publicFolder = mkdtempSync(path.join(tmpdir(), 'browser-ffmpeg-'))
  afterAll(() => rmSync(publicFolder, { recursive: true, force: true }))

  it('is looked for at the version the site ships', () => {
    expect(FFMPEG_CORE).toBe(`/ffmpeg/${version}`)
    expect(packageJson.dependencies['@ffmpeg/ffmpeg']).toBe(version)
  })

  it('is run for dev and for both builds', () => {
    for (const script of ['dev', 'build', 'build:ci'] as const) {
      expect(packageJson.scripts[script]).toMatch(/^node scripts\/copy-browser-ffmpeg\.mjs && /)
    }
  })

  it('is kept by browsers for good, and only the wasm is labeled as gzipped', async () => {
    const rules = await nextConfig.headers!()
    const headersFor = (source: string) =>
      rules.filter((rule) => rule.source === source).flatMap((rule) => rule.headers)

    expect(headersFor('/ffmpeg/:path*')).toEqual([
      { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
    ])
    expect(headersFor('/ffmpeg/:version/ffmpeg-core.wasm')).toEqual([
      { key: 'Content-Encoding', value: 'gzip' },
    ])
    expect(
      rules.filter((rule) => rule.headers.some((h) => h.key === 'Content-Encoding')),
    ).toHaveLength(1)
  })

  it('is copied with its license and where its source is, the wasm gzipped', () => {
    const folder = copyBrowserFfmpeg(publicFolder)

    expect(folder).toBe(path.join(publicFolder, FFMPEG_CORE))
    expect(readdirSync(folder).sort()).toEqual([
      'COPYING.txt',
      'README.txt',
      'ffmpeg-core.js',
      'ffmpeg-core.wasm',
    ])
    const read = (name: string) => readFileSync(path.join(folder, name))
    expect(read('ffmpeg-core.js').equals(fromPackage('ffmpeg-core.js'))).toBe(true)
    expect(gunzipSync(read('ffmpeg-core.wasm')).equals(fromPackage('ffmpeg-core.wasm'))).toBe(true)
    expect(read('COPYING.txt').toString()).toMatch(/GNU GENERAL PUBLIC LICENSE\s+Version 3,/)
    expect(read('README.txt').toString()).toContain(`@ffmpeg/core ${version}`)
    expect(read('README.txt').toString()).toContain(
      `https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v${version}`,
    )

    // A second run leaves them as they are
    const written = () => statSync(path.join(folder, 'ffmpeg-core.wasm')).mtimeMs
    const first = written()
    copyBrowserFfmpeg(publicFolder)
    expect(written()).toBe(first)
  }, 60_000)
})
