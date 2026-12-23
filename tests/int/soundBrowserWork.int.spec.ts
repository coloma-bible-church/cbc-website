// @vitest-environment node
// Cleaning up a recording in the editor's own browser: when it starts and stops, what it asks the
// website, and that it leaves the work to the website, silently, whatever goes wrong. FFmpeg, the
// website and the browser around it are made up here. soundBrowser.e2e does it with the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CheckInSent, ClaimSent, FinishSent } from '@/sermons/sound/handOver'
import { RECIPE } from '@/sermons/sound/recipe'

type WorkModule = typeof import('@/sermons/sound/browser/work')

// What this browser has loaded and started
const engine = vi.hoisted(() => ({
  loads: 0,
  running: new Set<object>(),
  /** The arguments of each run */
  ran: [] as string[][],
  /** What holds up its download, or its next run */
  download: undefined as Promise<void> | undefined,
  hold: undefined as Promise<void> | undefined,
  exitCode: 0,
  /** Says something, as FFmpeg does all the time it works */
  say: () => {},
}))
vi.mock('@ffmpeg/ffmpeg', () => {
  engine.loads++
  type Log = { type: string; message: string }
  // A minute of a noisy recording, 0.1 seconds at a time, and what's measured at the end. Each step
  // reads what it needs of it.
  const lines = Array.from({ length: 600 }, (_, i): Log[] => [
    { type: 'stdout', message: `frame:${i} pts:${i} pts_time:${i / 10}` },
    { type: 'stdout', message: 'lavfi.astats.Overall.Peak_level=-30' },
  ]).flat()
  const progress = (seconds: number): Log => ({
    type: 'stdout',
    message: `out_time_us=${seconds * 1e6}`,
  })
  const summary = ['Integrated loudness:', '  I:  -33.2 LUFS', 'True peak:', '  Peak: -12.0 dBFS']
  class FFmpeg {
    listeners: ((log: Log) => void)[] = []
    stopped: (reason: Error) => void = () => {}
    terminated = new Promise<never>((_, reject) => (this.stopped = reject))
    constructor() {
      this.terminated.catch(() => {})
      engine.running.add(this)
      engine.say = () => this.log({ type: 'stderr', message: 'size= 1kB' })
    }
    log(log: Log) {
      this.listeners.forEach((listener) => listener(log))
    }
    on = (_: string, listener: (log: Log) => void) => void this.listeners.push(listener)
    off = (_: string, listener: (log: Log) => void) => {
      this.listeners = this.listeners.filter((each) => each !== listener)
    }
    load = () => Promise.race([engine.download, this.terminated])
    createDir = async () => true
    mount = async () => true
    exec = async (args: string[]) => {
      engine.ran.push(args)
      // The copy lasts as long as what's kept
      const [, start] = /atrim=start=(\d+)/.exec(args.join()) ?? []
      if (args.includes('/original/recording')) format.copy = { duration: 60 - Number(start ?? 0) }
      ;[...lines, progress(30)].forEach((log) => this.log(log))
      await Promise.race([engine.hold, this.terminated])
      ;[progress(60), ...summary.map((message) => ({ type: 'stderr', message }))].forEach((log) =>
        this.log(log),
      )
      return engine.exitCode
    }
    readFile = async () => new Uint8Array(1000)
    terminate = () => {
      engine.running.delete(this)
      this.stopped(new Error('called FFmpeg.terminate()'))
    }
  }
  return { FFmpeg, FFFSType: { WORKERFS: 'WORKERFS' } }
})

const format = vi.hoisted(() => ({ original: {}, copy: {} }))
// Only as a stream: parseBlob takes a browser minutes to count a long recording's frames
vi.mock('music-metadata', () => ({
  // The original has its file's name, which the copy has none of
  parseWebStream: async (_: ReadableStream, { path }: { path?: string }) => ({
    format: path ? format.original : format.copy,
  }),
}))
// soundBrowserEndpoints compares the real ones
vi.mock('@/sermons/sound/handOver', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/sermons/sound/handOver')>()),
  printOf: async (size: number) => `print of ${size}`,
}))

/** What the website answers: an object, a status, `none` for no answer, or `never` */
type Answer = object | number | 'none' | 'never'
const website = {
  claim: vi.fn<(sent: ClaimSent) => Answer>(),
  'check-in': vi.fn<(sent: CheckInSent) => Answer>(),
  finish: vi.fn<(sent: FinishSent) => Answer>(),
}
/** The recordings' storage, which a page downloads an original from */
const storage = vi.fn<(url: string, init: RequestInit) => Response | Promise<Response>>()
const HELD = { id: 7, claim: 'cleaned/a.mp3', uploadTo: 'https://files.test/cleaned/a.mp3?signed' }
const leavings = () =>
  website['check-in'].mock.calls.flatMap(([{ leaving }]) =>
    leaving === undefined ? [] : [leaving],
  )
const checkIns = () =>
  website['check-in'].mock.calls.flatMap(([sent]) => (sent.leaving === undefined ? [sent] : []))

