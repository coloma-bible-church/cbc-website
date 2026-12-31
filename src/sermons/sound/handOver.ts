// What an editor's browser and the server agree on when a browser cleans up a recording itself: the
// times, the addresses, what's sent and answered, and how a file is recognized. Safe for the
// browser. The server's side is ./browserEndpoints.
import type { Trim } from './inUse'
import type { MadeCopy } from './steps'

/** How long the server leaves a saved recording to a browser */
export const BROWSER_FIRST = 15_000
/** How long a claim and each check-in give a browser. Once it's quiet for this long, the server takes over. */
export const BROWSER_CLAIM = 60_000
/** How often a browser that holds a recording checks in */
export const CHECK_IN_EVERY = 10_000

/** The endpoints, under the recordings' own address */
export const CLEAN_UP_PATHS = {
  claim: '/clean-up/claim',
  checkIn: '/clean-up/check-in',
  finish: '/clean-up/finish',
  /** Only without Azure: takes the copy itself */
  copy: '/clean-up/copy',
} as const

/** Where a browser asks */
export const cleanUpURL = (endpoint: keyof typeof CLEAN_UP_PATHS): string =>
  `/api/sermon-audio${CLEAN_UP_PATHS[endpoint]}`

/** The longest `leaving` may be */
export const MOST_WHY = 200

/** “Has a recording with these bytes and this trim been saved? Then it's mine.” */
type ClaimByFile = {
  /** The RECIPE this browser's script has: the server's own, or it gets nothing */
  recipe: number
  /** Bytes */
  size: number
  /** printOf the file */
  print: string
  /** trimOf the recording: nothing for a new file */
  trim: Trim
  id?: undefined
}
/** “This recording is mine”, from a page that has it open but not its file */
type ClaimById = {
  id: number
  /** Its soundKey, as the page knows it: the recipe, the file and the trim, all still the same */
  sound: string
}
export type ClaimSent = ClaimByFile | ClaimById
/** What a browser holds */
export type Claimed = {
  id: number
  /** The copy's name in storage, which says who holds the recording in every later call */
  claim: string
  /** Where to PUT the copy, as audio/mpeg, with the header x-ms-blob-type: BlockBlob */
  uploadTo: string
}
/** Empty when there's nothing to claim (yet) */
export type ClaimAnswer = Claimed | { id?: undefined; claim?: undefined; uploadTo?: undefined }

export type CheckInSent = Pick<Claimed, 'id' | 'claim'> &
  (
    | {
        /** From 0 to 100 */
        progress: number
        /** The recording's picture (waveformOf), until a check-in that had it was answered */
        waveform?: number[]
        leaving?: undefined
      }
    | {
        /** Lets the recording go. Why, for the log, in at most MOST_WHY characters. */
        leaving: string
      }
  )
/** Whether the recording is still this browser's. If not, its work is no use to anyone. */
export type CheckInAnswer = { held: boolean }

/** The copy is in storage. The server works out its length itself. */
export type FinishSent = Pick<Claimed, 'id' | 'claim'> &
  Omit<MadeCopy, 'duration'> & {
    recipe: number
    /** The recording's picture again, since a quick job may never have checked in */
    waveform: number[]
  }
/** Whether the recording uses the copy. Either way the browser's part is over. */
export type FinishAnswer = { used: boolean }

/** How much of a file each piece of a print is, in bytes */
const PIECE = 64 * 1024

/**
 * Tells whether a file on someone's device is the one in storage, without reading all of either:
 * the SHA-256 of three pieces of it. `read` gives the bytes from `from` up to `to`.
 */
export async function printOf(
  size: number,
  read: (from: number, to: number) => Promise<ArrayBuffer | Uint8Array<ArrayBuffer>>,
): Promise<string> {
  const pieces = await Promise.all(
    [0.2, 0.5, 0.8].map((part) => {
      const from = Math.floor(size * part)
      return read(from, Math.min(from + PIECE, size))
    }),
  )
  const bytes = await new Blob(pieces).arrayBuffer()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
