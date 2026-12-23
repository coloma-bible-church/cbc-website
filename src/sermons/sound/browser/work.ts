// Cleans up a recording in the editor's own browser, in the server's place. It starts as soon as a
// file is chosen, while that's still uploading and before Save. The Sound panel (../SoundPanel) says
// which file its form holds (offer) and what was saved (saved), and shows how far the work is
// (getWork). None of it is React's: the work carries on when a drawer closes, or the admin moves to
// another of its pages.
//
// It never needs to be told which recording the file became. It asks the server every few seconds
// whether one with these bytes has been saved, and then holds it (../handOver): it checks in every 10
// seconds, sends its copy to storage, and asks that it be used.
//
// Whatever goes wrong ends in one place (giveUp), and nobody is shown an error: the server then does
// the work, and the form and its Save never notice.
import type { SermonAudio } from '@/payload-types'

import {
  CHECK_IN_EVERY,
  type CheckInAnswer,
  type CheckInSent,
  type ClaimAnswer,
  type Claimed,
  type ClaimSent,
  cleanUpURL,
  type FinishAnswer,
  type FinishSent,
  MOST_WHY,
  printOf,
} from '../handOver'
import { type Trim, trimOf } from '../inUse'
import { RECIPE } from '../recipe'
import { sameTrim, secondsLeft, type Seen } from '../status'

/**
 * Everything here happens on a tick, and is counted in ticks, so the time a phone spends asleep
 * doesn't count. They come from a worker: a page's own timers slow to one a minute once its tab has
 * been hidden for five minutes, just enough to lose a claim.
 */
const TICK = 5_000
const CHECK_IN_TICKS = CHECK_IN_EVERY / TICK
/** How long it goes on asking for its recording once there's nothing left to save: 30 seconds */
const LAST_ASKS = 6
/** How long it waits while nothing moves before it gives up: 3 minutes */
const STUCK = 36
/** How long the server has to answer, in milliseconds, so one that hangs doesn't hold up the next */
const ANSWER_WITHIN = 8_000
const FINISH_WITHIN = 30_000
/** How much of the progress is the making of the copy. The rest is sending it. */
const MAKING = 90

/** What the panel shows */
export type Work = {
  file: File
  /** The recording this browser holds, once it does */
  id?: number
  /** From 0 to 100 */
  progress: number
  /** Whether the copy is made. Without an id, it's waiting for a save. */
  made: boolean
  secondsLeft?: number
}

type Job = {
  /** As the form last had it: renaming it there makes another File of the same bytes */
  file: File
  trim: Trim
  /** printOf the file, once it's worked out */
  print?: string
  /** Whether a claim is being asked for */
  asking: boolean
  /** How often more it asks, once there's nothing left to save */
  asksLeft?: number
  claim?: Claimed
  ticksSinceCheckIn: number
  /** Ticks since anything moved */
  ticksStill: number
  /** Whether the file could be read, and the work is really under way */
  begun: boolean
  progress: number
  /** Where the making, and then the sending, were first seen */
  first?: Seen
  waveform?: number[]
  waveformSaved: boolean
  made: boolean
  /** Whether the server has been asked to use the copy. From then on it has all it needs. */
  finishing: boolean
  /** Aborted when the job ends, however it ends, which stops everything it started */
  stop: AbortController
  /** Rejects then */
  ended: Promise<never>
  /** Ends its wait for a tick or a claim */
  wake?: () => void
}

/** The one job at a time */
let job: Job | undefined
/** The file the form holds */
let offered: File | undefined
/** The last one it held */
let lastOffered: File | undefined
/** Files that were finished, lost or given up, which the form doesn't start again */
const over = new WeakSet<File>()
/** The file of each recording held here, and the trim it last had, for a new trim */
const known = new Map<SermonAudio['id'], { file: File; trim: Trim }>()

let shown: Work | undefined
const listeners = new Set<() => void>()

function show() {
  shown = job?.begun
    ? {
        file: job.file,
        id: job.claim?.id,
        progress: job.progress,
        made: job.made,
        secondsLeft: job.first && secondsLeft(job.first, job.progress),
      }
    : undefined
  listeners.forEach((listener) => listener())
}

