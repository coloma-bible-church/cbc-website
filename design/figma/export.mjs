#!/usr/bin/env node
/**
 * Saves the Figma design for reference (see README.md): every top-level frame on the design's page
 * as a PNG in frames/, the style guide again at twice the size for its small print, the logo
 * ("CBC Logo Vector", navy and white) as SVGs in logo/, and manifest.json saying what each file is.
 *
 *   node design/figma/export.mjs [options]
 *
 * It reads a Figma personal access token from FIGMA_TOKEN, in the environment or in the .env file
 * at the repository's root, and sends it only to api.figma.com. It never prints it.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** The design: "Coloma Bible Church", by Josh Stanton */
export const FILE_KEY = '2IT4Lc1iTPImJCnFQwWJWo'
export const PAGE_NAME = 'Page 1'
export const LOGO_NAME = 'CBC Logo Vector'
/** Frames that also get a sharper copy, for the details in them */
export const DETAIL_FRAMES = [/style guide/i]
/** The navy in the logo, as Figma gives colours: 0 to 1 */
const NAVY = { r: 0x1a / 255, g: 0x30 / 255, b: 0x49 / 255 }

const API = 'https://api.figma.com/v1'
const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../..')
// Node types that are frames on the canvas, as opposed to loose shapes or text
const FRAME_TYPES = new Set(['FRAME', 'SECTION', 'COMPONENT', 'COMPONENT_SET', 'GROUP'])
// How many frames to ask Figma to render at once; it times out on too many big ones
const BATCH = 6

export const USAGE = `Saves the Figma design's frames as PNGs and its logo as SVGs, for reference.

Usage: node design/figma/export.mjs [options]

  --only frames|logo   Save only the frames, or only the logo
  --dry-run            List what would be saved, and save nothing
  --file <key or URL>  Another Figma file (default: ${FILE_KEY})
  --page <name>        The page whose frames to save (default: "${PAGE_NAME}")
  --scale <n>          The frames' scale, 0.01 to 4 (default: 1)
  --detail-scale <n>   The scale of the style guide's sharper copy; 0 for none (default: 2)
  --out <folder>       Where to save (default: design/figma)
  --help               Show this

Needs FIGMA_TOKEN, a Figma personal access token that can read the file (Figma: Settings ->
Security -> Personal access tokens, with "File content: read"), in the environment or in the
.env file at the repository's root. It is sent only to api.figma.com, and never printed.`

export class UsageError extends Error {}

/**
 * A file's key, from the key itself or a figma.com link to the file
 * @param {string} value
 */
export function parseFileKey(value) {
  const fromUrl = /figma\.com\/(?:design|file|proto)\/([A-Za-z0-9]+)/.exec(value)
  const key = fromUrl ? fromUrl[1] : value.trim()
  if (!/^[A-Za-z0-9]{10,}$/.test(key)) {
    throw new UsageError(`"${value}" isn't a Figma file key or a link to a Figma file`)
  }
  return key
}

function parseScale(flag, value, { allowZero = false } = {}) {
  const scale = Number(value)
  const ok = Number.isFinite(scale) && scale <= 4 && (scale >= 0.01 || (allowZero && scale === 0))
  if (!ok) {
    throw new UsageError(`${flag} must be a number from ${allowZero ? '0' : '0.01'} to 4`)
  }
  return scale
}

/**
 * The options from the command line; a UsageError for anything it doesn't understand
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const options = {
    file: FILE_KEY,
    page: PAGE_NAME,
    scale: 1,
    detailScale: 2,
    out: HERE,
    frames: true,
    logo: true,
    dryRun: false,
    help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const equals = arg.startsWith('--') ? arg.indexOf('=') : -1
    const flag = equals > 0 ? arg.slice(0, equals) : arg
    const inline = equals > 0 ? arg.slice(equals + 1) : undefined
    const value = () => {
      const next = inline ?? argv[++i]
      if (next === undefined || (inline === undefined && next.startsWith('--'))) {
        throw new UsageError(`${flag} needs a value`)
      }
      return next
    }
    switch (flag) {
      case '--help':
      case '-h':
        options.help = true
        break
      case '--dry-run':
        options.dryRun = true
        break
      case '--only': {
        const only = value()
        if (only !== 'frames' && only !== 'logo') {
          throw new UsageError('--only must be "frames" or "logo"')
        }
        options.frames = only === 'frames'
        options.logo = only === 'logo'
        break
      }
      case '--file':
        options.file = parseFileKey(value())
        break
      case '--page':
        options.page = value()
        break
      case '--scale':
        options.scale = parseScale(flag, value())
        break
      case '--detail-scale':
        options.detailScale = parseScale(flag, value(), { allowZero: true })
        break
      case '--out':
        options.out = path.resolve(value())
        break
      default:
        throw new UsageError(`Unknown option: ${arg}`)
    }
  }
  return options
}

/**
 * The .env files that may hold the token: this checkout's, and in a git worktree the main
 * checkout's too, since .env isn't committed.
 */
