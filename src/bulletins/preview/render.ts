// Draws the first page of a PDF as a picture, on the server. The drawing is done by a process of
// its own (./drawFirstPage.mjs, with pdf.js and a native canvas), so however long a PDF takes or
// however much memory it needs, the site goes on answering, and a PDF too big to draw stops only
// that process: here it's stopped at a time limit and a memory limit, and the PDF's preview fails
// (the pages show the PDF icon, and the bulletin is tried again later). sharp saves the page as
// WebP.
import { spawn } from 'child_process'
import { readFile } from 'fs/promises'
import path from 'path'
import sharp from 'sharp'

/** How wide a preview is drawn, in pixels: twice the widest the site shows one */
export const PREVIEW_WIDTH = 800

/** What drawing a page may take, past which it's stopped and fails */
export type DrawLimits = {
  /** The biggest PDF drawn, in bytes: bulletins are a few MB */
  pdfBytes: number
  /** How long drawing may take */
  timeoutMs: number
  /** The drawing process's room for JavaScript, past which Node stops it */
  heapMb: number
  /** The drawing process's memory in all, with the canvas's (checked on Linux, the server's) */
  memoryMb: number
  /**
   * The biggest picture in a PDF that's drawn, in pixels: Google Docs takes pictures of up to 25
   * megapixels. A bigger one is left off the page rather than decoded.
   */
  imagePixels: number
}

// A bulletin from Google Docs, with its pictures, draws in a second or two with 100–300 MB; one
// with a 25-megapixel picture (the most Google Docs takes) needs about 600 MB. The server has
// 1.75 GB in all, the site itself using several hundred MB of it.
export const DRAW_LIMITS: DrawLimits = {
  pdfBytes: 50 * 1024 * 1024,
  timeoutMs: 30_000,
  heapMb: 384,
  memoryMb: 768,
  imagePixels: 25_000_000,
}

// How often the drawing process's memory is checked
const MEMORY_CHECK_MS = 100

/** A page drawn as a WebP picture */
export type RenderedPage = { data: Buffer; width: number; height: number }

