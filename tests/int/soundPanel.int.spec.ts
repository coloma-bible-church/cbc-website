// The Sound part of a recording's page: what it says, the track with its two calipers, the one play
// button, the switch, what it asks for while a copy is made, and its part in making one in this
// browser (soundBrowserWork has the rest of that)
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, type ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SermonAudio } from '@/collections/SermonAudio'
import type { Work } from '@/sermons/sound/browser/work'
import { ASK_EVERY_MS, SoundPanel } from '@/sermons/sound/SoundPanel'

type Doc = Record<string, unknown>

// The admin around the panel: a recording's page, with the form's values as Payload keeps them
const editor = vi.hoisted(() => ({
  id: 7 as number | string | undefined,
  saved: undefined as Record<string, unknown> | undefined,
  values: {} as Record<string, unknown>,
  /** The form's file, and what's done to the form */
  file: undefined as File | undefined,
  dispatch: (_action: object) => {},
}))
vi.mock('@payloadcms/ui', async () => {
  const { useState } = await import('react')
  const form = {
    dispatchFields: (action: object) => editor.dispatch(action),
    getField: (path: string) => (path === 'file' ? { value: editor.file } : undefined),
  }
  return {
    useForm: () => form,
    useFormFields: (select: (context: [object]) => unknown) =>
      select([{ file: editor.file && { value: editor.file } }]),
    useDocumentInfo: () => ({ id: editor.id, savedDocumentData: editor.saved }),
    useConfig: () => ({ config: { routes: { api: '/api' }, serverURL: 'https://example.test' } }),
    useField: ({ path }: { path: string }) => {
      const [, changed] = useState(0)
      return {
        value: editor.values[path],
        setValue: (value: unknown) => {
          editor.values[path] = value
          changed((n) => n + 1)
        },
      }
    },
  }
})

// The cleaning up in this browser
const here = vi.hoisted(() => ({
  work: undefined as Record<string, unknown> | undefined,
  changed: () => {},
  offer: vi.fn(),
  opened: vi.fn(),
  closed: vi.fn(),
  saved: vi.fn(),
}))
vi.mock('@/sermons/sound/browser/work', async (importOriginal) => ({
  sameFile: (await importOriginal<typeof import('@/sermons/sound/browser/work')>()).sameFile,
  getWork: () => here.work,
  subscribe: (listener: () => void) => {
    here.changed = listener
    return () => {}
  },
  offer: here.offer,
  opened: (id: number) => {
    here.opened(id)
    return () => here.closed(id)
  },
  saved: here.saved,
}))

const sound = SermonAudio.fields.find((field) => 'name' in field && field.name === 'sound')
const field = sound as unknown as ComponentProps<typeof SoundPanel>['field']

const ORIGINAL = 'https://files.test/sermons/folder/sermon.mp3'
const COPY = 'https://files.test/sermons/cleaned/a.mp3'
const made = (trim = '-') => ({
  file: 'cleaned/a.mp3',
  url: COPY,
  madeFrom: `1|folder/sermon.mp3|100|${trim}`,
  loudnessBefore: -35.5,
  loudnessAfter: -19,
  noiseReduced: true,
})
const recording = (more: Doc = {}): Doc => ({
  id: 7,
  filename: 'sermon.mp3',
  url: ORIGINAL,
  duration: 2710,
  sound: {},
  cleaned: made(),
  cleaning: { due: false, waveform: [0, 50, 100, 20] },
  ...more,
})

function open(doc: Doc | null = recording(), props: { readOnly?: boolean } = {}) {
  editor.saved = doc ?? undefined
  const values = (doc?.sound ?? {}) as Doc
  editor.values = {
    'sound.startAt': values.startAt ?? null,
    'sound.endAt': values.endAt ?? null,
    'sound.useOriginal': values.useOriginal ?? false,
  }
  return render(createElement(SoundPanel, { field, path: 'sound', ...props }))
}