/** Copies being sent, which each test answers itself */
class Request {
  static all: Request[] = []
  static get last() {
    return Request.all[Request.all.length - 1]
  }
  sentTo = ''
  headers: Record<string, string> = {}
  status = 0
  aborted = false
  upload: { onprogress?: (event: { loaded: number }) => void } = {}
  onloadend = () => {}
  open = (method: string, url: string) => (this.sentTo = `${method} ${url}`)
  setRequestHeader = (name: string, value: string) => (this.headers[name] = value)
  send = () => Request.all.push(this)
  abort = () => (this.aborted = true)
  answer(status: number) {
    this.status = status
    this.onloadend()
  }
}

/** What the page has open: each ticker */
const tickers = new Set<object>()
class Ticker {
  onmessage = () => {}
  timer = setInterval(() => this.onmessage(), 5_000)
  constructor() {
    tickers.add(this)
  }
  terminate() {
    clearInterval(this.timer)
    tickers.delete(this)
  }
}

let work: WorkModule
let screenLocks: number
let page: EventTarget & { hidden: boolean }
let view: EventTarget
const beacon = vi.fn()

/** Lets everything that isn't waiting for time to pass happen */
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}
const wait = async (seconds: number) => {
  await settle()
  // FFmpeg's part, if it's just been asked for
  await vi.dynamicImportSettled()
  await settle()
  for (let i = 0; i < seconds; i++) {
    await vi.advanceTimersByTimeAsync(1_000)
    await settle()
  }
}
/** A promise, and what settles it */
function gate() {
  let open = () => {}
  const closed = new Promise<void>((resolve) => (open = resolve))
  return { closed, open }
}

const browserIs = (more: object = {}) =>
  vi.stubGlobal('navigator', {
    sendBeacon: beacon,
    wakeLock: {
      request: async () => {
        screenLocks++
        let held = true
        return {
          release: async () => {
            if (held) screenLocks--
            held = false
          },
        }
      },
    },
    ...more,
  })

/** A download, whose pieces a test sends itself */
function download() {
  let body!: ReadableStreamDefaultController<Uint8Array>
  storage.mockImplementationOnce((_, { signal }) => {
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => void (body = controller),
    })
    signal!.addEventListener('abort', () => body.error(signal!.reason))
    return new Response(stream)
  })
  return {
    send: (size: number) => body.enqueue(new Uint8Array(size)),
    end: () => body.close(),
    fail: () => body.error(new TypeError('network error')),
  }
}

let bytes = 1000
const fileOf = (name = 'sermon.mp3', size = ++bytes) =>
  new File([new Uint8Array(size)], name, { type: 'audio/mpeg', lastModified: 1 })
/** As Payload's form does it */
const renamed = (file: File, name: string) =>
  new File([file], name, { type: file.type, lastModified: file.lastModified })