/** For useSyncExternalStore, with getWork */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
/** The work under way in this page, if any */
export const getWork = (): Work | undefined => shown

/** Whether two files are the same but for their names */
export const sameFile = (a: File, b: File) =>
  a.size === b.size && a.lastModified === b.lastModified && a.type === b.type

/** An iPhone or iPad. An iPad says it's a Mac, but no Mac has a touch screen. */
const isAppleMobile = ({ userAgent, maxTouchPoints }: Navigator) =>
  /iP(hone|ad|od)/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)

/** Whether this browser takes the work on. If not, the server does it, as it would anyway. */
const isAble = () =>
  // The work starts before Save, and a tab that runs out of memory takes the unsaved form with it.
  // Nobody has tried that on one yet: once someone has, taking this line out turns it on.
  !isAppleMobile(navigator) &&
  typeof WebAssembly === 'object' &&
  typeof Worker === 'function' &&
  Boolean(globalThis.crypto?.subtle) &&
  // In GB. Firefox and Safari don't say.
  ((navigator as { deviceMemory?: number }).deviceMemory ?? 4) >= 4

type Asks = {
  claim: { sent: ClaimSent; answer: ClaimAnswer }
  checkIn: { sent: CheckInSent; answer: CheckInAnswer }
  finish: { sent: FinishSent; answer: FinishAnswer }
}

/**
 * Asks the server, and returns its answer, or nothing if there was none (offline, too slow, or the
 * site is restarting), which is worth another try. Fails if it refused.
 */
async function ask<Endpoint extends keyof Asks>(
  endpoint: Endpoint,
  sent: Asks[Endpoint]['sent'],
  within = ANSWER_WITHIN,
): Promise<Asks[Endpoint]['answer'] | undefined> {
  let status: number
  try {
    const res = await fetch(cleanUpURL(endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sent),
      // Goes through even if the page is closed meanwhile. A claim is no use to a closed page.
      keepalive: endpoint !== 'claim',
      signal: AbortSignal.timeout(within),
    })
    if (res.ok) return await res.json()
    status = res.status
  } catch {
    return undefined
  }
  if (status < 500) throw new Error(`The website refused with ${status}`)
  return undefined
}

const leavingOf = ({ id, claim }: Claimed, why: unknown): CheckInSent => ({
  id,
  claim,
  leaving: String(why).slice(0, MOST_WHY),
})
const sayLeaving = (claim: Claimed, why: unknown) =>
  void ask('checkIn', leavingOf(claim, why)).catch(() => undefined)

/** Ends a job: the one way any of them does. What it held is the server's again, at once. */
function end(mine: Job, why: unknown) {
  if (mine !== job) return
  job = undefined
  if (mine.claim && !mine.finishing) sayLeaving(mine.claim, why)
  mine.stop.abort(why)
  show()
}

/**
 * Ends a job whose file is done with: its copy is in use, it was lost, or something went wrong. Then
 * starts on the file the form holds, if that's another.
 */
function letGo(mine: Job, why: unknown, trim: Trim = {}) {
  if (mine !== job) return
  over.add(mine.file)
  end(mine, why)
  if (offered && !over.has(offered)) start(offered, trim)
}

/** Something went wrong, or took too long: the server does the work. One line for the curious. */
function giveUp(mine: Job, why: unknown) {
  if (mine === job) console.info(`Leaving the recording’s clean-up to the website. ${String(why)}`)
  letGo(mine, why)
}

/** Asks for the recording with this file's bytes, if it has been saved */
async function askForClaim(mine: Job) {
  if (mine.asking) return
  mine.asking = true
  try {
    const { file, trim } = mine
    mine.print ??= await printOf(file.size, (from, to) => file.slice(from, to).arrayBuffer())
    if (mine !== job) return
    const sent = { recipe: RECIPE, size: file.size, print: mine.print, trim }
    const answer = await ask('claim', sent)
    if (!answer?.claim) return
    if (mine !== job) return sayLeaving(answer, 'It was no longer wanted')
    mine.claim = answer
    known.set(answer.id, { file: mine.file, trim })
    mine.wake?.()
    show()
  } catch (err) {
    giveUp(mine, err)
  } finally {
    mine.asking = false
  }
}