const player = () => document.querySelector('audio')!
const slider = (name: 'Start' | 'End') => screen.getByRole('slider', { name })
const position = () => screen.getByRole('slider', { name: 'Play position' })
const jumpKey = (key: string, shiftKey = false) => fireEvent.keyDown(position(), { key, shiftKey })
/** A pointer on the track, which is 271 pixels wide from 100 for 2710 seconds */
function onTrack(type: string, clientX: number) {
  document.querySelector('.sound-panel__scale')!.getBoundingClientRect = () =>
    ({ left: 100, width: 271 }) as DOMRect
  const wave = document.querySelector('.sound-panel__wave')!
  fireEvent(wave, new MouseEvent(type, { bubbles: true, clientX, button: 0 }))
}
const tap = (clientX: number) => {
  onTrack('pointerdown', clientX)
  onTrack('pointerup', clientX)
}
const button = (name: string) => screen.getByRole('button', { name })
const box = (name: 'Start at' | 'End at') => screen.getByLabelText(name) as HTMLInputElement
const press = (name: 'Start' | 'End', key: string, shiftKey = false) => {
  fireEvent.keyDown(slider(name), { key, shiftKey })
  fireEvent.keyUp(slider(name), { key, shiftKey })
}
/** As the browser does once it has read a new file's start */
const loaded = () => fireEvent.loadedMetadata(player())
const statuses = () => screen.getAllByRole('status').map((region) => region.textContent)

