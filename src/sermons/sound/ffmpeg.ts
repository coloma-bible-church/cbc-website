// Runs FFmpeg, in a process of its own that gives way to the site: at the lowest priority, and with
// none of the site's secrets.
import { type ChildProcess, spawn } from 'child_process'
import { randomUUID } from 'crypto'
import { chmod, copyFile, rename, stat } from 'fs/promises'
import os from 'os'
import path from 'path'
import { createInterface } from 'readline'

/** The most of what FFmpeg says on stderr that's kept: what it measured comes last */
const STDERR_KEPT = 8 * 1024

/** FFmpeg stopped by itself, having said why on stderr */
export class FfmpegError extends Error {
  constructor(
    /** Its exit code; none if something else ended it (out of memory, say) */
    readonly code: number | null,
    stderr: string,
  ) {
    super(`FFmpeg stopped (${code ?? 'ended by the system'}): ${stderr.trim().slice(-1000)}`)
    this.name = 'FfmpegError'
  }
}

/**
 * Where FFmpeg is: FFMPEG_PATH if it's set, else the one shipped in the release's bin folder
 * (scripts/copy-ffmpeg.sh), else the computer's own. The shipped one is run from a copy in the
 * temporary folder: App Service's site folder is a network share that a deploy rewrites while the
 * old build still runs, so running it from there could crash, or lose its permission to run.
 */
export async function ffmpegPath(): Promise<string> {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH
  const shipped = path.join(process.cwd(), 'bin', 'ffmpeg')
  const found = await stat(shipped).catch(() => undefined)
  if (!found?.isFile()) return 'ffmpeg'
  // Another release's is another size or date, so it never runs in this one's place
  const copy = path.join(os.tmpdir(), `cbc-ffmpeg-${found.size}-${Math.floor(found.mtimeMs)}`)
  if (!(await stat(copy).catch(() => undefined))) {
    // Under its name only once it's whole
    const partial = `${copy}-${randomUUID()}`
    await copyFile(shipped, partial)
    await chmod(partial, 0o755)
    await rename(partial, copy)
  }
  return copy
}

// Only what a program needs to start on each platform, as for the previews' drawing process
// (src/bulletins/preview/render.ts)
const childEnv = () =>
  Object.fromEntries(
    ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'LANG']
      .map((name) => [name, process.env[name]] as const)
      .filter(([, value]) => value !== undefined),
  ) as NodeJS.ProcessEnv

/**
 * Ends FFmpeg at once. On Windows, whatever it started too: Chocolatey's ffmpeg.exe is a small
 * program that starts the real one, which would otherwise carry on alone.
 */
function kill(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    }).on('error', () => child.kill('SIGKILL'))
  } else child.kill('SIGKILL')
}

/**
 * Runs FFmpeg with `args`, giving `onLine` each line of its stdout, and returns the end of its
 * stderr. Rejects with an FfmpegError when it fails, and with the signal's reason when `signal`
 * aborts, which kills it.
 */
export async function runFfmpeg(
  args: string[],
  { signal, onLine }: { signal?: AbortSignal; onLine?: (line: string) => void } = {},
): Promise<string> {
  const ffmpeg = await ffmpegPath()
  signal?.throwIfAborted()
  // nice becomes FFmpeg, in the same process, so killing it kills FFmpeg
  const linux = process.platform === 'linux'
  const child = spawn(
    // Next.js takes a program it can't see here for one of the project's files, and would put them
    // all in the release
    /* turbopackIgnore: true */ linux ? 'nice' : ffmpeg,
    linux ? ['-n', '19', ffmpeg, ...args] : args,
    { env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  )
  if (!linux && child.pid) {
    try {
      os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL)
    } catch {
      // It's done already
    }
  }
  const stop = () => kill(child)
  signal?.addEventListener('abort', stop, { once: true })
  try {
    return await new Promise((resolve, reject) => {
      let said = ''
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (text: string) => {
        said = (said + text).slice(-STDERR_KEPT)
      })
      createInterface({ input: child.stdout }).on('line', (line) => onLine?.(line))
      child.on('error', reject)
      child.on('close', (code) => {
        if (signal?.aborted) reject(signal.reason)
        else if (code === 0) resolve(said)
        else reject(new FfmpegError(code, said))
      })
    })
  } finally {
    signal?.removeEventListener('abort', stop)
  }
}
