// Makes a recording's cleaned-up copy on this computer: the steps (./steps), run with its own FFmpeg
// (./ffmpeg). ./cleanUp does the rest.
import { stat } from 'fs/promises'
import { parseFile } from 'music-metadata'

import { runFfmpeg } from './ffmpeg'
import { listen, makeCopy, type Tools } from './steps'

export { type Heard, type MadeCopy, PlainError } from './steps'

const TOOLS: Tools = {
  describe: async (path) => ({
    format: (await parseFile(path, { duration: true, skipCovers: true })).format,
    size: (await stat(path)).size,
  }),
  run: runFfmpeg,
}

/** listen (./steps), with this computer's FFmpeg */
export const listenTo = listen.bind(undefined, TOOLS)

/** makeCopy (./steps), with this computer's FFmpeg */
export const makeCleanedCopy = makeCopy.bind(undefined, TOOLS)