export async function envFiles(repo = REPO) {
  /** @type {string[]} */
  const files = [path.join(repo, '.env')]
  try {
    // In a worktree, .git is a file: "gitdir: <main checkout>/.git/worktrees/<name>"
    const gitFile = await readFile(path.join(repo, '.git'), 'utf8')
    const gitDir = /^gitdir:\s*(.+)$/m.exec(gitFile)?.[1]?.trim()
    const main = gitDir && /^(.*)[\\/]\.git[\\/]worktrees[\\/]/.exec(gitDir)?.[1]
    if (main) files.push(path.join(path.resolve(repo, main), '.env'))
  } catch {
    // .git is a folder (the main checkout) or missing: only this checkout's .env
  }
  return files
}

/**
 * FIGMA_TOKEN from the environment, or else from the first .env file that sets it
 * @param {{ env?: Record<string, string | undefined>, files?: string[] }} [options]
 * @returns {Promise<string | null>}
 */
export async function readToken({ env = process.env, files } = {}) {
  const fromEnv = env.FIGMA_TOKEN?.trim()
  if (fromEnv) return fromEnv
  for (const file of files ?? (await envFiles())) {
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch {
      continue
    }
    for (const line of text.split(/\r?\n/)) {
      const match = /^\s*(?:export\s+)?FIGMA_TOKEN\s*=\s*(.*)$/.exec(line)
      if (!match) continue
      let token = match[1].trim()
      // A quoted value runs to its closing quote (a comment may follow); an unquoted one to " #"
      const quoted = /^(["'])(.*?)\1/.exec(token)
      token = quoted ? quoted[2] : token.replace(/\s+#.*$/, '')
      if (token) return token
    }
  }
  return null
}

/** "api.figma.com/v1/images/…": where a request went, without its query (a signed link's key) */
const describe = (url) => {
  const { host, pathname } = new URL(url)
  return `${host}${pathname}`
}

/**
 * Gets from Figma's API with the token, and downloads its rendered images (from wherever Figma
 * keeps them) without it. Waits and tries again when Figma says it's busy.
 */
export function figmaClient({
  token,
  fetch = globalThis.fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  retries = 4,
}) {
  async function get(url, { binary = false } = {}) {
    const toFigma = url.startsWith(`${API}/`)
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, toFigma ? { headers: { 'X-Figma-Token': token } } : {})
      const busy = response.status === 429 || response.status >= 500
      if (busy && attempt < retries) {
        const after = Number(response.headers?.get?.('retry-after'))
        await sleep(
          Math.min(
            Number.isFinite(after) && after > 0 ? after * 1000 : 2000 * 2 ** attempt,
            60_000,
          ),
        )
        continue
      }
      if (!response.ok) {
        const hint =
          toFigma && (response.status === 403 || response.status === 401)
            ? ' (is FIGMA_TOKEN right, and can its account see the file?)'
            : toFigma && response.status === 404
              ? ' (is the file key right?)'
              : ''
        throw new Error(`${describe(url)} answered ${response.status}${hint}`)
      }
      return binary ? Buffer.from(await response.arrayBuffer()) : response.json()
    }
  }

  return {
    file: (key) => get(`${API}/files/${key}`),
    images: (key, ids, params) =>
      get(`${API}/images/${key}?${new URLSearchParams({ ids: ids.join(','), ...params })}`),
    download: (url) => get(url, { binary: true }),
  }
}

/**
 * @typedef {{ id: string, name: string, type: string, visible?: boolean, children?: FigmaNode[],
 *   fills?: object[], strokes?: object[],
 *   absoluteBoundingBox?: { width: number, height: number } }} FigmaNode
 */

/**
 * The page's top-level frames, in the order they are on the canvas
 * @param {FigmaNode} document
 * @param {string} [pageName]
 * @returns {FigmaNode[]}
 */
export function topLevelFrames(document, pageName = PAGE_NAME) {
  const pages = document?.children ?? []
  const page = pages.find((p) => p.name === pageName)
  if (!page) {
    const names = pages.map((p) => `"${p.name}"`).join(', ') || 'none'
    throw new Error(`The file has no page called "${pageName}". Its pages: ${names}`)
  }
  return (page.children ?? []).filter(
    (node) => FRAME_TYPES.has(node.type) && node.visible !== false,
  )
}

/**
 * "Web Style Guide" -> "web-style-guide", unique among the names already taken
 * @param {string} name
 * @param {Set<string>} [taken]
 */
export function fileSlug(name, taken = new Set()) {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'frame'
  let slug = base
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
  taken.add(slug)
  return slug
}

function walk(node, visit, ancestors = []) {
  if (visit(node, ancestors) === false) return
  for (const child of node.children ?? []) walk(child, visit, [...ancestors, node])
}

const near = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.08

/** Whether a logo is the navy or the white one, from its colours, or else its name */
export function logoColour(node) {
  const colours = []
  walk(node, (child) => {
    if (child.visible === false) return false
    for (const paint of [...(child.fills ?? []), ...(child.strokes ?? [])]) {
      if (paint.type === 'SOLID' && paint.visible !== false && paint.color)
        colours.push(paint.color)
    }
  })
  if (colours.some((c) => near(c, NAVY))) return 'navy'
  if (colours.length && colours.every((c) => c.r > 0.95 && c.g > 0.95 && c.b > 0.95)) return 'white'
  if (/white/i.test(node.name)) return 'white'
  if (/navy|blue|dark/i.test(node.name)) return 'navy'
  return null
}

/**
 * The logo layers: every layer whose name starts "CBC Logo Vector", one of each colour, the
 * component itself rather than a copy of it where there's one.
 */
export function findLogos(document, name = LOGO_NAME) {
  const wanted = name.toLowerCase()
  const found = []
  walk(document, (node, ancestors) => {
    if (!node.name?.trim().toLowerCase().startsWith(wanted)) return true
    found.push({ node, frame: ancestors[2]?.name ?? null })
    // A logo's own layers aren't more logos
    return false
  })
  const byColour = new Map()
  const unknown = []
  const rank = (node) => (node.type === 'COMPONENT' ? 0 : node.type === 'INSTANCE' ? 2 : 1)
  for (const match of found) {
    const colour = logoColour(match.node)
    if (!colour) {
      unknown.push(match)
      continue
    }
    const best = byColour.get(colour)
    if (!best || rank(match.node) < rank(best.node)) byColour.set(colour, match)
  }
  const logos = [...byColour]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([colour, { node, frame }]) => ({
      id: node.id,
      name: node.name,
      type: node.type,
      frame,
      colour,
      file: `cbc-logo-${colour}.svg`,
    }))
  // One of each that couldn't be told apart, by order, so nothing is silently dropped
  if (!logos.length) {
    unknown.slice(0, 2).forEach(({ node, frame }, i) =>
      logos.push({
        id: node.id,
        name: node.name,
        type: node.type,
        frame,
        colour: null,
        file: `cbc-logo-${i + 1}.svg`,
      }),
    )
  }
  return logos
}