/** Says it's still working, and how far it is */
async function checkIn(mine: Job, { id, claim }: Claimed) {
  mine.ticksSinceCheckIn = 0
  const { progress } = mine
  const waveform = mine.waveformSaved ? undefined : mine.waveform
  try {
    const answer = await ask('checkIn', { id, claim, progress, waveform })
    if (!answer) return
    if (waveform) mine.waveformSaved = true
    if (answer.held) return
    // Changed by another save, or taken over while this browser was quiet: there's nothing to leave
    mine.claim = undefined
    letGo(mine, 'It was no longer held')
  } catch (err) {
    giveUp(mine, err)
  }
}

function tick(mine: Job) {
  if (mine !== job) return
  mine.wake?.()
  // A finished copy may wait as long as it takes someone to save
  mine.ticksStill = mine.made && !mine.claim ? 0 : mine.ticksStill + 1
  if (mine.ticksStill >= STUCK) return giveUp(mine, 'Nothing moved for 3 minutes')
  if (mine.claim) {
    if (++mine.ticksSinceCheckIn >= CHECK_IN_TICKS) void checkIn(mine, mine.claim)
  } else if (mine.asksLeft === 0) {
    letGo(mine, 'There was nothing to claim')
  } else {
    if (mine.asksLeft) mine.asksLeft--
    void askForClaim(mine)
  }
}