type Saved = Parameters<WorkModule['saved']>[0]
const recordingOf = (file: File, more: Partial<Saved> = {}): Saved => ({
  id: 7,
  _objectKey: 'folder',
  filename: 'sermon #1.mp3',
  url: 'https://files.test/sermons/folder/sermon #1.mp3',
  mimeType: 'audio/mpeg',
  filesize: file.size,
  duration: 60,
  sound: {},
  cleaning: { due: true },
  ...more,
})

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  })
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const slow = new AbortController()
    setTimeout(() => slow.abort(new Error('timeout')), ms)
    return slow.signal
  })
  page = Object.assign(new EventTarget(), { hidden: false })
  view = new EventTarget()
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', view)
  vi.stubGlobal('location', { origin: 'https://example.test' })
  vi.stubGlobal('Worker', Ticker)
  vi.stubGlobal('XMLHttpRequest', Request)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: { body: string; signal: AbortSignal }) => {
      if (!url.startsWith('/api/')) return storage(url, init)
      const { body, signal } = init
      const answer = website[url.split('/').pop() as 'finish'](JSON.parse(body))
      if (answer === 'none') throw new TypeError('Failed to fetch')
      if (answer === 'never') {
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
        })
      }
      return typeof answer === 'number'
        ? new Response('{}', { status: answer })
        : Response.json(answer)
    }),
  )
  screenLocks = 0
  browserIs()
  beacon.mockReset()
  website.claim.mockReset().mockReturnValue({})
  website['check-in'].mockReset().mockReturnValue({ held: true })
  website.finish.mockReset().mockReturnValue({ used: true })
  storage.mockReset()
  Request.all = []
  Object.assign(engine, { ran: [], download: undefined, hold: undefined, exitCode: 0 })
  engine.running.clear()
  tickers.clear()
  format.original = { duration: 60, numberOfChannels: 1, sampleRate: 44100, bitrate: 96000 }
  vi.resetModules()
  work = await import('@/sermons/sound/browser/work')
})
afterEach(async () => {
  // Whatever a test left running lets go
  website.claim.mockReturnValue(400)
  website['check-in'].mockReturnValue({ held: false })
  work.offer(undefined)
  await wait(60)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Nothing of a job is left: no work shown, and nothing running, waiting or keeping the screen on */
const expectOver = () => {
  expect(work.getWork()).toBeUndefined()
  expect([engine.running.size, tickers.size, screenLocks]).toEqual([0, 0, 0])
}

describe('a file that’s chosen', () => {
  it('is cleaned up before it’s saved, held once it is, and sent to be used', async () => {
    // Not for someone looking around the admin
    expect(engine.loads).toBe(0)
    const changed = vi.fn()
    const unsubscribe = work.subscribe(changed)

    const file = fileOf()
    work.offer(file)
    await wait(0)
    expect(engine.loads).toBe(1)
    expect(work.getWork()).toEqual({ file, id: undefined, progress: 90, made: true })
    // The four steps, from the file on the device
    expect(engine.ran.map((args) => args[args.indexOf('-i') + 1])).toEqual([
      '/original/recording',
      '/original/recording',
      '/cleaned.mp3.flac',
      '/cleaned.mp3',
    ])
    expect(engine.running.size).toBe(0)

    await wait(11)
    const asked = { recipe: RECIPE, size: file.size, print: `print of ${file.size}`, trim: {} }
    expect(website.claim.mock.calls).toEqual([[asked], [asked], [asked]])
    expect(Request.all).toEqual([])

    // Saved: the panel says so, and it asks at once
    website.claim.mockReturnValue(HELD)
    work.saved(recordingOf(file))
    work.offer(undefined)
    await wait(0)
    expect(work.getWork()).toMatchObject({ id: 7, progress: 90, made: true })
    expect(Request.last).toMatchObject({
      sentTo: `PUT ${HELD.uploadTo}`,
      headers: { 'Content-Type': 'audio/mpeg', 'x-ms-blob-type': 'BlockBlob' },
    })
    Request.last.upload.onprogress!({ loaded: 500 })
    expect(work.getWork()!.progress).toBe(94)
    Request.last.upload.onprogress!({ loaded: 1000 })
    expect(work.getWork()!.progress).toBe(99)
    expect(website.finish).not.toHaveBeenCalled()

    Request.last.answer(201)
    await wait(0)
    expect(website.finish.mock.calls).toEqual([
      [
        {
          id: 7,
          claim: HELD.claim,
          recipe: RECIPE,
          filesize: 1000,
          loudnessBefore: -33.2,
          loudnessAfter: -33.2,
          noiseReduced: true,
          waveform: Array(600).fill(50),
        },
      ],
    ])
    expectOver()
    expect(website['check-in']).not.toHaveBeenCalled()
    expect(changed).toHaveBeenCalled()
    unsubscribe()

    // Still in a form, it isn't started again
    work.offer(file)
    await wait(10)
    expect(engine.ran).toHaveLength(4)
    expectOver()
  })

  it('checks in every 10 seconds once it’s held, with its picture until that’s answered', async () => {
    const { closed, open } = gate()
    website.claim.mockReturnValue(HELD)
    engine.hold = closed
    work.offer(fileOf())
    await wait(9)
    expect(checkIns()).toEqual([])
    website['check-in'].mockReturnValueOnce('none')
    await wait(1)
    // Listening, so there's no picture yet
    expect(checkIns()).toEqual([{ id: 7, claim: HELD.claim, progress: 6 }])
    open()
    website['check-in'].mockReturnValueOnce(503)
    await wait(30)
    const picture = Array(600).fill(50)
    expect(checkIns().slice(1)).toEqual([
      { id: 7, claim: HELD.claim, progress: 90, waveform: picture },
      { id: 7, claim: HELD.claim, progress: 90, waveform: picture },
      { id: 7, claim: HELD.claim, progress: 90 },
    ])
    expect(website.claim).toHaveBeenCalledTimes(1)
  })

  it('goes on when it’s renamed', async () => {
    engine.hold = gate().closed
    const file = fileOf('a.mp3')
    work.offer(file)
    await wait(1)
    // As the panel does it
    work.offer(undefined)
    work.offer(renamed(file, 'ab.mp3'))
    await wait(60)
    expect(engine.ran).toHaveLength(1)
    expect(work.getWork()).toBeDefined()
  })

  it('gives way to another chosen before a save, and may be chosen again', async () => {
    engine.hold = gate().closed
    const [first, second] = [fileOf(), fileOf()]
    work.offer(first)
    await wait(1)
    work.offer(second)
    await wait(1)
    expect(work.getWork()!.file).toBe(second)
    expect([engine.running.size, tickers.size, screenLocks]).toEqual([1, 1, 1])
    expect(website.claim.mock.lastCall![0]).toMatchObject({ size: second.size })
    work.offer(first)
    await wait(1)
    expect(work.getWork()!.file).toBe(first)
  })

  it('waits its turn behind a recording that’s held', async () => {
    const { closed, open } = gate()
    engine.hold = closed
    website.claim.mockReturnValueOnce(HELD)
    const [first, second] = [fileOf(), fileOf()]
    work.offer(first)
    await wait(1)
    work.offer(second)
    await wait(5)
    expect(work.getWork()).toMatchObject({ file: first, id: 7 })
    open()
    await wait(0)
    Request.last.answer(201)
    await wait(0)
    expect(website.finish).toHaveBeenCalledTimes(1)
    expect(work.getWork()).toMatchObject({ file: second, id: undefined })
  })

  it('takes over at once from a held one whose recording it replaces', async () => {
    engine.hold = gate().closed
    website.claim.mockReturnValue(HELD)
    const [first, second] = [fileOf(), fileOf()]
    work.offer(first)
    await wait(1)
    // Chosen in its place, then saved, which takes it out of the form
    work.offer(undefined)
    work.offer(second)
    await wait(1)
    expect(work.getWork()).toMatchObject({ file: first, id: 7 })
    website.claim.mockReturnValue({ ...HELD, claim: 'cleaned/b.mp3' })
    work.saved(recordingOf(second, { sound: { startAt: 5 } }))
    work.offer(undefined)
    await wait(1)
    expect(leavings()).toEqual(['Its file was replaced'])
    expect(work.getWork()).toMatchObject({ file: second, id: 7 })
    expect(website.claim.mock.lastCall![0]).toMatchObject({ size: second.size, trim: { start: 5 } })
    expect([engine.running.size, tickers.size, screenLocks]).toEqual([1, 1, 1])
  })

  it('is dropped once no form has it and no recording with it was saved for 30 seconds', async () => {
    work.offer(fileOf())
    await wait(300)
    // Its form is still open: it waits as long as that takes
    expect(work.getWork()).toMatchObject({ made: true })
    work.offer(undefined)
    website.claim.mockClear()
    await wait(30)
    expect(website.claim).toHaveBeenCalledTimes(6)
    expect(work.getWork()).toBeDefined()
    await wait(5)
    expectOver()
    expect(website['check-in']).not.toHaveBeenCalled()
  })

  it('lets go of a recording it’s given when it’s no longer wanted', async () => {
    let answer = (_: object) => {}
    vi.mocked(fetch).mockImplementationOnce(
      () => new Promise((resolve) => (answer = (body) => resolve(Response.json(body)))),
    )
    work.offer(fileOf())
    await wait(1)
    work.offer(fileOf())
    answer(HELD)
    await wait(0)
    expect(leavings()).toEqual(['It was no longer wanted'])
    expect(work.getWork()).toMatchObject({ id: undefined })
  })
})

describe('what ends it', () => {
  const holding = async (hold = gate().closed) => {
    engine.hold = hold
    website.claim.mockReturnValue(HELD)
    const file = fileOf()
    work.offer(file)
    await wait(1)
    expect(work.getWork()).toMatchObject({ id: 7 })
    return file
  }

  it('stops, and says nothing, when the recording is no longer its own', async () => {
    const file = await holding()
    website['check-in'].mockReturnValue({ held: false })
    await wait(10)
    expectOver()
    expect(leavings()).toEqual([])
    work.offer(file)
    await wait(5)
    expectOver()
  })

  it('hands the recording back at once when FFmpeg fails, throwing nothing', async () => {
    engine.exitCode = 1
    website.claim.mockReturnValue(HELD)
    const file = fileOf('a.mp3')
    work.offer(file)
    await wait(0)
    expectOver()
    expect(leavings()).toEqual([expect.stringMatching(/couldn’t be read as a recording/)])
    expect(leavings()[0].length).toBeLessThanOrEqual(200)
    expect(console.info).toHaveBeenCalledTimes(1)
    // Nor does each key of a new name try again
    work.offer(renamed(file, 'ab.mp3'))
    work.offer(renamed(file, 'abc.mp3'))
    await wait(5)
    expect(engine.ran).toHaveLength(1)
    // Chosen again, it does
    work.offer(renamed(file, 'abc.mp3'))
    await wait(1)
    expect(engine.ran).toHaveLength(2)
  })

  it('says nothing to the website about a file it can’t do before it’s saved', async () => {
    engine.exitCode = 1
    work.offer(fileOf())
    await wait(20)
    expectOver()
    expect(website['check-in']).not.toHaveBeenCalled()
  })

  it.each(['claim', 'check-in', 'finish'] as const)('stops when a %s is refused', async (name) => {
    website.claim.mockReturnValue(HELD)
    website[name].mockReturnValue(403)
    work.offer(fileOf())
    await wait(11)
    Request.last?.answer(201)
    await wait(1)
    expectOver()
  })

  it('tells the website when the page closes, until the copy is only to be checked', async () => {
    const { closed, open } = gate()
    await holding(closed)
    view.dispatchEvent(new Event('pagehide'))
    expect(beacon.mock.calls).toEqual([
      [
        '/api/sermon-audio/clean-up/check-in',
        JSON.stringify({ id: 7, claim: HELD.claim, leaving: 'The page was closed' }),
      ],
    ])
    open()
    website.finish.mockReturnValue('never')
    await wait(0)
    Request.last.answer(201)
    await wait(0)
    view.dispatchEvent(new Event('pagehide'))
    expect(beacon).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetch).mock.lastCall![1]).toMatchObject({ keepalive: true })
  })

  it('has nothing to say when a page closes before a save', async () => {
    work.offer(fileOf())
    await wait(1)
    view.dispatchEvent(new Event('pagehide'))
    expect(beacon).not.toHaveBeenCalled()
  })

  it('sends the copy again after no answer or trouble there, and asks what’s there after any other', async () => {
    await holding(Promise.resolve())
    Request.last.answer(0)
    await wait(5)
    Request.last.answer(503)
    await wait(5)
    expect(Request.all).toHaveLength(3)
    expect(website.finish).not.toHaveBeenCalled()
    // There already: the first one's answer was lost
    Request.last.answer(409)
    website.finish.mockReturnValueOnce('none').mockReturnValueOnce(500)
    await wait(10)
    expect(website.finish).toHaveBeenCalledTimes(3)
    expectOver()
    expect(leavings()).toEqual([])
  })

  it('gives up a download that doesn’t arrive for 3 minutes', async () => {
    engine.download = gate().closed
    await holding()
    await wait(175)
    expect(work.getWork()).toBeDefined()
    expect(checkIns().length).toBeGreaterThan(15)
    await wait(5)
    expectOver()
    expect(leavings()).toEqual(['Nothing moved for 3 minutes'])
  })

  it('goes on as long as FFmpeg says something', async () => {
    await holding()
    for (let minutes = 0; minutes < 10; minutes += 2) {
      await wait(120)
      engine.say()
    }
    expect(work.getWork()).toBeDefined()
  })

  it('gives up sending a copy that doesn’t get further for 3 minutes', async () => {
    await holding(Promise.resolve())
    await wait(100)
    Request.last.upload.onprogress!({ loaded: 400 })
    await wait(175)
    expect(work.getWork()).toMatchObject({ progress: 93 })
    await wait(10)
    expectOver()
    expect(Request.last.aborted).toBe(true)
    expect(leavings()).toHaveLength(1)
  })

  it('gives up one that keeps starting over and never gets further', async () => {
    await holding(Promise.resolve())
    for (let seconds = 0; seconds < 170; seconds += 10) {
      Request.last.upload.onprogress!({ loaded: 200 })
      Request.last.upload.onprogress!({ loaded: 400 })
      Request.last.answer(0)
      await wait(10)
    }
    expect(work.getWork()).toMatchObject({ progress: 93 })
    await wait(15)
    expectOver()
    expect(leavings()).toHaveLength(1)
  })

  it('asks again when a request is never answered', async () => {
    website.claim.mockReturnValueOnce('never').mockReturnValue(HELD)
    website.finish.mockReturnValueOnce('never')
    work.offer(fileOf())
    await wait(9)
    expect(website.claim).toHaveBeenCalledTimes(1)
    await wait(1)
    expect(website.claim).toHaveBeenCalledTimes(2)
    Request.last.answer(201)
    await wait(29)
    expect(website.finish).toHaveBeenCalledTimes(1)
    await wait(6)
    expect(website.finish).toHaveBeenCalledTimes(2)
    expectOver()
  })

  it('keeps the recording past a minute of check-ins that are never answered', async () => {
    const { closed, open } = gate()
    await holding(closed)
    website['check-in'].mockReturnValue('never')
    await wait(90)
    expect(checkIns()).toHaveLength(9)
    website['check-in'].mockReturnValue({ held: true })
    open()
    await wait(1)
    Request.last.answer(201)
    await wait(1)
    expect(website.finish).toHaveBeenCalledTimes(1)
    expectOver()
  })
})

