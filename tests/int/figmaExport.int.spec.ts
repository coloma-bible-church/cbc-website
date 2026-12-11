// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  envFiles,
  fileSlug,
  findLogos,
  parseArgs,
  readToken,
  run,
  topLevelFrames,
  UsageError,
} from '../../design/figma/export.mjs'

const TOKEN = 'figd_test-token-that-must-never-be-printed'
const KEY = '2IT4Lc1iTPImJCnFQwWJWo'

const navy = { r: 26 / 255, g: 48 / 255, b: 73 / 255, a: 1 }
const white = { r: 1, g: 1, b: 1, a: 1 }
const solid = (color: typeof navy) => [{ type: 'SOLID', color }]
const logo = (id: string, type: string, color: typeof navy) => ({
  id,
  name: 'CBC Logo Vector',
  type,
  children: [{ id: `${id}-path`, name: 'Vector', type: 'VECTOR', fills: solid(color) }],
})
const frame = (id: string, name: string, children: object[] = []) => ({
  id,
  name,
  type: 'FRAME',
  absoluteBoundingBox: { x: 0, y: 0, width: 1440, height: 3000 },
  children,
})

/** A small stand-in for the design file, as Figma's API sends it */
const figmaFile = {
  name: 'Coloma Bible Church',
  lastModified: '2026-12-10T20:00:00Z',
  version: '123',
  document: {
    id: '0:0',
    name: 'Document',
    type: 'DOCUMENT',
    children: [
      {
        id: '0:1',
        name: 'Page 1',
        type: 'CANVAS',
        children: [
          frame('1:1', 'Homepage', [logo('1:9', 'INSTANCE', white)]),
          frame('1:2', 'Homepage', [logo('1:10', 'INSTANCE', navy)]),
          { id: '1:3', name: 'A note', type: 'TEXT' },
          frame('1:4', 'Web Style Guide', [
            logo('1:20', 'COMPONENT', navy),
            logo('1:21', 'COMPONENT', white),
          ]),
          { ...frame('1:5', 'Hidden'), visible: false },
        ],
      },
      { id: '0:2', name: 'Scratch', type: 'CANVAS', children: [frame('2:1', 'Sketch')] },
    ],
  },
}

// The document as the script's functions take it
const designDoc = figmaFile.document as unknown as Parameters<typeof topLevelFrames>[0]

type Call = { url: string; token: string | undefined }

/** Answers like Figma's API and its image storage; records each request and its token */
function standIn({ busyOnce = false } = {}) {
  const calls: Call[] = []
  let busy = busyOnce
  const fetch = async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push({ url, token: init?.headers?.['X-Figma-Token'] })
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: status === 429 ? { 'retry-after': '3' } : {},
      })
    const { pathname, searchParams } = new URL(url)
    if (pathname === `/v1/files/${KEY}`) return json(figmaFile)
    if (pathname === `/v1/images/${KEY}`) {
      if (busy) {
        busy = false
        return json({ err: 'Rate limited' }, 429)
      }
      const format = searchParams.get('format')
      const scale = searchParams.get('scale') ?? ''
      const images = Object.fromEntries(
        searchParams
          .get('ids')!
          .split(',')
          .map((id) => [id, `https://images.example.test/${id}-${scale}.${format}?signature=abc`]),
      )
      return json({ err: null, images })
    }
    if (url.startsWith('https://images.example.test/')) {
      return new Response(`bytes of ${pathname.slice(1)}`)
    }
    return json({ status: 404 }, 404)
  }
  return { calls, fetch: fetch as unknown as typeof globalThis.fetch }
}

let out: string
let printed: string[]
const log = (...args: unknown[]) => printed.push(args.join(' '))

beforeEach(() => {
  out = mkdtempSync(path.join(os.tmpdir(), 'figma-export-'))
  printed = []
})

afterEach(() => {
  rmSync(out, { recursive: true, force: true })
})