/** Asks Figma to render nodes, a few at a time; a node it couldn't render gets null */
async function render(client, fileKey, ids, params, warn) {
  const urls = {}
  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH)
    let answer
    try {
      answer = await client.images(fileKey, batch, params)
    } catch (error) {
      if (batch.length === 1) throw error
      // A batch of big frames can time out where each on its own doesn't
      answer = { images: {} }
      for (const id of batch) {
        answer.images[id] = (await render(client, fileKey, [id], params, warn))[id]
      }
    }
    if (answer.err) warn(`Figma: ${answer.err}`)
    Object.assign(urls, answer.images)
  }
  return urls
}

async function save(file, bytes) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, bytes)
}

/** The manifest from the last export, so files of frames that are gone can be removed */
async function previousFiles(out) {
  try {
    const manifest = JSON.parse(await readFile(path.join(out, 'manifest.json'), 'utf8'))
    return [
      ...(manifest.frames ?? []).flatMap((frame) => (frame.files ?? []).map((f) => f.path)),
      ...(manifest.logos ?? []).map((logo) => logo.path),
    ].filter(Boolean)
  } catch {
    return []
  }
}

/**
 * Runs the export; returns the exit code
 * @param {string[]} argv
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   files?: string[],
 *   fetch?: typeof globalThis.fetch,
 *   sleep?: (ms: number) => Promise<void>,
 *   log?: (message: string) => void,
 *   warn?: (message: string) => void,
 *   now?: () => Date,
 * }} [options]
 * @returns {Promise<number>}
 */