describe('the screen', () => {
  it('is kept on only while something runs, and again when the page is back', async () => {
    const { closed, open } = gate()
    engine.hold = closed
    work.offer(fileOf())
    await wait(1)
    expect(screenLocks).toBe(1)
    page.hidden = true
    page.dispatchEvent(new Event('visibilitychange'))
    await wait(0)
    expect(screenLocks).toBe(1)
    // The browser took it away meanwhile
    screenLocks = 0
    page.hidden = false
    page.dispatchEvent(new Event('visibilitychange'))
    await wait(0)
    expect(screenLocks).toBe(1)
    screenLocks = 2
    open()
    await wait(0)
    // Made, and waiting for a save
    expect(work.getWork()).toMatchObject({ made: true })
    expect(screenLocks).toBe(0)
    page.dispatchEvent(new Event('visibilitychange'))
    await wait(60)
    expect(screenLocks).toBe(0)

    website.claim.mockReturnValue(HELD)
    await wait(5)
    expect(Request.all).toHaveLength(1)
    expect(screenLocks).toBe(1)
    Request.last.answer(201)
    await wait(0)
    expect(screenLocks).toBe(0)
  })

  it('may go dark where the browser can’t or won’t keep it on', async () => {
    for (const wakeLock of [
      undefined,
      { request: () => Promise.reject(new Error('Low battery')) },
    ]) {
      browserIs({ wakeLock })
      const file = fileOf()
      work.offer(file)
      await wait(0)
      expect(work.getWork()).toMatchObject({ file, made: true })
    }
  })
})