describe('the Figma export: its options', () => {
  it('defaults to the design file, Page 1, frames at 1x and the logo', () => {
    expect(parseArgs([])).toMatchObject({
      file: KEY,
      page: 'Page 1',
      scale: 1,
      detailScale: 2,
      frames: true,
      logo: true,
      dryRun: false,
      help: false,
    })
  })

  it('takes each option, with or without =', () => {
    expect(
      parseArgs([
        '--only',
        'logo',
        '--dry-run',
        '--file=https://www.figma.com/design/AbCdEfGhIjKlMn/Some-Name?node-id=0-1',
        '--page',
        'Mobile',
        '--scale=0.5',
        '--detail-scale',
        '0',
        '--out',
        'somewhere',
      ]),
    ).toMatchObject({
      frames: false,
      logo: true,
      dryRun: true,
      file: 'AbCdEfGhIjKlMn',
      page: 'Mobile',
      scale: 0.5,
      detailScale: 0,
      out: path.resolve('somewhere'),
    })
    expect(parseArgs(['--only', 'frames'])).toMatchObject({ frames: true, logo: false })
    expect(parseArgs(['-h']).help).toBe(true)
  })

  it('turns down what it does not understand', () => {
    for (const argv of [
      ['--frames'],
      ['--only', 'pictures'],
      ['--scale', '5'],
      ['--scale', '0'],
      ['--scale', 'big'],
      ['--detail-scale', '-1'],
      ['--file', 'not a key'],
      ['--page'],
      ['--page', '--dry-run'],
    ]) {
      expect(() => parseArgs(argv), argv.join(' ')).toThrow(UsageError)
    }
  })

  it('prints its usage, and exits 2 on a bad option, without needing a token', async () => {
    const warnings: string[] = []
    expect(await run(['--help'], { env: {}, files: [], log })).toBe(0)
    expect(printed.join('\n')).toContain('FIGMA_TOKEN')
    expect(await run(['--nope'], { env: {}, files: [], log, warn: (m) => warnings.push(m) })).toBe(
      2,
    )
    expect(warnings[0]).toMatch(/^Unknown option: --nope/)
  })
})

describe('the Figma export: its token', () => {
  it('comes from FIGMA_TOKEN in the environment first', async () => {
    const file = path.join(out, '.env')
    writeFileSync(file, 'FIGMA_TOKEN=from-the-file\n')
    expect(await readToken({ env: { FIGMA_TOKEN: ' from-env ' }, files: [file] })).toBe('from-env')
  })

  it('or else from a .env file, however it is written there', async () => {
    const file = path.join(out, '.env')
    for (const [line, token] of [
      ['FIGMA_TOKEN=figd_abc', 'figd_abc'],
      ['export FIGMA_TOKEN="figd_abc"', 'figd_abc'],
      ["FIGMA_TOKEN='figd abc'", 'figd abc'],
      ['FIGMA_TOKEN=figd_abc # mine', 'figd_abc'],
      ['FIGMA_TOKEN="figd_abc" # mine', 'figd_abc'],
      ["export FIGMA_TOKEN='figd_abc'   # mine, 'quoted'", 'figd_abc'],
    ]) {
      writeFileSync(file, `DATABASE_URL=file:./x.db\r\n${line}\r\nOTHER=1\r\n`)
      expect(await readToken({ env: {}, files: [path.join(out, 'missing'), file] }), line).toBe(
        token,
      )
    }
    writeFileSync(file, 'FIGMA_TOKEN=\n')
    expect(await readToken({ env: {}, files: [file] })).toBeNull()
  })

  it("is looked for in a worktree's main checkout too", async () => {
    const main = path.join(out, 'main')
    const worktree = path.join(main, '.claude', 'worktrees', 'design')
    mkdirSync(worktree, { recursive: true })
    writeFileSync(
      path.join(worktree, '.git'),
      `gitdir: ${path.join(main, '.git', 'worktrees', 'design')}\n`,
    )
    expect(await envFiles(worktree)).toEqual([path.join(worktree, '.env'), path.join(main, '.env')])
    // The main checkout itself: just its own
    expect(await envFiles(main)).toEqual([path.join(main, '.env')])
  })

  it('without one, says how to set it, and fetches nothing', async () => {
    const { calls, fetch } = standIn()
    const warnings: string[] = []
    expect(await run([], { env: {}, files: [], fetch, log, warn: (m) => warnings.push(m) })).toBe(1)
    expect(warnings.join('\n')).toMatch(/FIGMA_TOKEN/)
    expect(calls).toEqual([])
  })
})

describe('the Figma export: finding what to save', () => {
  it("takes Page 1's visible top-level frames, in order", () => {
    expect(topLevelFrames(designDoc).map((f) => f.id)).toEqual(['1:1', '1:2', '1:4'])
    expect(() => topLevelFrames(designDoc, 'Page 9')).toThrow(
      'The file has no page called "Page 9". Its pages: "Page 1", "Scratch"',
    )
  })

  it('names files after frames, uniquely', () => {
    const taken = new Set<string>()
    expect(fileSlug('Homepage', taken)).toBe('homepage')
    expect(fileSlug('Homepage', taken)).toBe('homepage-2')
    expect(fileSlug('Web Style Guide', taken)).toBe('web-style-guide')
    expect(fileSlug('Désktop / Scroll  State', taken)).toBe('desktop-scroll-state')
  })

  it('finds one logo of each colour, preferring the component to its copies', () => {
    expect(findLogos(designDoc)).toEqual([
      expect.objectContaining({ id: '1:20', colour: 'navy', file: 'cbc-logo-navy.svg' }),
      expect.objectContaining({ id: '1:21', colour: 'white', file: 'cbc-logo-white.svg' }),
    ])
  })
})