export async function run(
  argv,
  {
    env = process.env,
    files,
    fetch = globalThis.fetch,
    sleep,
    log = console.log,
    warn = console.error,
    now = () => new Date(),
  } = {},
) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    warn(`${error.message}\n\n${USAGE}`)
    return 2
  }
  if (options.help) {
    log(USAGE)
    return 0
  }

  const token = await readToken({ env, files })
  if (!token) {
    warn(
      'No Figma token. Set FIGMA_TOKEN to a Figma personal access token, in the environment or in ' +
        "the .env file at the repository's root (see design/figma/README.md).",
    )
    return 1
  }

  const client = figmaClient({ token, fetch, sleep })
  const { out } = options
  log(`Reading the Figma file ${options.file}…`)
  const figmaFile = await client.file(options.file)
  const frames = options.frames ? topLevelFrames(figmaFile.document, options.page) : []
  const logos = options.logo ? findLogos(figmaFile.document) : []
  if (options.logo && !logos.length) warn(`No layer called "${LOGO_NAME}" in the file.`)

  // What to save: each frame at the scale asked for, the style guide sharper too
  const taken = new Set()
  const jobs = frames.flatMap((frame) => {
    const slug = fileSlug(frame.name, taken)
    const scales = [options.scale]
    if (options.detailScale > options.scale && DETAIL_FRAMES.some((re) => re.test(frame.name))) {
      scales.push(options.detailScale)
    }
    return scales.map((scale) => ({
      frame,
      scale,
      path: `frames/${slug}${scale === options.scale ? '' : `@${scale}x`}.png`,
    }))
  })

  if (options.dryRun) {
    for (const job of jobs)
      log(`would save ${job.path}  (${job.frame.name}, ${job.frame.id}, ${job.scale}x)`)
    for (const logo of logos) log(`would save logo/${logo.file}  (${logo.name}, ${logo.id})`)
    return 0
  }

  const saved = []
  for (const scale of [...new Set(jobs.map((job) => job.scale))]) {
    const todo = jobs.filter((job) => job.scale === scale)
    const urls = await render(
      client,
      options.file,
      todo.map((job) => job.frame.id),
      { format: 'png', scale: String(scale) },
      warn,
    )
    for (const job of todo) {
      const url = urls[job.frame.id]
      if (!url) {
        warn(`Figma couldn't render "${job.frame.name}" at ${scale}x (too big?); skipped.`)
        continue
      }
      await save(path.join(out, job.path), await client.download(url))
      saved.push(job)
      log(`saved ${job.path}`)
    }
  }

  const savedLogos = []
  if (logos.length) {
    const urls = await render(
      client,
      options.file,
      logos.map((logo) => logo.id),
      {
        format: 'svg',
        svg_outline_text: 'true',
        svg_include_id: 'false',
        svg_simplify_stroke: 'true',
      },
      warn,
    )
    for (const logo of logos) {
      const url = urls[logo.id]
      if (!url) {
        warn(`Figma couldn't render the logo "${logo.name}"; skipped.`)
        continue
      }
      const svgPath = `logo/${logo.file}`
      await save(path.join(out, svgPath), await client.download(url))
      savedLogos.push({ ...logo, path: svgPath })
      log(`saved ${svgPath}`)
    }
  }

  // Files the last export saved for frames or logos that have since gone from the design. One
  // that Figma couldn't render this time is kept, marked stale in the manifest.
  if (options.frames && options.logo) {
    const current = new Set([...jobs.map((job) => job.path), ...logos.map((l) => `logo/${l.file}`)])
    for (const file of await previousFiles(out)) {
      if (!current.has(file) && existsSync(path.join(out, file))) {
        await rm(path.join(out, file))
        log(`removed ${file} (no longer in the design)`)
      }
    }
  }
  const fileEntry = (job) =>
    saved.includes(job)
      ? { path: job.path, scale: job.scale }
      : existsSync(path.join(out, job.path))
        ? { path: job.path, scale: job.scale, stale: true }
        : null

  const manifest = {
    file: options.file,
    fileName: figmaFile.name ?? null,
    fileLastModified: figmaFile.lastModified ?? null,
    fileVersion: figmaFile.version ?? null,
    page: options.page,
    exportedAt: now().toISOString(),
    frames: frames.map((frame) => ({
      id: frame.id,
      name: frame.name,
      type: frame.type,
      width: frame.absoluteBoundingBox?.width ?? null,
      height: frame.absoluteBoundingBox?.height ?? null,
      files: jobs
        .filter((job) => job.frame === frame)
        .map(fileEntry)
        .filter(Boolean),
    })),
    logos: savedLogos.map(({ id, name, type, frame, colour, path: file }) => ({
      id,
      name,
      type,
      frame,
      colour,
      path: file,
    })),
  }
  await save(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  log(`saved manifest.json (${saved.length} frame images, ${savedLogos.length} logos)`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  run(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code
    },
    (error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exitCode = 1
    },
  )
}
