// Where recordings' files are kept, the originals and the copies the site makes: the public audio
// container on Azure, or a folder on a developer's computer (SermonAudio's staticDir). The copies
// go beside the originals, in the folder cleaned/, each under a new random name, so nothing in use
// is ever written over. This writes and deletes only copies, never an original.
import { BlobSASPermissions, BlobServiceClient, SASProtocol } from '@azure/storage-blob'
import { randomUUID } from 'crypto'
import { existsSync } from 'fs'
import { copyFile, mkdir, open, rm, stat } from 'fs/promises'
import path from 'path'
import type { Payload } from 'payload'

import { cleanUpURL } from './handOver'

/** A copy's name in storage: its folder, then a random name, which nobody can guess */
export const newCleanedFile = () => `cleaned/${randomUUID()}.mp3`

const CLEANED_FILE = /^cleaned\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.mp3$/

/** Whether something is a copy's name, as newCleanedFile makes them */
export const isCleanedFile = (file: unknown): file is string =>
  typeof file === 'string' && CLEANED_FILE.test(file)

/** Refuses any name that isn't a copy's, so no mistake can write over or delete an original */
function assertCleanedFile(file: string): void {
  if (!isCleanedFile(file)) throw new Error(`${file} isn’t a cleaned-up copy’s name`)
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
  /** Its size in bytes, and the type it's served as. Fails if there's no such file. */
  about: (key: string) => Promise<{ size: number; type: string | undefined }>
  /** The bytes of the file at `key` from `from` up to `to` */
  part: (key: string, from: number, to: number) => Promise<Uint8Array<ArrayBuffer>>
  /**
   * An address a browser can PUT the copy `file` at, once, as audio/mpeg with the header
   * x-ms-blob-type: BlockBlob, and do nothing else with
   */
  uploadURL: (file: string) => Promise<string>
  /** Deletes the copy `file`; one that's gone already is no error */
  remove: (file: string) => Promise<void>
}

/** Long enough for a slow connection. The recording's claim, not this, says whether it's still wanted. */
const UPLOAD_LINK_HOURS = 2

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
    about: async (key) => {
      const { contentLength, contentType } = await container.getBlobClient(key).getProperties()
      return { size: contentLength ?? 0, type: contentType }
    },
    part: async (key, from, to) =>
      new Uint8Array(await container.getBlobClient(key).downloadToBuffer(from, to - from)),
    uploadURL: async (file) => {
      assertCleanedFile(file)
      return container.getBlockBlobClient(file).generateSasUrl({
        // To make this one file, not to write over it
        permissions: BlobSASPermissions.parse('c'),
        protocol: SASProtocol.Https,
        expiresOn: new Date(Date.now() + UPLOAD_LINK_HOURS * 60 * 60_000),
      })
    },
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
    // The folder keeps no types: next dev serves a file as its name says
    about: async (key) => ({
      size: (await stat(at(key))).size,
      type: key.endsWith('.mp3') ? 'audio/mpeg' : undefined,
    }),
    part: async (key, from, to) => {
      const file = await open(at(key))
      try {
        const bytes = new Uint8Array(to - from)
        const { bytesRead } = await file.read(bytes, 0, bytes.length, from)
        return bytes.subarray(0, bytesRead)
      } finally {
        await file.close()
      }
    },
    uploadURL: async (file) => `${cleanUpURL('copy')}?${new URLSearchParams({ name: file })}`,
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