let tickerURL: string | undefined
function startTicking(mine: Job) {
  tickerURL ??= URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${TICK})`]))
  const ticker = new Worker(tickerURL)
  ticker.onmessage = () => tick(mine)
  mine.stop.signal.addEventListener('abort', () => ticker.terminate())
}

/** What it was waiting for, or a failure as soon as the job ends */
const orEnd = <T>(mine: Job, waitedFor: Promise<T>) => Promise.race([waitedFor, mine.ended])

/** Waits for the next tick, or for the claim */
const nextTick = (mine: Job) =>
  orEnd(mine, new Promise<void>((resolve) => void (mine.wake = resolve)))

/**
 * Keeps the screen on during `task`, where the browser can and may, and no longer. It lets go by
 * itself whenever the page is hidden, so it's asked again each time the page is back.
 */
async function awake<T>(task: () => Promise<T>): Promise<T> {
  const locks: (Promise<WakeLockSentinel | undefined> | undefined)[] = []
  const keep = () => {
    if (document.hidden) return
    locks.push(navigator.wakeLock?.request('screen').catch(() => undefined))
  }
  document.addEventListener('visibilitychange', keep)
  keep()
  try {
    return await task()
  } finally {
    document.removeEventListener('visibilitychange', keep)
    for (const lock of locks) void lock?.then((held) => held?.release())
  }
}

function report(mine: Job, progress: number) {
  if (mine !== job) return
  mine.first ??= { at: Date.now(), progress }
  if (progress === mine.progress) return
  mine.progress = progress
  show()
}

/** Sends the copy to storage, trying again until it gets any answer that isn't trouble there */
async function send(mine: Job, to: string, copy: Blob) {
  let furthest = 0
  const put = () =>
    new Promise<number>((resolve) => {
      const request = new XMLHttpRequest()
      request.open('PUT', to)
      request.setRequestHeader('Content-Type', 'audio/mpeg')
      request.setRequestHeader('x-ms-blob-type', 'BlockBlob')
      request.upload.onprogress = ({ loaded }) => {
        // One that keeps starting over isn't getting anywhere
        if (loaded <= furthest) return
        furthest = loaded
        mine.ticksStill = 0
        report(mine, MAKING + Math.floor(((99 - MAKING) * loaded) / copy.size))
      }
      request.onloadend = () => resolve(request.status)
      mine.stop.signal.addEventListener('abort', () => request.abort(), { once: true })
      request.send(copy)
    })
  for (;;) {
    const status = await orEnd(mine, put())
    // Even a refusal may mean that it's there already, its first answer lost. The server looks.
    if (status > 0 && status < 500) return
    await nextTick(mine)
  }
}

/** The job itself, from the file to the copy in use */
async function run(mine: Job) {
  const { signal } = mine.stop
  try {
    startTicking(mine)
    const leaveWithPage = () => {
      if (!mine.claim || mine.finishing) return
      const leaving = leavingOf(mine.claim, 'The page was closed')
      navigator.sendBeacon(cleanUpURL('checkIn'), JSON.stringify(leaving))
    }
    window.addEventListener('pagehide', leaveWithPage, { signal })
    void askForClaim(mine)

    const make = async () => {
      const { makeCopyHere } = await import('./ffmpeg')
      return makeCopyHere(mine.file, mine.trim, {
        signal,
        onMoved: () => {
          mine.ticksStill = 0
          if (mine.begun) return
          mine.begun = true
          show()
        },
        onWaveform: (waveform) => {
          mine.waveform = waveform
        },
        onProgress: (percent) => report(mine, Math.round((percent * MAKING) / 100)),
      })
    }
    const { made, copy } = await awake(() => orEnd(mine, make()))
    mine.made = true
    // Sending goes at a pace of its own
    mine.first = undefined
    show()

    while (!mine.claim) await nextTick(mine)
    const { id, claim, uploadTo } = mine.claim
    report(mine, MAKING)
    await awake(async () => {
      await send(mine, uploadTo, copy)
      mine.finishing = true
      mine.ticksStill = 0
      const { duration: _duration, ...about } = made
      const sent = { id, claim, recipe: RECIPE, ...about, waveform: mine.waveform ?? [] }
      while (!(await orEnd(mine, ask('finish', sent, FINISH_WITHIN)))) await nextTick(mine)
    })
    // Whether the copy is in use or the server makes its own, this browser's part is over
    letGo(mine, 'It was finished')
  } catch (err) {
    giveUp(mine, err)
  }
}

/** `asksLeft` when it's for a recording that's saved already */
function start(file: File, trim: Trim, asksLeft?: number) {
  if (!isAble()) return
  const stop = new AbortController()
  const ended = new Promise<never>((_, reject) => {
    stop.signal.addEventListener('abort', () => reject(stop.signal.reason))
  })
  ended.catch(() => undefined)
  job = {
    file,
    trim,
    asking: false,
    asksLeft,
    ticksSinceCheckIn: 0,
    ticksStill: 0,
    begun: false,
    progress: 0,
    waveformSaved: false,
    made: false,
    finishing: false,
    stop,
    ended,
  }
  void run(job)
}

/** The form holds this file now, or none any more */
export function offer(file: File | undefined): void {
  offered = file
  if (!file) {
    // It may just have been saved, and its form closed with it
    if (job && !job.claim) job.asksLeft ??= LAST_ASKS
    return
  }
  // Only renamed, one key at a time: no reason to try one that was given up again
  const before = lastOffered
  lastOffered = file
  if (before && before.name !== file.name && sameFile(before, file) && over.has(before)) {
    over.add(file)
  }
  if (job && sameFile(job.file, file)) {
    job.file = file
    if (!job.claim) job.asksLeft = undefined
    return
  }
  // A recording that's held is finished first, and this one then starts, if it's still here
  if (job?.claim || over.has(file)) return
  if (job) end(job, 'Another file was chosen')
  start(file, {})
}

/**
 * The panel's recording was saved. If that replaced the file being worked on, the work moves on to
 * the new one, which the form still holds. If it gave the recording a new trim, and its file is
 * still in this page, the work starts again from that file. Otherwise nothing starts here: the
 * server cleans up a recording whose file is gone.
 */
export function saved(
  recording: Pick<SermonAudio, 'id' | 'filesize' | 'duration' | 'sound' | 'cleaning'>,
): void {
  const before = known.get(recording.id)
  const trim = trimOf(recording.sound, recording.duration)
  if (!before || before.file.size !== recording.filesize || sameTrim(before.trim, trim)) {
    if (job && !job.claim) void askForClaim(job)
    else if (job?.claim?.id === recording.id && job.file.size !== recording.filesize) {
      letGo(job, 'Its file was replaced', trim)
    }
    return
  }
  before.trim = trim
  if (job && !sameFile(job.file, before.file)) return
  if (job) end(job, 'The recording has a new start or end')
  if (recording.cleaning?.due) start(before.file, trim, LAST_ASKS)
}