describe('a new trim', () => {
  const trimmed = (file: File, more: Partial<Saved> = {}) =>
    recordingOf(file, { sound: { startAt: 5 }, ...more })
  /** Has it clean up a new recording to the end */
  const cleanUp = async () => {
    website.claim.mockReturnValueOnce(HELD)
    const file = fileOf()
    work.offer(file)
    await wait(0)
    work.offer(undefined)
    Request.last.answer(201)
    await wait(0)
    expectOver()
    engine.ran = []
    website.claim.mockClear()
    return file
  }

  it('is made from the file still in the page', async () => {
    const file = await cleanUp()
    website.claim.mockReturnValue({ ...HELD, claim: 'cleaned/b.mp3' })
    work.saved(trimmed(file))
    await wait(0)
    expect(website.claim.mock.calls[0][0]).toMatchObject({ size: file.size, trim: { start: 5 } })
    expect(engine.ran[1].join(' ')).toContain('atrim=start=5')
    expect(work.getWork()).toMatchObject({ file, id: 7, made: true })
    Request.last.answer(201)
    await wait(0)
    expect(website.finish.mock.lastCall![0].claim).toBe('cleaned/b.mp3')
    expectOver()

    // Saved again with something else changed, while the website may be on it
    work.saved(trimmed(file, { sound: { startAt: 5, useOriginal: true } }))
    await wait(1)
    expectOver()
    // Back to the whole, whose copy it still has, and then the same trim again
    work.saved(recordingOf(file, { cleaning: { due: false } }))
    await wait(1)
    expectOver()
    work.saved(trimmed(file))
    await wait(1)
    expect(work.getWork()).toBeDefined()
  })

  it('starts the work again when it comes in the middle', async () => {
    engine.hold = gate().closed
    website.claim.mockReturnValue(HELD)
    const file = fileOf()
    work.offer(file)
    await wait(1)
    work.offer(undefined)
    website.claim.mockReturnValue({ ...HELD, claim: 'cleaned/b.mp3' })
    work.saved(trimmed(file))
    await wait(10)
    expect(website.claim.mock.lastCall![0]).toMatchObject({ trim: { start: 5 } })
    expect(checkIns().map(({ claim }) => claim)).toEqual(['cleaned/b.mp3'])
    expect([engine.running.size, tickers.size, screenLocks]).toEqual([1, 1, 1])
    // And once more before that one has been given to it
    website.claim.mockReturnValue({})
    work.saved(trimmed(file, { sound: { startAt: 6 } }))
    await wait(1)
    work.saved(trimmed(file, { sound: { startAt: 7 } }))
    await wait(1)
    expect(website.claim.mock.lastCall![0]).toMatchObject({ trim: { start: 7 } })
  })

  it('doesn’t stop the work on another recording', async () => {
    const file = await cleanUp()
    engine.hold = gate().closed
    website.claim.mockReturnValue({ ...HELD, id: 8 })
    const other = fileOf()
    work.offer(other)
    await wait(1)
    work.saved(trimmed(file))
    await wait(1)
    expect(work.getWork()).toMatchObject({ file: other, id: 8 })
    expect(leavings()).toEqual([])
  })

  it('is dropped after 30 seconds when the website has it already', async () => {
    const file = await cleanUp()
    work.saved(trimmed(file))
    await wait(36)
    expect(website.claim).toHaveBeenCalledTimes(7)
    expectOver()
  })
})