describe('the Figma export: saving', () => {
  it('saves the frames, the style guide at 2x, the logos and a manifest', async () => {
    const { calls, fetch } = standIn({ busyOnce: true })
    const waits: number[] = []
    const sleep = async (ms: number) => {
      waits.push(ms)
    }
    const code = await run(['--out', out], {
      env: { FIGMA_TOKEN: TOKEN },
      files: [],
      fetch,
      sleep,
      log,
      warn: log,
      now: () => new Date('2026-12-11T12:00:00Z'),
    })
    expect(code).toBe(0)

    const read = (file: string) => readFileSync(path.join(out, file), 'utf8')
    expect(read('frames/homepage.png')).toBe('bytes of 1:1-1.png')
    expect(read('frames/homepage-2.png')).toBe('bytes of 1:2-1.png')
    expect(read('frames/web-style-guide.png')).toBe('bytes of 1:4-1.png')
    expect(read('frames/web-style-guide@2x.png')).toBe('bytes of 1:4-2.png')
    expect(read('logo/cbc-logo-navy.svg')).toBe('bytes of 1:20-.svg')
    expect(read('logo/cbc-logo-white.svg')).toBe('bytes of 1:21-.svg')

    const manifest = JSON.parse(read('manifest.json'))
    expect(manifest).toMatchObject({
      file: KEY,
      fileName: 'Coloma Bible Church',
      fileLastModified: '2026-12-10T20:00:00Z',
      page: 'Page 1',
      exportedAt: '2026-12-11T12:00:00.000Z',
    })
    expect(manifest.frames).toEqual([
      expect.objectContaining({
        id: '1:1',
        name: 'Homepage',
        width: 1440,
        height: 3000,
        files: [{ path: 'frames/homepage.png', scale: 1 }],
      }),
      expect.objectContaining({ id: '1:2', files: [{ path: 'frames/homepage-2.png', scale: 1 }] }),
      expect.objectContaining({
        id: '1:4',
        files: [
          { path: 'frames/web-style-guide.png', scale: 1 },
          { path: 'frames/web-style-guide@2x.png', scale: 2 },
        ],
      }),
    ])
    expect(manifest.logos.map((l: { path: string; id: string }) => [l.id, l.path])).toEqual([
      ['1:20', 'logo/cbc-logo-navy.svg'],
      ['1:21', 'logo/cbc-logo-white.svg'],
    ])

    // Figma said it was busy once: it waited as asked, then tried again
    expect(waits).toEqual([3000])
    // The token went to Figma's API only, never to where the images are kept
    for (const call of calls) {
      expect(call.token, call.url).toBe(
        call.url.startsWith('https://api.figma.com/') ? TOKEN : undefined,
      )
    }
    expect(calls.some((call) => call.url.startsWith('https://images.example.test/'))).toBe(true)
    // …and was never printed
    expect(printed.join('\n')).not.toContain(TOKEN)
  })

  it('removes the pictures of frames that have gone from the design', async () => {
    const { fetch } = standIn()
    const options = { env: { FIGMA_TOKEN: TOKEN }, files: [], fetch, log, warn: log }
    writeFileSync(
      path.join(out, 'manifest.json'),
      JSON.stringify({ frames: [{ files: [{ path: 'frames/old-frame.png' }] }], logos: [] }),
    )
    mkdirSync(path.join(out, 'frames'))
    writeFileSync(path.join(out, 'frames/old-frame.png'), 'old')
    writeFileSync(path.join(out, 'frames/not-ours.png'), 'kept')

    expect(await run(['--out', out], options)).toBe(0)
    expect(existsSync(path.join(out, 'frames/old-frame.png'))).toBe(false)
    // Only files an export made are removed
    expect(existsSync(path.join(out, 'frames/not-ours.png'))).toBe(true)
  })

  it('saves nothing on a dry run, listing what it would save', async () => {
    const { calls, fetch } = standIn()
    const code = await run(['--dry-run', '--out', out], {
      env: { FIGMA_TOKEN: TOKEN },
      files: [],
      fetch,
      log,
    })
    expect(code).toBe(0)
    expect(printed.filter((line) => line.startsWith('would save'))).toHaveLength(6)
    expect(existsSync(path.join(out, 'manifest.json'))).toBe(false)
    // Only the file was read: nothing rendered or downloaded
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([`/v1/files/${KEY}`])
  })

  it('says what went wrong when Figma turns the token down, without printing it', async () => {
    const fetch = (async () =>
      new Response('{"status":403,"err":"Invalid token"}', {
        status: 403,
      })) as unknown as typeof globalThis.fetch
    await expect(
      run(['--out', out], { env: { FIGMA_TOKEN: TOKEN }, files: [], fetch, log }),
    ).rejects.toThrow(
      `api.figma.com/v1/files/${KEY} answered 403 (is FIGMA_TOKEN right, and can its account see the file?)`,
    )
  })
})
