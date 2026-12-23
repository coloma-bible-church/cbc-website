// The steps that make a recording's cleaned-up copy (../steps), run in the editor's own browser. Only
// ever loaded with a dynamic import, once ./work has a recording to clean up: it brings
// music-metadata, and then downloads FFmpeg's browser build, about 12 MB.
import { FFFSType, FFmpeg } from '@ffmpeg/ffmpeg'
import { parseWebStream } from 'music-metadata'

import type { Trim } from '../inUse'
import { FfmpegError, type MadeCopy, makeCopy, type Tools } from '../steps'
import { FFMPEG_CORE } from './core'

// Where FFmpeg finds things, in the browser's memory
const FOLDER = '/original'
const ORIGINAL = `${FOLDER}/recording`
const COPY = '/cleaned.mp3'

/** The most of what FFmpeg says on stderr that's kept: what it measured comes last */
const STDERR_KEPT = 8 * 1024
/**
 * The longest recording a browser takes, in minutes times channels: the cleaned sound takes about
 * 1.9 MB of memory for each
 */
const MOST_MINUTES = 150

/**
 * What the recording says of itself, its length counted where it has to be. Read as a stream, as the
 * server reads it: parseBlob fetches every frame's few bytes by themselves, which takes a browser
 * minutes where an MP3 doesn't record its length.
 */
const describe = async (sound: Blob) => {
  const info = {
    size: sound.size,
    mimeType: sound.type || undefined,
    path: sound instanceof File ? sound.name : undefined,
  }
  const options = { duration: true, skipCovers: true }
  const { format } = await parseWebStream(sound.stream(), info, options)
  return { format, size: sound.size }
}

/**
 * Makes the cleaned-up copy of the recording `original` with this trim: all four steps, the listen
 * to the finished copy included. `signal` stops it. Fails if it can't, and at once if the recording
 * is too long for a browser.
 */
export async function makeCopyHere(
  original: File,
  trim: Trim,
  {
    signal,
    onMoved,
    ...told
  }: {
    signal: AbortSignal
    /** Called whenever it gets any further: the file could be read, FFmpeg loaded, or said something */
    onMoved: () => void
    onWaveform: (waveform: number[]) => void
    /** Given how much is done, from 0 to 100 */
    onProgress: (percent: number) => void
  },
): Promise<{ made: MadeCopy; copy: Blob }> {
  const about = await describe(original)
  signal.throwIfAborted()
  const { duration = 0, numberOfChannels = 1 } = about.format
  if ((duration / 60) * numberOfChannels > MOST_MINUTES) {
    throw new Error('The recording is too long for a browser')
  }
  onMoved()

  const ffmpeg = new FFmpeg()
  // Ends its worker, with all its memory, wherever it is
  const stop = () => ffmpeg.terminate()
  signal.addEventListener('abort', stop, { once: true })
  try {
    const core = `${location.origin}${FFMPEG_CORE}/ffmpeg-core`
    await ffmpeg.load({ coreURL: `${core}.js`, wasmURL: `${core}.wasm` })
    onMoved()
    // Read straight from the device as it's needed, never copied into memory
    await ffmpeg.createDir(FOLDER)
    const blobs = [{ name: 'recording', data: original }]
    await ffmpeg.mount(FFFSType.WORKERFS, { blobs }, FOLDER)

    const read = async (path: string) =>
      new Blob([(await ffmpeg.readFile(path)) as Uint8Array<ArrayBuffer>], { type: 'audio/mpeg' })
    const run: Tools['run'] = async (args, { onLine } = {}) => {
      let said = ''
      const hear = ({ type, message }: { type: string; message: string }) => {
        onMoved()
        if (type === 'stdout') onLine?.(message)
        else said = `${said}${message}\n`.slice(-STDERR_KEPT)
      }
      ffmpeg.on('log', hear)
      try {
        const code = await ffmpeg.exec(args)
        if (code !== 0) throw new FfmpegError(code, said)
        return said
      } finally {
        ffmpeg.off('log', hear)
      }
    }
    const tools: Tools = {
      describe: async (path) => (path === ORIGINAL ? about : describe(await read(path))),
      run,
    }
    const made = await makeCopy(tools, ORIGINAL, COPY, trim, { signal, ...told })
    return { made, copy: await read(COPY) }
  } catch (cause) {
    signal.throwIfAborted()
    throw cause
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}