beforeEach(() => {
  editor.id = 7
  editor.file = undefined
  editor.dispatch = () => {}
  here.work = undefined
  for (const told of [here.offer, here.opened, here.closed, here.saved]) told.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the Sound panel', () => {
  it('is the sound group’s field', () => {
    expect(sound).toMatchObject({
      admin: { components: { Field: '@/sermons/sound/SoundPanel#SoundPanel' } },
    })
  })

  it('only says what will happen before the first save', () => {
    editor.id = undefined
    open(null)
    expect(screen.getByRole('heading', { name: 'Sound' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(
      'After you save, the website makes a cleaned-up copy by itself: as loud as other podcasts, with less background noise. The original is always kept.',
    )
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('says what was done, and plays the copy on one track', () => {
    const { container } = open()
    expect(statuses()[0]).toBe(
      'Made louder, to match other podcasts. Quiet parts brought up. Background noise reduced.Loudness: -35.5 before, -19 now (LUFS).',
    )
    expect(container.querySelectorAll('audio')).toHaveLength(1)
    expect(player().getAttribute('src')).toBe(COPY)
    expect(screen.getByText('Playing the cleaned-up copy')).toBeTruthy()
    expect(screen.getByText('0:00 of 45:10')).toBeTruthy()
    expect(container.querySelector('svg path')!.getAttribute('d')).toMatch(/^M0\.0,/)
    expect(slider('End').getAttribute('aria-valuetext')).toBe('45 minutes 10 seconds')
    expect(box('Start at').value).toBe('')
    const help = document.getElementById(box('Start at').getAttribute('aria-describedby')!)
    expect(help!.textContent).toMatch(/^Optional\. Where the cleaned-up copy starts/)
    expect(progressBar()).toBeNull()
  })

  it('moves a caliper with the keys, and puts the player where it can be heard', () => {
    open()
    press('Start', 'ArrowRight', true)
    press('Start', 'ArrowRight')
    expect(editor.values['sound.startAt']).toBe(11)
    expect(box('Start at').value).toBe('0:11')
    // The copy has no such cut yet, so the original plays
    expect(player().getAttribute('src')).toBe(ORIGINAL)
    expect(screen.getByText('Playing the original')).toBeTruthy()
    loaded()
    expect(player().currentTime).toBe(11)
    expect(screen.getByText(/^Save to make the copy again with these times/)).toBeTruthy()

    press('End', 'ArrowLeft', true)
    expect(editor.values['sound.endAt']).toBe(2700)
    expect(screen.getByText('44:55 of 45:10')).toBeTruthy()

    // Back to the start and end is empty again, and the copy it was made with
    press('Start', 'Home')
    press('End', 'End')
    expect(editor.values).toMatchObject({ 'sound.startAt': null, 'sound.endAt': null })
    expect(player().getAttribute('src')).toBe(COPY)
  })

  it('drags a caliper along the track', () => {
    const { container } = open()
    const scale = container.querySelector('.sound-panel__scale')!
    scale.getBoundingClientRect = () => ({ left: 100, width: 271 }) as DOMRect
    const pointer = (type: string, clientX: number) =>
      fireEvent(slider('Start'), new MouseEvent(type, { bubbles: true, clientX, button: 0 }))
    pointer('pointermove', 200)
    expect(editor.values['sound.startAt']).toBeNull()
    pointer('pointerdown', 100)
    pointer('pointermove', 106.5)
    pointer('pointerup', 106.5)
    expect(editor.values['sound.startAt']).toBe(65)
    loaded()
    expect(player().currentTime).toBe(65)
  })

  it('moves a second at a time with the buttons, and takes typed times', () => {
    open()
    fireEvent.click(button('+1 s (Start at)'))
    fireEvent.click(button('-1 s (End at)'))
    expect(editor.values).toMatchObject({ 'sound.startAt': 1, 'sound.endAt': 2709 })

    fireEvent.change(box('Start at'), { target: { value: '1:05' } })
    expect(editor.values['sound.startAt']).toBe(65)
    fireEvent.change(box('Start at'), { target: { value: '1:0' } })
    expect(screen.queryByText(/^Write the time like/)).toBeNull()
    fireEvent.blur(box('Start at'))
    expect(screen.getByText(/^Write the time like 1:05, or 1:02:05 past an hour/)).toBeTruthy()
    expect(editor.values['sound.startAt']).toBe(65)

    // Past the end keeps the end, once the box is left
    fireEvent.change(box('End at'), { target: { value: '48:20' } })
    expect(box('End at').value).toBe('48:20')
    fireEvent.blur(box('End at'))
    expect(editor.values['sound.endAt']).toBeNull()
    expect(box('End at').value).toBe('')

    fireEvent.change(box('Start at'), { target: { value: '' } })
    expect(editor.values['sound.startAt']).toBeNull()
  })

  it('warns about a trim that leaves little or nothing', () => {
    open()
    fireEvent.change(box('End at'), { target: { value: '12:05' } })
    expect(screen.getByText('This keeps only 12:05 of 45:10. Is that right?')).toBeTruthy()
    fireEvent.change(box('Start at'), { target: { value: '30:00' } })
    expect(screen.getByText(/^The end has to come after the start/)).toBeTruthy()
  })

  it('plays what a visitor will hear of the original: from the start to the end chosen', () => {
    open(recording({ sound: { startAt: 65, endAt: 2000 }, cleaned: null }))
    loaded()
    const element = player()
    const play = vi.spyOn(element, 'play').mockImplementation(async () => {
      fireEvent.play(element)
    })
    const pause = vi.spyOn(element, 'pause').mockImplementation(() => {
      fireEvent.pause(element)
    })
    Object.defineProperty(element, 'readyState', { value: 1 })
    fireEvent.click(button('Play'))
    expect(play).toHaveBeenCalled()
    expect(element.currentTime).toBe(65)
    element.currentTime = 1999
    fireEvent.timeUpdate(element)
    expect(pause).not.toHaveBeenCalled()
    element.currentTime = 2000.1
    fireEvent.timeUpdate(element)
    expect(pause).toHaveBeenCalled()
    expect(button('Play')).toBeTruthy()
  })

  it('plays the copy from the trim it was made with', () => {
    open(recording({ sound: { startAt: 65 }, cleaned: made('65-') }))
    expect(player().getAttribute('src')).toBe(COPY)
    loaded()
    expect(screen.getByText('1:05 of 45:10')).toBeTruthy()
    player().currentTime = 10
    fireEvent.timeUpdate(player())
    expect(screen.getByText('1:15 of 45:10')).toBeTruthy()
  })

  it('plays the original whole when it’s ticked, and holds the calipers still', () => {
    open(recording({ sound: { startAt: 65 }, cleaned: made('65-') }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use the original' }))
    expect(editor.values['sound.useOriginal']).toBe(true)
    expect(player().getAttribute('src')).toBe(ORIGINAL)
    expect(screen.getByText('The original plays whole, as uploaded.')).toBeTruthy()
    expect(
      screen.getByText('Use the original is ticked, so the website plays the whole recording.'),
    ).toBeTruthy()
    expect(slider('Start').getAttribute('aria-disabled')).toBe('true')
    press('Start', 'ArrowRight')
    expect(editor.values['sound.startAt']).toBe(65)
    expect(box('Start at').disabled).toBe(true)
    expect((button('+1 s (Start at)') as HTMLButtonElement).disabled).toBe(true)
  })

  it('jumps and scrubs on the track, leaving the calipers where they are', () => {
    open()
    loaded()
    Object.defineProperty(player(), 'readyState', { value: 1 })
    tap(150)
    expect(player().currentTime).toBe(500)
    expect(position().getAttribute('aria-valuetext')).toBe('8 minutes 20 seconds')
    expect(document.activeElement).toBe(position())
    onTrack('pointerdown', 150)
    onTrack('pointermove', 200)
    expect(player().currentTime).toBe(1000)
    onTrack('pointerup', 250)
    expect(player().currentTime).toBeCloseTo(1500)
    // Moving over it without holding does nothing, nor does a drag the page takes to scroll
    onTrack('pointermove', 300)
    onTrack('pointerdown', 300)
    onTrack('pointercancel', 300)
    expect(player().currentTime).toBeCloseTo(1500)
    expect(editor.values).toMatchObject({ 'sound.startAt': null, 'sound.endAt': null })
  })

  it('moves the play position with the keys', () => {
    open()
    expect(screen.getAllByRole('slider')[0]).toBe(position())
    jumpKey('ArrowRight')
    jumpKey('ArrowUp', true)
    expect(position().getAttribute('aria-valuenow')).toBe('35')
    jumpKey('ArrowLeft')
    expect(screen.getByText('0:30 of 45:10')).toBeTruthy()
    jumpKey('End')
    expect(position().getAttribute('aria-valuetext')).toBe('45 minutes 10 seconds')
    jumpKey('Home')
    expect(position().getAttribute('aria-valuetext')).toBe('0 seconds')
  })

  it('goes to the nearest place the copy has, from outside its calipers', () => {
    open(recording({ sound: { startAt: 65, endAt: 2000 }, cleaned: made('65-2000') }))
    loaded()
    Object.defineProperty(player(), 'readyState', { value: 1 })
    expect(position().getAttribute('aria-valuemin')).toBe('65')
    expect(position().getAttribute('aria-valuemax')).toBe('2000')
    tap(371)
    expect(player().currentTime).toBe(1935)
    expect(screen.getByText('33:20 of 45:10')).toBeTruthy()
    tap(100)
    expect(player().currentTime).toBe(0)
    expect(screen.getByText('1:05 of 45:10')).toBeTruthy()
  })

  it('plays on from a place chosen outside what a visitor gets of the original', () => {
    open(recording({ sound: { startAt: 65, endAt: 2000 }, cleaned: null }))
    loaded()
    const element = player()
    Object.defineProperty(element, 'readyState', { value: 1 })
    vi.spyOn(element, 'play').mockImplementation(async () => {
      fireEvent.play(element)
    })
    const pause = vi.spyOn(element, 'pause').mockImplementation(() => {})
    tap(350)
    fireEvent.click(button('Play'))
    expect(element.currentTime).toBe(2500)
    element.currentTime = 2501
    fireEvent.timeUpdate(element)
    // Nor does a jump past the End while playing stop it
    jumpKey('Home')
    jumpKey('End')
    element.currentTime = 2710
    fireEvent.timeUpdate(element)
    expect(pause).not.toHaveBeenCalled()
  })

  it.each([
    ['before the Start', 110, 100],
    ['after the End', 350, 2500],
  ])('keeps a place chosen %s through a pause', (_, x, chosen) => {
    open(recording({ sound: { startAt: 600, endAt: 2000 }, cleaned: null }))
    loaded()
    const element = player()
    Object.defineProperty(element, 'readyState', { value: 1 })
    vi.spyOn(element, 'play').mockImplementation(async () => {
      fireEvent.play(element)
    })
    vi.spyOn(element, 'pause').mockImplementation(() => {
      fireEvent.pause(element)
    })
    tap(x)
    fireEvent.click(button('Play'))
    element.currentTime = chosen + 2
    fireEvent.timeUpdate(element)
    fireEvent.click(button('Pause'))
    fireEvent.click(button('Play'))
    expect(element.currentTime).toBe(chosen + 2)

    // Once it has played out, Play starts over from the Start
    element.currentTime = 2710
    fireEvent.timeUpdate(element)
    fireEvent.ended(element)
    fireEvent.pause(element)
    fireEvent.click(button('Play'))
    expect(element.currentTime).toBe(600)
  })

  it('is read-only for a reviewer, who can still listen and jump', () => {
    open(recording(), { readOnly: true })
    expect(box('Start at').disabled).toBe(true)
    expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true)
    expect(slider('End').getAttribute('aria-disabled')).toBe('true')
    expect(screen.getAllByRole('button').map((each) => each.textContent)).toEqual(['Play'])
    tap(150)
    expect(screen.getByText('8:20 of 45:10')).toBeTruthy()
  })
})

const progressBar = () => screen.queryByRole('progressbar', { name: 'Cleaning up' })

const soon = (seconds = 300) => new Date(Date.now() + seconds * 1000).toISOString()
/** What the website answers, `ahead` or behind of this device's clock by that many seconds */
const website = { now: {} as Doc, others: 0, ahead: 0 }
const asked = vi.fn(async (url: string) =>
  Response.json(url.includes('where') ? { totalDocs: website.others } : website.now, {
    headers: { Date: new Date(Date.now() + website.ahead * 1000).toUTCString() },
  }),
)
const wait = (ms = ASK_EVERY_MS) => act(() => vi.advanceTimersByTimeAsync(ms))
const askAsNeeded = () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', asked)
  asked.mockClear()
  Object.assign(website, { others: 0, ahead: 0 })
}

describe('while a copy is made', () => {
  beforeEach(askAsNeeded)

  it('shows progress and the time left, and changes by itself when it’s done', async () => {
    const running = (progress: number) =>
      recording({ cleaned: null, cleaning: { due: true, runningUntil: soon(), progress } })
    website.now = recording({ cleaned: null, cleaning: { due: true } })
    open(website.now)
    expect(progressBar()!.getAttribute('value')).toBe('0')
    expect(statuses()[0]).toMatch(/^Waiting to be cleaned up/)

    website.others = 1
    await wait()
    expect(asked.mock.calls[0][0]).toBe('https://example.test/api/sermon-audio/7?depth=0')
    expect(statuses()[0]).toMatch(/^Waiting for another recording to finish\./)
    // Not one in someone's browser, which holds nothing up
    const others = new URL(asked.mock.calls[1][0]).searchParams
    expect(others.get('where[and][2][cleaning.nextTryAt][exists]')).toBe('true')

    website.now = running(10)
    await wait()
    expect(progressBar()!.getAttribute('value')).toBe('10')
    expect(screen.queryByText(/left$/)).toBeNull()
    website.now = running(20)
    await wait(ASK_EVERY_MS)
    // 10 in 5 seconds, and 80 to go
    expect(screen.getByText('20% · About 1 minute left')).toBeTruthy()

    website.now = recording()
    await wait()
    expect(progressBar()).toBeNull()
    expect(statuses()[0]).toMatch(/^Made louder/)
    expect(player().getAttribute('src')).toBe(COPY)

    // A trim chosen now is compared with the copy that has just arrived, not the page's older one
    fireEvent.change(box('Start at'), { target: { value: '1:05' } })
    expect(screen.getByText(/The website plays the last copy until it’s ready\.$/)).toBeTruthy()

    const calls = asked.mock.calls.length
    await wait(ASK_EVERY_MS * 3)
    expect(asked).toHaveBeenCalledTimes(calls)
  })

  it('judges the time left afresh once the website takes over from a browser', async () => {
    const running = (progress: number) =>
      recording({ cleaned: null, cleaning: { due: true, runningUntil: soon(), progress } })
    website.now = running(0)
    open(website.now)
    await wait()
    website.now = running(40)
    await wait(60_000)
    website.now = running(10)
    await wait()
    expect(screen.queryByText(/left$/)).toBeNull()
    website.now = running(20)
    await wait()
    expect(screen.getByText('20% · About 1 minute left')).toBeTruthy()
  })

  it('keeps asking after a failure, which it tries again', async () => {
    website.now = recording({ cleaning: { due: true, error: 'There’s no sound in it.' } })
    open(website.now)
    expect(progressBar()).toBeNull()
    await wait()
    expect(asked).toHaveBeenCalled()
  })

  it('asks nothing about a recording with nothing to wait for', async () => {
    open()
    await wait(ASK_EVERY_MS * 3)
    expect(asked).not.toHaveBeenCalled()
  })

  it('goes by the website’s clock, not this device’s', async () => {
    // Two minutes behind this one, so a claim of a minute would look long over
    website.ahead = -120
    website.now = recording({
      cleaned: null,
      cleaning: { due: true, runningUntil: soon(-120 + 60), progress: 30 },
    })
    open(website.now)
    await wait()
    expect(statuses()[0]).toMatch(/^Being cleaned up now\./)
    expect(progressBar()!.getAttribute('value')).toBe('30')

    website.now = recording({ cleaned: null, cleaning: { due: true } })
    await wait()
    const query = new URL(asked.mock.lastCall![0]).searchParams
    const since = Date.parse(query.get('where[and][1][cleaning.runningUntil][greater_than]')!)
    expect(Math.abs(since - (Date.now() - 120_000))).toBeLessThan(1_000)
  })
})

describe('cleaning up in this browser', () => {
  beforeEach(askAsNeeded)

  const STARTED =
    'This device has started on the cleaned-up copy: as loud as other podcasts, with less background noise. The original is always kept. Save whenever you’re ready. You don’t need to wait for this.'
  const fileOf = (name: string, size = 10) =>
    new File([new Uint8Array(size)], name, { type: 'audio/mpeg', lastModified: 1 })
  const waiting = (more: Doc = {}) =>
    recording({ cleaned: null, cleaning: { due: true, tries: 0, nextTryAt: soon(15) }, ...more })
  const now = (work: Partial<Work> | undefined) =>
    act(() => {
      here.work = work && { progress: 0, made: false, ...work }
      here.changed()
    })
  const draw = () => createElement(SoundPanel, { field, path: 'sound' })

  it('is handed the file chosen, and told when the form no longer has it', () => {
    editor.id = undefined
    const { rerender, unmount } = open(null)
    expect(here.offer).not.toHaveBeenCalled()
    editor.file = fileOf('a.mp3')
    rerender(draw())
    rerender(draw())
    expect(here.offer.mock.calls).toEqual([[editor.file]])
    unmount()
    expect(here.offer.mock.lastCall).toEqual([undefined])
  })

  it('shows how far it is with a file that’s chosen, and says when it’s ready', () => {
    editor.id = undefined
    const file = fileOf('a.mp3')
    editor.file = file
    const { rerender } = open(null)
    expect(statuses()[0]).toMatch(/^After you save, the website makes/)
    expect(progressBar()).toBeNull()
    now({ file, progress: 20, secondsLeft: 100 })
    expect(statuses()[0]).toBe(STARTED)
    expect(progressBar()!.getAttribute('value')).toBe('20')
    expect(screen.getByText('20% · About 2 minutes left')).toBeTruthy()

    editor.file = fileOf('renamed.mp3')
    rerender(draw())
    expect(statuses()[0]).toBe(STARTED)
    now({ file, progress: 90, made: true })
    expect(statuses()[0]).toBe(
      'The cleaned-up copy is ready. Save, and the website will use it. The original is always kept.',
    )
    expect(progressBar()).toBeNull()

    // It couldn't after all, or it's about another file
    now(undefined)
    expect(statuses()[0]).toMatch(/^After you save, the website makes/)
    now({ file: fileOf('b.mp3', 11) })
    expect(statuses()[0]).toMatch(/^After you save, the website makes/)
  })

  it('says so in place of the old file’s line when a file is being replaced', () => {
    editor.file = fileOf('b.mp3')
    open()
    expect(statuses()[0]).toMatch(/^Made louder/)
    now({ file: editor.file })
    expect(statuses()[0]).toBe(STARTED)
    expect(progressBar()).toBeTruthy()
  })

  it('says it’s being done here while this browser holds the recording, then asks at once', async () => {
    website.now = waiting()
    open(website.now)
    expect(statuses()[0]).toMatch(/^Waiting to be cleaned up\. It usually starts right away/)
    const file = fileOf('a.mp3')
    now({ file, id: 7, progress: 60, secondsLeft: 50 })
    const line =
      'Being cleaned up on this device. It usually takes a few minutes. You can close this page: the website will finish it. The website plays the original until it’s done.'
    expect(statuses()[0]).toBe(line)
    expect(screen.getByText('60% · About 1 minute left')).toBeTruthy()
    // What the website last heard is older than what this page knows
    website.now = waiting({ cleaning: { due: true, runningUntil: soon(60), progress: 40 } })
    await wait()
    expect(statuses()[0]).toBe(line)
    expect(progressBar()!.getAttribute('value')).toBe('60')
    now({ file, id: 7, progress: 95, made: true })
    expect(progressBar()!.getAttribute('value')).toBe('95')

    website.now = recording()
    now(undefined)
    // Nothing older flashes by meanwhile
    expect(statuses()[0]).toBe(line)
    await wait(0)
    expect(statuses()[0]).toMatch(/^Made louder/)
    expect(progressBar()).toBeNull()
  })

  it('says the same while this browser downloads the file of an older recording', () => {
    open(waiting({ cleaned: made() }))
    now({ id: 7, progress: 10, secondsLeft: 200 })
    expect(statuses()[0]).toBe(
      'Being cleaned up on this device. It usually takes a few minutes. You can close this page: the website will finish it. The website plays the last copy until it’s done.',
    )
    expect(progressBar()!.getAttribute('value')).toBe('10')
    expect(screen.getByText('10% · About 4 minutes left')).toBeTruthy()
  })

  it('says so in a sermon’s drawer too, which has the recording’s id as text', () => {
    editor.id = '7'
    open(waiting())
    now({ file: fileOf('a.mp3'), id: 7, progress: 60 })
    expect(statuses()[0]).toMatch(/^Being cleaned up on this device/)
  })

  it('goes back to what the website says when it lets go before that was ever asked', async () => {
    website.now = waiting({ cleaning: { due: true, runningUntil: soon(), progress: 5 } })
    const { rerender } = open(waiting())
    now({ file: fileOf('a.mp3'), id: 7, progress: 60 })
    now(undefined)
    await wait(0)
    expect(statuses()[0]).toMatch(/^Being cleaned up now\./)
    expect(progressBar()!.getAttribute('value')).toBe('5')

    // Nor does the next save bring back what was last done here
    now({ file: fileOf('a.mp3'), id: 7, progress: 60 })
    editor.saved = waiting({ sound: { startAt: 5 } })
    rerender(draw())
    now(undefined)
    editor.saved = waiting({ sound: { startAt: 6 } })
    rerender(draw())
    expect(statuses()[0]).toMatch(/^Waiting to be cleaned up/)
  })

  it('stops saying it’s done here once it lets go, though the website can’t be asked', async () => {
    website.now = waiting({ cleaning: { due: true, runningUntil: soon(60), progress: 20 } })
    open(website.now)
    now({ file: fileOf('a.mp3'), id: 7, progress: 60, secondsLeft: 50 })
    await wait()
    expect(statuses()[0]).toMatch(/^Being cleaned up on this device\./)

    // Signed out, say, or deleted
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 403 }))
    now(undefined)
    await wait(0)
    expect(statuses()[0]).toMatch(/^Being cleaned up now\./)
    expect(progressBar()!.getAttribute('value')).toBe('20')
  })

  it('says nothing about this browser on another recording’s page', () => {
    open(waiting())
    now({ file: fileOf('a.mp3'), id: 8, progress: 60 })
    expect(statuses()[0]).toMatch(/^Waiting to be cleaned up/)
    expect(progressBar()!.getAttribute('value')).toBe('0')
  })

  it('starts nothing for a recording that’s opened, waiting or not', async () => {
    website.now = waiting()
    open(website.now)
    await wait()
    expect(here.offer).not.toHaveBeenCalled()
    expect(here.saved).not.toHaveBeenCalled()
  })

  it('is told of each save, and only then takes a replaced file out of the form', () => {
    const dispatch = vi.fn()
    editor.dispatch = dispatch
    const first = recording({ filesize: 100 })
    const { rerender } = open(first)
    const save = (doc: Doc) => {
      editor.saved = doc
      rerender(draw())
    }
    editor.file = fileOf('b.mp3', 200)
    rerender(draw())
    // Chosen while another save was on its way, so it hasn't been sent
    const trimmed = { ...first, sound: { startAt: 5 } }
    save(trimmed)
    expect(here.saved.mock.calls).toEqual([[trimmed]])
    expect(dispatch).not.toHaveBeenCalled()

    const replaced = recording({ filename: 'b.mp3', filesize: 200 })
    save(replaced)
    expect(dispatch.mock.calls).toEqual([[{ type: 'REMOVE', path: 'file' }]])
    expect(here.saved.mock.lastCall).toEqual([replaced])
    editor.file = undefined
    save({ ...replaced, sound: { startAt: 5 } })
    expect(dispatch).toHaveBeenCalledTimes(1)
  })

  it('leaves another file in the form that was chosen while the first was being saved', () => {
    const dispatch = vi.fn()
    editor.dispatch = dispatch
    const { rerender } = open(recording({ filesize: 100 }))
    editor.file = fileOf('c.mp3', 300)
    editor.saved = recording({ filename: 'b.mp3', filesize: 200 })
    rerender(draw())
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('is told of a new recording’s save before the page moves on', () => {
    editor.id = undefined
    const { rerender } = open(null)
    expect(here.opened).not.toHaveBeenCalled()
    editor.saved = waiting()
    rerender(draw())
    expect(here.saved.mock.calls).toEqual([[editor.saved]])
  })

  it('is told which recording’s page is open, from first to last', () => {
    const { rerender, unmount } = open(waiting())
    editor.saved = waiting({ sound: { startAt: 5 } })
    rerender(draw())
    expect(here.opened.mock.calls).toEqual([[7]])
    expect(here.closed).not.toHaveBeenCalled()
    editor.saved = waiting({ id: 8 })
    rerender(draw())
    expect(here.closed.mock.calls).toEqual([[7]])
    expect(here.opened.mock.lastCall).toEqual([8])
    unmount()
    expect(here.closed.mock.lastCall).toEqual([8])
  })
})