const megabytes = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`

/**
 * The script that draws, from the site's folder: on the server, the standalone build's, which
 * next.config.ts puts it in. Like the rest of the site, it's run from there.
 */
const drawScript = () =>
  path.join(process.cwd(), 'src', 'bulletins', 'preview', 'drawFirstPage.mjs')

/**
 * What the drawing process loads, named here so that Next.js puts it in the build: it finds the
 * files a server needs by following the server's own imports, and can't see the drawing
 * process's. Never called. (pdf.js's data files and the script are in next.config.ts.)
 */
export const drawingPackages = () =>
  Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.mjs'),
    import('@napi-rs/canvas'),
  ])

// Only what Node needs to start on each platform: not the site's secrets, which drawing a PDF
// has no need of, nor NODE_OPTIONS, whose flags are the site's
const childEnv = () =>
  Object.fromEntries(
    ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'LANG']
      .map((name) => [name, process.env[name]] as const)
      .filter(([, value]) => value !== undefined),
  ) as NodeJS.ProcessEnv

/** The memory a Linux process holds (its resident set), in bytes; none elsewhere */
async function memoryOf(pid: number): Promise<number | undefined> {
  const status = await readFile(`/proc/${pid}/status`, 'utf8').catch(() => '')
  const kilobytes = /^VmRSS:\s*(\d+)\s*kB/m.exec(status)?.[1]
  return kilobytes ? Number(kilobytes) * 1024 : undefined
}

/**
 * Runs drawFirstPage.mjs on `pdf`, and returns what it drew: the page's size, then its pixels.
 * Rejects, saying why, if it fails or is stopped at a limit.
 */
function drawInOwnProcess(
  pdf: Uint8Array,
  width: number,
  limits: DrawLimits,
): Promise<{ width: number; height: number; pixels: Buffer }> {
  const maxHeight = width * 2
  // The most it may answer: the biggest page there is room for, with its size before it
  const maxOutput = 8 + width * maxHeight * 4
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        `--max-old-space-size=${limits.heapMb}`,
        drawScript(),
        String(width),
        String(maxHeight),
        String(limits.imagePixels),
      ],
      { cwd: process.cwd(), env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    )
    const output: Buffer[] = []
    let outputBytes = 0
    let said = ''
    let stoppedFor: string | undefined
    const stop = (reason: string) => {
      if (stoppedFor) return
      stoppedFor = reason
      child.kill('SIGKILL')
    }

    // Timers on this process's own event loop, which drawing never holds up
    const timer = setTimeout(
      () => stop(`Drawing the page took over ${limits.timeoutMs / 1000} seconds`),
      limits.timeoutMs,
    )
    const memoryCheck =
      process.platform === 'linux' && child.pid
        ? setInterval(async () => {
            const memory = await memoryOf(child.pid!)
            if (memory && memory > limits.memoryMb * 1024 * 1024) {
              stop(`Drawing the page needed over ${limits.memoryMb} MB of memory`)
            }
          }, MEMORY_CHECK_MS)
        : undefined

    child.stdout.on('data', (chunk: Buffer) => {
      outputBytes += chunk.length
      if (outputBytes > maxOutput) stop('Drawing the page answered with too much')
      else output.push(chunk)
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (text: string) => {
      said = (said + text).slice(-4000)
    })
    // It may stop before it has read the whole PDF
    child.stdin.on('error', () => undefined)
    child.on('error', (err) => {
      clearTimeout(timer)
      clearInterval(memoryCheck)
      reject(new Error(`Couldn’t start drawing the page: ${err.message}`))
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      clearInterval(memoryCheck)
      if (stoppedFor) return reject(new Error(stoppedFor))
      if (/heap out of memory/i.test(said)) {
        return reject(new Error(`Drawing the page needed over ${limits.heapMb} MB for JavaScript`))
      }
      const lastLine = said.trim().split('\n').at(-1)?.trim()
      if (code !== 0) {
        return reject(
          new Error(lastLine || `Drawing the page stopped (${signal ?? `exit code ${code}`})`),
        )
      }
      const answer = Buffer.concat(output, outputBytes)
      const drawn = answer.length >= 8 && {
        width: answer.readUInt32LE(0),
        height: answer.readUInt32LE(4),
      }
      if (!drawn || answer.length !== 8 + drawn.width * drawn.height * 4) {
        return reject(new Error('Drawing the page answered with something other than a page'))
      }
      resolve({ ...drawn, pixels: answer.subarray(8) })
    })
    child.stdin.end(pdf)
  })
}

// One drawing process at a time, whatever asks: previews and the deploy's check alike
let queue: Promise<unknown> = Promise.resolve()

/**
 * The first page of `pdf`, `width` pixels wide (and up to twice as tall: the top of a longer page),
 * on white, as WebP. Throws, saying why, if the PDF can't be read or has no pages, or drawing it
 * goes past one of `limits` (DRAW_LIMITS unless given).
 */
export function renderFirstPage(
  pdf: Uint8Array,
  { width = PREVIEW_WIDTH, limits }: { width?: number; limits?: Partial<DrawLimits> } = {},
): Promise<RenderedPage> {
  const all = { ...DRAW_LIMITS, ...limits }
  const draw = async () => {
    if (pdf.byteLength > all.pdfBytes) {
      throw new Error(
        `The PDF is ${megabytes(pdf.byteLength)}, over the ${megabytes(all.pdfBytes)} a preview ` +
          'is drawn from',
      )
    }
    const page = await drawInOwnProcess(pdf, width, all)
    const { data, info } = await sharp(page.pixels, {
      raw: { width: page.width, height: page.height, channels: 4 },
    })
      .flatten({ background: '#ffffff' })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true })
    return { data, width: info.width, height: info.height }
  }
  const run = queue.then(draw, draw)
  queue = run.catch(() => undefined)
  return run
}
