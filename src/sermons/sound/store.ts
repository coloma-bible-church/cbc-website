// Where recordings' files are kept, the originals and the copies the site makes: the public audio
// container on Azure, or a folder on a developer's computer (SermonAudio's staticDir). The copies
// go beside the originals, in the folder cleaned/, each under a new random name, so nothing in use
// is ever written over. This writes and deletes only copies, never an original.
import { BlobServiceClient } from '@azure/storage-blob'
import { randomUUID } from 'crypto'
import { existsSync } from 'fs'
import { copyFile, mkdir, rm } from 'fs/promises'
import path from 'path'
import type { Payload } from 'payload'

/** A copy's name in storage: its folder, then a random name, which nobody can guess */
export const newCleanedFile = () => `cleaned/${randomUUID()}.mp3`

const CLEANED_FILE = /^cleaned\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.mp3$/

/** Refuses any name that isn't a copy's, so no mistake can write over or delete an original */
function assertCleanedFile(file: string): void {
  if (!CLEANED_FILE.test(file)) throw new Error(`${file} isn’t a cleaned-up copy’s name`)
}

const containerName = () => process.env.AZURE_AUDIO_CONTAINER_NAME || 'sermons'

/**
 * A copy's address, as the storage plugin builds an original's (src/plugins). On a developer's
 * computer, the folder is in public/, which next dev serves.
 */
export function cleanedFileURL(file: string | null | undefined): string | null {
  if (!file) return null
  if (!process.env.AZURE_AUDIO_CONNECTION_STRING) return `/sermon-audio/${file}`
  const account = (process.env.AZURE_AUDIO_ACCOUNT_BASEURL || '').replace(/\/+$/, '')
  return `${account}/${containerName()}/${file}`
}

export type RecordingStore = {
  /** Saves the file at `key` (originalKey, or a copy's name) as `to` */
  download: (key: string, to: string, signal?: AbortSignal) => Promise<void>
  /** Stores the MP3 at `from` as the copy `file` */
  upload: (from: string, file: string, signal?: AbortSignal) => Promise<void>
  has: (key: string) => Promise<boolean>
  /** Deletes the copy `file`; one that's gone already is no error */
  remove: (file: string) => Promise<void>
}

function azureStore(connectionString: string): RecordingStore {
  const container =
    BlobServiceClient.fromConnectionString(connectionString).getContainerClient(containerName())
  const BLOCK = 4 * 1024 * 1024
  return {
    download: async (key, to, abortSignal) => {
      const options = { abortSignal, maxRetryRequests: 5 }
      await container.getBlobClient(key).downloadToFile(to, 0, undefined, options)
    },
    // In blocks, one at a time, which keeps little in memory. Azure shows the file only once it
    // has them all.
    upload: async (from, file, abortSignal) => {
      assertCleanedFile(file)
      await container.getBlockBlobClient(file).uploadFile(from, {
        abortSignal,
        blobHTTPHeaders: { blobContentType: 'audio/mpeg' },
        blockSize: BLOCK,
        concurrency: 1,
        maxSingleShotSize: BLOCK,
      })
    },
    has: (key) => container.getBlobClient(key).exists(),
    remove: async (file) => {
      assertCleanedFile(file)
      await container.getBlobClient(file).deleteIfExists()
    },
  }
}

function folderStore(dir: string): RecordingStore {
  const at = (key: string) => path.join(dir, ...key.split('/'))
  return {
    download: (key, to) => copyFile(at(key), to),
    upload: async (from, file) => {
      assertCleanedFile(file)
      await mkdir(path.dirname(at(file)), { recursive: true })
      await copyFile(from, at(file))
    },
    has: async (key) => existsSync(at(key)),
    remove: async (file) => {
      assertCleanedFile(file)
      await rm(at(file), { force: true })
    },
  }
}

/** Where the site keeps recordings, as src/plugins/index.ts decides */
export function recordingStore(payload: Payload): RecordingStore {
  const connectionString = process.env.AZURE_AUDIO_CONNECTION_STRING
  if (connectionString) return azureStore(connectionString)
  const { staticDir } = payload.collections['sermon-audio'].config.upload
  if (!staticDir) throw new Error('Sermon audio has no folder for its files (upload.staticDir)')
  return folderStore(staticDir)
}

/** Deletes a copy no recording uses any more. Never throws: a failure is logged with its name. */
export async function removeCleanedFile(payload: Payload, file: string): Promise<boolean> {
  try {
    await recordingStore(payload).remove(file)
    return true
  } catch (err) {
    payload.logger.error({ err, msg: `Couldn’t delete the recording copy ${file} from storage` })
    return false
  }
}