describe('a saved recording whose file isn’t in the page', () => {
  const original = fileOf('older.mp3', 1000)
  const older = (startAt?: number, more: Partial<Saved> = {}) =>
    recordingOf(original, { sound: { startAt }, ...more })
  const B = { ...HELD, claim: 'cleaned/b.mp3' }
  const askedFor = (trim: string) => ({
    id: 7,
    sound: `${RECIPE}|folder/sermon #1.mp3|1000|${trim}`,
  })
  /** What FFmpeg was told to cut, in the last job */
  const cut = () => /atrim=start=(\d+)/.exec(engine.ran.slice(-4).join())?.[1]
  let leave: () => void
  beforeEach(() => {
    leave = work.opened(7)
  })

  it('is held first, then downloaded, and made with its new trim', async () => {
    const { send, end } = download()
    work.saved(older(5))
    await wait(0)
    expect(website.claim.mock.calls).toEqual([[askedFor('5-')]])
    // Not before it's this browser's
    expect(storage).not.toHaveBeenCalled()
    expect(work.getWork()).toBeUndefined()

    website.claim.mockReturnValue(HELD)
    await wait(5)
    // Past what the browser keeps: it may have the player's answer, which a script can't read
    expect(storage.mock.calls).toEqual([
      [
        'https://files.test/sermons/folder/sermon%20%231.mp3',
        expect.objectContaining({ cache: 'no-store' }),
      ],
    ])
    expect(work.getWork()).toEqual({ id: 7, progress: 0, made: false })
    send(250)
    await wait(5)
    send(250)
    await wait(0)
    // With no time left yet, which would go by the download's pace
    expect(work.getWork()).toEqual({ id: 7, progress: 10, made: false })
    expect(screenLocks).toBe(1)
    const { closed, open } = gate()
    engine.hold = closed
    send(500)
    end()
    await wait(0)
    // The first step, which goes on from where the download ended
    expect(work.getWork()).toMatchObject({ id: 7, progress: 25, made: false })
    open()
    await wait(0)
    expect(work.getWork()).toMatchObject({ id: 7, progress: 90, made: true })
    expect(cut()).toBe('5')
    Request.last.answer(201)
    await wait(0)
    expect(website.finish.mock.calls).toMatchObject([[{ id: 7, claim: HELD.claim }]])
    expectOver()
  })

  it('is left alone when it’s only opened, needs nothing, or someone else has it', async () => {
    await wait(20)
    work.saved(older(5, { cleaning: { due: false } }))
    await wait(20)
    expect(website.claim).not.toHaveBeenCalled()
    work.saved(older(5))
    await wait(36)
    expect(website.claim).toHaveBeenCalledTimes(7)
    expectOver()
    expect(storage).not.toHaveBeenCalled()
  })

  it('checks in while it downloads, for 3 minutes in all', async () => {
    website.claim.mockReturnValue(HELD)
    const { send } = download()
    work.saved(older(5))
    await wait(0)
    // Steadily, but too slowly
    for (let i = 0; i < 17; i++) {
      send(50)
      await wait(10)
    }
    expect(checkIns()).toHaveLength(17)
    expect(checkIns().at(-1)).toEqual({ id: 7, claim: HELD.claim, progress: 17 })
    expect(leavings()).toEqual([])
    await wait(10)
    expectOver()
    expect(leavings()).toEqual(['It was downloading for 3 minutes'])
    expect(storage.mock.calls[0][1].signal!.aborted).toBe(true)
  })

  it('has 3 minutes afresh for the work once its download is here', async () => {
    website.claim.mockReturnValue(HELD)
    engine.download = gate().closed
    const { send, end } = download()
    work.saved(older(5))
    await wait(170)
    send(1000)
    end()
    await wait(175)
    expect(leavings()).toEqual([])
    await wait(5)
    expectOver()
    expect(leavings()).toEqual(['Nothing moved for 3 minutes'])
  })

  it.each<[string, () => void]>([
    ['isn’t allowed', () => storage.mockRejectedValue(new TypeError('Failed to fetch'))],
    ['finds nothing', () => storage.mockResolvedValue(new Response('', { status: 404 }))],
    ['is cut short', () => storage.mockResolvedValue(new Response(new Uint8Array(999)))],
    [
      'dies halfway',
      () => {
        const { send, fail } = download()
        setTimeout(() => send(500), 1000)
        setTimeout(fail, 2000)
      },
    ],
  ])('goes back to the website at once when its download %s', async (_, happens) => {
    website.claim.mockReturnValue(HELD)
    happens()
    work.saved(older(5))
    await wait(2)
    expectOver()
    expect(leavings()).toHaveLength(1)
    expect(console.info).toHaveBeenCalledTimes(1)
    expect(engine.ran).toEqual([])
  })

  it('goes on downloading when the trim is changed again, and is made with the last one', async () => {
    const { send, end } = download()
    website.claim.mockReturnValueOnce(HELD)
    work.saved(older(5))
    await wait(9)
    send(500)
    // A check-in that's answered only after the next save, which ended the claim it was about
    let answer = (_: object) => {}
    vi.mocked(fetch).mockImplementationOnce(
      () => new Promise((resolve) => (answer = (body) => resolve(Response.json(body)))),
    )
    await wait(1)
    website.claim.mockReturnValue(B)
    work.saved(older(8))
    answer({ held: false })
    await wait(0)
    expect(website.claim.mock.calls).toEqual([[askedFor('5-')], [askedFor('8-')]])
    expect(work.getWork()).toMatchObject({ id: 7, progress: 10 })
    await wait(10)
    expect(checkIns().at(-1)!.claim).toBe(B.claim)
    send(500)
    end()
    await wait(0)
    expect(storage).toHaveBeenCalledTimes(1)
    expect(cut()).toBe('8')
    Request.last.answer(201)
    await wait(0)
    expect(website.finish.mock.calls).toMatchObject([[{ claim: B.claim }]])
    expect(leavings()).toEqual([])
    expectOver()
  })

  it('lets go of a claim for a trim that was changed before it was answered', async () => {
    download()
    website.claim.mockReturnValueOnce(HELD)
    work.saved(older(5))
    await wait(1)
    let answer = (_: object) => {}
    vi.mocked(fetch).mockImplementationOnce(
      () => new Promise((resolve) => (answer = (body) => resolve(Response.json(body)))),
    )
    work.saved(older(6))
    await wait(0)
    work.saved(older(7))
    website.claim.mockReturnValue({ ...HELD, claim: 'cleaned/c.mp3' })
    answer(B)
    await wait(5)
    expect(website['check-in'].mock.calls).toEqual([
      [{ id: 7, claim: B.claim, leaving: 'It was no longer wanted' }],
    ])
    expect(website.claim.mock.lastCall).toEqual([askedFor('7-')])
    await wait(10)
    expect(checkIns().at(-1)!.claim).toBe('cleaned/c.mp3')
  })

  it('stops when the trim goes back to the one its copy has', async () => {
    download()
    website.claim.mockReturnValue(HELD)
    work.saved(older(5))
    await wait(1)
    work.saved(older(undefined, { cleaning: { due: false } }))
    await wait(0)
    expectOver()
    expect(storage.mock.calls[0][1].signal!.aborted).toBe(true)
  })

  /** Has it download and clean up the older recording to the end */
  const cleanUp = async (startAt: number) => {
    website.claim.mockReturnValueOnce(HELD)
    work.saved(older(startAt))
    await wait(0)
    Request.last.answer(201)
    await wait(0)
    expectOver()
    expect(cut()).toBe(`${startAt}`)
  }

  it('is downloaded once for all the trims made on its page, and kept no longer', async () => {
    storage.mockImplementation(() => new Response(new Uint8Array(1000)))
    await cleanUp(5)
    await cleanUp(6)
    // Known by its file now, and in the middle of the work as well
    expect(website.claim.mock.lastCall![0]).toMatchObject({ size: 1000, trim: { start: 6 } })
    engine.hold = gate().closed
    website.claim.mockReturnValueOnce(HELD)
    work.saved(older(7))
    await wait(1)
    engine.hold = undefined
    await cleanUp(8)
    expect(storage).toHaveBeenCalledTimes(1)

    leave()
    leave = work.opened(7)
    await cleanUp(9)
    expect(storage).toHaveBeenCalledTimes(2)

    // Left in the middle, the work goes on, and then lets go of the file
    const { closed, open } = gate()
    engine.hold = closed
    website.claim.mockReturnValueOnce(HELD)
    work.saved(older(10))
    await wait(1)
    leave()
    open()
    await wait(0)
    expect(work.getWork()).toMatchObject({ id: 7, made: true })
    Request.last.answer(201)
    await wait(0)
    expectOver()
    work.opened(7)
    await cleanUp(11)
    expect(storage).toHaveBeenCalledTimes(3)
  })

  it('is downloaded when someone else has replaced the file this page had', async () => {
    website.claim.mockReturnValueOnce(HELD)
    work.offer(fileOf())
    await wait(0)
    work.offer(undefined)
    Request.last.answer(201)
    await wait(0)
    storage.mockImplementation(() => new Response(new Uint8Array(1000)))
    await cleanUp(5)
    expect(storage).toHaveBeenCalledTimes(1)
  })

  it('isn’t downloaded when the form still holds its file, which couldn’t be cleaned up here', async () => {
    engine.exitCode = 1
    const file = fileOf()
    work.offer(file)
    await wait(0)
    expectOver()
    work.saved(recordingOf(file))
    await wait(5)
    expect(website.claim).toHaveBeenCalledTimes(1)
    expect(storage).not.toHaveBeenCalled()
  })

  it('gives way to a new file that replaces it', async () => {
    engine.hold = gate().closed
    download()
    website.claim.mockReturnValueOnce(HELD)
    work.saved(older(5))
    await wait(1)
    const next = fileOf()
    work.offer(next)
    await wait(1)
    expect(work.getWork()).toEqual({ id: 7, progress: 0, made: false })
    website.claim.mockReturnValue(B)
    work.saved(recordingOf(next))
    work.offer(undefined)
    await wait(0)
    expect(leavings()).toEqual(['Its file was replaced'])
    expect(work.getWork()).toMatchObject({ file: next, id: 7 })
  })
})

describe('what’s left to the website from the start', () => {
  const nothingStarts = async () => {
    work.offer(fileOf())
    await wait(10)
    expect(engine.ran).toEqual([])
    expect(website.claim).not.toHaveBeenCalled()
    expectOver()
  }

  it('a device with little memory', async () => {
    browserIs({ deviceMemory: 2 })
    await nothingStarts()
  })

  it.each(['WebAssembly', 'Worker', 'crypto'])('a browser without %s', async (missing) => {
    vi.stubGlobal(missing, undefined)
    await nothingStarts()
  })

  it.each([
    [151, 1],
    [76, 2],
  ])(
    'a recording of %s minutes with %s channels, before FFmpeg loads',
    async (minutes, channels) => {
      engine.download = gate().closed
      format.original = { duration: minutes * 60, numberOfChannels: channels }
      const shown = vi.fn()
      work.subscribe(() => shown(work.getWork()))
      work.offer(fileOf())
      await wait(0)
      expectOver()
      // Nor did the panel ever say it had started
      expect(shown.mock.calls.flat().filter(Boolean)).toEqual([])
    },
  )
})
